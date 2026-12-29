import { buildSessionCookieHeader, jsonResponse, normalizeEmail, isAdminEmail, issueSessionToken, timingSafeEqual } from "../../_lib/security.js";
import { isValidPortalId, resolvePortalId, canRoleAccessPortal } from "../../_lib/auth/portal-registry.js";
import { checkAuthRateLimit, rateLimitExceededResponse, recordAuthAttempt } from "../../_lib/rate-limit.js";
import { getUserRoles } from "../../_lib/user-roles.js";
import { verifyUserPinUnified } from "../../_lib/auth/pin-service.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  let body;
  try {
    body = await context.request.json();
  } catch (err) {
    return jsonResponse({ success: false, error: "Invalid JSON body." }, 400);
  }

  const email = normalizeEmail(body.email || "");
  const pin = String(body.pin || "").trim();
  const portal = String(body.portal || "").trim().toLowerCase();

  if (!email || !email.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }
  if (!/^\d{4}$/.test(pin)) {
    return jsonResponse({ success: false, error: "PIN must be 4 digits." }, 400);
  }

  const rate = await checkAuthRateLimit(env, context.request, {
    bucket: "portal_pin",
    email,
    events: ["client_login", "admin_login"],
    onlyFailed: true,
    windowMinutes: 15,
    maxPerEmail: 5,
    maxPerIp: 15
  });
  if (!rate.allowed) {
    return rateLimitExceededResponse(rate.retryAfterSeconds, "Too many failed PIN attempts. Please use Email OTP or wait 15 minutes.");
  }

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();

  // Handle Mock Mode
  if (dbMode === "mock") {
    const isMockPinOk = timingSafeEqual(pin, String(env.MOCK_PIN || "1234"));
    const eventType = portal === "client" ? "client_login" : "admin_login";
    if (!isMockPinOk) {
      recordAuthAttempt(context.request, { bucket: "portal_pin", email, windowMinutes: 15 });
      await appendAppLog(env, { event: eventType, scope: "auth", email, success: false, detail: "Invalid PIN (mock)", request: context.request });
      return jsonResponse({ success: true, source: "mock", data: { ok: false } });
    }
    const scope = portal === "client" ? "client" : (portal === "hub" ? "hub" : "admin");
    const session = await issueSessionToken(email, env, scope);
    const role = portal === "client" ? "client" : (portal === "hub" ? "trainee" : (email.includes("viewer") ? "report_viewer" : "admin"));
    await appendAppLog(env, { event: eventType, scope: "auth", email, success: true, detail: `PIN verified (mock). Role: ${role}`, request: context.request });
    return jsonResponse({
      success: true,
      source: "mock",
      data: {
        ok: true,
        email,
        scope,
        role,
        roles: [role],
        token: session.token,
        expiresAt: session.expiresAt,
        expiresInSeconds: session.expiresInSeconds
      }
    }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
  }

  try {
    const isEnvAdmin = isAdminEmail(email, env);
    const roles = await getUserRoles(env, email);

    if (!isValidPortalId(portal)) {
      return jsonResponse({ success: false, error: "Invalid portal parameter." }, 400);
    }

    const canonicalPortal = resolvePortalId(portal);
    const authorized = canRoleAccessPortal(portal, { roles, isEnvAdmin });
    let resolvedRole = roles[0] || "trainee";
    let scope = "client";
    const eventType = canonicalPortal === "client" ? "client_login" : (canonicalPortal === "home" ? "hub_login" : "admin_login");

    if (canonicalPortal === "home") {
      scope = "hub";
      resolvedRole = roles[0] || "trainee";
    } else if (canonicalPortal === "client") {
      scope = "client";
      resolvedRole = roles.includes("client") ? "client" : roles[0];
    } else if (canonicalPortal === "admin") {
      scope = "admin";
      resolvedRole = roles.includes("super_user") ? "super_user" : "admin";
    } else if (canonicalPortal === "report") {
      scope = (isEnvAdmin || roles.includes("super_user") || roles.includes("admin")) ? "admin" : (roles.includes("pdadmin") ? "pdadmin" : "report_viewer");
      resolvedRole = roles.includes("super_user") ? "super_user" : (roles.includes("admin") ? "admin" : (roles.includes("pdadmin") ? "pdadmin" : "report_viewer"));
    } else {
      scope = canonicalPortal;
      resolvedRole = roles[0] || "trainee";
    }

    if (!authorized) {
      recordAuthAttempt(context.request, { bucket: "portal_pin", email, windowMinutes: 15 });
      await appendAppLog(env, { event: eventType, scope: "auth", email, success: false, detail: `This email is not authorized for ${portal} access.`, request: context.request });
      return jsonResponse({ success: false, error: `This email is not authorized for ${portal} access.` }, 403);
    }

    const verifyRes = await verifyUserPinUnified(env, email, pin);
    if (!verifyRes.ok) {
      recordAuthAttempt(context.request, { bucket: "portal_pin", email, windowMinutes: 15 });
      await appendAppLog(env, { event: eventType, scope: "auth", email, success: false, detail: "Invalid PIN", request: context.request });
      return jsonResponse({ success: true, source: "gsheet", dbMode, data: { ok: false } });
    }

    const session = await issueSessionToken(email, env, scope, roles);
    await appendAppLog(env, { event: eventType, scope: "auth", email, success: true, detail: `PIN verified. Role: ${resolvedRole}`, request: context.request });

    return jsonResponse({
      success: true,
      source: "gsheet",
      dbMode,
      data: {
        ok: true,
        email,
        scope,
        role: resolvedRole,
        roles,
        token: session.token,
        expiresAt: session.expiresAt,
        expiresInSeconds: session.expiresInSeconds
      }
    }, 200, { "set-cookie": buildSessionCookieHeader(session.token, context.request, session.expiresInSeconds) });
  } catch (err) {
    const eventType = portal === "client" ? "client_login" : "admin_login";
    await appendAppLog(env, { event: eventType, scope: "auth", email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, source: "gsheet", error: err?.message || String(err) }, 500);
  }
}
