import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { sendEmail } from "../../_lib/email-sender.js";
import { appendAppLog } from "../../_lib/app-logs.js";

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
  const recipients = Array.isArray(body.emails)
    ? Array.from(new Set(body.emails.map(normalizeEmail).filter((e) => e && e.includes("@"))))
    : [];

  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }
  if (recipients.length === 0) {
    return jsonResponse({ success: false, error: "No valid recipient emails provided." }, 400);
  }

  const origin = new URL(context.request.url).origin;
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

  const sentCount = sentResults.filter((r) => r.status === "fulfilled").length;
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
      remindedAt,
      feedbackLink
    }
  }, sentCount > 0 ? 200 : 502);
}
