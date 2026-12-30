import { psqlFindOne, psqlInsertRow, psqlSelectRows, psqlUpdateRows, quoteTableForKey } from "../psql-adapter.js";
import { cleanEmail, objectPick } from "./repo-utils.js";
import { queryPostgres } from "../postgres.js";
import { getUserInfo } from "../user-roles.js";
import { isEiuOrganization } from "../auth/role-assignment-service.js";
import { resolveOrganizationNameByIdPsql } from "./organization-repo.js";

/**
 * Resolve client access context:
 * Checks pdc_client_contract_info, pdc_user_roles (assigned company), pdc_inquiry management,
 * and @eiu.edu.vn domain default.
 */
export async function resolveClientAccessContextPsql(env, email) {
  const clean = cleanEmail(email);
  if (!clean) return null;

  // 1. Assigned company and client scope in pdc_user_roles (highest priority for client management)
  const userInfo = await getUserInfo(env, clean);
  if (userInfo && (userInfo.companyId || userInfo.clientScope || userInfo.roles?.includes("client") || userInfo.role === "client")) {
    let companyId = userInfo.companyId || (clean.endsWith("@eiu.edu.vn") ? "EIU" : "");
    let companyName = userInfo.companyName || "";
    if (!companyName && companyId.toUpperCase() === "EIU") {
      companyName = "Eastern International University";
    } else if (companyId && (!companyName || companyName === companyId || /^pd_/i.test(companyName))) {
      const resolved = await resolveOrganizationNameByIdPsql(env, companyId).catch(() => null);
      if (resolved?.nameVn) companyName = resolved.nameVn;
    }
    let parsedScope = userInfo.clientScope;
    if (typeof parsedScope === "string") {
      try { parsedScope = JSON.parse(parsedScope); } catch (_) {}
    }
    if (companyId) {
      const resolvedIsEiu = isEiuOrganization(companyId, companyName);
      const sanitizedScope = (parsedScope && typeof parsedScope === "object")
        ? (resolvedIsEiu ? parsedScope : { ...parsedScope, departments: [] })
        : null;
      return {
        clientId: companyId,
        clientNameVn: companyName || companyId,
        clientNameEn: companyName || companyId,
        isEiu: resolvedIsEiu,
        clientScope: sanitizedScope,
        source: "roles",
        profile: {
          "client id": companyId,
          "client updater email": clean,
          "client name vn": companyName || companyId,
          "client name en": companyName || companyId,
          "tax code": "",
          "representative name vn": "",
          "representative position vn": ""
        }
      };
    }
  }

  // 2. Direct contract profile
  const directProfile = await psqlFindOne(env, "CLIENT_PROFILE", { "client updater email": clean });
  if (directProfile && directProfile["client id"]) {
    return {
      clientId: directProfile["client id"],
      clientNameVn: directProfile["client name vn"] || "",
      clientNameEn: directProfile["client name en"] || "",
      isEiu: String(directProfile["client id"]).toUpperCase() === "EIU" || clean.endsWith("@eiu.edu.vn"),
      clientScope: null,
      source: "contract",
      profile: directProfile
    };
  }

  // 3. Inquiry representative email
  try {
    const inqRes = await queryPostgres(env, `
      SELECT "client id", "client representative name"
      FROM public."pdc_inquiry management"
      WHERE LOWER(TRIM("client representative email")) = $1
      LIMIT 1
    `, [clean]);
    if (inqRes.rows && inqRes.rows.length > 0) {
      const row = inqRes.rows[0];
      const cid = row["client id"];
      // Lookup company name from oce_industry_list or PD-only verified orgs
      let cname = cid;
      const resolved = await resolveOrganizationNameByIdPsql(env, cid).catch(() => null);
      if (resolved?.nameVn) cname = resolved.nameVn;
      return {
        clientId: cid,
        clientNameVn: cname,
        clientNameEn: cname,
        isEiu: String(cid).toUpperCase() === "EIU" || clean.endsWith("@eiu.edu.vn"),
        clientScope: null,
        source: "inquiry",
        profile: {
          "client id": cid,
          "client updater email": clean,
          "client name vn": cname,
          "client name en": cname
        }
      };
    }
  } catch (_) {}

  // 4. EIU domain default: any @eiu.edu.vn user with client role defaults to EIU
  if (clean.endsWith("@eiu.edu.vn")) {
    return {
      clientId: "EIU",
      clientNameVn: "Trường Đại học Quốc tế Miền Đông",
      clientNameEn: "Eastern International University",
      isEiu: true,
      clientScope: null,
      source: "domain_eiu",
      profile: {
        "client id": "EIU",
        "client updater email": clean,
        "client name vn": "Trường Đại học Quốc tế Miền Đông",
        "client name en": "Eastern International University",
        "client address vn": "Đường Nam Kỳ Khởi Nghĩa, Phường Hòa Phú, TP. Thủ Dầu Một, Bình Dương",
        "client address en": "Nam Ky Khoi Nghia Street, Hoa Phu Ward, Thu Dau Mot City, Binh Duong"
      }
    };
  }

  return null;
}

export async function getClientProfilePsql(env, email) {
  const clean = cleanEmail(email);
  const direct = await psqlFindOne(env, "CLIENT_PROFILE", { "client updater email": clean });
  if (direct) return direct;

  // Fallback to resolved context
  const context = await resolveClientAccessContextPsql(env, clean);
  return context ? context.profile : null;
}

export async function updateClientProfilePsql(env, clientIdOrEmail, data = {}, options = {}) {
  const blocked = new Set([
    "client id", "client updater email"
  ]);
  const update = {};
  for (const [key, value] of Object.entries(data || {})) {
    const cleanKey = String(key || "").toLowerCase().trim();
    if (!blocked.has(cleanKey) && !cleanKey.startsWith("__")) update[cleanKey] = value;
  }
  const key = String(clientIdOrEmail || "").trim();
  const where = key.includes("@") ? { "client updater email": cleanEmail(key) } : { "client id": key };
  return psqlUpdateRows(env, "CLIENT_PROFILE", where, update, options);
}

export async function getClientInquiriesPsql(env, email, options = {}) {
  const clean = cleanEmail(email);
  const limit = Math.max(1, Math.min(Number(options.limit || 200), 1000));
  const table = quoteTableForKey(env, "CLIENT_INQUIRY");
  const res = await queryPostgres(
    env,
    `SELECT * FROM ${table}
     WHERE LOWER(TRIM("client representative email")) = $1
        OR LOWER(TRIM("internal requester")) = $1
     LIMIT $2`,
    [clean, limit]
  );
  return res.rows || [];
}

export async function updateClientInquiryPsql(env, inquiryId, data = {}, options = {}) {
  const blocked = new Set([
    "inquiry id", "client id", "bd incharge", "inquiry created datetime",
    "client representative", "client representative name", "client representative email", "internal requester"
  ]);
  const update = {};
  for (const [key, value] of Object.entries(data || {})) {
    const cleanKey = String(key || "").toLowerCase().trim();
    if (!blocked.has(cleanKey)) update[cleanKey] = value;
  }
  return psqlUpdateRows(env, "CLIENT_INQUIRY", { "inquiry id": String(inquiryId || "").trim() }, update, options);
}

export async function getClientInquiryPsql(env, inquiryId) {
  return psqlFindOne(env, "CLIENT_INQUIRY", { "inquiry id": String(inquiryId || "").trim() });
}

export async function insertClientInquiryPsql(env, data = {}, options = {}) {
  return psqlInsertRow(env, "CLIENT_INQUIRY", data, options);
}

/**
 * Get comprehensive trainee profiles for a client organization or EIU scope.
 * Supports:
 * - Corporate Clients: trainees matching client_id or enrolled in sections of client_id
 * - EIU Clients: trainees with @eiu.edu.vn or trainee organization id = EIU,
 *   grouped by Staff / Student, and by School / Department.
 */
export async function getClientTraineesPsql(env, email, options = {}) {
  const clean = cleanEmail(email);
  const context = await resolveClientAccessContextPsql(env, clean);
  if (!context) {
    return {
      ok: false,
      error: "Client access context not found.",
      clientInfo: null,
      summary: {},
      groups: { byType: {}, bySchool: {} },
      trainees: []
    };
  }

  const { clientId, clientNameVn, clientNameEn, isEiu } = context;
  const rawScope = context.clientScope;
  const clientScope = (rawScope && typeof rawScope === "object")
    ? (isEiu ? rawScope : { ...rawScope, departments: [] })
    : null;

  // 0. Resolve department IDs (e.g. T0001) to human-readable names ONLY for EIU clients
  let resolvedDepartments = [];
  if (isEiu && Array.isArray(clientScope?.departments) && clientScope.departments.length > 0) {
    const rawDepts = clientScope.departments.map((d) => String(d || "").trim()).filter(Boolean);
    const lowDepts = rawDepts.map((d) => d.toLowerCase());
    const lookup = new Map();
    try {
      const deptRes = await queryPostgres(
        env,
        `SELECT id::text AS id, name::text AS name, school_office_type::text AS school_office_type
         FROM public.setting_school_office
         WHERE LOWER(TRIM(id::text)) = ANY($1::text[])
            OR LOWER(TRIM(name::text)) = ANY($1::text[])`,
        [lowDepts]
      );
      (deptRes.rows || []).forEach((row) => {
        const entry = {
          id: String(row.id || "").trim(),
          name: String(row.name || row.id || "").trim(),
          type: String(row.school_office_type || "").trim()
        };
        if (entry.id) lookup.set(entry.id.toLowerCase(), entry);
        if (entry.name) lookup.set(entry.name.toLowerCase(), entry);
      });
    } catch (err) {
      console.warn("client-repo resolvedDepartments lookup note:", err?.message || err);
    }
    resolvedDepartments = rawDepts.map((raw) => lookup.get(raw.toLowerCase()) || { id: raw, name: raw, type: "" });
  }

  // 1. Fetch Trainees
  let traineesSql = "";
  let traineesParams = [];

  if (isEiu) {
    // EIU Scope: all trainees with @eiu.edu.vn or org id = 'EIU' or org name ILIKE '%Eastern International%' or '%Miền Đông%'
    traineesSql = `
      SELECT 
        t."trainee id" AS trainee_id,
        t."trainee email" AS email,
        t."trainee full name" AS full_name,
        t."trainee phone" AS phone,
        t."trainee gender" AS gender,
        t."trainee position" AS position,
        t."trainee organization id" AS organization_id,
        t."trainee organization new" AS organization_name,
        t."trainee type" AS raw_type,
        t."school"::text AS school_id,
        t."department"::text AS department_id,
        so.name AS school_name,
        so.school_office_type AS school_type,
        sp.program_function AS department_name,
        ti.school AS team_school,
        ti.position AS team_position
      FROM public.v_active_trainees t
      LEFT JOIN public.setting_school_office so 
        ON LOWER(TRIM(t."school"::text)) = LOWER(TRIM(so.id::text))
        OR LOWER(TRIM(t."school"::text)) = LOWER(TRIM(so.name::text))
      LEFT JOIN public.setting_school_program sp 
        ON LOWER(TRIM(t."department"::text)) = LOWER(TRIM(sp.id::text))
        OR LOWER(TRIM(t."department"::text)) = LOWER(TRIM(sp.program_function::text))
      LEFT JOIN public."Team Information" ti ON LOWER(TRIM(ti.email_id_key)) = LOWER(TRIM(t."trainee email"))
      WHERE LOWER(TRIM(t."trainee email")) LIKE '%@eiu.edu.vn'
         OR LOWER(TRIM(t."trainee organization id"::text)) = 'eiu'
         OR LOWER(TRIM(t."trainee organization new"::text)) ILIKE '%eastern international university%'
         OR LOWER(TRIM(t."trainee organization new"::text)) ILIKE '%miền đông%'
      ORDER BY t."trainee full name" ASC
    `;
  } else {
    // Corporate client scope: match organization ID or company name
    traineesSql = `
      SELECT DISTINCT
        t."trainee id" AS trainee_id,
        t."trainee email" AS email,
        t."trainee full name" AS full_name,
        t."trainee phone" AS phone,
        t."trainee gender" AS gender,
        t."trainee position" AS position,
        t."trainee organization id" AS organization_id,
        t."trainee organization new" AS organization_name,
        t."trainee type" AS raw_type,
        t."school"::text AS school_id,
        t."department"::text AS department_id,
        so.name AS school_name,
        so.school_office_type AS school_type,
        sp.program_function AS department_name,
        NULL AS team_school,
        NULL AS team_position
      FROM public.v_active_trainees t
      LEFT JOIN public.setting_school_office so 
        ON LOWER(TRIM(t."school"::text)) = LOWER(TRIM(so.id::text))
      LEFT JOIN public.setting_school_program sp 
        ON LOWER(TRIM(t."department"::text)) = LOWER(TRIM(sp.id::text))
      WHERE LOWER(TRIM(t."trainee organization id"::text)) = LOWER(TRIM($1))
         OR LOWER(TRIM(t."trainee organization new"::text)) = LOWER(TRIM($2))
         OR LOWER(TRIM(t."trainee organization new"::text)) = LOWER(TRIM($3))
      ORDER BY t."trainee full name" ASC
    `;
    traineesParams = [clientId, clientNameVn || clientId, clientNameEn || clientId];
  }

  const traineesRes = await queryPostgres(env, traineesSql, traineesParams);
  const rawTrainees = traineesRes.rows || [];

  // Helper for determining EIU Trainee Type (Staff vs Student)
  function resolveTraineeType(emailStr, rawTypeVal, posVal) {
    const cleanE = String(emailStr || "").toLowerCase().trim();
    if (cleanE.endsWith("@eiu.edu.vn")) {
      const studentRegex = /\.(bbs|sns|cit|set|mba)\d+@eiu\.edu\.vn$/;
      if (studentRegex.test(cleanE) || String(rawTypeVal).toLowerCase() === "student" || String(posVal).toLowerCase() === "student") {
        return "Student";
      }
      return "Staff";
    }
    return rawTypeVal || "Industry";
  }

  // 2. Fetch Section Enrollments & Courses for all retrieved trainees
  // Collect both email and trainee_id code since sa."trainee id" historically stores either email or code
  const traineeIdentifierSet = new Set();
  rawTrainees.forEach(r => {
    if (r.email) traineeIdentifierSet.add(String(r.email).toLowerCase().trim());
    if (r.trainee_id) traineeIdentifierSet.add(String(r.trainee_id).toLowerCase().trim());
  });
  const traineeIds = Array.from(traineeIdentifierSet);
  const warnings = [];
  let courseHistoryMap = new Map();

  // Map every identifier (email or code) to a canonical key per trainee so
  // SECTION_ATTENDEE (code or email) joins cleanly with CHECKIN_LOG / FB_SUBMISSIONS (email).
  const identToCanonical = new Map();
  rawTrainees.forEach(r => {
    const emailKey = String(r.email || "").toLowerCase().trim();
    const codeKey = String(r.trainee_id || "").toLowerCase().trim();
    const canonical = emailKey || codeKey;
    if (!canonical) return;
    if (emailKey) identToCanonical.set(emailKey, canonical);
    if (codeKey) identToCanonical.set(codeKey, canonical);
  });

  if (traineeIds.length > 0) {
    try {
      // 1. Fetch attendee registrations
      const regRes = await queryPostgres(env, `
        SELECT 
          LOWER(TRIM(sa."trainee id"::text)) AS trainee_id,
          LOWER(TRIM(sa."section id"::text)) AS section_id,
          COALESCE(NULLIF(sa."certificate file issued", ''), NULLIF(sa."cert file id", ''), '') AS certificate_link
        FROM public."pdc_section attendee management" sa
        WHERE LOWER(TRIM(sa."trainee id"::text)) = ANY($1::text[])
          AND COALESCE(LOWER(TRIM(sa."registration status"::text)), '') <> 'withdrawn'
      `, [traineeIds]);
      const attendeeRows = regRes.rows || [];

      // 2. Fetch section & course metadata for enrolled sections
      const enrolledSectionIds = Array.from(new Set(attendeeRows.map(r => r.section_id).filter(Boolean)));
      const sectionInfoMap = new Map();
      if (enrolledSectionIds.length > 0) {
        try {
          const secRes = await queryPostgres(env, `
            SELECT 
              LOWER(TRIM(sm."section id"::text)) AS section_id,
              COALESCE(NULLIF(sm."section name en", ''), sm."section id") AS section_name,
              sm."course id" AS course_id,
              COALESCE(NULLIF(cm."course name en", ''), cm."course name", sm."section name en", sm."course id") AS course_name,
              COALESCE(sm."section date"::text, '') AS learning_start,
              COALESCE(sm."section status", '') AS section_status
            FROM public."pdc_section management" sm
            LEFT JOIN public."pdc_course master list" cm
              ON LOWER(TRIM(cm."course id"::text)) = LOWER(TRIM(sm."course id"::text))
            WHERE LOWER(TRIM(sm."section id"::text)) = ANY($1::text[])
          `, [enrolledSectionIds]);
          (secRes.rows || []).forEach(s => sectionInfoMap.set(s.section_id, s));
        } catch (eSec) {
          console.warn("Notice: could not query section details:", eSec.message);
        }
      }

      // 3. Check-in slot plans & logs (elapsed/open slots only: checkin date <= today in Asia/Ho_Chi_Minh)
      const planCountMap = new Map();
      const logSlotsBySecAndTrainee = new Map();
      if (enrolledSectionIds.length > 0) {
        try {
          const planRes = await queryPostgres(env, `
            SELECT LOWER(TRIM("section id"::text)) AS sec_id, COUNT(*)::int AS total_slots
            FROM public."pdc_section checkin management"
            WHERE LOWER(TRIM("section id"::text)) = ANY($1::text[])
              AND "checkin date" IS NOT NULL
              AND "checkin date" <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            GROUP BY LOWER(TRIM("section id"::text))
          `, [enrolledSectionIds]);
          (planRes.rows || []).forEach(p => planCountMap.set(p.sec_id, Number(p.total_slots || 0)));

          const logRes = await queryPostgres(env, `
            SELECT
              LOWER(TRIM(cl."section id"::text)) AS sec_id,
              LOWER(TRIM(cl."trainee id"::text)) AS tr_id,
              TRIM(cl."checkin slot id"::text) AS slot_id
            FROM public."pdc_section checkin log" cl
            INNER JOIN public."pdc_section checkin management" cp
              ON LOWER(TRIM(cp."section id"::text)) = LOWER(TRIM(cl."section id"::text))
             AND TRIM(cp."checkin slot id"::text) = TRIM(cl."checkin slot id"::text)
            WHERE LOWER(TRIM(cl."section id"::text)) = ANY($1::text[])
              AND LOWER(TRIM(cl."trainee id"::text)) = ANY($2::text[])
              AND cp."checkin date" IS NOT NULL
              AND cp."checkin date" <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          `, [enrolledSectionIds, traineeIds]);
          (logRes.rows || []).forEach(l => {
            const canon = identToCanonical.get(l.tr_id) || l.tr_id;
            const key = `${l.sec_id}:${canon}`;
            if (!logSlotsBySecAndTrainee.has(key)) logSlotsBySecAndTrainee.set(key, new Set());
            if (l.slot_id) logSlotsBySecAndTrainee.get(key).add(l.slot_id);
          });
        } catch (eCheckin) {
          console.error("Error querying checkin logs:", eCheckin.message);
          warnings.push(`checkin_query: ${eCheckin.message}`);
        }
      }

      // 4. Feedback forms (active only) & submissions (join on sf."id")
      const formCountMap = new Map();
      const subMapsBySecAndTrainee = new Map();
      if (enrolledSectionIds.length > 0) {
        try {
          const formRes = await queryPostgres(env, `
            SELECT LOWER(TRIM(sf."section id"::text)) AS sec_id, COUNT(*)::int AS total_forms
            FROM public.pdc_fb_sectionforms sf
            LEFT JOIN public.pdc_fb_forms f
              ON TRIM(f.form_id::text) = TRIM(sf."form_id"::text)
            WHERE LOWER(TRIM(sf."section id"::text)) = ANY($1::text[])
              AND COALESCE(LOWER(TRIM(f.is_active::text)), 'true') <> 'false'
            GROUP BY LOWER(TRIM(sf."section id"::text))
          `, [enrolledSectionIds]);
          (formRes.rows || []).forEach(f => formCountMap.set(f.sec_id, Number(f.total_forms || 0)));

          const subRes = await queryPostgres(env, `
            SELECT
              LOWER(TRIM(sf."section id"::text)) AS sec_id,
              LOWER(TRIM(sub."trainee_id"::text)) AS tr_id,
              LOWER(TRIM(sub."mapping_id"::text)) AS mapping_id
            FROM public.pdc_fb_submissions sub
            INNER JOIN public.pdc_fb_sectionforms sf
              ON LOWER(TRIM(sf."id"::text)) = LOWER(TRIM(sub."mapping_id"::text))
            LEFT JOIN public.pdc_fb_forms f
              ON TRIM(f.form_id::text) = TRIM(sf."form_id"::text)
            WHERE LOWER(TRIM(sf."section id"::text)) = ANY($1::text[])
              AND LOWER(TRIM(sub."trainee_id"::text)) = ANY($2::text[])
              AND COALESCE(LOWER(TRIM(f.is_active::text)), 'true') <> 'false'
          `, [enrolledSectionIds, traineeIds]);
          (subRes.rows || []).forEach(s => {
            const canon = identToCanonical.get(s.tr_id) || s.tr_id;
            const key = `${s.sec_id}:${canon}`;
            if (!subMapsBySecAndTrainee.has(key)) subMapsBySecAndTrainee.set(key, new Set());
            if (s.mapping_id) subMapsBySecAndTrainee.get(key).add(s.mapping_id);
          });
        } catch (eFb) {
          console.error("Error querying feedback submissions:", eFb.message);
          warnings.push(`feedback_query: ${eFb.message}`);
        }
      }

      // 5. Combine into courseHistoryMap keyed by canonical trainee identifier
      const seenSecPerCanon = new Set();
      attendeeRows.forEach(att => {
        const canon = identToCanonical.get(att.trainee_id) || att.trainee_id;
        const sid = att.section_id;
        const dedupKey = `${canon}::${sid}`;
        if (seenSecPerCanon.has(dedupKey)) return;
        seenSecPerCanon.add(dedupKey);

        const sec = sectionInfoMap.get(sid) || {};
        const totalSlots = planCountMap.get(sid) || 0;
        const checkedSlots = Math.min(totalSlots, logSlotsBySecAndTrainee.get(`${sid}:${canon}`)?.size || 0);
        const totalSurveys = formCountMap.get(sid) || 0;
        const submittedSurveys = Math.min(totalSurveys, subMapsBySecAndTrainee.get(`${sid}:${canon}`)?.size || 0);

        const row = {
          trainee_id: canon,
          section_id: sid,
          section_name: sec.section_name || sid,
          course_id: sec.course_id || "",
          course_name: sec.course_name || sec.section_name || sid,
          learning_start: sec.learning_start || "",
          learning_end: "",
          section_status: sec.section_status || "",
          total_slots: totalSlots,
          checked_slots: checkedSlots,
          total_surveys: totalSurveys,
          submitted_surveys: submittedSurveys,
          certificate_link: att.certificate_link || ""
        };

        if (!courseHistoryMap.has(canon)) courseHistoryMap.set(canon, []);
        courseHistoryMap.get(canon).push(row);
      });
    } catch (e) {
      console.error("Error loading course history details for trainees:", e.message);
      warnings.push(`history_query: ${e.message}`);
    }
  }

  // 3. Transform & Aggregate Trainee Profiles
  let totalCheckedSlotsAll = 0;
  let totalSlotsAll = 0;
  let totalSurveysSubmittedAll = 0;
  let totalSurveysRequiredAll = 0;
  let totalEnrollmentsAll = 0;

  const byTypeGroups = {
    Staff: { count: 0, enrollments: 0, checkedSlots: 0, totalSlots: 0, surveysSubmitted: 0, surveysRequired: 0 },
    Student: { count: 0, enrollments: 0, checkedSlots: 0, totalSlots: 0, surveysSubmitted: 0, surveysRequired: 0 },
    Industry: { count: 0, enrollments: 0, checkedSlots: 0, totalSlots: 0, surveysSubmitted: 0, surveysRequired: 0 }
  };

  const bySchoolGroups = {};

  const trainees = rawTrainees
    .filter(r => {
      // Apply EIU clientScope if configured
      if (isEiu && clientScope) {
        const type = resolveTraineeType(r.email, r.raw_type, r.position);

        // 1. Trainee type filtering (support traineeTypes array or legacy traineeType string)
        const allowedTypes = Array.isArray(clientScope.traineeTypes) 
          ? clientScope.traineeTypes.map(t => String(t || "").toLowerCase().trim()).filter(Boolean)
          : (clientScope.traineeType && clientScope.traineeType.toLowerCase() !== "all" 
              ? [clientScope.traineeType.toLowerCase().trim()] 
              : []);

        if (allowedTypes.length > 0 && !allowedTypes.includes("all")) {
          if (!allowedTypes.includes(type.toLowerCase())) {
            return false;
          }
        }

        // 2. Department(s) filter: array or single schoolId
        const allowedDepts = Array.isArray(clientScope.departments) ? clientScope.departments : (clientScope.schoolId ? [clientScope.schoolId] : []);
        if (allowedDepts.length > 0) {
          const sName = String(r.school_name || r.team_school || "").toLowerCase().trim();
          const dName = String(r.department_name || "").toLowerCase().trim();
          const sId = String(r.school_id || "").toLowerCase().trim();
          const dId = String(r.department_id || "").toLowerCase().trim();

          const matched = allowedDepts.some(d => {
            const cleanD = String(d || "").toLowerCase().trim();
            if (!cleanD) return false;

            // Direct ID or exact normalized name match
            if (sId === cleanD || dId === cleanD) return true;
            if (sName.length > 0 && sName === cleanD) return true;
            if (dName.length > 0 && dName === cleanD) return true;
            return false;
          });

          if (!matched) return false;
        }
      }
      return true;
    })
    .map(r => {
    const emailKey = String(r.email || "").toLowerCase().trim();
    const codeKey = String(r.trainee_id || "").toLowerCase().trim();
    const listA = courseHistoryMap.get(emailKey) || [];
    const listB = (codeKey && codeKey !== emailKey) ? (courseHistoryMap.get(codeKey) || []) : [];
    const mergedCourses = [...listA];
    const seenSecs = new Set(listA.map(c => String(c.section_id || '')));
    listB.forEach(c => {
      const sId = String(c.section_id || '');
      if (!seenSecs.has(sId)) {
        seenSecs.add(sId);
        mergedCourses.push(c);
      }
    });
    const courses = mergedCourses;
    const type = resolveTraineeType(r.email, r.raw_type, r.position);

    let traineeCheckedSlots = 0;
    let traineeTotalSlots = 0;
    let traineeSurveysSub = 0;
    let traineeSurveysReq = 0;

    courses.forEach(c => {
      traineeCheckedSlots += Number(c.checked_slots || 0);
      traineeTotalSlots += Number(c.total_slots || 0);
      traineeSurveysSub += Number(c.submitted_surveys || 0);
      traineeSurveysReq += Number(c.total_surveys || 0);
    });

    totalEnrollmentsAll += courses.length;
    totalCheckedSlotsAll += traineeCheckedSlots;
    totalSlotsAll += traineeTotalSlots;
    totalSurveysSubmittedAll += traineeSurveysSub;
    totalSurveysRequiredAll += traineeSurveysReq;

    // Aggregate by Type
    if (byTypeGroups[type]) {
      byTypeGroups[type].count++;
      byTypeGroups[type].enrollments += courses.length;
      byTypeGroups[type].checkedSlots += traineeCheckedSlots;
      byTypeGroups[type].totalSlots += traineeTotalSlots;
      byTypeGroups[type].surveysSubmitted += traineeSurveysSub;
      byTypeGroups[type].surveysRequired += traineeSurveysReq;
    }

    // Determine School / Department name
    const schoolName = r.school_name || r.team_school || (isEiu ? "Unassigned School/Office" : (r.organization_name || "General"));
    const deptName = r.department_name || r.position || "General";

    if (!bySchoolGroups[schoolName]) {
      bySchoolGroups[schoolName] = {
        name: schoolName,
        schoolType: r.school_type || "School",
        count: 0,
        staffCount: 0,
        studentCount: 0,
        enrollments: 0,
        checkedSlots: 0,
        totalSlots: 0,
        departments: {}
      };
    }
    bySchoolGroups[schoolName].count++;
    if (type === "Staff") bySchoolGroups[schoolName].staffCount++;
    if (type === "Student") bySchoolGroups[schoolName].studentCount++;
    bySchoolGroups[schoolName].enrollments += courses.length;
    bySchoolGroups[schoolName].checkedSlots += traineeCheckedSlots;
    bySchoolGroups[schoolName].totalSlots += traineeTotalSlots;

    if (!bySchoolGroups[schoolName].departments[deptName]) {
      bySchoolGroups[schoolName].departments[deptName] = { name: deptName, count: 0, staffCount: 0, studentCount: 0 };
    }
    bySchoolGroups[schoolName].departments[deptName].count++;
    if (type === "Staff") bySchoolGroups[schoolName].departments[deptName].staffCount++;
    if (type === "Student") bySchoolGroups[schoolName].departments[deptName].studentCount++;

    const attendancePct = traineeTotalSlots > 0 ? Math.round((traineeCheckedSlots / traineeTotalSlots) * 100) : null;
    const surveyPct = traineeSurveysReq > 0 ? Math.round((traineeSurveysSub / traineeSurveysReq) * 100) : null;

    return {
      traineeId: r.trainee_id || r.email,
      email: r.email,
      fullName: r.full_name || "(No Name)",
      phone: r.phone || "",
      gender: r.gender || "",
      position: r.position || r.team_position || "",
      type,
      schoolId: r.school_id || "",
      schoolName,
      departmentId: r.department_id || "",
      departmentName: deptName,
      organizationId: r.organization_id || clientId,
      organizationName: r.organization_name || clientNameVn,
      totalCourses: courses.length,
      attendance: {
        checkedSlots: traineeCheckedSlots,
        totalSlots: traineeTotalSlots,
        pct: attendancePct
      },
      surveys: {
        submitted: traineeSurveysSub,
        required: traineeSurveysReq,
        pct: surveyPct
      },
      courses: courses.map(c => ({
        sectionId: c.section_id,
        sectionName: c.section_name || c.section_id,
        courseId: c.course_id,
        courseName: c.course_name || c.course_id,
        learningStart: c.learning_start,
        learningEnd: c.learning_end,
        sectionStatus: c.section_status,
        checkedSlots: Number(c.checked_slots || 0),
        totalSlots: Number(c.total_slots || 0),
        attendancePct: Number(c.total_slots || 0) > 0 ? Math.round((Number(c.checked_slots || 0) / Number(c.total_slots || 0)) * 100) : null,
        submittedSurveys: Number(c.submitted_surveys || 0),
        totalSurveys: Number(c.total_surveys || 0),
        certificateLink: c.certificate_link || ""
      }))
    };
  });

  const overallAttendancePct = totalSlotsAll > 0 ? Math.round((totalCheckedSlotsAll / totalSlotsAll) * 100) : 0;
  const overallSurveyPct = totalSurveysRequiredAll > 0 ? Math.round((totalSurveysSubmittedAll / totalSurveysRequiredAll) * 100) : 0;

  return {
    ok: true,
    warnings: warnings.length > 0 ? warnings : undefined,
    clientInfo: {
      clientId,
      clientNameVn,
      clientNameEn,
      isEiu,
      clientScope,
      resolvedDepartments
    },
    summary: {
      totalTrainees: trainees.length,
      totalEnrollments: totalEnrollmentsAll,
      overallAttendancePct,
      overallSurveyPct,
      totalCheckedSlots: totalCheckedSlotsAll,
      totalSlots: totalSlotsAll
    },
    groups: {
      byType: byTypeGroups,
      bySchool: bySchoolGroups
    },
    trainees
  };
}
