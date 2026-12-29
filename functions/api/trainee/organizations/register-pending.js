import { isPdadminPreviewOnly, jsonResponse, pdadminPreviewReadonlyResponse, requireTraineeSession, readJson } from "../../../_lib/security.js";
import { queryPostgres } from "../../../_lib/postgres.js";
import { getTablePsqlName, quoteIdentifierPath } from "../../../_lib/data-source.js";
import { appendAppLog } from "../../../_lib/app-logs.js";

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

  const auth = await requireTraineeSession(request, env);
  if (!auth.ok) return auth.response;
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
        "submitted_by" VARCHAR(255),
        "created_at"   TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        "status"       VARCHAR(50) DEFAULT 'pending'
      )
    `);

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
