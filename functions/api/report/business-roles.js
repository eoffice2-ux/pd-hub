import { isAdminEmail, jsonResponse, readJson, requirePermission } from "../../_lib/security.js";
import { listUserRoles } from "../../_lib/user-roles.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import {
  ALLOWED_BUSINESS_ROLES,
  PRIVILEGED_ROLES,
  assignUserRolesShared,
  isPrivilegedCaller,
  revokeUserRolesShared
} from "../../_lib/auth/role-assignment-service.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const users = await listUserRoles(env);
  const callerIsAdmin = isPrivilegedCaller(auth);

  const safeUsers = users.map((u) => {
    const roles = Array.isArray(u.roles) ? u.roles : [];
    const hasPrivileged = roles.some((r) => PRIVILEGED_ROLES.includes(r)) || isAdminEmail(u.email, env);
    return {
      email: u.email,
      roles,
      companyId: u.companyId || "",
      companyName: u.companyName || "",
      clientScope: u.clientScope || null,
      assignedBy: u.assignedBy || "",
      assignedAt: u.assignedAt || "",
      editable: callerIsAdmin || !hasPrivileged
    };
  });

  return jsonResponse({
    success: true,
    data: {
      users: safeUsers,
      allowedRoles: callerIsAdmin
        ? [...ALLOWED_BUSINESS_ROLES, "trainee", "pdadmin", "admin", "super_user"]
        : ALLOWED_BUSINESS_ROLES
    }
  });
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const out = await assignUserRolesShared(env, auth, parsed.data || {});
  if (!out.ok) {
    return jsonResponse({ success: false, error: out.error }, out.status);
  }

  await appendAppLog(env, {
    event: "business_role_assign",
    scope: "pdadmin",
    email: auth.email,
    success: true,
    detail: JSON.stringify({ targetEmail: out.targetEmail, roles: out.requestedRoles }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: out.result
  });
}

export async function onRequestDelete(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const out = await revokeUserRolesShared(env, auth, url.searchParams.get("email") || "");
  if (!out.ok) {
    return jsonResponse({ success: false, error: out.error }, out.status);
  }

  await appendAppLog(env, {
    event: "business_role_revoke",
    scope: "pdadmin",
    email: auth.email,
    success: true,
    detail: JSON.stringify({ targetEmail: out.targetEmail }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: out.result
  });
}
