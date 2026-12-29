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
  const limit = Math.min(Math.max(Number(options.limit || 5), 1), 20);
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

  const sql = `
    SELECT
      p."pd_id"::text AS id,
      p."name"::text AS name,
      p."name_en"::text AS name_en,
      CASE
        WHEN oce."company_id" IS NOT NULL THEN 'OCE List Updated'
        WHEN lower(p."status") = 'pending'  THEN 'Unverified'
        WHEN lower(p."status") = 'verified' THEN 'Verified'
        ELSE p."status"
      END AS resolved_status
    FROM ${tableName} p
    LEFT JOIN ${orgTableName} oce
      ON oce."company_id"::text = p."pd_id"
    WHERE lower(p."status") != 'removed'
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
      .map((row) => ({
        id: row.id || "",
        name: row.name || "",
        name_en: row.name_en || "",
        nameEn: row.name_en || "",
        nameVn: row.name || "",
        source: "pending",
        resolved_status: row.resolved_status || "Unverified"
      }));
  } catch (err) {
    console.warn("searchPendingOrgsPsql warning:", err?.message || err);
    return [];
  }
}
