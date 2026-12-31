import { isPdadminPreviewOnly, jsonResponse, pdadminPreviewReadonlyResponse, readJson, requireTraineeSession, normalizeEmail } from "../../../_lib/security.js";
import { updateTraineeProfileInSheet } from "../../../_lib/trainee-gsheet.js";
import { getUserType } from "../../../_lib/domain/trainee-classification.js";
import { isServiceAccount } from "../../../_lib/auth/pin-service.js";
import { isPsql } from "../../../_lib/repos/repo-utils.js";
import { getTraineeProfilePsql, updateTraineeProfileFromUiPsql } from "../../../_lib/repos/trainee-profile-repo.js";
import { validateProfilePayload } from "../../../_lib/domain/profile-validation.js";
import { getUserPolicyStatusPsql, recordPolicyConsentPsql } from "../../../_lib/repos/policy-repo.js";
import { appendAppLog } from "../../../_lib/app-logs.js";

const ALLOWED_FIELDS = ["fullName", "phone", "gender", "organization", "organizationId", "position", "school", "department"];

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requireTraineeSession(context.request, env);
  if (!auth.ok) return auth.response;
  if (await isPdadminPreviewOnly(auth, env)) return pdadminPreviewReadonlyResponse();

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const data = parsed.data || {};
  const requestedEmail = normalizeEmail(data.email || data.traineeEmail || auth.session.email || "");
  if (requestedEmail && requestedEmail !== normalizeEmail(auth.session.email)) {
    return jsonResponse({ success: false, error: "Forbidden. Requested email does not match the authenticated session." }, 403);
  }

  const sanitized = {};
  for (const key of ALLOWED_FIELDS) {
    if (data[key] !== undefined) sanitized[key] = data[key];
  }
  
  // Compute traineeType from authenticated email, preserving explicit DB type on service_account
  if (isPsql(env, "TRAINEE_PROFILE")) {
    const existing = await getTraineeProfilePsql(env, auth.session.email, { bypassCache: true });
    if (isServiceAccount(requestedEmail, existing, env)) {
      const existingType = String(existing?.["trainee type"] || "").trim();
      if (existingType) sanitized.traineeType = existingType;
    } else {
      sanitized.traineeType = getUserType(requestedEmail);
    }
  } else {
    sanitized.traineeType = getUserType(requestedEmail);
  }

  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock") {
    await appendAppLog(env, { event: "profile_updated", scope: "trainee", email: auth.session.email, success: true, detail: JSON.stringify({ fields: Object.keys(sanitized), dryRun: data.__dryRun !== false, mode: "mock" }), request: context.request });
    return jsonResponse({
      success: true,
      source: "mock",
      dbMode,
      dryRun: data.__dryRun !== false,
      authenticatedEmail: auth.session.email,
      message: "Mock trainee profile update OK. No Google Sheet data was written.",
      updatedFields: Object.keys(sanitized),
      data: sanitized
    });
  }

  if (isPsql(env, "TRAINEE_PROFILE")) {
    try {
      const dryRun = isTruthy(data.__dryRun || new URL(context.request.url).searchParams.get("dryRun"));
      const cleanEmail = normalizeEmail(auth.session.email);
      let result = {};
      if (!dryRun) {
        const existing = await getTraineeProfilePsql(env, cleanEmail, { bypassCache: true });
        const svc = isServiceAccount(cleanEmail, existing, env);
        if (cleanEmail.endsWith("@eiu.edu.vn")) {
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
        const validation = validateProfilePayload(effective, { email: cleanEmail, traineeType: sanitized.traineeType, isServiceAccount: svc });
        if (!validation.ok) {
          return jsonResponse({
            success: false,
            code: "MISSING_REQUIRED_FIELDS",
            missingFields: validation.missingFields,
            invalidFields: validation.invalidFields,
            error: "Please complete all required profile fields with valid values."
          }, 400);
        }
        if (!svc) {
          const policyStatus = await getUserPolicyStatusPsql(env, cleanEmail);
          const isOnboardingSave = !existing || existing["user updated datetime"] == null || data.requirePolicyConsent === true;
          if (data.policyAccepted === true) {
            await recordPolicyConsentPsql(env, {
              email: cleanEmail,
              policyVersion: String(data.policyVersion || policyStatus.currentVersion || "").trim(),
              portal: "trainee",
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
        result = await updateTraineeProfileFromUiPsql(env, cleanEmail, sanitized, {
          actor: "self",
          actorEmail: cleanEmail
        });
      }
      await appendAppLog(env, { event: "profile_updated", scope: "trainee", email: auth.session.email, success: true, detail: JSON.stringify({ fields: Object.keys(sanitized), dryRun }), request: context.request });
      return jsonResponse({
        success: true,
        source: "psql",
        dbMode,
        dryRun,
        authenticatedEmail: auth.session.email,
        message: dryRun ? "Dry run OK. No data was written." : "Success",
        ...result
      });
    } catch (err) {
      await appendAppLog(env, { event: "profile_updated", scope: "trainee", email: auth.session.email, success: false, detail: err?.message || String(err), request: context.request });
      return jsonResponse({ success: false, source: "psql", error: err?.message || String(err) }, 500);
    }
  }

  try {
    const dryRun = isTruthy(data.__dryRun || new URL(context.request.url).searchParams.get("dryRun"));
    const result = await updateTraineeProfileInSheet(env, auth.session.email, sanitized, dryRun);
    await appendAppLog(env, { event: "profile_updated", scope: "trainee", email: auth.session.email, success: true, detail: JSON.stringify({ fields: Object.keys(sanitized), dryRun }), request: context.request });
    return jsonResponse({
      success: true,
      source: "gsheet",
      dbMode,
      dryRun,
      authenticatedEmail: auth.session.email,
      message: dryRun ? "Dry run OK. No data was written." : "Success",
      ...result
    });
  } catch (err) {
    await appendAppLog(env, { event: "profile_updated", scope: "trainee", email: auth.session.email, success: false, detail: err?.message || String(err), request: context.request });
    return jsonResponse({ success: false, source: "gsheet", error: err?.message || String(err) }, 500);
  }
}

export async function onRequestGet() {
  return jsonResponse({ success: false, error: "Method not allowed. Use POST /api/trainee/profile/update" }, 405);
}

function isTruthy(value) {
  return [true, "true", "1", 1, "yes", "y"].includes(value);
}
