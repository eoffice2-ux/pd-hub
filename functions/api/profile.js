/**
 * functions/api/profile.js
 * Unified Personal Profile endpoint (GET / POST) for ALL authenticated roles
 * (trainee, client, report_viewer, pdadmin, admin, super_user).
 *
 * Security invariants:
 * - Bypasses trainee preview-readonly guard so pdadmin can edit their own personal profile.
 * - NEVER modifies pdc_user_roles (roles, company_id, company_name, client_scope).
 * - Blocks PIN changes for shared service_account rows (403 SERVICE_ACCOUNT_PIN_DISABLED).
 * - Safely upserts "trainee id" = existing || email when a user has no row yet in
 *   public."pdc_trainee general profile" (e.g., haw.chiang@eiu.edu.vn).
 */

import { jsonResponse, normalizeEmail, readJson, requireSessionScope } from "../_lib/security.js";
import { getUserInfo, getUserRoles } from "../_lib/user-roles.js";
import { getUserType } from "../_lib/domain/trainee-classification.js";
import { isPsql } from "../_lib/repos/repo-utils.js";
import { getTraineeProfilePsql, updateTraineeProfileFromUiPsql } from "../_lib/repos/trainee-profile-repo.js";
import { isServiceAccount, normalizePin4, setUserPinUnified } from "../_lib/auth/pin-service.js";
import { resolveOrganizationNameByIdPsql } from "../_lib/repos/organization-repo.js";
import { validateProfilePayload } from "../_lib/domain/profile-validation.js";
import { getUserPolicyStatusPsql, recordPolicyConsentPsql } from "../_lib/repos/policy-repo.js";
import { appendAppLog } from "../_lib/app-logs.js";

const ALL_SCOPES = ["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user", "all"];
const EDITABLE_FIELDS = ["fullName", "phone", "gender", "organization", "organizationId", "position", "school", "department"];

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALL_SCOPES);
  if (!auth.ok) return auth.response;

  const email = normalizeEmail(auth.session.email || "");
  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();

  if (dbMode === "mock") {
    const svc = isServiceAccount(email, null, env);
    return jsonResponse({
      success: true,
      source: "mock",
      data: {
        email,
        fullName: svc ? "EIU Central Hub" : "Mock User",
        phone: "",
        gender: "",
        organization: email.endsWith("@eiu.edu.vn") ? "Eastern International University" : "Mock Org",
        organizationId: email.endsWith("@eiu.edu.vn") ? "EIU" : "MOCK",
        position: svc ? "Service Account" : "Staff",
        school: "",
        department: "",
        traineeType: svc ? "" : getUserType(email),
        accountType: svc ? "service_account" : "person",
        isServiceAccount: svc,
        canChangePin: !svc,
        hasPin: !svc,
        isNew: false,
        roles: Array.isArray(auth.session.roles) ? auth.session.roles : [],
        rbacScope: { companyId: "", companyName: "", clientScope: null }
      }
    });
  }

  try {
    // Strictly sequential on shared request-scoped pg.Client
    const profileRow = isPsql(env, "TRAINEE_PROFILE")
      ? await getTraineeProfilePsql(env, email)
      : null;
    const roleInfo = await getUserInfo(env, email).catch(() => null);
    const roles = await getUserRoles(env, email).catch(() => (Array.isArray(auth.session.roles) ? auth.session.roles : []));

    const svc = isServiceAccount(email, profileRow, env);
    const accountType = svc ? "service_account" : "person";
    const profilePin = normalizePin4(profileRow?.["trainee pin"]);
    const rolePin = normalizePin4(roleInfo?.pin);
    const fullName = String(profileRow?.["trainee full name"] || "").trim();
    const orgId = String(profileRow?.["trainee organization id"] || "").trim();
    let orgName = String(profileRow?.["trainee organization new"] || "").trim();
    if (orgId && (!orgName || orgName === orgId || /^pd_/i.test(orgName))) {
      const resolved = await resolveOrganizationNameByIdPsql(env, orgId).catch(() => null);
      if (resolved?.nameVn) orgName = resolved.nameVn;
    }
    const policyConsent = await getUserPolicyStatusPsql(env, email).catch(() => null);

    return jsonResponse({
      success: true,
      source: isPsql(env, "TRAINEE_PROFILE") ? "psql" : "gsheet",
      data: {
        email,
        fullName,
        phone: (() => {
          const ph = String(profileRow?.["trainee phone"] || "").trim();
          return ph.toUpperCase() === "N/A" ? "" : ph;
        })(),
        gender: String(profileRow?.["trainee gender"] || "").trim(),
        organization: orgName,
        organizationName: orgName,
        organizationId: orgId,
        position: String(profileRow?.["trainee position"] || "").trim(),
        school: String(profileRow?.["school"] || "").trim(),
        department: String(profileRow?.["department"] || "").trim(),
        traineeType: String(profileRow?.["trainee type"] || "").trim() || (svc ? "" : getUserType(email)),
        accountType,
        isServiceAccount: svc,
        canChangePin: !svc,
        hasPin: Boolean(profilePin || rolePin),
        isNew: !profileRow || fullName === "",
        isStaffPreRegistered: Boolean(profileRow && profileRow["user updated datetime"] == null),
        policyConsent: svc
          ? { currentVersion: policyConsent?.currentVersion || "v1.0", acceptedVersion: policyConsent?.acceptedVersion || "", acceptedAt: policyConsent?.acceptedAt || null, required: false }
          : (policyConsent || null),
        roles,
        rbacScope: {
          companyId: roleInfo?.companyId || "",
          companyName: roleInfo?.companyName || "",
          clientScope: roleInfo?.clientScope || null
        }
      }
    });
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
  }
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALL_SCOPES);
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const email = normalizeEmail(auth.session.email || "");
  const body = parsed.data || {};

  // Reject any attempt to spoof another user's email
  if (body.email && normalizeEmail(body.email) !== email) {
    return jsonResponse({ success: false, error: "Forbidden. Cannot modify another user's profile." }, 403);
  }

  // PIN change branch — delegates to shared dual-write PIN service
  if (body.pin !== undefined) {
    try {
      const pinOut = await setUserPinUnified(env, email, body.pin);
      if (!pinOut.ok) {
        return jsonResponse(
          { success: false, code: pinOut.code, error: pinOut.error },
          pinOut.status || 400
        );
      }
      await appendAppLog(env, {
        event: "pin_changed",
        scope: "profile",
        email,
        success: true,
        detail: `Unified PIN updated (syncedRoles=${Boolean(pinOut.syncedRoles)})`,
        request: context.request
      });
      return jsonResponse({
        success: true,
        source: pinOut.source,
        message: "PIN updated successfully.",
        data: { syncedRoles: Boolean(pinOut.syncedRoles) }
      });
    } catch (err) {
      await appendAppLog(env, {
        event: "pin_changed",
        scope: "profile",
        email,
        success: false,
        detail: err?.message || String(err),
        request: context.request
      });
      return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
    }
  }

  // Personal profile update branch — never touches pdc_user_roles or account_type
  const sanitized = {};
  for (const key of EDITABLE_FIELDS) {
    if (body[key] !== undefined) sanitized[key] = String(body[key] ?? "").trim();
  }
  if (sanitized.organization === undefined && body.organizationName !== undefined) {
    sanitized.organization = String(body.organizationName ?? "").trim();
  }
  if (Object.keys(sanitized).length === 0) {
    return jsonResponse({ success: false, error: "No editable profile fields provided." }, 400);
  }

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock") {
    return jsonResponse({
      success: true,
      source: "mock",
      message: "Mock unified profile update OK.",
      data: { email, ...sanitized }
    });
  }

  try {
    const existing = isPsql(env, "TRAINEE_PROFILE")
      ? await getTraineeProfilePsql(env, email, { bypassCache: true })
      : null;
    const svc = isServiceAccount(email, existing, env);
    if (svc) {
      const existingType = String(existing?.["trainee type"] || "").trim();
      if (existingType) sanitized.traineeType = existingType;
    } else {
      sanitized.traineeType = getUserType(email);
    }
    // Server-side EIU organization lock (parity with /api/trainee/profile/update)
    if (email.endsWith("@eiu.edu.vn")) {
      sanitized.organizationId = "EIU";
      sanitized.organization = "Eastern International University";
    }

    const effective = {
      fullName: sanitized.fullName !== undefined ? sanitized.fullName : (existing?.["trainee full name"] || ""),
      gender: sanitized.gender !== undefined ? sanitized.gender : (existing?.["trainee gender"] || ""),
      phone: sanitized.phone !== undefined ? sanitized.phone : (existing?.["trainee phone"] || ""),
      position: sanitized.position !== undefined ? sanitized.position : (existing?.["trainee position"] || ""),
      organizationId: sanitized.organizationId !== undefined ? sanitized.organizationId : (existing?.["trainee organization id"] || ""),
      organization: sanitized.organization !== undefined ? sanitized.organization : (existing?.["trainee organization new"] || ""),
      school: sanitized.school !== undefined ? sanitized.school : (existing?.["school"] || ""),
      department: sanitized.department !== undefined ? sanitized.department : (existing?.["department"] || "")
    };
    const validation = validateProfilePayload(effective, {
      email,
      traineeType: sanitized.traineeType,
      isServiceAccount: svc
    });
    if (!validation.ok) {
      return jsonResponse({
        success: false,
        code: "MISSING_REQUIRED_FIELDS",
        missingFields: validation.missingFields,
        invalidFields: validation.invalidFields,
        error: "Please complete all required profile fields with valid values."
      }, 400);
    }

    let policyConsentOut = null;
    if (!svc) {
      const policyStatus = await getUserPolicyStatusPsql(env, email);
      const isOnboardingSave = !existing || existing["user updated datetime"] == null || body.requirePolicyConsent === true;
      if (body.policyAccepted === true) {
        policyConsentOut = await recordPolicyConsentPsql(env, {
          email,
          policyVersion: String(body.policyVersion || policyStatus.currentVersion || "").trim(),
          portal: String(body.portal || "profile").trim().slice(0, 40),
          ip: context.request.headers.get("cf-connecting-ip") || context.request.headers.get("x-forwarded-for") || "",
          userAgent: context.request.headers.get("user-agent") || ""
        });
      } else if (isOnboardingSave && policyStatus.required) {
        return jsonResponse({
          success: false,
          code: "POLICY_CONSENT_REQUIRED",
          error: "You must accept the platform policy to activate your profile."
        }, 400);
      }
    }

    const result = await updateTraineeProfileFromUiPsql(env, email, sanitized, {
      actor: "self",
      actorEmail: email
    });
    await appendAppLog(env, {
      event: "profile_updated",
      scope: "profile",
      email,
      success: true,
      detail: JSON.stringify({ fields: Object.keys(sanitized), accountType: svc ? "service_account" : "person" }),
      request: context.request
    });
    return jsonResponse({
      success: true,
      source: "psql",
      message: "Profile updated successfully.",
      data: { email, ...sanitized, action: result?.action || "upsert", policyConsent: policyConsentOut }
    });
  } catch (err) {
    await appendAppLog(env, {
      event: "profile_updated",
      scope: "profile",
      email,
      success: false,
      detail: err?.message || String(err),
      request: context.request
    });
    return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
  }
}
