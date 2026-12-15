import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { sendEmail } from "../../_lib/email-sender.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import { listActiveRegistrationsForSectionPsql } from "../../_lib/repos/registration-repo.js";
import { getTraineeProfilePsql } from "../../_lib/repos/trainee-profile-repo.js";

function escapeHtml(value) {
  return String(value || "").replace(/[&<>'"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" }[ch]));
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_checkin_reminder");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const sectionId = String(body.sectionId || "").trim();
  const sectionName = String(body.sectionName || sectionId).trim();
  const rawInputEmails = Array.isArray(body.emails)
    ? body.emails
    : (Array.isArray(body.targetEmails) ? body.targetEmails : []);
  const requestedEmails = Array.from(new Set(rawInputEmails.map(normalizeEmail).filter((e) => e && e.includes("@"))));

  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }
  if (requestedEmails.length === 0) {
    return jsonResponse({ success: false, error: "No valid recipient emails provided." }, 400);
  }

  // Validate against active registered trainees for this section
  const activeRegs = await listActiveRegistrationsForSectionPsql(env, sectionId, { bypassCache: true });
  const registeredIdentSet = new Set();
  for (const r of activeRegs) {
    const tid = normalizeEmail(r["trainee id"] || r["trainee_id"] || "");
    if (tid) registeredIdentSet.add(tid);
  }

  const recipients = [];
  for (const em of requestedEmails) {
    if (registeredIdentSet.has(em)) {
      recipients.push(em);
      continue;
    }
    const prof = await getTraineeProfilePsql(env, em).catch(() => null);
    const profId = normalizeEmail(prof?.["trainee id"] || "");
    const profEmail = normalizeEmail(prof?.["trainee email"] || "");
    if ((profId && registeredIdentSet.has(profId)) || (profEmail && registeredIdentSet.has(profEmail))) {
      recipients.push(em);
    }
  }

  if (recipients.length === 0) {
    return jsonResponse({ success: false, error: "No selected recipients are registered for this section." }, 400);
  }

  const origin = "https://pd-onestop.centralhub.io.vn";
  const feedbackLink = `${origin}/?next=${encodeURIComponent(`/trainee/?action=feedback&sectionId=${sectionId}`)}`;
  const subject = `[PD Hub] Nhắc nhở hoàn tất khảo sát / Feedback Reminder: ${sectionName}`;
  const html = `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1e293b;">
      <p>Kính gửi Anh/Chị học viên,</p>
      <p>Vui lòng hoàn tất biểu mẫu khảo sát cho lớp học <strong>${escapeHtml(sectionName)}</strong>.</p>
      <p><em>Dear Trainee, please complete the feedback survey for <strong>${escapeHtml(sectionName)}</strong>.</em></p>
      <p style="margin: 20px 0;">
        <a href="${escapeHtml(feedbackLink)}" style="background:#003087;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold;">
          Mở khảo sát ngay / Open Feedback Survey
        </a>
      </p>
      <p style="font-size:12px;color:#64748b;">Hoặc truy cập: ${escapeHtml(feedbackLink)}</p>
    </div>
  `;

  const sentResults = await Promise.allSettled(
    recipients.map((to) =>
      sendEmail(env, {
        to,
        subject,
        html,
        text: `Please complete feedback for ${sectionName}: ${feedbackLink}`,
        logContext: "FeedbackReminder"
      })
    )
  );

  const succeededRecipients = recipients.filter((_, idx) => sentResults[idx]?.status === "fulfilled");
  const sentCount = succeededRecipients.length;
  const failedCount = sentResults.length - sentCount;
  const remindedAt = new Date().toISOString();

  await appendAppLog(env, {
    event: "feedback_reminder_sent",
    scope: "pdadmin",
    email: auth.email,
    success: sentCount > 0,
    detail: JSON.stringify({
      sectionId,
      sectionName,
      recipientsCount: recipients.length,
      recipients: succeededRecipients,
      sentCount,
      failedCount,
      remindedAt,
      remindedBy: auth.email
    }),
    request: context.request
  });

  return jsonResponse({
    success: sentCount > 0,
    data: {
      sectionId,
      sentCount,
      failedCount,
      recipients: succeededRecipients,
      remindedAt,
      feedbackLink
    }
  }, sentCount > 0 ? 200 : 502);
}
