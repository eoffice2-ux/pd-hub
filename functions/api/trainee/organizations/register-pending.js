import { isPdadminPreviewOnly, jsonResponse, pdadminPreviewReadonlyResponse, readJson, requireSessionScope } from "../../../_lib/security.js";
import { isServiceAccount } from "../../../_lib/auth/pin-service.js";
import { queryPostgres } from "../../../_lib/postgres.js";
import { getTablePsqlName, quoteIdentifierPath } from "../../../_lib/data-source.js";
import { appendAppLog } from "../../../_lib/app-logs.js";
import { normalizeVnText, sqlNormalizeVn } from "../../../_lib/text-normalize.js";

const ALL_SCOPES = ["trainee", "client", "report_viewer", "pdadmin", "admin", "super_user", "all"];

function shortUtf8Hash(str) {
  let hash = 2166136261;
  const bytes = new TextEncoder().encode(String(str || ""));
  for (const b of bytes) {
    hash ^= b;
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).padStart(4, "0").slice(0, 4);
}

export function generatePendingOrgId(name) {
  const raw = String(name || "").trim().toLowerCase();
  const slug = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip diacritics
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const suffix = shortUtf8Hash(raw);
  const base = slug ? `pd_${slug.slice(0, 230)}_${suffix}` : `pd_${Date.now()}_${suffix}`;
  return base.slice(0, 255);
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const request = context.request;

  const auth = await requireSessionScope(request, env, ALL_SCOPES);
  if (!auth.ok) return auth.response;
  if (isServiceAccount(auth.session.email || "", null, env)) {
    return jsonResponse({ success: false, code: "SERVICE_ACCOUNT_RESTRICTED", error: "Service accounts cannot register pending organizations." }, 403);
  }
  const sRoles = Array.isArray(auth.session?.roles) ? auth.session.roles : [];
  if (sRoles.includes("pdadmin") && !sRoles.includes("admin") && !sRoles.includes("super_user")) {
    return pdadminPreviewReadonlyResponse();
  }
  if (await isPdadminPreviewOnly(auth, env)) return pdadminPreviewReadonlyResponse();

  const bodyReq = await readJson(request);
  if (!bodyReq.ok) return jsonResponse({ success: false, error: bodyReq.error }, 400);

  const name = String(bodyReq.data?.name || "").trim().slice(0, 255);
  if (name.length < 2) {
    return jsonResponse({ success: false, error: "Organization name is too short (minimum 2 characters)." }, 400);
  }

  const pdId = generatePendingOrgId(name);
  const tableName = quoteIdentifierPath(
    getTablePsqlName(env, "PENDING_ORG") || "public.pdc_pending_organizations",
    "pending organization PostgreSQL table"
  );

  try {
    await queryPostgres(env, `
      CREATE TABLE IF NOT EXISTS ${tableName} (
        "pd_id"        VARCHAR(255) PRIMARY KEY,
        "name"         TEXT NOT NULL,
        "name_en"      TEXT,
        "submitted_by" VARCHAR(255),
        "created_at"   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        "status"       VARCHAR(50) DEFAULT 'pending'
      )
    `);

    // Accent-insensitive duplicate check before inserting a new pending organization
    const normName = normalizeVnText(name);
    if (normName.length >= 2) {
      const dupRes = await queryPostgres(env, `
        SELECT "pd_id"::text AS pd_id, "name"::text AS name
        FROM ${tableName} p
        WHERE lower(p."status") != 'removed'
          AND (${sqlNormalizeVn('p."name"')} = $1 OR ${sqlNormalizeVn('p."name_en"')} = $1)
        ORDER BY CASE WHEN lower(p."status") = 'verified' THEN 0 ELSE 1 END, p."created_at" ASC
        LIMIT 1
      `, [normName]);
      if (dupRes.rows && dupRes.rows.length > 0) {
        const existing = dupRes.rows[0];
        return jsonResponse({
          success: true,
          pd_id: existing.pd_id,
          name: existing.name,
          existing: true
        });
      }
    }

    await queryPostgres(env, `
      INSERT INTO ${tableName} ("pd_id", "name", "submitted_by", "created_at", "status")
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP, 'pending')
      ON CONFLICT ("pd_id") DO NOTHING
    `, [pdId, name, auth.session.email || ""]);

    await appendAppLog(env, { event: "org_declared", scope: "trainee", email: auth.session.email || "", success: true, detail: JSON.stringify({ pdId, name }), request });

    return jsonResponse({
      success: true,
      pd_id: pdId,
      name: name
    });
  } catch (err) {
    console.error("Failed to register pending organization:", err);
    await appendAppLog(env, { event: "org_declared", scope: "trainee", email: auth.session.email || "", success: false, detail: err?.message || String(err), request });
    return jsonResponse({
      success: false,
      error: "Failed to register organization: " + (err?.message || String(err))
    }, 500);
  }
}
