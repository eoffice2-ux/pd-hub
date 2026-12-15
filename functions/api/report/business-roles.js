import { isAdminEmail, jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { deleteUserRole, getUserRoles, listUserRoles, setUserRoles } from "../../_lib/user-roles.js";
import { appendAppLog } from "../../_lib/app-logs.js";

const ALLOWED_BUSINESS_ROLES = ["client", "report_viewer"];
const PRIVILEGED_ROLES = ["pdadmin", "admin", "super_user"];

function isPrivilegedCaller(auth) {
  return Boolean(
    auth.isEnvAdmin ||
    auth.roles?.includes("super_user") ||
    auth.roles?.includes("admin")
  );
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const users = await listUserRoles(env);
  const callerIsAdmin = isPrivilegedCaller(auth);

  const safeUsers = users
    .map((u) => {
      const roles = Array.isArray(u.roles) ? u.roles : [];
      const hasPrivileged = roles.some((r) => PRIVILEGED_ROLES.includes(r)) || isAdminEmail(u.email, env);
      return {
        email: u.email,
        roles,
        companyId: u.companyId || "",
        companyName: u.companyName || "",
        assignedBy: u.assignedBy || "",
        assignedAt: u.assignedAt || "",
        editable: callerIsAdmin || !hasPrivileged
      };
    });

  return jsonResponse({
    success: true,
    data: {
      users: safeUsers,
      allowedRoles: callerIsAdmin ? [...ALLOWED_BUSINESS_ROLES, "trainee", "pdadmin", "admin", "super_user"] : ALLOWED_BUSINESS_ROLES
    }
  });
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const targetEmail = normalizeEmail(body.email || "");
  const rawRoles = Array.isArray(body.roles) ? body.roles : (body.role ? [body.role] : []);
  const requestedRoles = Array.from(new Set(rawRoles.map((r) => String(r || "").toLowerCase().trim()).filter(Boolean)));

  if (!targetEmail || !targetEmail.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid target email." }, 400);
  }
  if (requestedRoles.length === 0) {
    return jsonResponse({ success: false, error: "At least one role is required." }, 400);
  }

  const callerIsAdmin = isPrivilegedCaller(auth);
  if (!callerIsAdmin) {
    const forbiddenRole = requestedRoles.find((r) => !ALLOWED_BUSINESS_ROLES.includes(r));
    if (forbiddenRole) {
      return jsonResponse({
        success: false,
        error: `Forbidden. You are only allowed to assign business roles (${ALLOWED_BUSINESS_ROLES.join(", ")}). Cannot assign '${forbiddenRole}'.`
      }, 403);
    }

    const existingRoles = await getUserRoles(env, targetEmail);
    const targetIsPrivileged = isAdminEmail(targetEmail, env) || existingRoles.some((r) => PRIVILEGED_ROLES.includes(r));
    if (targetIsPrivileged) {
      return jsonResponse({
        success: false,
        error: "Forbidden. Cannot modify roles of an existing privileged account."
      }, 403);
    }
  }

  const result = await setUserRoles(env, targetEmail, requestedRoles, auth.email, {
    companyId: body.companyId || "",
    companyName: body.companyName || "",
    clientScope: body.clientScope || null
  });

  await appendAppLog(env, {
    event: "business_role_assign",
    scope: "pdadmin",
    email: auth.email,
    success: true,
    detail: JSON.stringify({ targetEmail, roles: requestedRoles }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: result
  });
}

export async function onRequestDelete(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "assign_business_roles");
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const targetEmail = normalizeEmail(url.searchParams.get("email") || "");
  if (!targetEmail || !targetEmail.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }

  const callerIsAdmin = isPrivilegedCaller(auth);
  if (!callerIsAdmin) {
    const existingRoles = await getUserRoles(env, targetEmail);
    const targetIsPrivileged = isAdminEmail(targetEmail, env) || existingRoles.some((r) => PRIVILEGED_ROLES.includes(r));
    if (targetIsPrivileged) {
      return jsonResponse({
        success: false,
        error: "Forbidden. Cannot revoke roles of a privileged account."
      }, 403);
    }
  }

  const result = await deleteUserRole(env, targetEmail);
  await appendAppLog(env, {
    event: "business_role_revoke",
    scope: "pdadmin",
    email: auth.email,
    success: true,
    detail: JSON.stringify({ targetEmail }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: result
  });
}
