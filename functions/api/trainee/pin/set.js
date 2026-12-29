import { assertEmailAllowed, isPdadminPreviewOnly, jsonResponse, pdadminPreviewReadonlyResponse, readJson, requireTraineeSession } from "../../../_lib/security.js";
import { setTraineePinInSheet } from "../../../_lib/trainee-gsheet.js";
import { isPsql } from "../../../_lib/repos/repo-utils.js";
import { setUserPinUnified } from "../../../_lib/auth/pin-service.js";
import { appendAppLog } from "../../../_lib/app-logs.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requireTraineeSession(context.request, env);
  if (!auth.ok) return auth.response;
  if (await isPdadminPreviewOnly(auth, env)) return pdadminPreviewReadonlyResponse();
  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const emailCheck = assertEmailAllowed(body.email, auth.session.email);
  if (!emailCheck.ok) return emailCheck.response;

  if (!/^\d{4}$/.test(String(body.pin || ""))) {
    return jsonResponse({ success: false, error: "PIN must be 4 digits." }, 400);
  }

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock" || isPsql(env, "TRAINEE_PROFILE")) {
    try {
      const dryRun = isTruthy(body.__dryRun || new URL(context.request.url).searchParams.get("dryRun"));
      let result = { ok: true, source: dbMode };
      if (!dryRun || dbMode === "mock") {
        result = await setUserPinUnified(env, emailCheck.email, body.pin);
        if (!result.ok) {
          await appendAppLog(env, { event: "pin_changed", scope: "auth", email: emailCheck.email, success: false, detail: result.code || result.error, request: context.request });
          return jsonResponse({ success: false, code: result.code, error: result.error }, result.status || 400);
        }
      }
      await appendAppLog(env, { event: "pin_changed", scope: "auth", email: emailCheck.email, success: true, detail: dryRun ? `Dry run PIN update (${dbMode})` : `Trainee PIN updated (${dbMode})`, request: context.request });
      return jsonResponse({
        success: true,
        source: result.source || dbMode,
        dbMode,
        dryRun: dbMode === "mock" ? body.__dryRun !== false : dryRun,
        authenticatedEmail: auth.session.email,
        message: dbMode === "mock" ? "Mock PIN update OK. No Google Sheet data was written." : (dryRun ? "Dry run OK. No data was written." : "PIN successfully updated."),
        ...result
      });
    } catch (err) {
      await appendAppLog(env, { event: "pin_changed", scope: "auth", email: emailCheck.email, success: false, detail: err?.message || String(err), request: context.request });
      return jsonResponse({ success: false, source: dbMode, error: err?.message || String(err) }, 500);
    }
  }

  try {
    const dryRun = isTruthy(body.__dryRun || new URL(context.request.url).searchParams.get("dryRun"));
    const result = await setTraineePinInSheet(env, emailCheck.email, body.pin, dryRun);
    await appendAppLog(env, { event: "pin_changed", scope: "auth", email: emailCheck.email, success: true, detail: dryRun ? "Dry run PIN update (gsheet)" : "Trainee PIN successfully updated (gsheet)", request: context.request });
    return jsonResponse({
      success: true,
      source: "gsheet",
      dbMode,
      dryRun,
      authenticatedEmail: auth.session.email,
      message: dryRun ? "Dry run OK. No data was written." : "PIN successfully updated.",
      ...result
    });
  } catch (err) {
    await appendAppLog(env, { event: "pin_changed", scope: "auth", email: emailCheck.email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, source: "gsheet", error: err?.message || String(err) }, 500);
  }
}

function isTruthy(value) {
  return [true, "true", "1", 1, "yes", "y"].includes(value);
}
