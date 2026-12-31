/**
 * functions/_lib/repos/policy-repo.js
 * PostgreSQL repository for public.pdc_policy_versions & public.pdc_policy_consents.
 * Accepts optional `db = null` DI adapter for deterministic fake-DB unit tests.
 */

import { queryPostgres, withPostgresTransaction } from "../postgres.js";
import { getDefaultPolicyRecord, isValidPolicyVersion, normalizePolicyVersion } from "../domain/policy.js";

function mapPolicyRow(row) {
  if (!row) return null;
  return {
    version: String(row.version || "").trim(),
    titleVi: String(row.title_vi || "").trim(),
    titleEn: String(row.title_en || "").trim(),
    contentVi: String(row.content_vi || ""),
    contentEn: String(row.content_en || ""),
    contactEmail: String(row.contact_email || "engagement@eiu.edu.vn").trim(),
    isActive: Boolean(row.is_active),
    publishedBy: row.published_by || "",
    publishedAt: row.published_at || null,
    updatedBy: row.updated_by || "",
    updatedAt: row.updated_at || null,
    acceptedCount: Number(row.accepted_count || 0)
  };
}

export async function getActivePolicyPsql(env, db = null) {
  if (String(env?.DB_MODE || "").toLowerCase() === "mock" && !db) {
    return getDefaultPolicyRecord();
  }
  const dbQuery = db?.queryPostgres || queryPostgres;
  const res = await dbQuery(
    env,
    `SELECT version, title_vi, title_en, content_vi, content_en, contact_email,
            is_active, published_by, published_at, updated_by, updated_at
     FROM public.pdc_policy_versions
     WHERE is_active = TRUE
     LIMIT 1`,
    []
  );
  return res.rows?.length ? mapPolicyRow(res.rows[0]) : getDefaultPolicyRecord();
}

/**
 * Single sequential LEFT JOIN returning active version + current user's consent status.
 */
export async function getUserPolicyStatusPsql(env, email, db = null) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (String(env?.DB_MODE || "").toLowerCase() === "mock" && !db) {
    return {
      currentVersion: getDefaultPolicyRecord().version,
      acceptedVersion: getDefaultPolicyRecord().version,
      acceptedAt: null,
      hasAnyConsent: true,
      required: false
    };
  }
  const dbQuery = db?.queryPostgres || queryPostgres;
  const res = await dbQuery(
    env,
    `SELECT
       pv.version AS current_version,
       pc.policy_version AS accepted_version,
       pc.accepted_at AS accepted_at,
       EXISTS (
         SELECT 1 FROM public.pdc_policy_consents c2
         WHERE LOWER(TRIM(c2.email)) = $1
       ) AS has_any_consent
     FROM public.pdc_policy_versions pv
     LEFT JOIN public.pdc_policy_consents pc
       ON pc.policy_version = pv.version AND LOWER(TRIM(pc.email)) = $1
     WHERE pv.is_active = TRUE
     LIMIT 1`,
    [cleanEmail]
  );
  if (!res.rows?.length) {
    return {
      currentVersion: getDefaultPolicyRecord().version,
      acceptedVersion: "",
      acceptedAt: null,
      hasAnyConsent: false,
      required: false
    };
  }
  const r = res.rows[0];
  const acceptedVersion = String(r.accepted_version || "").trim();
  return {
    currentVersion: String(r.current_version || "").trim(),
    acceptedVersion,
    acceptedAt: r.accepted_at || null,
    hasAnyConsent: Boolean(r.has_any_consent),
    required: !acceptedVersion
  };
}

export async function recordPolicyConsentPsql(env, { email, policyVersion = "", portal = "trainee", ip = "", userAgent = "" }, db = null) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  if (!cleanEmail) throw new Error("Email is required for policy consent.");
  if (String(env?.DB_MODE || "").toLowerCase() === "mock" && !db) {
    return { ok: true, email: cleanEmail, policyVersion: policyVersion || getDefaultPolicyRecord().version, acceptedAt: new Date().toISOString() };
  }
  const dbQuery = db?.queryPostgres || queryPostgres;
  const active = await getActivePolicyPsql(env, db);
  const targetVer = normalizePolicyVersion(policyVersion || active.version);
  if (targetVer !== active.version) {
    const err = new Error(`Policy version mismatch. Please review and accept the latest version (${active.version}).`);
    err.status = 409;
    err.code = "POLICY_VERSION_OUTDATED";
    throw err;
  }

  const res = await dbQuery(
    env,
    `INSERT INTO public.pdc_policy_consents (email, policy_version, accepted_at, accepted_portal, ip_address, user_agent)
     VALUES ($1, $2, NOW(), $3, $4, $5)
     ON CONFLICT (email, policy_version) DO NOTHING
     RETURNING email, policy_version, accepted_at, accepted_portal`,
    [cleanEmail, targetVer, String(portal || "trainee").slice(0, 40), String(ip || "").slice(0, 120), String(userAgent || "").slice(0, 400)]
  );
  return {
    ok: true,
    email: cleanEmail,
    policyVersion: targetVer,
    acceptedAt: res.rows?.[0]?.accepted_at || new Date().toISOString(),
    inserted: Boolean(res.rows?.length)
  };
}

export async function listPolicyVersionsWithStatsPsql(env, db = null) {
  if (String(env?.DB_MODE || "").toLowerCase() === "mock" && !db) {
    const def = getDefaultPolicyRecord();
    return { active: def, versions: [{ ...def, acceptedCount: 0 }] };
  }
  const dbQuery = db?.queryPostgres || queryPostgres;
  const res = await dbQuery(
    env,
    `SELECT pv.version, pv.title_vi, pv.title_en, pv.content_vi, pv.content_en,
            pv.contact_email, pv.is_active, pv.published_by, pv.published_at,
            pv.updated_by, pv.updated_at,
            COUNT(pc.email)::int AS accepted_count
     FROM public.pdc_policy_versions pv
     LEFT JOIN public.pdc_policy_consents pc ON pc.policy_version = pv.version
     GROUP BY pv.version
     ORDER BY pv.is_active DESC, pv.published_at DESC`,
    []
  );
  const versions = (res.rows || []).map(mapPolicyRow);
  const active = versions.find((v) => v.isActive) || versions[0] || getDefaultPolicyRecord();
  return { active, versions };
}

export async function updateCurrentPolicyPsql(env, { titleVi, titleEn, contentVi, contentEn, contactEmail, actorEmail }, db = null) {
  const dbQuery = db?.queryPostgres || queryPostgres;
  const res = await dbQuery(
    env,
    `UPDATE public.pdc_policy_versions
     SET title_vi = $1,
         title_en = $2,
         content_vi = $3,
         content_en = $4,
         contact_email = $5,
         updated_by = $6,
         updated_at = NOW()
     WHERE is_active = TRUE
     RETURNING version, title_vi, title_en, content_vi, content_en,
               contact_email, is_active, published_by, published_at, updated_by, updated_at`,
    [
      String(titleVi || "").trim(),
      String(titleEn || "").trim(),
      String(contentVi || "").trim(),
      String(contentEn || "").trim(),
      String(contactEmail || "engagement@eiu.edu.vn").trim(),
      String(actorEmail || "admin").trim()
    ]
  );
  if (!res.rows?.length) {
    const err = new Error("No active policy version found to update.");
    err.status = 404;
    throw err;
  }
  return mapPolicyRow(res.rows[0]);
}

export async function publishNewPolicyVersionPsql(
  env,
  { newVersion, titleVi, titleEn, contentVi, contentEn, contactEmail, actorEmail },
  db = null
) {
  const cleanVer = normalizePolicyVersion(newVersion);
  if (!isValidPolicyVersion(cleanVer)) {
    const err = new Error("Invalid policy version format. Use v1.1, v2.0, etc.");
    err.status = 400;
    throw err;
  }

  const dbTransaction = db?.withPostgresTransaction || withPostgresTransaction;
  return dbTransaction(env, async (client) => {
    const dup = await client.query(
      `SELECT version FROM public.pdc_policy_versions WHERE version = $1 LIMIT 1`,
      [cleanVer]
    );
    if (dup.rows?.length) {
      const err = new Error(`Policy version ${cleanVer} already exists.`);
      err.status = 409;
      throw err;
    }

    // MUST deactivate current row BEFORE inserting new active row (partial unique index!)
    await client.query(
      `UPDATE public.pdc_policy_versions SET is_active = FALSE WHERE is_active = TRUE`,
      []
    );

    const ins = await client.query(
      `INSERT INTO public.pdc_policy_versions
         (version, title_vi, title_en, content_vi, content_en, contact_email, is_active, published_by, published_at, updated_by, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7, NOW(), $7, NOW())
       RETURNING version, title_vi, title_en, content_vi, content_en,
                 contact_email, is_active, published_by, published_at, updated_by, updated_at`,
      [
        cleanVer,
        String(titleVi || "").trim(),
        String(titleEn || "").trim(),
        String(contentVi || "").trim(),
        String(contentEn || "").trim(),
        String(contactEmail || "engagement@eiu.edu.vn").trim(),
        String(actorEmail || "admin").trim()
      ]
    );
    return mapPolicyRow(ins.rows[0]);
  });
}
