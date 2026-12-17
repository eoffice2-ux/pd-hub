import { extractClientIpMeta, isPdadminPreviewOnly, jsonResponse, NO_STORE_HEADERS, requireTraineeSession } from "../../../_lib/security.js";
import { getTraineeCheckinDataFromSheet } from "../../../_lib/trainee-gsheet.js";
import { isPsql } from "../../../_lib/repos/repo-utils.js";
import { getTraineeCheckinDataPsql } from "../../../_lib/repos/checkin-repo.js";
import { getSectionPsql } from "../../../_lib/repos/section-repo.js";
import { getCheckinIpWhitelist, getSectionTypeNormalized, isSectionBypassEligible, matchIpAgainstWhitelist } from "../../../_lib/checkin-ip-whitelist.js";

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
          bypassReason: "section_not_eligible",
          clientIp: ipMeta.ip,
          ipSource: ipMeta.source,
          serverTime: new Date().toISOString(),
          sectionBypassEligible: false,
          sectionType: "",
          whitelistCount: 0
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

      // Execute sequentially because /api/_middleware shares one request-scoped pg.Client
      const section = await getSectionPsql(env, sectionId);
      const whitelist = await getCheckinIpWhitelist(env);
      const ipMeta = extractClientIpMeta(context.request);
      const sectionType = getSectionTypeNormalized(section);
      const sectionBypassEligible = isSectionBypassEligible(section);
      const matchedEntry = sectionBypassEligible && ipMeta.ip && whitelist.length > 0
        ? matchIpAgainstWhitelist(ipMeta.ip, whitelist)
        : null;
      let bypassReason = "ip_not_whitelisted";
      if (!sectionBypassEligible) {
        bypassReason = "section_not_eligible";
      } else if (!ipMeta.ip) {
        bypassReason = "ip_unavailable";
      } else if (whitelist.length === 0) {
        bypassReason = "whitelist_empty";
      } else if (matchedEntry) {
        bypassReason = "whitelisted_wifi";
      }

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
          bypassReason,
          clientIp: ipMeta.ip,
          ipSource: ipMeta.source,
          serverTime: new Date().toISOString(),
          sectionBypassEligible,
          sectionType,
          whitelistCount: whitelist.length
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
