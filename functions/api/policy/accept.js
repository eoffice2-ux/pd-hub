/**
 * functions/api/policy/accept.js
 * POST /api/policy/accept — records explicit user consent to the active policy version.
 * Blocks shared service_account & PDADMIN_PREVIEW_READONLY on /trainee/.
 */

import { isPdadminPreviewOnly, jsonResponse, normalizeEmail, pdadminPreviewReadonlyResponse, readJson, requireSessionScope } from "../../_lib/security.js";
import { isServiceAccount } from "../../_lib/auth/pin-service.js";
import { recordPolicyConsentPsql } from "../../_lib/repos/policy-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

const ALL_SCOPES = ["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user", "all"];

export async function onRequestPost(context) {
  const env = context.env || {};
  const request = context.request;
  const auth = await requireSessionScope(request, env, ALL_SCOPES);
  if (!auth.ok) return auth.response;

  const email = normalizeEmail(auth.session.email || "");
  if (isServiceAccount(email, null, env)) {
    return jsonResponse(
      { success: false, code: "SERVICE_ACCOUNT_RESTRICTED", error: "Service accounts are exempt from personal policy consent." },
      403
    );
  }

  const parsed = await readJson(request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const portal = String(body.portal || "trainee").trim().toLowerCase().slice(0, 40) || "trainee";

  if (portal === "trainee" && (await isPdadminPreviewOnly(auth, env))) {
    return pdadminPreviewReadonlyResponse();
  }

  if (body.accepted !== true && body.policyAccepted !== true) {
    return jsonResponse(
      { success: false, code: "POLICY_CONSENT_REQUIRED", error: "You must accept the platform policy to continue." },
      400
    );
  }

  try {
    const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for") || "";
    const userAgent = request.headers.get("user-agent") || "";
    const result = await recordPolicyConsentPsql(env, {
      email,
      policyVersion: String(body.policyVersion || "").trim(),
      portal,
      ip,
      userAgent
    });

    await appendAppLog(env, {
      event: "policy_accepted",
      scope: portal,
      email,
      success: true,
      detail: JSON.stringify({ policyVersion: result.policyVersion, inserted: Boolean(result.inserted) }),
      request
    });

    return jsonResponse({
      success: true,
      message: "Policy consent recorded.",
      data: {
        currentVersion: result.policyVersion,
        acceptedVersion: result.policyVersion,
        acceptedAt: result.acceptedAt,
        required: false
      }
    });
  } catch (err) {
    const status = err?.status || 500;
    return jsonResponse({ success: false, code: err?.code, error: err?.message || String(err) }, status);
  }
}
