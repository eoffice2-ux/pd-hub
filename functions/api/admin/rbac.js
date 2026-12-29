import { isAdminEmail, jsonResponse, readJson, requireAdminOrDebug, requireAdminSession } from "../../_lib/security.js";
import { isSuperUser } from "../../_lib/user-roles.js";
import {
  DEFAULT_RBAC_POLICY,
  EDITABLE_RBAC_ROLES,
  LOCKED_RBAC_ROLES,
  RBAC_PERMISSION_KEYS,
  getRbacPolicy,
  saveRbacPolicy
} from "../../_lib/auth/rbac-service.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requireAdminOrDebug(context.request, env);
  if (!auth.ok) return auth.response;

  const policy = await getRbacPolicy(env);
  return jsonResponse({
    success: true,
    data: {
      policy,
      defaults: DEFAULT_RBAC_POLICY,
      lockedRoles: LOCKED_RBAC_ROLES,
      editableRoles: EDITABLE_RBAC_ROLES,
      permissionKeys: RBAC_PERMISSION_KEYS
    }
  });
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const adminAuth = await requireAdminSession(context.request, env);
  if (!adminAuth.ok) return adminAuth.response;

  const email = adminAuth.session.email;
  const sessionRoles = Array.isArray(adminAuth.session.roles) ? adminAuth.session.roles : [];
  const allowed = isAdminEmail(email, env) || sessionRoles.includes("super_user") || await isSuperUser(env, email);
  if (!allowed) {
    return jsonResponse({ success: false, error: "Forbidden. You need Super User role to update RBAC policy." }, 403);
  }

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const policyInput = parsed.data?.policy || parsed.data || {};
  const updatedBy = email;

  try {
    const saved = await saveRbacPolicy(env, policyInput, updatedBy);

    await appendAppLog(env, {
      event: "admin_rbac_update",
      scope: "admin",
      email: updatedBy,
      success: true,
      detail: JSON.stringify(saved),
      request: context.request
    });

    return jsonResponse({
      success: true,
      data: { policy: saved }
    });
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
  }
}
