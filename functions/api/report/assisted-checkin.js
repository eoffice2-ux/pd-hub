import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { submitAssistedCheckinPsql } from "../../_lib/repos/checkin-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_checkin_reminder");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const traineeEmail = normalizeEmail(body.email || body.traineeEmail || "");
  const sectionId = String(body.sectionId || "").trim();
  const slotId = String(body.slotId || "").trim();

  if (!traineeEmail || !traineeEmail.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid trainee email." }, 400);
  }
  if (!sectionId || !slotId) {
    return jsonResponse({ success: false, error: "Missing sectionId or slotId." }, 400);
  }

  const result = await submitAssistedCheckinPsql(env, traineeEmail, sectionId, slotId, false);
  const ok = Boolean(result?.checkedIn);

  await appendAppLog(env, {
    event: "assisted_checkin",
    scope: "pdadmin",
    email: auth.email,
    success: ok,
    detail: JSON.stringify({
      traineeEmail,
      sectionId,
      slotId,
      assisted_by: auth.email,
      status: result?.status
    }),
    request: context.request
  });

  if (!ok) {
    return jsonResponse({ success: false, error: result?.message || "Assisted check-in failed.", data: result }, 400);
  }

  return jsonResponse({
    success: true,
    data: {
      ...result,
      assisted_by: auth.email
    }
  });
}
