import { psqlFindOne, psqlSelectRows, eqTrimLower, quoteTableForKey } from "../psql-adapter.js";
import { queryPostgres } from "../postgres.js";
import { cleanEmail, parsePsqlVietnamDate, formatVietnamDateDdMmmYyyy, isPsql } from "./repo-utils.js";
import { parseSectionDateSlots } from "../ics-builder.js";

export async function getSectionPsql(env, sectionId) {
  return psqlFindOne(env, "SECTION", { "section id": String(sectionId || "").trim() });
}

export async function listSectionsPsql(env, options = {}) {
  return psqlSelectRows(env, "SECTION", {
    limit: options.limit || 500,
    orderBy: options.orderBy || [{ column: "section id", direction: "DESC" }]
  });
}

export async function getCoursePsql(env, courseId) {
  return psqlFindOne(env, "COURSE_MASTER", { "course id": String(courseId || "").trim() });
}

export async function getVenuePsql(env, venueId) {
  return psqlFindOne(env, "VENUE", { "facility id": String(venueId || "").trim() });
}

export async function getRegisteredSectionsForTraineePsql(env, email, options = {}) {
  const rows = await psqlSelectRows(env, "SECTION_ATTENDEE", {
    where: { "trainee id": eqTrimLower(cleanEmail(email)) },
    limit: options.limit || 500
  });
  return rows.filter(r => String(r["registration status"] || "").trim().toLowerCase() !== "withdrawn");
}

import { getUserType } from "../domain/trainee-classification.js";

export async function getSectionDetailsPsql(env, sectionId) {
  const section = await getSectionPsql(env, sectionId);
  if (!section) return null;
  const courseId = section["course id"] || section["course_id"] || "";
  const roomId = section["section room id"] || section["room id"] || section["room_id"] || "";
  const [course, venue] = await Promise.all([
    getCourseHelper(env, courseId),
    getVenueHelper(env, roomId)
  ]);
  return { section, course, venue };
}



export async function getTraineeSectionsPsql(env, email, options = {}) {
  const clean = cleanEmail(email);
  const userType = getUserType(clean);
  const previewAll = Boolean(options?.previewAll);

  const sections = await listSectionsPsql(env, options);
  const registrations = await getRegisteredSectionsForTraineePsql(env, clean, options);
  const registeredIds = new Set(registrations.map(r => String(r["section id"] || r["section_id"] || "").trim()));

  const SECTION_ALLOW_VIEW = ["registration open", "registration closed", "in progress", "registration ready"];
  const SECTION_ALLOW_REGISTRATION = ["registration open", "in progress", "registration ready"];

  const now = new Date();
  const visibleSections = [];
  const capacitySectionIds = [];

  for (const s of sections) {
    const sectionId = String(s["section id"] || s["section_id"] || "").trim();
    if (!sectionId) continue;

    const rawStatus = String(s["section status"] || s["status"] || "").toLowerCase().trim();
    if (!SECTION_ALLOW_VIEW.includes(rawStatus)) continue;

    if (!previewAll) {
      const sectionType = String(s["section type"] || s["section trainee type"] || s["section_type"] || "").toLowerCase().trim();
      let typeMatch = false;
      if (sectionType === "community") typeMatch = true;
      else if (userType === "Industry") typeMatch = sectionType === "industry";
      else if (userType === "Staff") typeMatch = sectionType === "eiu staff";
      else if (userType === "Student") typeMatch = sectionType === "student";
      if (!typeMatch) continue;
    }

    const maxParticipants = parseInt(s["no of participant"]) || 0;
    if (maxParticipants > 0) capacitySectionIds.push(sectionId);
    visibleSections.push({ s, sectionId, rawStatus, maxParticipants });
  }

  const activeCountMap = new Map();
  if (capacitySectionIds.length > 0) {
    const attendeeTable = quoteTableForKey(env, "SECTION_ATTENDEE");
    const countRes = await queryPostgres(
      env,
      `SELECT "section id" AS sid, COUNT(*)::int AS cnt
       FROM ${attendeeTable}
       WHERE "section id" = ANY($1::text[])
         AND COALESCE(LOWER(TRIM("registration status")), '') <> 'withdrawn'
       GROUP BY "section id"`,
      [capacitySectionIds]
    );
    for (const row of countRes.rows || []) {
      activeCountMap.set(String(row.sid || "").trim(), Number(row.cnt || 0));
    }
  }

  const data = [];
  for (const { s, sectionId, rawStatus, maxParticipants } of visibleSections) {
    const startReg = parsePsqlVietnamDate(s["date start registration"] || s["start_reg"] || "", "2000-01-01T00:00:00Z", false);
    const endReg = parsePsqlVietnamDate(s["date end registration"] || s["end_reg"] || "", "2099-12-31T23:59:59Z", true);
    const isRegistered = registeredIds.has(sectionId);

    let displayStatus = "";
    const currentCount = maxParticipants > 0 ? (activeCountMap.get(sectionId) || 0) : null;

    if (isRegistered) displayStatus = "Registered";
    else if (now < startReg) {
      const dateStr = formatVietnamDateDdMmmYyyy(startReg);
      displayStatus = dateStr ? `Upcoming • Opens ${dateStr}` : "Upcoming • Opens soon";
    }
    else if (now > endReg) displayStatus = "Missed";
    else if (SECTION_ALLOW_REGISTRATION.includes(rawStatus)) {
      if (maxParticipants > 0 && currentCount >= maxParticipants) {
        displayStatus = "Section Full";
      } else {
        displayStatus = "Open for registration";
      }
    }
    else displayStatus = "Registration Closed";

    data.push({
      id: sectionId,
      name: String(s["section name en"] || s["name_en"] || sectionId),
      date: String(s["section date"] || s["date"] || "N/A").replace(/\n/g, "<br>"),
      venue: String(s["section venue"] || s["venue"] || ""),
      status: displayStatus,
      isRegistered,
      maxParticipants,
      currentCount
    });
  }

  return { userType, registeredCount: registeredIds.size, data };
}

export async function getTraineeActiveSectionsPsql(env, email, options = {}) {
  const clean = cleanEmail(email);
  const previewAll = Boolean(options?.previewAll);
  const registrations = await getRegisteredSectionsForTraineePsql(env, clean, options);
  const registeredIds = new Set(registrations.map(r => String(r["section id"] || r["section_id"] || "").trim()));
  
  if (!previewAll && registeredIds.size === 0) {
    return { registeredCount: 0, data: [] };
  }
  
  const sections = await listSectionsPsql(env, options);
  const allowedStatuses = previewAll
    ? new Set(["registration open", "registration closed", "in progress", "registration ready", "post training evaluation"])
    : new Set(["registration open", "registration closed", "in progress", "post training evaluation"]);
  const matchedSections = [];
  const courseIds = new Set();

  for (const s of sections) {
    const sectionId = String(s["section id"] || s["section_id"] || "").trim();
    if (!sectionId || (!previewAll && !registeredIds.has(sectionId))) continue;
    const rawStatus = String(s["section status"] || s["status"] || "").toLowerCase().trim();
    if (!allowedStatuses.has(rawStatus)) continue;
    const courseId = String(s["course id"] || s["course_id"] || "").trim();
    if (courseId) courseIds.add(courseId);
    matchedSections.push({ s, sectionId, courseId });
  }

  const courseMap = new Map();
  if (courseIds.size > 0 && isPsql(env, "COURSE_MASTER")) {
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

  const activeSections = [];
  for (const { s, sectionId, courseId } of matchedSections) {
    const sectionName = s["section name en"] || s["name_en"] || "";
    let courseName = courseId || sectionId;
    if (courseId) {
      const course = courseMap.get(courseId) || (isPsql(env, "COURSE_MASTER") ? null : await getCourseHelper(env, courseId));
      if (course) {
        courseName = course["course name en"] || course["course name"] || courseName;
      }
    }
    
    activeSections.push({
      sectionId,
      courseName: sectionName || courseName || sectionId,
      status: s["section status"] || s["status"] || "Unknown",
      date: String(s["section date"] || s["date"] || "N/A").replace(/\n/g, "<br>")
    });
  }
  
  return { registeredCount: registeredIds.size, data: activeSections };
}

export async function getCourseHelper(env, courseId) {
  if (!courseId) return null;
  if (isPsql(env, "COURSE_MASTER")) {
    return getCoursePsql(env, courseId);
  }
  try {
    const spreadsheetId = env.GOOGLE_SHEET_ID_CORE;
    if (!spreadsheetId) return null;
    const { getSheetValues } = await import("../google-sheets.js");
    const { getTableSheetName } = await import("../data-source.js");
    const sheetName = getTableSheetName(env, "COURSE_MASTER") || "pdc_course master list";
    const result = await getSheetValues(env, spreadsheetId, `${sheetName}!A:ZZ`);
    const values = result.values || [];
    if (values.length < 1) return null;
    const headers = values[0].map(h => String(h || "").toLowerCase().trim());
    const courseIdIdx = headers.indexOf("course id");
    if (courseIdIdx === -1) return null;
    const row = values.slice(1).find(r => String(r[courseIdIdx] || "").trim() === String(courseId).trim());
    if (!row) return null;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? "";
    });
    return obj;
  } catch (e) {
    console.error("Failed to fetch course from GSheet", e);
    return null;
  }
}

export async function getVenueHelper(env, venueId) {
  if (!venueId) return null;
  if (isPsql(env, "VENUE")) {
    return getVenuePsql(env, venueId);
  }
  try {
    const spreadsheetId = env.GOOGLE_SHEET_ID_CORE;
    if (!spreadsheetId) return null;
    const { getSheetValues } = await import("../google-sheets.js");
    const { getTableSheetName } = await import("../data-source.js");
    const sheetName = getTableSheetName(env, "VENUE") || "pdc-room lab management";
    const result = await getSheetValues(env, spreadsheetId, `${sheetName}!A:ZZ`);
    const values = result.values || [];
    if (values.length < 1) return null;
    const headers = values[0].map(h => String(h || "").toLowerCase().trim());
    const facilityIdIdx = headers.indexOf("facility id") !== -1 ? headers.indexOf("facility id") : headers.indexOf("room id");
    if (facilityIdIdx === -1) return null;
    const row = values.slice(1).find(r => String(r[facilityIdIdx] || "").trim() === String(venueId).trim());
    if (!row) return null;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] ?? "";
    });
    return obj;
  } catch (e) {
    console.error("Failed to fetch venue from GSheet", e);
    return null;
  }
}

/**
 * Determines whether a section has already ended (status or latest scheduled date < today in Asia/Ho_Chi_Minh).
 */
export async function isSectionEndedPsql(env, section) {
  if (!section || typeof section !== "object") return false;
  const rawStatus = String(section["section status"] || section["status"] || "").trim().toLowerCase();
  if (["completed", "post training evaluation", "cancelled"].includes(rawStatus)) {
    return true;
  }

  const sectionId = String(section["section id"] || section["section_id"] || "").trim();
  const vnTodayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
  const todayVnEndMs = parsePsqlVietnamDate(vnTodayStr, "", false)?.getTime() || Date.now();

  if (sectionId && isPsql(env, "CHECKIN_PLAN")) {
    try {
      const planTable = quoteTableForKey(env, "CHECKIN_PLAN");
      const planRes = await queryPostgres(
        env,
        `SELECT "checkin date" FROM ${planTable} WHERE "section id" = $1`,
        [sectionId]
      );
      let maxSlotMs = 0;
      for (const row of planRes.rows || []) {
        const val = row["checkin date"];
        if (!val) continue;
        let d = null;
        if (val instanceof Date) {
          d = val;
        } else {
          d = parsePsqlVietnamDate(String(val), "", false);
        }
        if (d && !Number.isNaN(d.getTime())) {
          const vnDateStr = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Ho_Chi_Minh",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
          }).format(d);
          const dayStart = parsePsqlVietnamDate(vnDateStr, "", false)?.getTime() || 0;
          if (dayStart > maxSlotMs) maxSlotMs = dayStart;
        }
      }
      if (maxSlotMs > 0) {
        return maxSlotMs < todayVnEndMs;
      }
    } catch (err) {
      console.warn("isSectionEndedPsql CHECKIN_PLAN check note:", err.message);
    }
  }

  const rawSectionDate = String(section["section date"] || section["date"] || "").trim();
  if (rawSectionDate) {
    const slots = parseSectionDateSlots(rawSectionDate);
    if (slots.length > 0) {
      const nowMs = Date.now();
      return slots.every((s) => Number(s.endMs || 0) > 0 && Number(s.endMs) < nowMs);
    }
  }

  return false;
}
