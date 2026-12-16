import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { removeAssistedCheckinPsql, submitAssistedCheckinPsql } from "../../_lib/repos/checkin-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

const MAX_BATCH_CHECKIN = 100;

function normalizeEmailList(arr) {
  if (!Array.isArray(arr)) return [];
  return [...new Set(arr.map((e) => normalizeEmail(e)).filter((e) => e && e.includes("@")))];
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_checkin_reminder");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const sectionId = String(body.sectionId || "").trim();
  const slotId = String(body.slotId || "").trim();

  const legacyList = Array.isArray(body.emails)
    ? body.emails
    : (body.email || body.traineeEmail ? [body.email || body.traineeEmail] : []);

  const checkEmails = normalizeEmailList(Array.isArray(body.checkEmails) ? body.checkEmails : legacyList);
  const uncheckEmails = normalizeEmailList(Array.isArray(body.uncheckEmails) ? body.uncheckEmails : [])
    .filter((em) => !checkEmails.includes(em));

  const totalRequested = checkEmails.length + uncheckEmails.length;
  if (totalRequested === 0) {
    return jsonResponse({ success: false, error: "No check-in or uncheck changes selected." }, 400);
  }
  if (totalRequested > MAX_BATCH_CHECKIN) {
    return jsonResponse({ success: false, error: `Maximum ${MAX_BATCH_CHECKIN} trainees per batch.` }, 400);
  }
  if (!sectionId || !slotId) {
    return jsonResponse({ success: false, error: "Missing sectionId or slotId." }, 400);
  }

  const results = [];
  let checkedCount = 0;
  let uncheckedCount = 0;
  let alreadyCheckedCount = 0;
  let failedCount = 0;

  for (const traineeEmail of checkEmails) {
    try {
      const res = await submitAssistedCheckinPsql(env, traineeEmail, sectionId, slotId, false);
      const checkedIn = Boolean(res?.checkedIn);
      if (checkedIn) {
        if (String(res?.status || "").toLowerCase().includes("already")) {
          alreadyCheckedCount++;
        } else {
          checkedCount++;
        }
      } else {
        failedCount++;
      }
      results.push({
        email: traineeEmail,
        action: "check",
        ok: checkedIn,
        status: res?.status || (checkedIn ? "Success" : "Failed"),
        message: res?.message || ""
      });
    } catch (err) {
      failedCount++;
      results.push({
        email: traineeEmail,
        action: "check",
        ok: false,
        status: "Error",
        message: err?.message || "Assisted check-in error."
      });
    }
  }

  for (const traineeEmail of uncheckEmails) {
    try {
      const res = await removeAssistedCheckinPsql(env, traineeEmail, sectionId, slotId);
      const removed = Boolean(res?.removed);
      if (removed) {
        uncheckedCount++;
      } else {
        failedCount++;
      }
      results.push({
        email: traineeEmail,
        action: "uncheck",
        ok: removed,
        status: res?.status || (removed ? "Unchecked" : "Failed"),
        message: res?.message || ""
      });
    } catch (err) {
      failedCount++;
      results.push({
        email: traineeEmail,
        action: "uncheck",
        ok: false,
        status: "Error",
        message: err?.message || "Assisted uncheck error."
      });
    }
  }

  const anyOk = checkedCount > 0 || uncheckedCount > 0 || alreadyCheckedCount > 0;

  await appendAppLog(env, {
    event: "assisted_checkin",
    scope: "pdadmin",
    email: auth.email,
    success: anyOk,
    detail: JSON.stringify({
      sectionId,
      slotId,
      totalRequested,
      checkedCount,
      uncheckedCount,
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
        totalRequested,
        checkedCount,
        uncheckedCount,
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
      totalRequested,
      checkedCount,
      uncheckedCount,
      alreadyCheckedCount,
      failedCount,
      results,
      assisted_by: auth.email
    }
  });
}
