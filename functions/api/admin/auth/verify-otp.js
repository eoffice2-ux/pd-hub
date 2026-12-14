import { isRealOtpEnabled, verifyStoredOtp } from "../../../_lib/otp.js";
import { isAdminEmail, issueSessionToken, jsonResponse, normalizeEmail, readJson } from "../../../_lib/security.js";
import { checkAuthRateLimit, rateLimitExceededResponse, recordAuthAttempt } from "../../../_lib/rate-limit.js";
import { appendAppLog } from "../../../_lib/app-logs.js";
import { getUserRoles, getUserInfo } from "../../../_lib/user-roles.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const email = normalizeEmail(parsed.data.email);
  const otp = String(parsed.data.otp || "").trim();
  if (!email || !email.includes("@")) {
    await appendAppLog(env, { event: "admin_login", scope: "auth", email, success: false, detail: "Missing or invalid email.", request: context.request });
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }

  const rate = await checkAuthRateLimit(env, context.request, {
    bucket: "admin_otp_verify",
    email,
    events: ["admin_login"],
    onlyFailed: true,
    windowMinutes: 15,
    maxPerEmail: 5,
    maxPerIp: 15
  });
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds, "Too many failed admin login attempts. Please wait 15 minutes.");
  }

  // Allow: in ADMIN_EMAILS env OR has a valid admin/report role in pdc_user_roles
  const isEnvAdmin = isAdminEmail(email, env);
  const roles = await getUserRoles(env, email);
  const hasAccess = isEnvAdmin || roles.includes("super_user") || roles.includes("admin") || roles.includes("report_viewer");
  if (!hasAccess) {
    recordAuthAttempt(context.request, { bucket: "admin_otp_verify", email, windowMinutes: 15 });
    await appendAppLog(env, { event: "admin_login", scope: "auth", email, success: false, detail: "Email not authorized for admin/report access.", request: context.request });
    return jsonResponse({ success: false, error: "This email is not authorized for admin or report access." }, 403);
  }
  if (!isRealOtpEnabled(env)) {
    await appendAppLog(env, { event: "admin_login", scope: "auth", email, success: false, detail: "Admin OTP requires OTP_MODE=email.", request: context.request });
    return jsonResponse({ success: false, error: "Admin OTP requires OTP_MODE=email." }, 503);
  }

  const verified = await verifyStoredOtp(env, { email, otp, scope: "admin" });
  if (!verified.ok) {
    recordAuthAttempt(context.request, { bucket: "admin_otp_verify", email, windowMinutes: 15 });
    await appendAppLog(env, { event: "admin_login", scope: "auth", email, success: false, detail: verified.error || "Invalid or expired OTP.", request: context.request });
    return jsonResponse({ success: false, error: verified.error || "Invalid or expired OTP." }, 401);
  }

  const isAdminScope = isEnvAdmin || roles.includes("super_user") || roles.includes("admin");
  const scope = isAdminScope ? "admin" : "report_viewer";
  const session = await issueSessionToken(email, env, scope, roles);

  // Resolve primary role
  const resolvedRole = roles.includes("super_user") ? "super_user" : (roles.includes("admin") ? "admin" : (roles.includes("report_viewer") ? "report_viewer" : roles[0]));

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

  await appendAppLog(env, { event: "admin_login", scope: "auth", email, success: true, detail: `Admin OTP verified. Role: ${resolvedRole}.`, request: context.request });
  return jsonResponse({
    success: true,
    source: "email",
    message: "Admin OTP verified. Session token issued.",
    data: { email, scope: session.session.scope, role: resolvedRole, roles, token: session.token, expiresAt: session.expiresAt, expiresInSeconds: session.expiresInSeconds, hasPin }
  });
}

export async function onRequestGet() {
  return jsonResponse({ success: false, error: "Method not allowed. Use POST /api/admin/auth/verify-otp" }, 405);
}
