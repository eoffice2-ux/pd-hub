import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { getTraineeProfilePsql, updateTraineeProfileFromUiPsql } from "../../_lib/repos/trainee-profile-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_profile_register");
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const email = normalizeEmail(url.searchParams.get("email") || "");
  if (!email || !email.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid email." }, 400);
  }

  const profile = await getTraineeProfilePsql(env, email, { bypassCache: true });
  return jsonResponse({
    success: true,
    data: {
      exists: Boolean(profile),
      profile: profile || null
    }
  });
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_profile_register");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const email = normalizeEmail(body.email || body.traineeEmail || "");
  if (!email || !email.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid trainee email." }, 400);
  }

  const existing = await getTraineeProfilePsql(env, email, { bypassCache: true });
  const rawProfile = body.profile || body;
  const payload = {
    ...rawProfile,
    phone: String(rawProfile.phone || "").trim() || (existing?.["trainee phone"] ? String(existing["trainee phone"]).trim() : "N/A"),
    "updated by": auth.email
  };

  const result = await updateTraineeProfileFromUiPsql(env, email, payload, { isNew: !existing });
  await appendAppLog(env, {
    event: "staff_trainee_profile_upsert",
    scope: "pdadmin",
    email: auth.email,
    success: true,
    detail: JSON.stringify({ traineeEmail: email, isNew: !existing }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: {
      email,
      isNew: !existing,
      result
    }
  });
}
