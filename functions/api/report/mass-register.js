import { jsonResponse, normalizeEmail, readJson, requirePermission } from "../../_lib/security.js";
import { queryPostgres, runWithIndependentDb } from "../../_lib/postgres.js";
import { getSectionPsql, isSectionEndedPsql } from "../../_lib/repos/section-repo.js";
import { getTraineeProfilePsql, updateTraineeProfileFromUiPsql } from "../../_lib/repos/trainee-profile-repo.js";
import { getRegistrationPsql, registerTraineeForSectionPsql } from "../../_lib/repos/registration-repo.js";
import { sendRegistrationConfirmation } from "../../_lib/registration-mailer.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import { normalizeVnText } from "../../_lib/text-normalize.js";
import { findUniqueAcronymMatch } from "../../_lib/domain/org-search.js";

const MAX_BATCH_ROWS = 100;

async function loadOrganizationOptions(env) {
  try {
    const res = await queryPostgres(
      env,
      `SELECT
         "company_id"::text AS id,
         COALESCE(NULLIF(TRIM("company_name_VN"::text), ''), NULLIF(TRIM("company_name_GB"::text), ''), "company_id"::text) AS name_vn,
         COALESCE(NULLIF(TRIM("company_name_GB"::text), ''), '') AS name_en
       FROM public.oce_industry_list
       ORDER BY name_vn ASC
       LIMIT 1000`,
      []
    );
    const list = (res.rows || []).map((r) => ({
      id: String(r.id || "").trim(),
      name: String(r.name_vn || r.id || "").trim(),
      nameEn: String(r.name_en || "").trim(),
      source: "official"
    })).filter((o) => o.id);
    // Sequentially merge PD-only verified orgs (deduplicated against OCE)
    try {
      const pdRes = await queryPostgres(
        env,
        `SELECT "pd_id"::text AS id, "name"::text AS name_vn, COALESCE("name_en"::text, '') AS name_en
         FROM public.pdc_pending_organizations
         WHERE LOWER(TRIM("status")) = 'verified'
         ORDER BY "name" ASC
         LIMIT 500`,
        []
      );
      const seenIds = new Set(list.map((o) => o.id.toLowerCase()));
      const seenNames = new Set(list.flatMap((o) => [normalizeVnText(o.name), normalizeVnText(o.nameEn)]).filter(Boolean));
      for (const r of pdRes.rows || []) {
        const id = String(r.id || "").trim();
        const name = String(r.name_vn || r.name_en || id).trim();
        const nameEn = String(r.name_en || "").trim();
        if (!id || seenIds.has(id.toLowerCase())) continue;
        if (seenNames.has(normalizeVnText(name)) || (nameEn && seenNames.has(normalizeVnText(nameEn)))) continue;
        list.push({ id, name, nameEn, source: "pd_verified" });
        seenIds.add(id.toLowerCase());
      }
      list.sort((a, b) => a.name.localeCompare(b.name, "vi"));
    } catch (_) {}
    if (!list.some((o) => o.id.toUpperCase() === "EIU")) {
      list.unshift({
        id: "EIU",
        name: "Trường Đại học Quốc tế Miền Đông",
        nameEn: "Eastern International University"
      });
    }
    return list;
  } catch (err) {
    console.warn("mass-register loadOrganizationOptions note:", err.message);
    return [{
      id: "EIU",
      name: "Trường Đại học Quốc tế Miền Đông",
      nameEn: "Eastern International University"
    }];
  }
}

function matchOrgFromList(orgOptions, rawOrg, rawOrgId, email) {
  const idClean = String(rawOrgId || "").trim().toLowerCase();
  if (idClean) {
    const byId = orgOptions.find((o) => o.id.toLowerCase() === idClean);
    if (byId) return byId;
  }
  const textNorm = normalizeVnText(rawOrg || "");
  if (textNorm) {
    const exact = orgOptions.find(
      (o) =>
        normalizeVnText(o.id) === textNorm ||
        normalizeVnText(o.name) === textNorm ||
        (o.nameEn && normalizeVnText(o.nameEn) === textNorm)
    );
    if (exact) return exact;
    const acronymMatch = findUniqueAcronymMatch(orgOptions, rawOrg);
    if (acronymMatch) return acronymMatch;
  }
  if (String(email || "").toLowerCase().endsWith("@eiu.edu.vn")) {
    return orgOptions.find((o) => o.id.toUpperCase() === "EIU") || null;
  }
  return null;
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requirePermission(context.request, env, "classroom_profile_register");
  if (!auth.ok) return auth.response;

  const parsed = await readJson(context.request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const url = new URL(context.request.url);
  const mode = String(body.mode || url.searchParams.get("mode") || "commit").trim().toLowerCase();
  const sectionId = String(body.sectionId || "").trim();
  const rows = Array.isArray(body.rows) ? body.rows : [];

  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }
  if (rows.length === 0) {
    return jsonResponse({ success: false, error: "No rows provided." }, 400);
  }
  if (rows.length > MAX_BATCH_ROWS) {
    return jsonResponse({ success: false, error: `Maximum ${MAX_BATCH_ROWS} rows per batch.` }, 400);
  }

  const section = await getSectionPsql(env, sectionId);
  if (!section) {
    return jsonResponse({ success: false, error: "Section not found." }, 404);
  }

  const sectionType = String(section["section type"] || section["section trainee type"] || "").trim();
  const sectionClientId = String(section["client id"] || "").trim();
  const orgOptions = await loadOrganizationOptions(env);
  const isIndustrySection = sectionType.toLowerCase() === "industry";
  const defaultIndustryOrg = (isIndustrySection && sectionClientId)
    ? (orgOptions.find((o) => o.id.toLowerCase() === sectionClientId.toLowerCase()) || { id: sectionClientId, name: sectionClientId })
    : null;

  if (mode === "preview") {
    const previewRows = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const email = normalizeEmail(r.email || "");
      const fullName = String(r.fullName || r.full_name || "").trim();
      const gender = String(r.gender || "").trim();
      const phone = String(r.phone || "").trim();
      const rawOrg = String(r.organization || r.org || "").trim();
      const position = String(r.position || "").trim();

      if (!email || !email.includes("@")) {
        previewRows.push({
          index: i + 1,
          email: String(r.email || "").trim(),
          fullName,
          gender,
          phone,
          organization: rawOrg,
          organizationId: "",
          position,
          status: "invalid",
          error: "Invalid email"
        });
        continue;
      }

      const existingReg = await getRegistrationPsql(env, email, sectionId, { bypassCache: true });
      const existingProfile = await getTraineeProfilePsql(env, email, { bypassCache: true });

      if (existingReg) {
        previewRows.push({
          index: i + 1,
          email,
          fullName: existingProfile?.["trainee full name"] || fullName,
          gender: existingProfile?.["trainee gender"] || gender,
          phone: existingProfile?.["trainee phone"] || phone,
          organization: existingProfile?.["trainee organization new"] || rawOrg,
          organizationId: existingProfile?.["trainee organization id"] || "",
          position: existingProfile?.["trainee position"] || position,
          status: "already_registered",
          error: null
        });
        continue;
      }

      if (existingProfile) {
        previewRows.push({
          index: i + 1,
          email,
          fullName: existingProfile["trainee full name"] || fullName,
          gender: existingProfile["trainee gender"] || gender,
          phone: existingProfile["trainee phone"] || phone,
          organization: existingProfile["trainee organization new"] || rawOrg,
          organizationId: existingProfile["trainee organization id"] || "",
          position: existingProfile["trainee position"] || position,
          status: "existing_ready",
          error: null
        });
        continue;
      }

      // New profile: Phone is optional; Email, Full Name, Gender, Organization, Position strictly required
      const matchedOrg = defaultIndustryOrg || matchOrgFromList(orgOptions, rawOrg, "", email);
      const resolvedOrgId = matchedOrg?.id || "";
      const resolvedOrgName = matchedOrg?.name || rawOrg;

      const missing = [];
      if (!fullName) missing.push("Full Name");
      if (!gender) missing.push("Gender");
      if (!position) missing.push("Position");
      if (!resolvedOrgName && !resolvedOrgId) missing.push("Organization");

      let status = "new_ready";
      let error = null;
      if (missing.length > 0) {
        status = "invalid";
        error = `Missing: ${missing.join(", ")}`;
      } else if (!resolvedOrgId) {
        status = "needs_org";
        error = "Select Organization";
      }

      previewRows.push({
        index: i + 1,
        email,
        fullName,
        gender,
        phone,
        organization: resolvedOrgName,
        organizationId: resolvedOrgId,
        position,
        status,
        error
      });
    }

    return jsonResponse({
      success: true,
      data: {
        sectionId,
        sectionType,
        defaultOrg: defaultIndustryOrg,
        orgOptions,
        rows: previewRows
      }
    });
  }

  // Commit mode
  const sectionEnded = await isSectionEndedPsql(env, section);
  const results = [];
  let createdAndRegistered = 0;
  let registeredExisting = 0;
  let alreadyRegistered = 0;
  let failed = 0;
  let emailSentCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] || {};
    const email = normalizeEmail(r.email || "");
    try {
      if (!email || !email.includes("@")) {
        failed++;
        results.push({ index: i + 1, email: String(r.email || ""), status: "failed", error: "Invalid email" });
        continue;
      }

      const existingProfile = await getTraineeProfilePsql(env, email, { bypassCache: true });
      let createdProfile = false;

      if (!existingProfile) {
        const fullName = String(r.fullName || r.full_name || "").trim();
        const gender = String(r.gender || "").trim();
        const phone = String(r.phone || "").trim();
        const position = String(r.position || "").trim();
        const matchedOrg = matchOrgFromList(orgOptions, r.organization || r.org, r.organizationId, email) || defaultIndustryOrg;
        const orgName = String(matchedOrg?.name || r.organization || r.org || "").trim();
        const orgId = String(matchedOrg?.id || r.organizationId || "").trim();

        if (!fullName || !gender || !position || (!orgName && !orgId)) {
          failed++;
          results.push({
            index: i + 1,
            email,
            status: "failed",
            error: "Missing required fields (Full Name, Gender, Organization, Position)"
          });
          continue;
        }

        await updateTraineeProfileFromUiPsql(
          env,
          email,
          {
            fullName,
            gender,
            phone,
            organization: orgName,
            organizationId: orgId,
            position
          },
          { isNew: true, actor: "staff", actorEmail: auth.email }
        );
        createdProfile = true;
      }

      const regRes = await registerTraineeForSectionPsql(env, email, sectionId, false, {
        overrideCapacity: true,
        overrideWindow: true
      });

      if (regRes?.duplicate) {
        alreadyRegistered++;
        results.push({ index: i + 1, email, status: "already_registered", emailSent: false });
        continue;
      }

      if (!regRes?.registered) {
        failed++;
        results.push({
          index: i + 1,
          email,
          status: "failed",
          error: regRes?.message || regRes?.status || "Registration failed"
        });
        continue;
      }

      if (createdProfile) createdAndRegistered++;
      else registeredExisting++;

      const shouldSend = !sectionEnded && !regRes.duplicate;
      if (shouldSend && typeof context.waitUntil === "function") {
        emailSentCount++;
        context.waitUntil(
          runWithIndependentDb(env, () =>
            sendRegistrationConfirmation(env, {
              traineeEmail: email,
              sectionId,
              sectionRow: section
            })
          ).catch((err) => {
            console.error("[mass-register] email failed for", email, err?.message || err);
          })
        );
      }

      results.push({
        index: i + 1,
        email,
        status: createdProfile ? "created_and_registered" : "registered_existing",
        emailSent: shouldSend
      });
    } catch (rowErr) {
      failed++;
      results.push({
        index: i + 1,
        email,
        status: "failed",
        error: rowErr?.message || String(rowErr)
      });
    }
  }

  await appendAppLog(env, {
    event: "staff_mass_register",
    scope: "pdadmin",
    email: auth.email,
    success: failed < rows.length,
    detail: JSON.stringify({
      sectionId,
      total: rows.length,
      createdAndRegistered,
      registeredExisting,
      alreadyRegistered,
      failed,
      sectionEnded,
      emailSentCount
    }),
    request: context.request
  });

  return jsonResponse({
    success: true,
    data: {
      summary: {
        total: rows.length,
        createdAndRegistered,
        registeredExisting,
        alreadyRegistered,
        failed,
        sectionEnded,
        emailSentCount
      },
      results
    }
  });
}
