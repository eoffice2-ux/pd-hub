import { extractClientIpMeta, isPdadminPreviewOnly, jsonResponse, NO_STORE_HEADERS, requireTraineeSession } from "../../../_lib/security.js";
import { getTraineeCheckinDataFromSheet } from "../../../_lib/trainee-gsheet.js";
import { isPsql } from "../../../_lib/repos/repo-utils.js";
import { getTraineeCheckinDataPsql } from "../../../_lib/repos/checkin-repo.js";
import { getSectionPsql } from "../../../_lib/repos/section-repo.js";
import { getCheckinIpWhitelist, isSectionBypassEligible, matchIpAgainstWhitelist } from "../../../_lib/checkin-ip-whitelist.js";

export async function onRequestGet(context) {
  const env = context.env || {};
  const auth = await requireTraineeSession(context.request, env);
  if (!auth.ok) return auth.response;

  const url = new URL(context.request.url);
  const sectionId = String(url.searchParams.get("sectionId") || "").trim();
  const bypassCache = url.searchParams.has("bypassCache");
  const dbMode = String(env.DB_MODE || "gsheet").toLowerCase();

  if (!sectionId) {
    return jsonResponse({ success: false, error: "Missing sectionId." }, 400);
  }

  try {
    if (dbMode === "mock") {
      const ipMeta = extractClientIpMeta(context.request);
      return jsonResponse({
        success: true,
        source: "mock",
        dbMode,
        authenticatedEmail: auth.session.email,
        sectionId,
        data: {
          allowed: true,
          sectionId,
          planCount: 1,
          logCount: 0,
          plans: [
            { "checkin slot id": "SLOT-DEMO-001", "section id": sectionId, "checkin code": "DEMO1", "checkin date": "2026-05-30", "checkin valid from": "08:00:00", "checkin valid to": "12:00:00", "checkin type": "Scheduled Check-In" }
          ],
          logs: [],
          canBypassCode: false,
          bypassReason: null,
          clientIp: ipMeta.ip,
          ipSource: ipMeta.source,
          serverTime: new Date().toISOString(),
          sectionBypassEligible: false
        }
      }, 200, NO_STORE_HEADERS);
    }

    if (isPsql(env, "CHECKIN_PLAN")) {
      const previewAll = await isPdadminPreviewOnly(auth, env);
      const result = await getTraineeCheckinDataPsql(env, auth.session.email, sectionId, { bypassCache, previewAll });
      if (!result.allowed) {
        return jsonResponse({
          success: false,
          source: "psql",
          dbMode,
          authenticatedEmail: auth.session.email,
          sectionId,
          error: result.message || "Forbidden. Trainee is not registered for this section."
        }, 403);
      }

      const [section, whitelist] = await Promise.all([
        getSectionPsql(env, sectionId),
        getCheckinIpWhitelist(env)
      ]);
      const ipMeta = extractClientIpMeta(context.request);
      const sectionBypassEligible = isSectionBypassEligible(section);
      const matchedEntry = sectionBypassEligible
        ? matchIpAgainstWhitelist(ipMeta.ip, whitelist)
        : null;

      return jsonResponse({
        success: true,
        source: "psql",
        dbMode,
        authenticatedEmail: auth.session.email,
        sectionId,
        data: {
          plans: result.plans,
          logs: result.logs,
          planCount: result.planCount,
          logCount: result.logCount,
          canBypassCode: Boolean(matchedEntry),
          bypassReason: matchedEntry ? "whitelisted_wifi" : null,
          clientIp: ipMeta.ip,
          ipSource: ipMeta.source,
          serverTime: new Date().toISOString(),
          sectionBypassEligible
        }
      }, 200, NO_STORE_HEADERS);
    }

    const result = await getTraineeCheckinDataFromSheet(env, auth.session.email, sectionId);
    if (!result.allowed) {
      return jsonResponse({
        success: false,
        source: "gsheet",
        dbMode,
        authenticatedEmail: auth.session.email,
        sectionId,
        error: result.message || "Forbidden. Trainee is not registered for this section."
      }, 403);
    }

    return jsonResponse({
      success: true,
      source: "gsheet",
      dbMode,
      authenticatedEmail: auth.session.email,
      sectionId,
      data: {
        plans: result.plans,
        logs: result.logs,
        planCount: result.planCount,
        logCount: result.logCount
      }
    });
  } catch (err) {
    return jsonResponse({
      success: false,
      source: isPsql(env, "CHECKIN_PLAN") ? "psql" : "gsheet",
      dbMode,
      sectionId,
      error: err.message || String(err)
    }, 500);
  }
}
