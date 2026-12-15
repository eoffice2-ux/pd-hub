import { jsonResponse, isAdminEmail, verifySessionToken } from "../../_lib/security.js";
import { getUserRoles } from "../../_lib/user-roles.js";
import { getRbacPolicy, resolveUserPermissions } from "../../_lib/auth/rbac-service.js";
import { resolveClientAccessContextPsql } from "../../_lib/repos/client-repo.js";

function extractSessionToken(request) {
  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)pd_session=([^;]+)/);
  if (match) {
    try {
      return decodeURIComponent(match[1].trim());
    } catch (_) {
      return match[1].trim();
    }
  }
  return "";
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const token = extractSessionToken(context.request);

  if (!token) {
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

  const verified = await verifySessionToken(token, env);
  if (!verified.ok || !verified.session?.email) {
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
