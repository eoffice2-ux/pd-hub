import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { registerTraineeForSectionPsql } from "../../_lib/repos/registration-repo.js";
import { runWithIndependentDb } from "../../_lib/postgres.js";
import { isSectionEndedPsql } from "../../_lib/repos/section-repo.js";
import { sendRegistrationConfirmation } from "../../_lib/registration-mailer.js";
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
  const overrideCapacity = body.overrideCapacity !== false;
  const overrideWindow = body.overrideWindow !== false;

  if (!traineeEmail || !traineeEmail.includes("@")) {
    return jsonResponse({ success: false, error: "Missing or invalid trainee email." }, 400);
  }
  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }

  const result = await registerTraineeForSectionPsql(env, traineeEmail, sectionId, false, {
    overrideCapacity,
    overrideWindow
  });

  const ok = Boolean(result?.registered);
  const sectionEnded = ok ? await isSectionEndedPsql(env, result?.section) : false;
  const shouldSendEmail = ok && !result?.duplicate && !sectionEnded;

  await appendAppLog(env, {
    event: "staff_register_on_behalf",
    scope: "pdadmin",
    email: auth.email,
    success: ok,
    detail: JSON.stringify({
      traineeEmail,
      sectionId,
      overrideCapacity,
      overrideWindow,
      status: result?.status,
      emailSent: shouldSendEmail,
      emailSkippedReason: sectionEnded ? "section_ended" : (result?.duplicate ? "duplicate" : null)
    }),
    request: context.request
  });

  if (shouldSendEmail && typeof context.waitUntil === "function") {
    context.waitUntil(
      runWithIndependentDb(env, () =>
        sendRegistrationConfirmation(env, {
          traineeEmail,
          sectionId,
          sectionRow: result.section
        })
      ).catch((err) => {
        console.error("[register-on-behalf] email failed:", err?.message || err);
      })
    );
  }

  if (!ok) {
    const statusCode = result?.status === "Error" ? 404 : 400;
    return jsonResponse({ success: false, error: result?.message || result?.status || "Registration failed.", data: result }, statusCode);
  }

  return jsonResponse({
    success: true,
    data: {
      ...result,
      emailSent: shouldSendEmail,
      emailSkippedReason: sectionEnded ? "section_ended" : (result?.duplicate ? "duplicate" : null)
    }
  });
}
