/**
 * functions/api/admin/policy.js
 * GET / PUT /api/admin/policy — manage platform policy versions & VI/EN content.
 * Accessible to BOTH `admin` and `super_user` (matches functions/api/admin/pending-orgs.js).
 */

import { jsonResponse, readJson, requireAdminOrDebug, requireAdminSession } from "../../_lib/security.js";
import { getUserRole } from "../../_lib/user-roles.js";
import {
  listPolicyVersionsWithStatsPsql,
  publishNewPolicyVersionPsql,
  updateCurrentPolicyPsql
} from "../../_lib/repos/policy-repo.js";
import { appendAppLog } from "../../_lib/app-logs.js";

async function verifyAdminAuth(request, env) {
  let adminAuth = await requireAdminOrDebug(request, env);
  if (!adminAuth.ok) {
    const sessionAuth = await requireAdminSession(request, env);
    if (sessionAuth.ok) {
      const role = await getUserRole(env, sessionAuth.session.email);
      if (role === "admin" || role === "super_user") {
        adminAuth = { ok: true, method: "admin-session", session: sessionAuth.session };
      }
    }
  }
  return adminAuth;
}

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await verifyAdminAuth(context.request, env);
  if (!auth.ok) return auth.response;

  try {
    const data = await listPolicyVersionsWithStatsPsql(env);
    return jsonResponse({ success: true, data });
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || String(err) }, 500);
  }
}

export async function onRequestPut(context) {
  const env = context.env || {};
  const request = context.request;
  const auth = await verifyAdminAuth(request, env);
  if (!auth.ok) return auth.response;

  const parsed = await readJson(request);
  if (!parsed.ok) return jsonResponse({ success: false, error: parsed.error }, 400);

  const body = parsed.data || {};
  const mode = String(body.mode || "update_current").trim().toLowerCase();
  const titleVi = String(body.titleVi || "").trim();
  const titleEn = String(body.titleEn || "").trim();
  const contentVi = String(body.contentVi || "").trim();
  const contentEn = String(body.contentEn || "").trim();
  const contactEmail = String(body.contactEmail || "engagement@eiu.edu.vn").trim();
  const actorEmail = auth.session?.email || "admin";

  if (!titleVi || !titleEn || !contentVi || !contentEn) {
    return jsonResponse(
      { success: false, error: "Title and content in both VI and EN are required." },
      400
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
    return jsonResponse({ success: false, error: "Invalid contact email." }, 400);
  }

  try {
    let saved;
    if (mode === "publish_new") {
      saved = await publishNewPolicyVersionPsql(env, {
        newVersion: body.newVersion || body.version || "",
        titleVi,
        titleEn,
        contentVi,
        contentEn,
        contactEmail,
        actorEmail
      });
    } else if (mode === "update_current") {
      saved = await updateCurrentPolicyPsql(env, {
        titleVi,
        titleEn,
        contentVi,
        contentEn,
        contactEmail,
        actorEmail
      });
    } else {
      return jsonResponse({ success: false, error: "Invalid mode. Use 'update_current' or 'publish_new'." }, 400);
    }

    const overview = await listPolicyVersionsWithStatsPsql(env);
    await appendAppLog(env, {
      event: mode === "publish_new" ? "admin_policy_publish" : "admin_policy_update",
      scope: "admin",
      email: actorEmail,
      success: true,
      detail: JSON.stringify({ version: saved.version, mode }),
      request
    });

    return jsonResponse({
      success: true,
      message: mode === "publish_new"
        ? `Published new policy version ${saved.version}.`
        : `Updated policy version ${saved.version}.`,
      data: overview
    });
  } catch (err) {
    await appendAppLog(env, {
      event: mode === "publish_new" ? "admin_policy_publish" : "admin_policy_update",
      scope: "admin",
      email: actorEmail,
      success: false,
      detail: err?.message || String(err),
      request
    });
    const status = err?.status || 500;
    return jsonResponse({ success: false, error: err?.message || String(err) }, status);
  }
}

export async function onRequestPost(context) {
  return onRequestPut(context);
}
