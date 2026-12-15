import { buildSessionCookieHeader, issueSessionToken, jsonResponse, normalizeEmail, readJson } from "../../_lib/security.js";
import { checkAuthRateLimit, rateLimitExceededResponse, recordAuthAttempt } from "../../_lib/rate-limit.js";
import { isRealOtpEnabled, verifyStoredOtp } from "../../_lib/otp.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import { getUserInfo, getUserRoles } from "../../_lib/user-roles.js";

const ALLOWED_PUBLIC_OTP_SCOPES = ["client", "trainee", "hub"];

export async function onRequestPost(context) {
  const env = context.env || {};
  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const email = normalizeEmail(parsed.data.email);
  const otp = String(parsed.data.otp || "").trim();
  const requestedScope = String(parsed.data.scope || parsed.data.audience || "client").toLowerCase().trim();
  if (!ALLOWED_PUBLIC_OTP_SCOPES.includes(requestedScope)) {
    return jsonResponse({ success: false, error: "Invalid OTP scope. Allowed scopes: client, trainee." }, 400);
  }
  const scope = requestedScope;

  if (!email || !email.includes("@")) {
    await appendAppLog(env, { event: "otp_verify", scope: "auth", email, success: false, detail: `Missing or invalid email (${scope}).`, request: context.request });
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }

  const rate = await checkAuthRateLimit(env, context.request, {
    bucket: "otp_verify",
    email,
    events: ["otp_verify"],
    onlyFailed: true,
    windowMinutes: 15,
    maxPerEmail: 5,
    maxPerIp: 20
  });
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds, "Too many failed OTP attempts. Please request a new code after 15 minutes.");
  }

  if (isRealOtpEnabled(env)) {
    const verified = await verifyStoredOtp(env, { email, otp, scope });
    if (!verified.ok) {
      recordAuthAttempt(context.request, { bucket: "otp_verify", email, windowMinutes: 15 });
      await appendAppLog(env, { event: "otp_verify", scope: "auth", email, success: false, detail: `${verified.error || "Invalid or expired OTP."} (${scope})`, request: context.request });
      return jsonResponse({ success: false, error: verified.error || "Invalid or expired OTP." }, 401);
    }
  } else {
    const expectedOtp = String(env.MOCK_OTP || "123456");
    if (otp !== expectedOtp) {
      recordAuthAttempt(context.request, { bucket: "otp_verify", email, windowMinutes: 15 });
      await appendAppLog(env, { event: "otp_verify", scope: "auth", email, success: false, provider: "mock", detail: `Invalid mock OTP (${scope}).`, request: context.request });
      return jsonResponse({ success: false, error: "Invalid or expired OTP." }, 401);
    }
  }

  const roles = await getUserRoles(env, email);

  // Strict Client Role Check: only users granted Client access can verify OTP and obtain a client session
  if (scope === "client") {
    const hasClientAccess = roles.includes("client") || roles.includes("admin") || roles.includes("super_user");
    if (!hasClientAccess) {
      await appendAppLog(env, {
        event: "otp_verify",
        scope: "client",
        email,
        success: false,
        detail: `Client session denied. User ${email} does not have client/admin role.`,
        request: context.request
      });
      return jsonResponse({
        success: false,
        error: "Access denied. Your account has not been granted Client Portal access. Please contact the PD team."
      }, 403);
    }
  }

  let session;
  try {
    session = await issueSessionToken(email, env, scope, roles);
  } catch (err) {
    await appendAppLog(env, { event: "otp_verify", scope: "auth", email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, error: err?.message || "Failed to issue session token." }, 500);
  }
  await appendAppLog(env, { event: "otp_verify", scope: "auth", email, success: true, provider: isRealOtpEnabled(env) ? "email" : "mock", detail: `OTP verified and session issued (${scope}).`, request: context.request });

  let hasPin = false;
  if (String(env.DB_MODE || "gsheet").toLowerCase() === "mock") {
    const isNewUser = email.includes("new") || email.includes("otp");
    hasPin = !isNewUser;
  } else {
    try {
      const userInfo = await getUserInfo(env, email);
      hasPin = userInfo && userInfo.pin ? true : false;
    } catch (_) {}
  }

  return jsonResponse({
    success: true,
    source: isRealOtpEnabled(env) ? "email" : "mock",
    message: "OTP verified. Session token issued.",
    data: {
      email,
      scope: session.session.scope,
      roles,
      token: session.token,
      expiresAt: session.expiresAt,
      expiresInSeconds: session.expiresInSeconds,
      hasPin
    }
  }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
}

export async function onRequestGet() {
  return jsonResponse({ success: false, error: "Method not allowed. Use POST /api/auth/verify-otp" }, 405);
}
