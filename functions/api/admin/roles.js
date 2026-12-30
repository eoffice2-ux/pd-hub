/**
 * /api/admin/roles
 * GET    — list all role assignments
 * POST   — assign/update role { email, role }
 * DELETE — remove role { email }
 *
 * Caller must be: in ADMIN_EMAILS env OR have role="admin" in pdc_user_roles sheet.
 */

import { jsonResponse, normalizeEmail, readJson, requireAdminSession, isAdminEmail } from "../../_lib/security.js";
import { isSuperUser, listUserRoles } from "../../_lib/user-roles.js";
import { assignUserRolesShared, revokeUserRolesShared } from "../../_lib/auth/role-assignment-service.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import { resolveOrganizationNamesMapPsql } from "../../_lib/repos/organization-repo.js";
import { queryPostgres } from "../../_lib/postgres.js";

async function isAuthorizedRoleManager(request, env) {
  // Must have a valid admin session first
  const adminAuth = await requireAdminSession(request, env);
  if (!adminAuth.ok) return { ok: false, response: adminAuth.response };

  const email = adminAuth.session.email;

  // Allow: in ADMIN_EMAILS env or has super_user role
  if (isAdminEmail(email, env) || await isSuperUser(env, email)) {
    return { ok: true, email };
  }

  return {
    ok: false,
    response: jsonResponse({ success: false, error: "Forbidden. You need Super User role to manage roles." }, 403)
  };
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await isAuthorizedRoleManager(context.request, env);
  if (!auth.ok) return auth.response;

  try {
    const roles = await listUserRoles(env);
    const missingIds = roles
      .filter((u) => u.companyId && (!u.companyName || u.companyName === u.companyId || /^pd_/i.test(u.companyName)))
      .map((u) => u.companyId);
    if (missingIds.length > 0) {
      const nameMap = await resolveOrganizationNamesMapPsql(env, missingIds).catch(() => new Map());
      for (const u of roles) {
        const hit = nameMap.get(String(u.companyId || "").trim().toLowerCase());
        if (hit?.nameVn) u.companyName = hit.nameVn;
      }
    }
    let departments = [];
    try {
      const deptRes = await queryPostgres(env, `
        SELECT id, name, school_office_type
        FROM public.setting_school_office
        ORDER BY school_office_type ASC, name ASC
      `);
      departments = deptRes.rows || [];
    } catch (_) {}
    return jsonResponse({ success: true, data: roles, departments });
  } catch (err) {
    return jsonResponse({ success: false, error: err.message || String(err) }, 500);
  }
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await isAuthorizedRoleManager(context.request, env);
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const callerAuth = { email: auth.email, isEnvAdmin: true, roles: ["super_user"] };
  try {
    const result = await assignUserRolesShared(env, callerAuth, parsed.data);
    if (!result.ok) {
      return jsonResponse({ success: false, error: result.error }, result.status || 400);
    }
    await appendAppLog(env, {
      event: "admin_role_assign",
      scope: "admin",
      email: auth.email,
      success: true,
      detail: JSON.stringify({
        targetEmail: normalizeEmail(parsed.data.email),
        roles: result.requestedRoles || result.result?.roles || [],
        companyId: parsed.data.companyId || parsed.data.company_id || "",
        companyName: parsed.data.companyName || parsed.data.company_name || "",
        clientScope: parsed.data.clientScope || parsed.data.client_scope || null
      }),
      request: context.request
    });
    const { ok: _ok, ...rest } = result;
    return jsonResponse({ success: true, ...rest });
  } catch (err) {
    await appendAppLog(env, { event: "admin_role_assign", scope: "admin", email: auth.email, success: false, detail: err.message || String(err), request: context.request });
    return jsonResponse({ success: false, error: err.message || String(err) }, 500);
  }
}

export async function onRequestDelete(context) {
  const env = context.env || {};
  const auth = await isAuthorizedRoleManager(context.request, env);
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const targetEmail = normalizeEmail(parsed.data.email);
  if (!targetEmail) return jsonResponse({ success: false, error: "Missing 'email' field." }, 400);

  const callerAuth = { email: auth.email, isEnvAdmin: true, roles: ["super_user"] };
  try {
    const result = await revokeUserRolesShared(env, callerAuth, targetEmail);
    if (!result.ok) {
      return jsonResponse({ success: false, error: result.error }, result.status || 400);
    }
    await appendAppLog(env, { event: "admin_role_delete", scope: "admin", email: auth.email, success: true, detail: JSON.stringify({ targetEmail }), request: context.request });
    const { ok: _ok, ...rest } = result;
    return jsonResponse({ success: true, ...rest });
  } catch (err) {
    await appendAppLog(env, { event: "admin_role_delete", scope: "admin", email: auth.email, success: false, detail: err.message || String(err), request: context.request });
    return jsonResponse({ success: false, error: err.message || String(err) }, 500);
  }
}
