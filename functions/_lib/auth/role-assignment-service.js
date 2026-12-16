import { isAdminEmail, normalizeEmail } from "../security.js";
import { deleteUserRole, getUserRoles, setUserRoles } from "../user-roles.js";

export const ALLOWED_BUSINESS_ROLES = ["client", "report_viewer"];
export const PRIVILEGED_ROLES = ["pdadmin", "admin", "super_user"];

export function isPrivilegedCaller(auth) {
  return Boolean(
    auth?.isEnvAdmin ||
    auth?.roles?.includes("super_user") ||
    auth?.roles?.includes("admin")
  );
}

export async function assignUserRolesShared(env, auth, body = {}) {
  const targetEmail = normalizeEmail(body.email || "");
  const rawRoles = Array.isArray(body.roles) ? body.roles : (body.role ? [body.role] : []);
  const requestedRoles = Array.from(
    new Set(rawRoles.map((r) => String(r || "").toLowerCase().trim()).filter(Boolean))
  );

  if (!targetEmail || !targetEmail.includes("@")) {
    return { ok: false, status: 400, error: "Missing or invalid target email." };
  }
  if (requestedRoles.length === 0) {
    return { ok: false, status: 400, error: "At least one role is required." };
  }

  const callerEmail = normalizeEmail(auth?.email || auth?.session?.email || "");
  const callerIsAdmin = isPrivilegedCaller(auth);

  if (callerEmail && targetEmail === callerEmail && callerIsAdmin) {
    if (!requestedRoles.includes("admin") && !requestedRoles.includes("super_user")) {
      return { ok: false, status: 400, error: "Cannot remove or downgrade your own admin/super_user role." };
    }
  }

  if (!callerIsAdmin) {
    const forbiddenRole = requestedRoles.find((r) => !ALLOWED_BUSINESS_ROLES.includes(r));
    if (forbiddenRole) {
      return {
        ok: false,
        status: 403,
        error: `Forbidden. You are only allowed to assign business roles (${ALLOWED_BUSINESS_ROLES.join(", ")}). Cannot assign '${forbiddenRole}'.`
      };
    }

    const existingRoles = await getUserRoles(env, targetEmail);
    const targetIsPrivileged =
      isAdminEmail(targetEmail, env) || existingRoles.some((r) => PRIVILEGED_ROLES.includes(r));
    if (targetIsPrivileged) {
      return {
        ok: false,
        status: 403,
        error: "Forbidden. Cannot modify roles of an existing privileged account."
      };
    }
  }

  const result = await setUserRoles(env, targetEmail, requestedRoles, callerEmail, {
    companyId: String(body.companyId || "").trim(),
    companyName: String(body.companyName || "").trim(),
    clientScope: body.clientScope || null
  });

  return { ok: true, status: 200, targetEmail, requestedRoles, result };
}

export async function revokeUserRolesShared(env, auth, rawTargetEmail) {
  const targetEmail = normalizeEmail(rawTargetEmail || "");
  if (!targetEmail || !targetEmail.includes("@")) {
    return { ok: false, status: 400, error: "Missing or invalid target email." };
  }

  const callerEmail = normalizeEmail(auth?.email || auth?.session?.email || "");
  const callerIsAdmin = isPrivilegedCaller(auth);

  if (callerEmail && targetEmail === callerEmail && callerIsAdmin) {
    return { ok: false, status: 400, error: "Cannot delete your own admin role." };
  }

  if (!callerIsAdmin) {
    const existingRoles = await getUserRoles(env, targetEmail);
    const targetIsPrivileged =
      isAdminEmail(targetEmail, env) || existingRoles.some((r) => PRIVILEGED_ROLES.includes(r));
    if (targetIsPrivileged) {
      return {
        ok: false,
        status: 403,
        error: "Forbidden. Cannot revoke roles of an existing privileged account."
      };
    }
  }

  const result = await deleteUserRole(env, targetEmail);
  return { ok: true, status: 200, targetEmail, result };
}
