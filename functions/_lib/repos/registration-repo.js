import { psqlFindOne, psqlInsertRow, psqlSelectRows, eqTrimLower, quoteTableForKey } from "../psql-adapter.js";
import { queryPostgres, withPostgresTransaction } from "../postgres.js";
import { cleanEmail, formatVietnamDateTime, nowVietnamLocal, parsePsqlVietnamDate, calculateSlotEndTimestamp } from "./repo-utils.js";
import { getSectionPsql, getSectionDetailsPsql } from "./section-repo.js";
import { getUserType } from "../domain/trainee-classification.js";
import { listCheckinPlansForSectionPsql, listCheckinLogsForTraineePsql } from "./checkin-repo.js";
import { listFeedbackFormsForSectionPsql, getFeedbackSubmissionPsql } from "./feedback-repo.js";
import { getTraineeProfilePsql } from "./trainee-profile-repo.js";

// Fields that must be non-empty for a profile to be considered complete.
const REQUIRED_PROFILE_FIELDS = [
  "trainee full name",
  "trainee gender",
  "trainee phone",
  "trainee organization new",
  "trainee position"
];

function isProfileComplete(row) {
  if (!row) return false;
  return REQUIRED_PROFILE_FIELDS.every(f => String(row[f] || "").trim() !== "");
}

function isNotWithdrawn(row) {
  return String(row?.["registration status"] || "").trim().toLowerCase() !== "withdrawn";
}

export async function getRegistrationPsql(env, email, sectionId, options = {}) {
  const clean = cleanEmail(email);
  const sid = String(sectionId || "").trim();
  const row = await psqlFindOne(env, "SECTION_ATTENDEE", {
    "trainee id": eqTrimLower(clean),
    "section id": sid
  }, options);
  if (!row) return null;
  if (!options.includeWithdrawn && !isNotWithdrawn(row)) return null;
  return row;
}

export async function listRegistrationsForTraineePsql(env, email, options = {}) {
  const rows = await psqlSelectRows(env, "SECTION_ATTENDEE", {
    where: { "trainee id": eqTrimLower(cleanEmail(email)) },
    limit: options.limit || 500
  });
  return options.includeWithdrawn ? rows : rows.filter(isNotWithdrawn);
}

export async function listActiveRegistrationsForSectionPsql(env, sectionId, options = {}) {
  const rows = await psqlSelectRows(env, "SECTION_ATTENDEE", {
    where: { "section id": String(sectionId || "").trim() },
    limit: options.limit || 1000,
    bypassCache: options.bypassCache
  });
  return rows.filter(isNotWithdrawn);
}

export async function insertRegistrationPsql(env, email, sectionId, data = {}, options = {}) {
  const clean = cleanEmail(email);
  const sid = String(sectionId || "").trim();
  const existing = await getRegistrationPsql(env, clean, sid, { bypassCache: true });
  if (existing) return { action: "existing", row: existing, rowCount: 0 };
  
  const payload = {
    "section attendee id": data["section attendee id"] || `${sid}-${clean}`,
    "section id": sid,
    "trainee id": clean,
    "registered at": data["registered at"] || data["registered datetime"] || nowVietnamLocal()
  };
  if (data["section name"]) payload["section name"] = data["section name"];
  if (data["course id"]) payload["course id"] = data["course id"];
  
  return psqlInsertRow(env, "SECTION_ATTENDEE", payload, options);
}

export async function registerTraineeForSectionPsql(env, email, sectionId, dryRun = true, options = {}) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  const overrideCapacity = Boolean(options?.overrideCapacity);
  const overrideWindow = Boolean(options?.overrideWindow);
  
  const section = await getSectionPsql(env, safeSectionId);
  if (!section) {
    return { status: "Error", message: "Section not found", sectionId: safeSectionId, registered: false, googleUpdatedCells: 0 };
  }
  
  const isDup = await getRegistrationPsql(env, clean, safeSectionId, { bypassCache: true });
  if (isDup) {
    return { status: "Already Registered", message: "Already Registered", sectionId: safeSectionId, registered: true, duplicate: true, googleUpdatedCells: 0 };
  }

  // Capacity check
  const maxParticipants = parseInt(section["no of participant"]) || 0;
  if (maxParticipants > 0 && !overrideCapacity) {
    const activeRegistrations = await listActiveRegistrationsForSectionPsql(env, safeSectionId, { bypassCache: true });
    if (activeRegistrations.length >= maxParticipants) {
      return { 
        status: "Section Full", 
        message: "This section has reached its maximum participant limit.", 
        sectionId: safeSectionId, 
        registered: false, 
        googleUpdatedCells: 0 
      };
    }
  }

  // Profile completeness check — all mandatory fields must be filled.
  const profile = await getTraineeProfilePsql(env, clean);
  if (!isProfileComplete(profile)) {
    return {
      status: "Forbidden",
      message: "Please complete your profile before registering for a course. All mandatory fields (Full Name, Gender, Phone, Organization, Position) must be filled.",
      sectionId: safeSectionId,
      registered: false,
      googleUpdatedCells: 0
    };
  }
  
  const userType = getUserType(clean);
  const sectionType = String(section["section type"] || section["section trainee type"] || section["section_type"] || "").toLowerCase().trim();
  let typeMatch = false;
  if (sectionType === "community") typeMatch = true;
  else if (userType === "Industry") typeMatch = sectionType === "industry";
  else if (userType === "Staff") typeMatch = sectionType === "eiu staff";
  else if (userType === "Student") typeMatch = sectionType === "student";
  if (!typeMatch) {
    return { status: "Forbidden", message: `This section is not available for user type ${userType}.`, sectionId: safeSectionId, registered: false, googleUpdatedCells: 0 };
  }
  
  const rawStatus = String(section["section status"] || section["status"] || "").toLowerCase().trim();
  const startRegVal = section["date start registration"] || section["start_reg"];
  const endRegVal = section["date end registration"] || section["end_reg"];
  const startReg = parsePsqlVietnamDate(startRegVal, "2000-01-01T00:00:00Z", false);
  const endReg = parsePsqlVietnamDate(endRegVal, "2099-12-31T23:59:59Z", true);
  
  const now = new Date();
  const SECTION_ALLOW_REGISTRATION = ["registration open", "in progress", "registration ready"];
  const isOpenByStatus = SECTION_ALLOW_REGISTRATION.includes(rawStatus);
  const isOpenByDate = now >= startReg && now <= endReg;
  
  if (!overrideWindow && (!isOpenByStatus || !isOpenByDate)) {
    return {
      status: "Registration Closed",
      message: "This section is not currently open for registration.",
      sectionId: safeSectionId,
      registered: false,
      rawStatus,
      isOpenByStatus,
      isOpenByDate,
      googleUpdatedCells: 0
    };
  }
  
  let dbResult = null;
  if (!dryRun) {
    const secTable = quoteTableForKey(env, "SECTION");
    const attTable = quoteTableForKey(env, "SECTION_ATTENDEE");
    const txResult = await withPostgresTransaction(env, async (client) => {
      const lockRes = await client.query(
        `SELECT "no of participant", "section name en", "course id" FROM ${secTable} WHERE "section id" = $1 FOR UPDATE`,
        [safeSectionId]
      );
      const lockedSec = lockRes.rows?.[0] || section;
      const lockedMax = parseInt(lockedSec["no of participant"]) || 0;

      const dupRes = await client.query(
        `SELECT "section attendee id", "registration status" FROM ${attTable} WHERE LOWER(TRIM("trainee id")) = $1 AND "section id" = $2 LIMIT 1`,
        [clean, safeSectionId]
      );
      const existingRow = dupRes.rows?.[0];
      if (existingRow && isNotWithdrawn(existingRow)) {
        return { earlyReturn: { status: "Already Registered", message: "Already Registered", sectionId: safeSectionId, registered: true, duplicate: true, googleUpdatedCells: 0 } };
      }

      if (lockedMax > 0 && !overrideCapacity) {
        const cntRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM ${attTable} WHERE "section id" = $1 AND COALESCE(LOWER(TRIM("registration status")), '') <> 'withdrawn'`,
          [safeSectionId]
        );
        if (Number(cntRes.rows?.[0]?.cnt || 0) >= lockedMax) {
          return {
            earlyReturn: {
              status: "Section Full",
              message: "This section has reached its maximum participant limit.",
              sectionId: safeSectionId,
              registered: false,
              googleUpdatedCells: 0
            }
          };
        }
      }

      const attendeeId = existingRow?.["section attendee id"] || `${safeSectionId}-${clean}`;
      const secName = lockedSec["section name en"] || section["name_en"] || "";
      const cId = lockedSec["course id"] || section["course_id"] || "";
      const regAt = nowVietnamLocal();

      const insRes = await client.query(
        `INSERT INTO ${attTable} ("section attendee id", "section id", "trainee id", "registered at", "section name", "course id", "registration status")
         VALUES ($1, $2, $3, $4, $5, $6, 'Registered')
         ON CONFLICT ("section attendee id") DO UPDATE SET
           "registration status" = 'Registered',
           "registered at" = EXCLUDED."registered at",
           "section name" = EXCLUDED."section name",
           "course id" = EXCLUDED."course id"
         RETURNING *`,
        [attendeeId, safeSectionId, clean, regAt, secName, cId]
      );
      return { rowCount: insRes.rowCount || 1, row: insRes.rows?.[0] || null };
    });

    if (txResult?.earlyReturn) return txResult.earlyReturn;
    dbResult = txResult;
  }
  
  return {
    status: "Success",
    message: dryRun ? "Dry run OK. No registration row was appended." : "Success",
    sectionId: safeSectionId,
    traineeEmail: clean,
    registered: !dryRun,
    dryRun,
    updatedFields: ["section attendee id", "section id", "section name", "course id", "trainee id", "registered datetime"],
    updatedCellCount: 6,
    googleUpdatedCells: dbResult ? 1 : 0,
    section
  };
}

export async function getTraineeHistoryPsql(env, email, options = {}) {
  const clean = cleanEmail(email);

  const registrations = await listRegistrationsForTraineePsql(env, clean, options);
  if (registrations.length === 0) {
    return { count: 0, data: [] };
  }

  const sectionIds = [...new Set(
    registrations.map(r => String(r["section id"] || r["section_id"] || "").trim()).filter(Boolean)
  )];
  if (sectionIds.length === 0) {
    return { count: 0, data: [] };
  }

  const secTable = quoteTableForKey(env, "SECTION");
  const planTable = quoteTableForKey(env, "CHECKIN_PLAN");
  const logTable = quoteTableForKey(env, "CHECKIN_LOG");
  const sfTable = quoteTableForKey(env, "FB_SECTIONFORMS");

  const secRes = await queryPostgres(env, `SELECT * FROM ${secTable} WHERE "section id" = ANY($1::text[])`, [sectionIds]);
  const planRes = await queryPostgres(env, `SELECT "section id", "checkin slot id", "checkin date", "checkin valid to" FROM ${planTable} WHERE "section id" = ANY($1::text[])`, [sectionIds]);
  const logRes = await queryPostgres(env, `SELECT DISTINCT cl."section id", cl."checkin slot id" FROM ${logTable} cl INNER JOIN ${planTable} cp ON cp."section id" = cl."section id" AND cp."checkin slot id" = cl."checkin slot id" WHERE LOWER(TRIM(cl."trainee id")) = $1 AND cl."section id" = ANY($2::text[])`, [clean, sectionIds]);
  const sfRes = await queryPostgres(env, `SELECT * FROM ${sfTable} WHERE "section id" = ANY($1::text[])`, [sectionIds]);

  const sectionMap = new Map();
  const courseIds = new Set();
  for (const s of secRes.rows || []) {
    const sid = String(s["section id"] || s["section_id"] || "").trim();
    if (!sid) continue;
    sectionMap.set(sid, s);
    const cid = String(s["course id"] || s["course_id"] || "").trim();
    if (cid) courseIds.add(cid);
  }

  const courseMap = new Map();
  if (courseIds.size > 0) {
    const courseTable = quoteTableForKey(env, "COURSE_MASTER");
    const cRes = await queryPostgres(
      env,
      `SELECT "course id", "course name en", "course name" FROM ${courseTable} WHERE "course id" = ANY($1::text[])`,
      [Array.from(courseIds)]
    );
    for (const c of cRes.rows || []) {
      courseMap.set(String(c["course id"] || "").trim(), c);
    }
  }

  const plansBySec = new Map();
  for (const p of planRes.rows || []) {
    const sid = String(p["section id"] || p["section_id"] || "").trim();
    if (!sid) continue;
    if (!plansBySec.has(sid)) plansBySec.set(sid, []);
    plansBySec.get(sid).push(p);
  }

  const logCountBySec = new Map();
  for (const l of logRes.rows || []) {
    const sid = String(l["section id"] || l["section_id"] || "").trim();
    if (!sid) continue;
    logCountBySec.set(sid, (logCountBySec.get(sid) || 0) + 1);
  }

  const formsBySec = new Map();
  const mappingIds = new Set();
  for (const f of sfRes.rows || []) {
    const sid = String(f["section id"] || f["section_id"] || "").trim();
    if (!sid) continue;
    if (!formsBySec.has(sid)) formsBySec.set(sid, []);
    formsBySec.get(sid).push(f);
    const mid = String(f["id"] || f["mapping id"] || f["mapping_id"] || "").trim();
    if (mid) mappingIds.add(mid);
  }

  const submittedKeySet = new Set();
  if (mappingIds.size > 0) {
    const subTable = quoteTableForKey(env, "FB_SUBMISSIONS");
    const subRes = await queryPostgres(
      env,
      `SELECT "form_id", "mapping_id" FROM ${subTable} WHERE LOWER(TRIM("trainee_id")) = $1 AND "mapping_id" = ANY($2::text[])`,
      [clean, Array.from(mappingIds)]
    );
    for (const sub of subRes.rows || []) {
      const fid = String(sub.form_id || "").trim();
      const mid = String(sub.mapping_id || "").trim();
      if (fid && mid) submittedKeySet.add(`${fid}::${mid}`);
    }
  }

  const data = [];
  for (const reg of registrations) {
    const sectionId = String(reg["section id"] || reg["section_id"] || "").trim();
    if (!sectionId) continue;

    const section = sectionMap.get(sectionId);
    if (!section) continue;

    const cid = String(section["course id"] || section["course_id"] || "").trim();
    const course = cid ? courseMap.get(cid) : null;
    const courseName = course ? (course["course name en"] || course["course name"] || "") : "";
    const sectionNameEn = section["section name en"] || section["section name"] || courseName || sectionId;

    const plans = plansBySec.get(sectionId) || [];
    let maxCheckinEndTs = 0;
    for (const plan of plans) {
      const dateVal = plan["checkin date"] || plan["checkin_date"] || plan["date"] || "";
      const toVal = plan["checkin valid to"] || plan["checkin_valid_to"] || plan["valid to"] || plan["to"] || "";
      const ts = calculateSlotEndTimestamp(dateVal, toVal);
      if (ts > maxCheckinEndTs) maxCheckinEndTs = ts;
    }
    const logCount = logCountBySec.get(sectionId) || 0;
    const checkinText = `${logCount} / ${plans.length} (${plans.length > 0 ? Math.round((logCount / plans.length) * 100) : 0}%)`;

    const forms = formsBySec.get(sectionId) || [];
    let submittedCount = 0;
    for (const f of forms) {
      const formId = String(f["form id"] || f["form_id"] || "").trim();
      const mappingId = String(f["id"] || f["mapping id"] || f["mapping_id"] || "").trim();
      if (formId && mappingId && submittedKeySet.has(`${formId}::${mappingId}`)) {
        submittedCount++;
      }
    }
    const feedbackText = `${submittedCount} / ${forms.length} (${forms.length > 0 ? Math.round((submittedCount / forms.length) * 100) : 0}%)`;

    const regDateStr = reg["registered at"] || reg["registered datetime"] || reg["registered_at"] || "";
    let registeredAt = "N/A";
    if (regDateStr) {
      const parsedDate = parsePsqlVietnamDate(regDateStr, "", false);
      if (parsedDate && !Number.isNaN(parsedDate.getTime())) {
        registeredAt = formatVietnamDateTime(parsedDate);
      } else {
        const fallbackDate = new Date(regDateStr);
        registeredAt = Number.isNaN(fallbackDate.getTime()) ? String(regDateStr) : formatVietnamDateTime(fallbackDate);
      }
    }

    data.push({
      sectionId,
      sectionNameEn,
      status: section["section status"] || section["status"] || "Unknown",
      sectionDate: section["section date"] || section["date"] || "N/A",
      dateStart: section["date start"] || section["date start section"] || section["start date"] || section["start_date"] || "",
      checkinEndTimestamp: maxCheckinEndTs,
      registeredAt,
      checkin: checkinText,
      assessment: "N/A",
      feedback: feedbackText,
      certIssued: reg["certificate status"] || reg["certificate_status"] || ""
    });
  }

  return { count: data.length, data };
}

/**
 * Soft-withdraw an active trainee registration from a section.
 * Sets "registration status" = 'Withdrawn' so history/audit rows stay intact.
 */
export async function withdrawRegistrationPsql(env, email, sectionId) {
  const clean = cleanEmail(email);
  const safeSectionId = String(sectionId || "").trim();
  if (!clean || !safeSectionId) {
    return { removed: false, reason: "missing_params" };
  }

  const attTable = quoteTableForKey(env, "SECTION_ATTENDEE");
  const existingRes = await queryPostgres(
    env,
    `SELECT "section attendee id", "registration status"
     FROM ${attTable}
     WHERE "section id" = $1
       AND LOWER(TRIM("trainee id")) = $2
       AND COALESCE(LOWER(TRIM("registration status")), '') <> 'withdrawn'
     LIMIT 1`,
    [safeSectionId, clean]
  );

  const row = existingRes.rows?.[0];
  if (!row) {
    return { removed: false, reason: "not_found", sectionId: safeSectionId, traineeEmail: clean };
  }

  const updateRes = await queryPostgres(
    env,
    `UPDATE ${attTable}
     SET "registration status" = 'Withdrawn'
     WHERE "section attendee id" = $1`,
    [row["section attendee id"]]
  );

  return {
    removed: (updateRes.rowCount || 0) > 0,
    sectionId: safeSectionId,
    traineeEmail: clean,
    attendeeId: row["section attendee id"],
    previousStatus: row["registration status"] || "Registered"
  };
}
