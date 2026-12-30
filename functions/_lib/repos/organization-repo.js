import { getTablePsqlName, quoteIdentifierPath } from "../data-source.js";
import { queryPostgres } from "../postgres.js";
import {
  normalizeVnText,
  stripOrgNoiseWords,
  tokenizeSearchQuery,
  sqlNormalizeVn
} from "../text-normalize.js";

export { stripOrgNoiseWords };

export async function searchOrganizationsPsql(env, query, options = {}) {
  const tableName = quoteIdentifierPath(getTablePsqlName(env, "ORGANIZATION"), "organization PostgreSQL table");
  const idCol = quoteIdentifierPath("company_id", "organization id column");
  const nameGbCol = quoteIdentifierPath("company_name_GB", "organization English name column");
  const nameVnCol = quoteIdentifierPath("company_name_VN", "organization Vietnamese name column");
  const limit = Math.min(Math.max(Number(options.limit || 15), 1), 50);
  const q = String(query || "").trim();
  const normQ = normalizeVnText(q);
  if (normQ.length < 2) return [];

  const tokens = tokenizeSearchQuery(q);
  if (tokens.length === 0) return [];

  const normId = sqlNormalizeVn(idCol);
  const normGb = sqlNormalizeVn(nameGbCol);
  const normVn = sqlNormalizeVn(nameVnCol);
  const normBlob = `(${normId} || ' ' || ${normGb} || ' ' || ${normVn})`;

  const params = [normQ, `${normQ}%`, `%${normQ}%`];
  const tokenClauses = tokens.map((tok) => {
    params.push(`%${tok}%`);
    return `${normBlob} LIKE $${params.length}`;
  });

  const sql = `
    SELECT
      ${idCol}::text AS id,
      COALESCE(NULLIF(${nameGbCol}::text, ''), ${nameVnCol}::text) AS name,
      ${nameGbCol}::text AS name_gb,
      ${nameVnCol}::text AS name_vn
    FROM ${tableName}
    WHERE (${tokenClauses.join(" AND ")})
    ORDER BY
      CASE
        WHEN ${normId} = $1 OR ${normGb} = $1 OR ${normVn} = $1 THEN 0
        WHEN ${normId} LIKE $2 OR ${normGb} LIKE $2 OR ${normVn} LIKE $2 THEN 1
        WHEN ${normBlob} LIKE $3 THEN 2
        ELSE 3
      END,
      COALESCE(NULLIF(${nameVnCol}::text, ''), ${nameGbCol}::text) ASC
    LIMIT ${limit}
  `;
  const result = await queryPostgres(env, sql, params);
  return (result.rows || [])
    .filter((row) => row && row.name)
    .map((row) => ({
      id: row.id || "",
      name: row.name || "",
      name_gb: row.name_gb || "",
      name_vn: row.name_vn || "",
      nameEn: row.name_gb || "",
      nameVn: row.name_vn || ""
    }));
}

export async function searchPendingOrgsPsql(env, query, options = {}) {
  const tableName = quoteIdentifierPath(getTablePsqlName(env, "PENDING_ORG") || "public.pdc_pending_organizations", "pending organization PostgreSQL table");
  const orgTableName = quoteIdentifierPath(getTablePsqlName(env, "ORGANIZATION") || "public.oce_industry_list", "organization PostgreSQL table");
  const limit = Math.min(Math.max(Number(options.limit || 5), 1), 25);
  const statusFilter = String(options.statusFilter || "active").toLowerCase();
  const q = String(query || "").trim();
  const normQ = normalizeVnText(q);
  if (normQ.length < 2) return [];

  const tokens = tokenizeSearchQuery(q);
  if (tokens.length === 0) return [];

  const normId = sqlNormalizeVn(`p."pd_id"`);
  const normName = sqlNormalizeVn(`p."name"`);
  const normNameEn = sqlNormalizeVn(`p."name_en"`);
  const normBlob = `(${normId} || ' ' || ${normName} || ' ' || ${normNameEn})`;

  const params = [normQ, `${normQ}%`, `%${normQ}%`];
  const tokenClauses = tokens.map((tok) => {
    params.push(`%${tok}%`);
    return `${normBlob} LIKE $${params.length}`;
  });
  const statusClause = statusFilter === "verified"
    ? `lower(p."status") = 'verified'`
    : `lower(p."status") != 'removed'`;

  const sql = `
    SELECT
      p."pd_id"::text AS id,
      p."name"::text AS name,
      p."name_en"::text AS name_en,
      lower(p."status")::text AS raw_status,
      CASE
        WHEN oce."company_id" IS NOT NULL THEN 'OCE List Updated'
        WHEN lower(p."status") = 'pending'  THEN 'Unverified'
        WHEN lower(p."status") = 'verified' THEN 'Verified'
        ELSE p."status"
      END AS resolved_status
    FROM ${tableName} p
    LEFT JOIN ${orgTableName} oce
      ON oce."company_id"::text = p."pd_id"
    WHERE ${statusClause}
      AND (${tokenClauses.join(" AND ")})
    ORDER BY
      CASE WHEN lower(p."status") = 'verified' THEN 0 ELSE 1 END,
      CASE
        WHEN ${normId} = $1 OR ${normName} = $1 OR ${normNameEn} = $1 THEN 0
        WHEN ${normId} LIKE $2 OR ${normName} LIKE $2 OR ${normNameEn} LIKE $2 THEN 1
        WHEN ${normBlob} LIKE $3 THEN 2
        ELSE 3
      END,
      p."name" ASC
    LIMIT ${limit}
  `;
  try {
    const result = await queryPostgres(env, sql, params);
    return (result.rows || [])
      .filter((row) => row && row.name)
      .map((row) => {
        const isVerified = String(row.raw_status || "").toLowerCase() === "verified";
        return {
          id: row.id || "",
          name: row.name || "",
          name_gb: row.name_en || "",
          name_vn: row.name || "",
          name_en: row.name_en || "",
          nameEn: row.name_en || "",
          nameVn: row.name || "",
          source: isVerified ? "pd_verified" : "pending",
          resolved_status: row.resolved_status || (isVerified ? "Verified" : "Unverified")
        };
      });
  } catch (err) {
    console.warn("searchPendingOrgsPsql warning:", err?.message || err);
    return [];
  }
}

export function mergeUnifiedOrgResults(officialRows = [], pdRows = [], { includePending = false, excludeIds = [], limit = 25 } = {}) {
  const excluded = new Set((excludeIds || []).map((id) => String(id || "").trim().toLowerCase()).filter(Boolean));
  const seenIds = new Set();
  const seenNames = new Set();
  const verifiedOut = [];
  const pendingOut = [];

  const registerNames = (row) => {
    [row?.name_vn, row?.name_gb, row?.name, row?.nameVn, row?.nameEn].forEach((n) => {
      const k = normalizeVnText(n || "");
      if (k) seenNames.add(k);
    });
  };

  for (const row of officialRows) {
    const idKey = String(row?.id || "").trim().toLowerCase();
    if (!idKey || excluded.has(idKey) || seenIds.has(idKey)) continue;
    seenIds.add(idKey);
    registerNames(row);
    verifiedOut.push({ ...row, source: "official" });
  }

  for (const row of pdRows) {
    const idKey = String(row?.id || "").trim().toLowerCase();
    if (!idKey || excluded.has(idKey) || seenIds.has(idKey)) continue;
    if (row?.resolved_status === "OCE List Updated") continue;
    const isDupName = [row?.name_vn, row?.name_gb, row?.name, row?.nameVn, row?.nameEn]
      .some((n) => {
        const k = normalizeVnText(n || "");
        return k && seenNames.has(k);
      });
    if (isDupName) continue;
    const isVerified = row?.source === "pd_verified" || String(row?.resolved_status || "").toLowerCase() === "verified";
    if (!isVerified && !includePending) continue;
    seenIds.add(idKey);
    registerNames(row);
    if (isVerified) verifiedOut.push({ ...row, source: "pd_verified" });
    else pendingOut.push({ ...row, source: "pending" });
  }

  return [...verifiedOut, ...pendingOut].slice(0, Math.min(Math.max(Number(limit || 25), 1), 50));
}

export async function searchUnifiedOrganizationsPsql(env, query, { includePending = false, excludeIds = [], limit = 25 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit || 25), 1), 50);
  const official = await searchOrganizationsPsql(env, query, { limit: safeLimit });
  const pdRows = await searchPendingOrgsPsql(env, query, {
    limit: Math.min(safeLimit, 15),
    statusFilter: includePending ? "active" : "verified"
  });
  return mergeUnifiedOrgResults(official, pdRows, { includePending, excludeIds, limit: safeLimit });
}

export async function resolveOrganizationNameByIdPsql(env, orgId) {
  const cleanId = String(orgId || "").trim();
  if (!cleanId) return null;
  const orgTable = quoteIdentifierPath(getTablePsqlName(env, "ORGANIZATION") || "public.oce_industry_list", "organization table");
  const pdTable = quoteIdentifierPath(getTablePsqlName(env, "PENDING_ORG") || "public.pdc_pending_organizations", "pending org table");

  const oceRes = await queryPostgres(env, `
    SELECT "company_id"::text AS id, "company_name_VN"::text AS name_vn, "company_name_GB"::text AS name_en
    FROM ${orgTable}
    WHERE LOWER(TRIM("company_id"::text)) = LOWER(TRIM($1))
    LIMIT 1
  `, [cleanId]);
  if (oceRes.rows?.length) {
    const r = oceRes.rows[0];
    return { id: r.id || cleanId, nameVn: r.name_vn || r.name_en || cleanId, nameEn: r.name_en || r.name_vn || cleanId, source: "official" };
  }

  const pdRes = await queryPostgres(env, `
    SELECT "pd_id"::text AS id, "name"::text AS name_vn, "name_en"::text AS name_en, lower("status")::text AS status
    FROM ${pdTable}
    WHERE LOWER(TRIM("pd_id"::text)) = LOWER(TRIM($1)) AND lower("status") != 'removed'
    LIMIT 1
  `, [cleanId]);
  if (pdRes.rows?.length) {
    const r = pdRes.rows[0];
    return {
      id: r.id || cleanId,
      nameVn: r.name_vn || r.name_en || cleanId,
      nameEn: r.name_en || r.name_vn || cleanId,
      source: r.status === "verified" ? "pd_verified" : "pending"
    };
  }
  return null;
}

export async function resolveOrganizationNamesMapPsql(env, ids = []) {
  const out = new Map();
  const unique = Array.from(new Set((ids || []).map((v) => String(v || "").trim().toLowerCase()).filter(Boolean)));
  if (unique.length === 0) return out;
  const orgTable = quoteIdentifierPath(getTablePsqlName(env, "ORGANIZATION") || "public.oce_industry_list", "organization table");
  const pdTable = quoteIdentifierPath(getTablePsqlName(env, "PENDING_ORG") || "public.pdc_pending_organizations", "pending org table");

  const oceRes = await queryPostgres(env, `
    SELECT LOWER(TRIM("company_id"::text)) AS id_key, "company_name_VN"::text AS name_vn, "company_name_GB"::text AS name_en
    FROM ${orgTable}
    WHERE LOWER(TRIM("company_id"::text)) = ANY($1::text[])
  `, [unique]);
  for (const r of oceRes.rows || []) {
    out.set(r.id_key, { nameVn: r.name_vn || r.name_en || "", nameEn: r.name_en || r.name_vn || "", source: "official" });
  }

  const missing = unique.filter((k) => !out.has(k));
  if (missing.length > 0) {
    const pdRes = await queryPostgres(env, `
      SELECT LOWER(TRIM("pd_id"::text)) AS id_key, "name"::text AS name_vn, "name_en"::text AS name_en, lower("status")::text AS status
      FROM ${pdTable}
      WHERE LOWER(TRIM("pd_id"::text)) = ANY($1::text[]) AND lower("status") != 'removed'
    `, [missing]);
    for (const r of pdRes.rows || []) {
      out.set(r.id_key, { nameVn: r.name_vn || r.name_en || "", nameEn: r.name_en || r.name_vn || "", source: r.status === "verified" ? "pd_verified" : "pending" });
    }
  }
  return out;
}
