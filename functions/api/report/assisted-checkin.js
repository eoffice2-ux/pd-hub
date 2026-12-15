import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { submitAssistedCheckinPsql } from "../../_lib/repos/checkin-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

const MAX_BATCH_CHECKIN = 100;

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_checkin_reminder");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const sectionId = String(body.sectionId || "").trim();
  const slotId = String(body.slotId || "").trim();

  const rawList = Array.isArray(body.emails)
    ? body.emails
    : (body.email || body.traineeEmail ? [body.email || body.traineeEmail] : []);

  const emails = [...new Set(
    rawList.map((e) => normalizeEmail(e)).filter((e) => e && e.includes("@"))
  )];

  if (emails.length === 0) {
    return jsonResponse({ success: false, error: "Missing or invalid trainee email(s)." }, 400);
  }
  if (emails.length > MAX_BATCH_CHECKIN) {
    return jsonResponse({ success: false, error: `Maximum ${MAX_BATCH_CHECKIN} trainees per batch.` }, 400);
  }
  if (!sectionId || !slotId) {
    return jsonResponse({ success: false, error: "Missing sectionId or slotId." }, 400);
  }

  const results = [];
  let succeededCount = 0;
  let alreadyCheckedCount = 0;
  let failedCount = 0;

  for (const traineeEmail of emails) {
    try {
      const res = await submitAssistedCheckinPsql(env, traineeEmail, sectionId, slotId, false);
      const checkedIn = Boolean(res?.checkedIn);
      if (checkedIn) {
        if (String(res?.status || "").toLowerCase().includes("already")) {
          alreadyCheckedCount++;
        } else {
          succeededCount++;
        }
      } else {
        failedCount++;
      }
      results.push({
        email: traineeEmail,
        ok: checkedIn,
        status: res?.status || (checkedIn ? "Success" : "Failed"),
        message: res?.message || ""
      });
    } catch (err) {
      failedCount++;
      results.push({
        email: traineeEmail,
        ok: false,
        status: "Error",
        message: err?.message || "Assisted check-in error."
      });
    }
  }

  const anyOk = succeededCount > 0 || alreadyCheckedCount > 0;

  await appendAppLog(env, {
    event: "assisted_checkin",
    scope: "pdadmin",
    email: auth.email,
    success: anyOk,
    detail: JSON.stringify({
      sectionId,
      slotId,
      totalRequested: emails.length,
      succeededCount,
      alreadyCheckedCount,
      failedCount,
      assisted_by: auth.email
    }),
    request: context.request
  });

  if (!anyOk) {
    return jsonResponse({
      success: false,
      error: results[0]?.message || "Assisted check-in failed.",
      data: {
        sectionId,
        slotId,
        totalRequested: emails.length,
        succeededCount,
        alreadyCheckedCount,
        failedCount,
        results
      }
    }, 400);
  }

  return jsonResponse({
    success: true,
    data: {
      sectionId,
      slotId,
      totalRequested: emails.length,
      succeededCount,
      alreadyCheckedCount,
      failedCount,
      results,
      assisted_by: auth.email
    }
  });
}
