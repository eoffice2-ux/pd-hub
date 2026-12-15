import { assertEmailAllowed, buildSessionCookieHeader, issueSessionToken, jsonResponse, normalizeEmail, readJson, requireTraineeSession, timingSafeEqual } from "../../../_lib/security.js";
import { checkAuthRateLimit, rateLimitExceededResponse, recordAuthAttempt } from "../../../_lib/rate-limit.js";
import { findTraineeRow, getPinValue, readTraineeTable } from "../../../_lib/trainee-gsheet.js";
import { isPsql } from "../../../_lib/repos/repo-utils.js";
import { verifyTraineePinPsql } from "../../../_lib/repos/trainee-profile-repo.js";
import { appendAppLog } from "../../../_lib/app-logs.js";
import { getUserRoles } from "../../../_lib/user-roles.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const email = normalizeEmail(body.email || body.traineeEmail || "");
  const pin = String(body.pin ?? "").trim();
  if (!email || !email.includes("@")) return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  if (!/^\d{4}$/.test(pin)) return jsonResponse({ success: false, error: "PIN must be exactly 4 digits." }, 400);

  // If a token is already present, keep the strict ownership check.
  const authHeader = context.request.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const auth = await requireTraineeSession(context.request, env);
    if (!auth.ok) return auth.response;
    const emailCheck = assertEmailAllowed(email, auth.session.email);
    if (!emailCheck.ok) return emailCheck.response;
  }

  const rate = await checkAuthRateLimit(env, context.request, {
    bucket: "trainee_pin",
    email,
    events: ["trainee_login"],
    onlyFailed: true,
    windowMinutes: 15,
    maxPerEmail: 5,
    maxPerIp: 20
  });
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds, "Too many failed PIN attempts. Please use Email OTP or wait 15 minutes.");
  }

  const roles = await getUserRoles(env, email);

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock") {
    const ok = timingSafeEqual(pin, String(env.MOCK_PIN || "1234"));
    if (!ok) {
      recordAuthAttempt(context.request, { bucket: "trainee_pin", email, windowMinutes: 15 });
      await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: false, detail: "Invalid PIN (mock)", request: context.request });
      return jsonResponse({ success: true, source: "mock", data: { ok: false } });
    }
    const session = await issueSessionToken(email, env, "trainee", roles);
    await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: true, detail: "Trainee PIN login succeeded (mock)", request: context.request });
    return jsonResponse({ success: true, source: "mock", data: { ok: true, roles, token: session.token, expiresAt: session.expiresAt, expiresInSeconds: session.expiresInSeconds } }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
  }

  if (isPsql(env, "TRAINEE_PROFILE")) {
    try {
      const result = await verifyTraineePinPsql(env, email, pin);
      if (!result.ok) {
        recordAuthAttempt(context.request, { bucket: "trainee_pin", email, windowMinutes: 15 });
        await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: false, detail: "Invalid PIN (psql)", request: context.request });
        return jsonResponse({ success: true, source: "psql", dbMode, row: null, data: { ok: false } });
      }
      const session = await issueSessionToken(email, env, "trainee", roles);
      await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: true, detail: "Trainee PIN login succeeded (psql)", request: context.request });
      return jsonResponse({
        success: true,
        source: "psql",
        dbMode,
        row: null,
        data: { ok: true, roles, token: session.token, expiresAt: session.expiresAt, expiresInSeconds: session.expiresInSeconds }
      }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
    } catch (err) {
      await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: false, detail: err?.message || String(err), request: context.request });
      return jsonResponse({ success: false, source: "psql", error: err?.message || String(err) }, 500);
    }
  }

  try {
    const { values, headers } = await readTraineeTable(env);
    const found = findTraineeRow(values, headers, email);
    const rawRealPin = found ? String(getPinValue(found.row, headers) || "").trim() : "";
    const realPin = rawRealPin ? rawRealPin.padStart(4, "0") : "";
    const ok = realPin !== "" && timingSafeEqual(realPin, pin);
    if (!ok) {
      recordAuthAttempt(context.request, { bucket: "trainee_pin", email, windowMinutes: 15 });
      await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: false, detail: "Invalid PIN (gsheet)", request: context.request });
      return jsonResponse({ success: true, source: "gsheet", dbMode, row: found?.sheetRowNumber || null, data: { ok: false } });
    }

    const session = await issueSessionToken(email, env, "trainee", roles);
    await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: true, detail: "Trainee PIN login succeeded (gsheet)", request: context.request });
    return jsonResponse({
      success: true,
      source: "gsheet",
      dbMode,
      row: found?.sheetRowNumber || null,
      data: { ok: true, roles, token: session.token, expiresAt: session.expiresAt, expiresInSeconds: session.expiresInSeconds }
    }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
  } catch (err) {
    await appendAppLog(env, { event: "trainee_login", scope: "auth", email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, source: "gsheet", error: err?.message || String(err) }, 500);
  }
}
