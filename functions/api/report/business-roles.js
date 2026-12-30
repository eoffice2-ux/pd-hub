import { isAdminEmail, jsonResponse, readJson, requirePermission } from "../../_lib/security.js";
import { listUserRoles } from "../../_lib/user-roles.js";
import { resolveOrganizationNamesMapPsql } from "../../_lib/repos/organization-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import {
  ALLOWED_BUSINESS_ROLES,
  PRIVILEGED_ROLES,
  assignUserRolesShared,
  isSuperUserCaller,
  revokeUserRolesShared
} from "../../_lib/auth/role-assignment-service.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const users = await listUserRoles(env);
  const missingIds = users
    .filter((u) => u.companyId && (!u.companyName || u.companyName === u.companyId || /^pd_/i.test(u.companyName)))
    .map((u) => u.companyId);
  if (missingIds.length > 0) {
    const nameMap = await resolveOrganizationNamesMapPsql(env, missingIds).catch(() => new Map());
    for (const u of users) {
      const hit = nameMap.get(String(u.companyId || "").trim().toLowerCase());
      if (hit?.nameVn) u.companyName = hit.nameVn;
    }
  }
  const callerIsSuperUser = isSuperUserCaller(auth);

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
      editable: callerIsSuperUser || !hasPrivileged
    };
  });

  return jsonResponse({
    success: true,
    data: {
      users: safeUsers,
      allowedRoles: callerIsSuperUser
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

  try {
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
  } catch (err) {
    return jsonResponse({ success: false, error: "Failed to assign business roles." }, 500);
  }
}

export async function onRequestDelete(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  try {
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
  } catch (err) {
    return jsonResponse({ success: false, error: "Failed to revoke business roles." }, 500);
  }
}
