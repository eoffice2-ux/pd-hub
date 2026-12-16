import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { withdrawRegistrationPsql } from "../../_lib/repos/registration-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_profile_register");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const traineeEmail = normalizeEmail(body.email || body.traineeEmail || "");
  const sectionId = String(body.sectionId || "").trim();

  if (!traineeEmail || !traineeEmail.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid trainee email." }, 400);
  }
  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }

  const result = await withdrawRegistrationPsql(env, traineeEmail, sectionId);
  const ok = Boolean(result?.removed);

  await appendAppLog(env, {
    event: "registration_removed",
    scope: "pdadmin",
    email: auth.email,
    success: ok,
    detail: JSON.stringify({
      traineeEmail,
      sectionId,
      removed_by: auth.email,
      reason: result?.reason || "withdrawn"
    }),
    request: context.request
  });

  if (!ok) {
    const status = result?.reason === "not_found" ? 404 : 400;
    return jsonResponse({
      success: false,
      error: result?.reason === "not_found"
        ? "Active registration not found for this trainee in the selected section."
        : "Failed to remove registration.",
      data: result
    }, status);
  }

  return jsonResponse({
    success: true,
    data: {
      ...result,
      removed_by: auth.email
    }
  });
}
