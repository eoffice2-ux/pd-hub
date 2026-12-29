import { jsonResponse, requireSessionScope } from "../../_lib/security.js";
import { setUserPinUnified } from "../../_lib/auth/pin-service.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ["client", "admin", "super_user", "pdadmin", "report_viewer", "all"]);
  if (!auth.ok) return auth.response;

  let body;
  try {
    body = await context.request.json();
  } catch (err) {
    return jsonResponse({ success: false, error: "Invalid JSON body." }, 400);
  }

  const pin = String(body.pin || "").trim();
  if (!/^\d{4}$/.test(pin)) {
    return jsonResponse({ success: false, error: "PIN must be 4 digits." }, 400);
  }

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  const email = auth.session.email;

  try {
    const result = await setUserPinUnified(env, email, pin);
    if (!result.ok) {
      await appendAppLog(env, { event: "pin_changed", scope: "auth", email, success: false, detail: result.code || result.error, request: context.request });
      return jsonResponse({ success: false, code: result.code, error: result.error }, result.status || 400);
    }

    await appendAppLog(env, { event: "pin_changed", scope: "auth", email, success: true, detail: `PIN updated (${auth.session.scope}, syncedRoles=${Boolean(result.syncedRoles)})`, request: context.request });

    return jsonResponse({
      success: true,
      source: result.source || dbMode,
      dbMode,
      message: dbMode === "mock" ? "PIN updated successfully (mock)." : "PIN updated successfully.",
      data: result
    });
  } catch (err) {
    await appendAppLog(env, { event: "pin_changed", scope: "auth", email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, source: dbMode, error: err?.message || String(err) }, 500);
  }
}
