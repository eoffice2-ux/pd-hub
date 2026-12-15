import { jsonResponse, requireAdminOrDebug, requireAdminSession, requireReportSession, isAdminEmail, normalizeEmail } from "../../_lib/security.js";
import { getCoreSpreadsheetId, getFeedbackSpreadsheetId, getSheetValues, quoteSheetName } from "../../_lib/google-sheets.js";
import { getTableSource, getTableSheetName, getTablePsqlName, quoteIdentifierPath } from "../../_lib/data-source.js";
import { queryPostgres } from "../../_lib/postgres.js";
import { getUserRole } from "../../_lib/user-roles.js";
import { aggregateQuestion } from "../../_lib/domain/feedback-aggregator.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const request = context.request;

  // Authorization: debug token, ADMIN_EMAILS, role=admin, or role=report_viewer
  const debugAuth = await requireAdminOrDebug(request, env);
  if (!debugAuth.ok) {
    const sessionAuth = await requireReportSession(request, env);
    if (!sessionAuth.ok) return sessionAuth.response;
    const sessionRoles = Array.isArray(sessionAuth.session.roles) ? sessionAuth.session.roles : [sessionAuth.session.scope];
    const role = await getUserRole(env, sessionAuth.session.email);
    const isEnvAdmin = isAdminEmail(sessionAuth.session.email, env);
    const hasReportAccess = isEnvAdmin ||
                            sessionRoles.includes("super_user") ||
                            sessionRoles.includes("admin") ||
                            sessionRoles.includes("pdadmin") ||
                            sessionRoles.includes("report_viewer") ||
                            role === "admin" ||
                            role === "super_user" ||
                            role === "pdadmin" ||
                            role === "report_viewer";
    if (!hasReportAccess) {
      return jsonResponse({ success: false, error: "Forbidden. Requires admin or report_viewer role." }, 403);
    }
  }

  const url = new URL(request.url);
  const sectionId = String(url.searchParams.get("sectionId") || "").trim();
  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId parameter." }, 400);
  }

  try {
    const coreSpreadsheetId = getCoreSpreadsheetId(env);
    const feedbackSpreadsheetId = getFeedbackSpreadsheetId(env);

    // 1. Fetch section form mappings (filtered by sectionId in PSQL mode)
    const sfRes = await fetchTableAsMatrix(env, "FB_SECTIONFORMS", feedbackSpreadsheetId, {
      whereSql: 'WHERE LOWER(TRIM("section id")) = LOWER(TRIM($1))',
      params: [sectionId]
    });
    const sfValues = sfRes.values || [];
    if (sfValues.length < 2) {
      return jsonResponse({ success: true, data: { sectionId, rounds: [] } });
    }

    const sfHeaders = sfValues[0].map(normalizeHeader);
    const sfSecIdIdx = getHeaderIndex(sfHeaders, ["section id", "section_id"]);
    const sfMappingIdIdx = getHeaderIndex(sfHeaders, ["mapping id", "mapping_id", "id"]);
    const sfFormIdIdx = getHeaderIndex(sfHeaders, ["form id", "form_id"]);
    const sfFormTitleIdx = getHeaderIndex(sfHeaders, ["form title", "form_title", "title"]);

    if (sfSecIdIdx === -1 || sfMappingIdIdx === -1) {
      return jsonResponse({ success: true, data: { sectionId, rounds: [] } });
    }

    // Filter mappings for this section
    const targetMappings = [];
    for (let i = 1; i < sfValues.length; i++) {
      const row = sfValues[i];
      const sid = String(row[sfSecIdIdx] || "").trim();
      if (sid.toLowerCase() === sectionId.toLowerCase()) {
        const mid = String(row[sfMappingIdIdx] || "").trim();
        const fid = sfFormIdIdx !== -1 ? String(row[sfFormIdIdx] || "").trim() : "";
        const title = sfFormTitleIdx !== -1 ? String(row[sfFormTitleIdx] || "").trim() : "Khảo sát";
        if (mid) {
          targetMappings.push({ mappingId: mid, formId: fid, formTitle: title || "Khảo sát" });
        }
      }
    }

    if (targetMappings.length === 0) {
      return jsonResponse({ success: true, data: { sectionId, rounds: [] } });
    }

    const targetFormIds = [...new Set(targetMappings.map(m => m.formId).filter(Boolean))];
    const targetMappingIds = [...new Set(targetMappings.map(m => m.mappingId).filter(Boolean))];

    // 2. Fetch only relevant questions, submissions, and section attendees in parallel
    const [questionsRes, submissionsRes, attendeesRes] = await Promise.all([
      targetFormIds.length > 0
        ? fetchTableAsMatrix(env, "FB_QUESTIONS", feedbackSpreadsheetId, {
            whereSql: 'WHERE "form_id" = ANY($1::text[])',
            params: [targetFormIds]
          })
        : Promise.resolve({ values: [] }),
      fetchTableAsMatrix(env, "FB_SUBMISSIONS", feedbackSpreadsheetId, {
        whereSql: 'WHERE "mapping_id" = ANY($1::text[])',
        params: [targetMappingIds]
      }),
      fetchTableAsMatrix(env, "SECTION_ATTENDEE", coreSpreadsheetId, {
        whereSql: 'WHERE "section id" = $1',
        params: [sectionId]
      })
    ]);

    const withdrawnSet = new Set();
    const attValues = attendeesRes.values || [];
    if (attValues.length > 1) {
      const aHeaders = attValues[0].map(normalizeHeader);
      const aSecIdx = getHeaderIndex(aHeaders, ["section id", "section_id"]);
      const aTrIdx = getHeaderIndex(aHeaders, ["trainee id", "trainee_id", "trainee email"]);
      const aStatusIdx = getHeaderIndex(aHeaders, ["registration status", "registration_status", "status"]);
      for (let i = 1; i < attValues.length; i++) {
        const row = attValues[i];
        const rowSid = aSecIdx !== -1 ? String(row[aSecIdx] || "").trim() : sectionId;
        if (rowSid !== sectionId) continue;
        const statusVal = aStatusIdx !== -1 ? String(row[aStatusIdx] || "").trim().toLowerCase() : "";
        if (statusVal === "withdrawn" && aTrIdx !== -1) {
          const tid = normalizeEmail(row[aTrIdx]);
          if (tid) withdrawnSet.add(tid);
        }
      }
    }

    const subValuesRaw = submissionsRes.values || [];
    const targetSubmissionIds = [];
    const targetTraineeKeys = new Set();
    if (subValuesRaw.length > 1) {
      const sHeaders = subValuesRaw[0].map(normalizeHeader);
      const sIdIdx = getHeaderIndex(sHeaders, ["submission id", "submission_id", "id"]);
      const sTrIdx = getHeaderIndex(sHeaders, ["trainee id", "trainee_id", "trainee email", "user email", "user_email"]);
      for (let i = 1; i < subValuesRaw.length; i++) {
        const row = subValuesRaw[i];
        const sid = sIdIdx !== -1 ? String(row[sIdIdx] || "").trim() : "";
        const tid = sTrIdx !== -1 ? normalizeEmail(row[sTrIdx]) : "";
        if (tid && withdrawnSet.has(tid)) continue;
        if (sid) targetSubmissionIds.push(sid);
        if (tid) targetTraineeKeys.add(tid);
      }
    }

    // 3. Fetch only relevant responses and trainee profiles in parallel
    const traineeKeyArr = Array.from(targetTraineeKeys);
    const [responsesRes, traineeRes] = await Promise.all([
      targetSubmissionIds.length > 0
        ? fetchTableAsMatrix(env, "FB_RESPONSES", feedbackSpreadsheetId, {
            whereSql: 'WHERE "submission_id" = ANY($1::text[])',
            params: [targetSubmissionIds]
          })
        : Promise.resolve({ values: [] }),
      traineeKeyArr.length > 0
        ? fetchTableAsMatrix(env, "TRAINEE_PROFILE", coreSpreadsheetId, {
            columns: '"trainee id", "trainee email"',
            whereSql: 'WHERE LOWER(TRIM("trainee id")) = ANY($1::text[]) OR LOWER(TRIM("trainee email")) = ANY($1::text[])',
            params: [traineeKeyArr]
          })
        : Promise.resolve({ values: [] })
    ]);

    // Build trainee id -> email map
    const traineeEmailMap = {};
    const trValues = traineeRes.values || [];
    if (trValues.length > 1) {
      const trHeaders = trValues[0].map(normalizeHeader);
      const trEmailIdx = getHeaderIndex(trHeaders, ["trainee email", "trainee_email", "email"]);
      const trIdIdx = getHeaderIndex(trHeaders, ["trainee id", "trainee_id", "id"]);
      for (let i = 1; i < trValues.length; i++) {
        const row = trValues[i];
        const email = trEmailIdx !== -1 ? normalizeEmail(row[trEmailIdx]) : "";
        const tid = trIdIdx !== -1 ? normalizeEmail(row[trIdIdx]) : "";
        if (email) {
          if (tid) traineeEmailMap[tid] = email;
          traineeEmailMap[email] = email;
        }
      }
    }

    // Parse questions: formId -> array of questions
    const questionsByForm = {};
    const qValues = questionsRes.values || [];
    if (qValues.length > 1) {
      const qHeaders = qValues[0].map(normalizeHeader);
      const qFormIdIdx = getHeaderIndex(qHeaders, ["form id", "form_id"]);
      const qIdIdx = getHeaderIndex(qHeaders, ["question id", "question_id", "id"]);
      const qTextIdx = getHeaderIndex(qHeaders, ["question text", "question_text", "text"]);
      const qTypeIdx = getHeaderIndex(qHeaders, ["question type", "question_type", "type"]);
      const qOptionsIdx = getHeaderIndex(qHeaders, ["options"]);
      const qSortIdx = getHeaderIndex(qHeaders, ["sort order", "sort_order"]);

      for (let i = 1; i < qValues.length; i++) {
        const row = qValues[i];
        const fid = qFormIdIdx !== -1 ? String(row[qFormIdIdx] || "").trim() : "";
        const qid = qIdIdx !== -1 ? String(row[qIdIdx] || "").trim() : "";
        if (!fid || !qid) continue;

        if (!questionsByForm[fid]) questionsByForm[fid] = [];
        questionsByForm[fid].push({
          questionId: qid,
          text: qTextIdx !== -1 ? String(row[qTextIdx] || "").trim() : qid,
          type: qTypeIdx !== -1 ? String(row[qTypeIdx] || "text").trim().toLowerCase() : "text",
          options: qOptionsIdx !== -1 ? String(row[qOptionsIdx] || "").trim() : "",
          sortOrder: qSortIdx !== -1 ? Number(row[qSortIdx] || 0) : 0
        });
      }

      for (const fid in questionsByForm) {
        questionsByForm[fid].sort((a, b) => a.sortOrder - b.sortOrder);
      }
    }

    // Parse submissions: mappingId -> array of { submissionId, traineeEmail }
    const submissionsByMapping = {};
    const submissionIdToEmail = {};
    const subValues = submissionsRes.values || [];
    if (subValues.length > 1) {
      const subHeaders = subValues[0].map(normalizeHeader);
      const subIdIdx = getHeaderIndex(subHeaders, ["submission id", "submission_id", "id"]);
      const subMapIdx = getHeaderIndex(subHeaders, ["mapping id", "mapping_id"]);
      const subTraineeIdx = getHeaderIndex(subHeaders, ["trainee id", "trainee_id", "trainee email", "user email", "user_email"]);
      const subTimeIdx = getHeaderIndex(subHeaders, ["submitted at", "submitted_at", "timestamp", "created at"]);

      for (let i = 1; i < subValues.length; i++) {
        const row = subValues[i];
        const subId = subIdIdx !== -1 ? String(row[subIdIdx] || "").trim() : "";
        const mid = subMapIdx !== -1 ? String(row[subMapIdx] || "").trim() : "";
        const rawTrainee = subTraineeIdx !== -1 ? String(row[subTraineeIdx] || "").trim() : "";
        const cleanTrainee = normalizeEmail(rawTrainee);
        const resolvedEmail = traineeEmailMap[cleanTrainee] || cleanTrainee || rawTrainee;
        if ((cleanTrainee && withdrawnSet.has(cleanTrainee)) || (resolvedEmail && withdrawnSet.has(normalizeEmail(resolvedEmail)))) {
          continue;
        }
        const submittedAt = subTimeIdx !== -1 ? String(row[subTimeIdx] || "").trim() : "";

        if (subId && mid) {
          if (!submissionsByMapping[mid]) submissionsByMapping[mid] = [];
          submissionsByMapping[mid].push({ submissionId: subId, email: resolvedEmail, submittedAt });
          submissionIdToEmail[subId] = { email: resolvedEmail, submittedAt };
        }
      }
    }

    // Parse responses: submissionId -> questionId -> answer_value
    const responsesBySubmission = {};
    const respValues = responsesRes.values || [];
    if (respValues.length > 1) {
      const respHeaders = respValues[0].map(normalizeHeader);
      const respSubIdIdx = getHeaderIndex(respHeaders, ["submission id", "submission_id"]);
      const respQIdIdx = getHeaderIndex(respHeaders, ["question id", "question_id"]);
      const respAnsIdx = getHeaderIndex(respHeaders, ["answer_value", "answer value", "answer"]);

      for (let i = 1; i < respValues.length; i++) {
        const row = respValues[i];
        const subId = respSubIdIdx !== -1 ? String(row[respSubIdIdx] || "").trim() : "";
        const qid = respQIdIdx !== -1 ? String(row[respQIdIdx] || "").trim() : "";
        const val = respAnsIdx !== -1 ? row[respAnsIdx] : "";
        if (!subId || !qid) continue;

        if (!responsesBySubmission[subId]) responsesBySubmission[subId] = {};
        responsesBySubmission[subId][qid] = val;
      }
    }

    // 3. Assemble survey rounds with aggregated questions
    const rounds = targetMappings.map((m) => {
      const mappingSubs = submissionsByMapping[m.mappingId] || [];
      const formQuestions = questionsByForm[m.formId] || [];
      const questions = formQuestions.map((q) => aggregateQuestion(q, mappingSubs, responsesBySubmission));

      return {
        mappingId: m.mappingId,
        formId: m.formId,
        formTitle: m.formTitle,
        submittedCount: mappingSubs.length,
        questions
      };
    });

    return jsonResponse({
      success: true,
      data: {
        sectionId,
        rounds
      }
    });
  } catch (err) {
    return jsonResponse({ success: false, error: err.message || String(err) }, 500);
  }
}

function normalizeHeader(h) {
  return String(h || "").trim().toLowerCase();
}

function getHeaderIndex(headers, keys) {
  for (const key of keys) {
    const idx = headers.indexOf(key);
    if (idx !== -1) return idx;
  }
  return -1;
}

async function fetchTableAsMatrix(env, tableKey, spreadsheetId, queryOpts = {}) {
  const source = getTableSource(env, tableKey);
  if (source === "psql") {
    const psqlName = getTablePsqlName(env, tableKey);
    const cols = queryOpts.columns || "*";
    const whereSql = queryOpts.whereSql ? ` ${queryOpts.whereSql}` : "";
    const params = Array.isArray(queryOpts.params) ? queryOpts.params : [];
    const result = await queryPostgres(env, `SELECT ${cols} FROM ${quoteIdentifierPath(psqlName)}${whereSql}`, params);
    if (result.error) throw new Error(result.error);
    const rows = result.rows || [];
    if (rows.length === 0) return { values: [] };
    const headers = Object.keys(rows[0]);
    const values = [headers];
    for (const row of rows) {
      values.push(headers.map(h => row[h]));
    }
    return { values };
  } else {
    const sheetName = getTableSheetName(env, tableKey);
    if (!sheetName || !spreadsheetId) return { values: [] };
    return getSheetValues(env, spreadsheetId, `${quoteSheetName(sheetName)}!A:ZZ`).catch(() => ({ values: [] }));
  }
}
