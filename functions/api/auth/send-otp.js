import { jsonResponse, normalizeEmail, readJson } from "../../_lib/security.js";
import { checkAuthRateLimit, rateLimitExceededResponse, recordAuthAttempt } from "../../_lib/rate-limit.js";
import { generateOtp, getOtpTtlSeconds, isRealOtpEnabled, sendOtpEmail, storeOtp } from "../../_lib/otp.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import { getUserRoles } from "../../_lib/user-roles.js";

const ALLOWED_PUBLIC_OTP_SCOPES = ["client", "trainee", "hub"];

export async function onRequestPost(context) {
  const env = context.env || {};
  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const email = normalizeEmail(parsed.data.email);
  const scope = String(parsed.data.scope || parsed.data.audience || "client").toLowerCase().trim();
  if (!ALLOWED_PUBLIC_OTP_SCOPES.includes(scope)) {
    return jsonResponse({ success: false, error: "Invalid OTP scope. Allowed scopes: client, trainee." }, 400);
  }
  if (!email || !email.includes("@")) {
    await appendAppLog(env, { event: "otp_send", scope: "auth", email, success: false, detail: `Missing or invalid email (${scope}).`, request: context.request });
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }

  const rate = await checkAuthRateLimit(env, context.request, {
    bucket: "otp_send",
    email,
    events: ["otp_send"],
    onlyFailed: false,
    windowMinutes: 15,
    maxPerEmail: 5,
    maxPerIp: 20
  });
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds, "Too many OTP requests. Please try again in 15 minutes.");
  }
  recordAuthAttempt(context.request, { bucket: "otp_send", email, windowMinutes: 15 });

  // Strict Client Role Check: only users granted Client access can request OTP for client scope
  if (scope === "client") {
    const roles = await getUserRoles(env, email);
    const hasClientAccess = roles.includes("client") || roles.includes("admin") || roles.includes("super_user");
    if (!hasClientAccess) {
      await appendAppLog(env, {
        event: "otp_send",
        scope: "client",
        email,
        success: false,
        detail: `Client OTP denied. User ${email} does not have client/admin role.`,
        request: context.request
      });
      return jsonResponse({
        success: false,
        error: "Access denied. Your account has not been granted Client Portal access. Please contact the PD team."
      }, 403);
    }
  }

  if (!isRealOtpEnabled(env)) {
    await appendAppLog(env, { event: "otp_send", scope: "auth", email, success: true, provider: "mock", detail: `Mock OTP request accepted (${scope}).`, request: context.request });
    return jsonResponse({
      success: true,
      source: "mock",
      message: "OTP request accepted. Use the configured mock OTP to continue.",
      data: { email, expiresInSeconds: getOtpTtlSeconds(env) }
    });
  }

  const otp = generateOtp();
  try {
    const stored = await storeOtp(env, { email, otp, scope, request: context.request });
    const sent = await sendOtpEmail(env, { to: email, otp, scope });
    await appendAppLog(env, { event: "otp_send", scope: "auth", email, success: true, provider: sent.provider, messageId: sent.id, detail: `OTP email sent (${scope}).`, request: context.request });

    return jsonResponse({
    success: true,
    source: "email",
    message: "OTP sent to email.",
    data: {
      email,
      provider: sent.provider,
      messageId: sent.id,
      expiresAt: stored.expiresAt,
      expiresInSeconds: stored.expiresInSeconds
      }
    });
  } catch (err) {
    await appendAppLog(env, { event: "otp_send", scope: "auth", email, success: false, detail: `${err?.message || String(err)} (${scope})`, request: context.request });
    return jsonResponse({ success: false, error: err?.message || "Failed to send OTP." }, 500);
  }
}

export async function onRequestGet() {
  return jsonResponse({ success: false, error: "Method not allowed. Use POST /api/auth/send-otp" }, 405);
}
