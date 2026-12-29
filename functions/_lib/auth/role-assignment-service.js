import { isAdminEmail, normalizeEmail } from "../security.js";
import { deleteUserRole, getUserRoles, setUserRoles } from "../user-roles.js";

export const ALLOWED_BUSINESS_ROLES = ["client", "report_viewer"];
export const PRIVILEGED_ROLES = ["pdadmin", "admin", "super_user"];

export function isEiuOrganization(companyId, companyName) {
  const cid = String(companyId || "").trim().toUpperCase();
  const cname = String(companyName || "").trim().toUpperCase();
  return (
    cid === "EIU" ||
    cid.includes("EASTERN") ||
    cid.includes("MIỀN ĐÔNG") ||
    cname === "EIU" ||
    cname.includes("EASTERN INTERNATIONAL") ||
    cname.includes("MIỀN ĐÔNG")
  );
}

export function isSuperUserCaller(auth) {
  return Boolean(
    auth?.isEnvAdmin ||
    (Array.isArray(auth?.roles) && auth.roles.includes("super_user"))
  );
}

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
  const callerIsSuperUser = isSuperUserCaller(auth);

  if (callerEmail && targetEmail === callerEmail && callerIsSuperUser) {
    if (!requestedRoles.includes("super_user")) {
      return { ok: false, status: 400, error: "Cannot remove or downgrade your own super_user role." };
    }
  }

  if (!callerIsSuperUser) {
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

  let companyId = String(body.companyId || "").trim();
  let companyName = String(body.companyName || "").trim();
  let clientScope = body.clientScope || null;

  if (requestedRoles.includes("client")) {
    if (!companyId && !companyName && targetEmail.endsWith("@eiu.edu.vn")) {
      companyId = "EIU";
      companyName = "Eastern International University";
    }
    if (isEiuOrganization(companyId, companyName)) {
      companyId = "EIU";
      companyName = "Eastern International University";
      const rawTypes = Array.isArray(clientScope?.traineeTypes)
        ? clientScope.traineeTypes
        : (clientScope?.traineeType ? [clientScope.traineeType] : []);
      const filteredTypes = Array.from(new Set(
        rawTypes
          .map((t) => String(t || "").trim())
          .filter((t) => t === "Staff" || t === "Student")
      ));
      const eiuTypes = filteredTypes.length > 0 ? filteredTypes : ["Staff", "Student"];
      const depts = Array.isArray(clientScope?.departments)
        ? clientScope.departments.map((d) => String(d || "").trim()).filter(Boolean)
        : [];
      clientScope = {
        traineeTypes: eiuTypes,
        traineeType: eiuTypes.length === 1 ? eiuTypes[0] : "all",
        departments: depts
      };
    } else {
      clientScope = {
        traineeTypes: ["Industry"],
        traineeType: "Industry",
        departments: []
      };
    }
  } else {
    companyId = "";
    companyName = "";
    clientScope = null;
  }

  const result = await setUserRoles(env, targetEmail, requestedRoles, callerEmail, {
    companyId,
    companyName,
    clientScope
  });

  return { ok: true, status: 200, targetEmail, requestedRoles, result };
}

export async function revokeUserRolesShared(env, auth, rawTargetEmail) {
  const targetEmail = normalizeEmail(rawTargetEmail || "");
  if (!targetEmail || !targetEmail.includes("@")) {
    return { ok: false, status: 400, error: "Missing or invalid target email." };
  }

  const callerEmail = normalizeEmail(auth?.email || auth?.session?.email || "");
  const callerIsSuperUser = isSuperUserCaller(auth);

  if (callerEmail && targetEmail === callerEmail && callerIsSuperUser) {
    return { ok: false, status: 400, error: "Cannot delete your own super_user role." };
  }

  if (!callerIsSuperUser) {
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
