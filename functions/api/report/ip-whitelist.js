import {
  extractClientIpMeta,
  jsonResponse,
  NO_STORE_HEADERS,
  readJson,
  requireSessionScope
} from "../../_lib/security.js";
import { appendAppLog } from "../../_lib/app-logs.js";
import {
  getCheckinIpWhitelist,
  parseAndValidateIpOrCidr,
  saveCheckinIpWhitelist
} from "../../_lib/checkin-ip-whitelist.js";

const ALLOWED_STAFF_ROLES = ["pdadmin", "admin", "super_user"];

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALLOWED_STAFF_ROLES);
  if (!auth.ok) return auth.response;

  try {
    const entries = await getCheckinIpWhitelist(env);
    const ipMeta = extractClientIpMeta(context.request);
    return jsonResponse({
      success: true,
      data: {
        currentIp: ipMeta.ip,
        ipSource: ipMeta.source,
        serverTime: new Date().toISOString(),
        entries
      }
    }, 200, NO_STORE_HEADERS);
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || "Failed to load IP whitelist." }, 500, NO_STORE_HEADERS);
  }
}

export async function onRequestPost(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALLOWED_STAFF_ROLES);
  if (!auth.ok) return auth.response;

  const parsedBody = await readJson(context.request);
  if (!parsedBody.ok) return jsonResponse({ success: false, error: parsedBody.error }, 400);

  const payload = parsedBody.data || {};
  const rawIp = String(payload.ip || "").trim();
  const note = String(payload.note || "").trim().slice(0, 120);

  const validation = parseAndValidateIpOrCidr(rawIp);
  if (!validation.ok) {
    return jsonResponse({ success: false, error: validation.error }, 400);
  }

  try {
    const existing = await getCheckinIpWhitelist(env);
    if (existing.some((item) => item.ip === validation.normalized)) {
      return jsonResponse({
        success: false,
        error: `IP/CIDR ${validation.normalized} is already in the whitelist.`
      }, 409);
    }

    const newEntry = {
      id: crypto.randomUUID(),
      ip: validation.normalized,
      note,
      addedBy: auth.session.email,
      addedAt: new Date().toISOString()
    };

    const updated = await saveCheckinIpWhitelist(env, [newEntry, ...existing], auth.session.email);

    await appendAppLog(env, {
      event: "ip_whitelist_updated",
      scope: "pdadmin",
      email: auth.session.email,
      success: true,
      detail: JSON.stringify({ action: "add", id: newEntry.id, ip: newEntry.ip, note }),
      request: context.request
    });

    return jsonResponse({
      success: true,
      data: {
        entry: newEntry,
        entries: updated
      }
    }, 200, NO_STORE_HEADERS);
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || "Failed to add IP to whitelist." }, 500, NO_STORE_HEADERS);
  }
}

export async function onRequestDelete(context) {
  const env = context.env || {};
  const auth = await requireSessionScope(context.request, env, ALLOWED_STAFF_ROLES);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  let targetId = String(url.searchParams.get("id") || "").trim();
  if (!targetId) {
    const parsedBody = await readJson(context.request).catch(() => ({ ok: false }));
    if (parsedBody.ok && parsedBody.data?.id) {
      targetId = String(parsedBody.data.id).trim();
    }
  }

  if (!targetId) {
    return jsonResponse({ success: false, error: "Missing whitelist entry id." }, 400);
  }

  try {
    const existing = await getCheckinIpWhitelist(env);
    const removed = existing.find((item) => item.id === targetId);
    if (!removed) {
      return jsonResponse({ success: false, error: "Whitelist entry not found." }, 404);
    }

    const nextEntries = existing.filter((item) => item.id !== targetId);
    const updated = await saveCheckinIpWhitelist(env, nextEntries, auth.session.email);

    await appendAppLog(env, {
      event: "ip_whitelist_updated",
      scope: "pdadmin",
      email: auth.session.email,
      success: true,
      detail: JSON.stringify({ action: "delete", id: removed.id, ip: removed.ip, note: removed.note }),
      request: context.request
    });

    return jsonResponse({
      success: true,
      data: {
        removed,
        entries: updated
      }
    }, 200, NO_STORE_HEADERS);
  } catch (err) {
    return jsonResponse({ success: false, error: err?.message || "Failed to delete whitelist entry." }, 500, NO_STORE_HEADERS);
  }
}
