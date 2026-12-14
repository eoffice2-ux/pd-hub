import { isAdminEmail, jsonResponse, requireAdminSession, requireDebugToken } from "../../_lib/security.js";

/**
 * Production safety middleware for all /api/debug/* routes.
 * Disabled by default (returns HTTP 404) unless ENABLE_DEBUG_ENDPOINTS="true".
 * Even when enabled, requires BOTH a valid DEBUG_TOKEN header and a super_user admin session.
 */
export async function onRequest(context) {
  const env = context.env || {};
  const enabled = String(env.ENABLE_DEBUG_ENDPOINTS || "").trim().toLowerCase() === "true";
  if (!enabled) {
    return jsonResponse({ success: false, error: "Not found." }, 404);
  }

  const debugAuth = requireDebugToken(context.request, env);
  if (!debugAuth.ok) {
    return debugAuth.response;
  }

  const adminAuth = await requireAdminSession(context.request, env);
  if (!adminAuth.ok) {
    return adminAuth.response;
  }

  const roles = Array.isArray(adminAuth.session?.roles) ? adminAuth.session.roles : [];
  if (!roles.includes("super_user") && !isAdminEmail(adminAuth.session?.email, env)) {
    return jsonResponse({ success: false, error: "Forbidden. Super User role required." }, 403);
  }

  return context.next();
}
