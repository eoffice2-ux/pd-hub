import { jsonResponse, isAdminEmail, verifySessionToken } from "../../_lib/security.js";
import { getUserRoles } from "../../_lib/user-roles.js";
import { getRbacPolicy, resolveUserPermissions } from "../../_lib/auth/rbac-service.js";
import { resolveClientAccessContextPsql } from "../../_lib/repos/client-repo.js";

function extractAuthTokens(request) {
  const authHeader = request.headers.get("authorization") || "";
  let bearerToken = "";
  if (authHeader.startsWith("Bearer ")) {
    bearerToken = authHeader.slice(7).trim();
  }
  let cookieToken = "";
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)pd_session=([^;]+)/);
  if (match) {
    try {
      cookieToken = decodeURIComponent(match[1].trim());
    } catch (_) {
      cookieToken = match[1].trim();
    }
  }
  return { bearerToken, cookieToken };
}

function unauthenticatedMeResponse() {
  return jsonResponse({
    success: true,
    authenticated: false,
    email: "",
    roles: [],
    permissions: resolveUserPermissions([], null, false),
    canAccessAdmin: false,
    expiresAt: null
  });
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const { bearerToken, cookieToken } = extractAuthTokens(context.request);

  if (!bearerToken && !cookieToken) {
    return unauthenticatedMeResponse();
  }

  let verified = null;
  if (bearerToken) {
    const res = await verifySessionToken(bearerToken, env);
    if (res.ok && res.session?.email) verified = res;
  }
  if (!verified && cookieToken && cookieToken !== bearerToken) {
    const res = await verifySessionToken(cookieToken, env);
    if (res.ok && res.session?.email) verified = res;
  }

  if (!verified || !verified.ok || !verified.session?.email) {
    return unauthenticatedMeResponse();
  }

  const email = verified.session.email;
  const isEnvAdmin = isAdminEmail(email, env);
  let roles = [];
  try {
    roles = await getUserRoles(env, email);
  } catch (_) {
    roles = Array.isArray(verified.session.roles) && verified.session.roles.length
      ? verified.session.roles
      : ["trainee"];
  }
  if (!Array.isArray(roles)) {
    roles = [];
  }
  if (!roles.includes("trainee")) {
    roles = [...roles, "trainee"];
  }

  const policy = await getRbacPolicy(env);
  const permissions = resolveUserPermissions(roles, policy, isEnvAdmin);
  const canAccessAdmin = isEnvAdmin || roles.includes("admin") || roles.includes("super_user");

  let clientContext = null;
  if (roles.includes("client") || canAccessAdmin) {
    try {
      const ctx = await resolveClientAccessContextPsql(env, email);
      if (ctx) {
        clientContext = {
          isEiu: Boolean(ctx.isEiu),
          userType: ctx.isEiu ? "staff" : "industry"
        };
      }
    } catch (_) {
      clientContext = null;
    }
  }

  return jsonResponse({
    success: true,
    authenticated: true,
    email,
    roles,
    permissions,
    canAccessAdmin,
    clientContext,
    expiresAt: new Date(verified.session.exp * 1000).toISOString()
  });
}
