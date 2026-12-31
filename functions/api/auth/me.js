import { jsonResponse, isAdminEmail, verifySessionToken } from "../../_lib/security.js";
import { getUserRoles } from "../../_lib/user-roles.js";
import { getRbacPolicy, resolveUserPermissions } from "../../_lib/auth/rbac-service.js";
import { resolveClientAccessContextPsql } from "../../_lib/repos/client-repo.js";
import { isServiceAccount } from "../../_lib/auth/pin-service.js";
import { getUserPolicyStatusPsql } from "../../_lib/repos/policy-repo.js";
import { getTraineeProfilePsql } from "../../_lib/repos/trainee-profile-repo.js";
import { validateProfilePayload } from "../../_lib/domain/profile-validation.js";
import { getUserType } from "../../_lib/domain/trainee-classification.js";

function extractAuthTokens(request) {
  const authHeader = request.headers.get("authorization") || "";
  let bearerToken = "";
  if (authHeader.startsWith("Bearer ")) {
    bearerToken = authHeader.slice(7).trim();
  }
  let cookieToken = "";
  const cookieHeader = request.headers.get("cookie") || "";
  const match = cookieHeader.match(/(?:^|;\s*)pd_session=([^;]+)/);
  if (match) {
    try {
      cookieToken = decodeURIComponent(match[1].trim());
    } catch (_) {
      cookieToken = match[1].trim();
    }
  }
  return { bearerToken, cookieToken };
}

function unauthenticatedMeResponse() {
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

export async function onRequestGet(context) {
  const env = context.env || {};
  const { bearerToken, cookieToken } = extractAuthTokens(context.request);

  if (!bearerToken && !cookieToken) {
    return unauthenticatedMeResponse();
  }

  let verified = null;
  if (bearerToken) {
    const res = await verifySessionToken(bearerToken, env);
    if (res.ok && res.session?.email) verified = res;
  }
  if (!verified && cookieToken && cookieToken !== bearerToken) {
    const res = await verifySessionToken(cookieToken, env);
    if (res.ok && res.session?.email) verified = res;
  }

  if (!verified || !verified.ok || !verified.session?.email) {
    return unauthenticatedMeResponse();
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

  // Strictly sequential reads on request-scoped pg.Client (0 Promise.all)
  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();
  let gateMode = "ready";
  let profileStatus = {
    isNew: false,
    isIncomplete: false,
    isStaffPreRegistered: false,
    needsProfileOnboarding: false,
    isServiceAccount: isServiceAccount(email, null, env)
  };
  let policyConsent = {
    currentVersion: "v1.0",
    acceptedVersion: "",
    acceptedAt: null,
    required: false
  };

  if (dbMode !== "mock") {
    try {
      const pStatus = await getUserPolicyStatusPsql(env, email);
      let profileRow = null;
      if (!profileStatus.isServiceAccount) {
        profileRow = await getTraineeProfilePsql(env, email).catch(() => null);
      }
      const svc = isServiceAccount(email, profileRow, env);
      profileStatus.isServiceAccount = svc;

      if (!svc) {
        const cleanEmail = String(email || "").trim().toLowerCase();
        const fullName = String(profileRow?.["trainee full name"] || "").trim();
        const isMissingProfile = !profileRow || !fullName;
        const resolvedType = String(profileRow?.["trainee type"] || "").trim() || getUserType(cleanEmail);
        const mapped = {
          fullName,
          gender: String(profileRow?.["trainee gender"] || "").trim(),
          phone: String(profileRow?.["trainee phone"] || "").trim(),
          position: String(profileRow?.["trainee position"] || "").trim(),
          organizationId: String(profileRow?.["trainee organization id"] || "").trim(),
          organization: String(profileRow?.["trainee organization new"] || "").trim(),
          school: String(profileRow?.["school"] || "").trim(),
          department: String(profileRow?.["department"] || "").trim()
        };
        const valRes = validateProfilePayload(mapped, { email: cleanEmail, traineeType: resolvedType });
        const isIncomplete = !isMissingProfile && !valRes.ok;

        const userUpdatedRaw = profileRow?.["user updated datetime"];
        const updatedAtRaw = profileRow?.["updated at"];
        const updatedBy = String(profileRow?.["updated by"] || "").trim().toLowerCase();
        const userUpdatedMs = userUpdatedRaw ? Date.parse(userUpdatedRaw) : NaN;
        const updatedAtMs = updatedAtRaw ? Date.parse(updatedAtRaw) : NaN;
        const isStaffCreatedUnconfirmed = Boolean(profileRow) && (
          userUpdatedRaw === null ||
          userUpdatedRaw === undefined ||
          (Boolean(updatedBy) &&
            updatedBy !== cleanEmail &&
            Number.isFinite(updatedAtMs) &&
            Number.isFinite(userUpdatedMs) &&
            updatedAtMs > userUpdatedMs &&
            !pStatus.hasAnyConsent)
        );

        const needsOnboarding = isMissingProfile || isIncomplete || isStaffCreatedUnconfirmed;
        const needsPolicyOnly = !needsOnboarding && pStatus.required;
        gateMode = needsOnboarding ? "onboarding" : needsPolicyOnly ? "policy" : "ready";
        profileStatus = {
          isNew: isMissingProfile,
          isIncomplete,
          isStaffPreRegistered: isStaffCreatedUnconfirmed && !isMissingProfile,
          needsProfileOnboarding: needsOnboarding,
          isServiceAccount: false
        };
        policyConsent = {
          currentVersion: pStatus.currentVersion,
          acceptedVersion: pStatus.acceptedVersion,
          acceptedAt: pStatus.acceptedAt,
          required: pStatus.required
        };
      } else {
        policyConsent = {
          currentVersion: pStatus.currentVersion,
          acceptedVersion: pStatus.acceptedVersion || pStatus.currentVersion,
          acceptedAt: pStatus.acceptedAt,
          required: false
        };
      }
    } catch (err) {
      console.warn("auth/me gate check warning:", err?.message || err);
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
    gateMode,
    profileStatus,
    policyConsent,
    expiresAt: new Date(verified.session.exp * 1000).toISOString()
  });
}
