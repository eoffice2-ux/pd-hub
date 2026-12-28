import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  extractClientIp,
  issueSessionToken,
  NO_STORE_HEADERS
} from "../functions/_lib/security.js";
import {
  getSectionTypeNormalized,
  isSectionBypassEligible,
  matchIpAgainstWhitelist,
  parseAndValidateIpOrCidr
} from "../functions/_lib/checkin-ip-whitelist.js";
import { onRequestGet as ipWhitelistGet } from "../functions/api/report/ip-whitelist.js";
import { onRequestGet as checkinDataGet } from "../functions/api/trainee/checkin/data.js";
import { onRequestPost as checkinSubmitPost } from "../functions/api/trainee/checkin/submit.js";

const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✅ ${name}`);
  } catch (err) {
    results.push({ name, ok: false, error: err?.message || String(err) });
    console.error(`❌ ${name}\n   -> ${err?.stack || err}`);
  }
}

function assertNoStoreHeaders(headers, label) {
  const cc = String(headers.get("cache-control") || "").toLowerCase();
  assert(cc.includes("no-store"), `${label}: Cache-Control must include no-store (got "${cc}")`);
  assert(cc.includes("no-cache"), `${label}: Cache-Control must include no-cache (got "${cc}")`);
  assert(cc.includes("must-revalidate"), `${label}: Cache-Control must include must-revalidate (got "${cc}")`);
  assert.equal(
    String(headers.get("pragma") || "").toLowerCase(),
    "no-cache",
    `${label}: Pragma must be no-cache`
  );
  assert.equal(
    String(headers.get("cdn-cache-control") || "").toLowerCase(),
    "no-store",
    `${label}: CDN-Cache-Control must be no-store`
  );
  assert.equal(
    String(headers.get("cloudflare-cdn-cache-control") || "").toLowerCase(),
    "no-store",
    `${label}: Cloudflare-CDN-Cache-Control must be no-store`
  );
}

console.log("==================================================================");
console.log("M11 IP WHITELIST & REFRESH IP E2E / UNIT TEST SUITE");
console.log("==================================================================\n");

const TEST_ENV = {
  DB_MODE: "mock",
  API_SESSION_SECRET: "m11-test-secret-32chars-minimum-value",
  CHECKIN_IP_WHITELIST_V1: JSON.stringify([
    { id: "wl-1", ip: "203.113.10.0/24", note: "EIU Campus Wi-Fi", addedBy: "pdadmin@eiu.edu.vn", addedAt: "2026-12-17T00:00:00.000Z" }
  ])
};

await test("should_prefer_cf_connecting_ip_then_ipv6_then_true_client_ip_then_x_forwarded_for", async () => {
  const reqCf = new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist", {
    headers: {
      "cf-connecting-ip": "203.113.10.5",
      "cf-connecting-ipv6": "2402:800:6100::1",
      "true-client-ip": "198.51.100.2",
      "x-forwarded-for": "118.69.77.22, 10.0.0.1"
    }
  });
  assert.equal(extractClientIp(reqCf), "203.113.10.5");

  const reqCfV6 = new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist", {
    headers: {
      "cf-connecting-ipv6": "2402:800:6100::1",
      "true-client-ip": "198.51.100.2",
      "x-forwarded-for": "118.69.77.22, 10.0.0.1"
    }
  });
  assert.equal(extractClientIp(reqCfV6), "2402:800:6100::1");

  const reqTrue = new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist", {
    headers: {
      "true-client-ip": "198.51.100.2",
      "x-forwarded-for": "118.69.77.22, 10.0.0.1"
    }
  });
  assert.equal(extractClientIp(reqTrue), "198.51.100.2");

  const reqXff = new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist", {
    headers: { "x-forwarded-for": " 118.69.77.22 , 10.0.0.1 " }
  });
  assert.equal(extractClientIp(reqXff), "118.69.77.22");
});

await test("should_emit_no_store_headers_and_reflect_wifi_ip_changes_on_ip_whitelist_get", async () => {
  const issued = await issueSessionToken("pdadmin@eiu.edu.vn", TEST_ENV, "pdadmin", ["pdadmin"]);

  const resWifi1 = await ipWhitelistGet({
    request: new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist?t=1001", {
      headers: {
        authorization: `Bearer ${issued.token}`,
        "cf-connecting-ip": "203.113.10.5"
      }
    }),
    env: TEST_ENV
  });
  assert.equal(resWifi1.status, 200);
  assertNoStoreHeaders(resWifi1.headers, "ip-whitelist GET #1");
  const json1 = await resWifi1.json();
  assert.equal(json1.data.currentIp, "203.113.10.5");
  assert.equal(json1.data.ipSource, "cf-connecting-ip");
  assert(!Number.isNaN(Date.parse(json1.data.serverTime)), "serverTime must be valid ISO date");
  assert.equal(json1.data.entries.length, 1);

  const resWifi2 = await ipWhitelistGet({
    request: new Request("https://dev.pd-onestop.pages.dev/api/report/ip-whitelist?t=1002", {
      headers: {
        authorization: `Bearer ${issued.token}`,
        "cf-connecting-ip": "118.69.77.22"
      }
    }),
    env: TEST_ENV
  });
  assert.equal(resWifi2.status, 200);
  assertNoStoreHeaders(resWifi2.headers, "ip-whitelist GET #2");
  const json2 = await resWifi2.json();
  assert.equal(json2.data.currentIp, "118.69.77.22");
  assert.equal(json2.data.ipSource, "cf-connecting-ip");
  assert(!Number.isNaN(Date.parse(json2.data.serverTime)), "serverTime must be valid ISO date");
});

await test("should_emit_no_store_headers_on_trainee_checkin_data_and_submit", async () => {
  const issued = await issueSessionToken("trainee@eiu.edu.vn", TEST_ENV, "trainee", ["trainee"]);

  const resData = await checkinDataGet({
    request: new Request("https://dev.pd-onestop.pages.dev/api/trainee/checkin/data?sectionId=SEC-IND-01&_t=1003", {
      headers: {
        authorization: `Bearer ${issued.token}`,
        "cf-connecting-ip": "203.113.10.5"
      }
    }),
    env: TEST_ENV
  });
  assert.equal(resData.status, 200);
  assertNoStoreHeaders(resData.headers, "trainee/checkin/data GET");
  const bodyData = await resData.json();
  assert.equal(bodyData.data.clientIp, "203.113.10.5");
  assert.equal(bodyData.data.ipSource, "cf-connecting-ip");
  assert(!Number.isNaN(Date.parse(bodyData.data.serverTime)), "checkin data serverTime must be valid ISO date");

  const resSubmit = await checkinSubmitPost({
    request: new Request("https://dev.pd-onestop.pages.dev/api/trainee/checkin/submit", {
      method: "POST",
      headers: {
        authorization: `Bearer ${issued.token}`,
        "content-type": "application/json",
        "cf-connecting-ip": "118.69.77.22"
      },
      body: JSON.stringify({
        email: "trainee@eiu.edu.vn",
        sectionId: "SEC-IND-01",
        slotId: "SLOT-DEMO-001",
        inputCode: "",
        __dryRun: true
      })
    }),
    env: TEST_ENV
  });
  assert.equal(resSubmit.status, 400);
  assertNoStoreHeaders(resSubmit.headers, "trainee/checkin/submit POST");
});

await test("should_enforce_bypass_for_whitelisted_industry_community_and_fallback_outside_whitelist", async () => {
  const entries = [
    { id: "1", ip: "203.113.10.0/24" },
    { id: "2", ip: "2402:800:6100::/48" }
  ];

  assert.equal(parseAndValidateIpOrCidr("203.113.10.5/24").normalized, "203.113.10.0/24");
  assert.equal(isSectionBypassEligible({ "section type": "Industry" }), true);
  assert.equal(isSectionBypassEligible({ "section type": "Community" }), true);
  assert.equal(isSectionBypassEligible({ "section type": "Faculty" }), false);
  assert.equal(isSectionBypassEligible({ "section type": "Student" }), false);

  // Whitelisted IP on Industry -> 1-tap bypass allowed
  assert.ok(matchIpAgainstWhitelist("203.113.10.42", entries));
  assert.ok(matchIpAgainstWhitelist("2402:800:6100:12::9", entries));

  // Switched to 4G IP outside whitelist -> bypass denied, fallback to 6-digit code
  assert.equal(matchIpAgainstWhitelist("118.69.77.22", entries), null);

  assert.equal(NO_STORE_HEADERS["cdn-cache-control"], "no-store");
});

await test("should_detect_community_and_industry_section_variants_and_match_180_148_6_78", async () => {
  // Real-world section type variants (extra spaces, combined labels, secondary trainee type column)
  assert.equal(isSectionBypassEligible({ "section type": "Community" }), true);
  assert.equal(isSectionBypassEligible({ "section type": "  community  " }), true);
  assert.equal(isSectionBypassEligible({ "section type": "Community - EIU" }), true);
  assert.equal(isSectionBypassEligible({ "section type": "Industry / Enterprise" }), true);
  assert.equal(
    isSectionBypassEligible({ "section type": "Offline", "section trainee type": "Community" }),
    true
  );
  assert.equal(
    getSectionTypeNormalized({ "section type": "Offline", "section trainee type": "Community" }),
    "community"
  );
  assert.equal(isSectionBypassEligible({ section_trainee_type: "Industry" }), true);

  // Non-eligible section types must return false
  assert.equal(isSectionBypassEligible({ "section type": "EIU Staff" }), false);
  assert.equal(isSectionBypassEligible({ "section type": "Student" }), false);
  assert.equal(isSectionBypassEligible({ "section type": "Faculty" }), false);
  assert.equal(isSectionBypassEligible({}), false);

  // Exact production bug IP (EIU Staff WIFI = 180.148.6.78) + port/IPv6-mapped variants
  const eiuStaffWhitelist = [
    { id: "eiu-staff-wifi", ip: "180.148.6.78", note: "EIU Staff WIFI" }
  ];
  assert.equal(matchIpAgainstWhitelist("180.148.6.78", eiuStaffWhitelist)?.note, "EIU Staff WIFI");
  assert.equal(matchIpAgainstWhitelist("180.148.6.78:54321", eiuStaffWhitelist)?.note, "EIU Staff WIFI");
  assert.equal(matchIpAgainstWhitelist("::ffff:180.148.6.78", eiuStaffWhitelist)?.note, "EIU Staff WIFI");
  assert.equal(matchIpAgainstWhitelist("180.148.6.79", eiuStaffWhitelist), null);
});

await test("should_query_section_and_whitelist_sequentially_and_emit_structured_bypass_reasons", async () => {
  const root = process.cwd();
  const dataJs = fs.readFileSync(path.join(root, "functions/api/trainee/checkin/data.js"), "utf8");
  const submitJs = fs.readFileSync(path.join(root, "functions/api/trainee/checkin/submit.js"), "utf8");

  // Regression guard: never run getSectionPsql + getCheckinIpWhitelist inside Promise.all on shared pg.Client
  assert(!/Promise\.all\([\s\S]*getSectionPsql[\s\S]*getCheckinIpWhitelist/m.test(dataJs), "data.js must await getSectionPsql and getCheckinIpWhitelist sequentially");
  assert(!/Promise\.all\([\s\S]*getSectionPsql[\s\S]*getCheckinIpWhitelist/m.test(submitJs), "submit.js must await getSectionPsql and getCheckinIpWhitelist sequentially");

  for (const reason of [
    "section_not_eligible",
    "ip_unavailable",
    "whitelist_empty",
    "ip_not_whitelisted",
    "whitelisted_wifi"
  ]) {
    assert(dataJs.includes(`"${reason}"`), `data.js missing bypassReason "${reason}"`);
  }
});

await test("should_wire_refresh_ip_buttons_cache_busting_and_i18n_in_frontend_bundles", async () => {
  const root = process.cwd();
  const reportHtml = fs.readFileSync(path.join(root, "public/report.html"), "utf8");
  const reportJs = fs.readFileSync(path.join(root, "public/js/report/main.js"), "utf8");
  const traineeJs = fs.readFileSync(path.join(root, "public/js/trainee/main.js"), "utf8");
  const i18nReport = fs.readFileSync(path.join(root, "public/js/shared/i18n-report.js"), "utf8");
  const i18nTrainee = fs.readFileSync(path.join(root, "public/js/shared/i18n-trainee.js"), "utf8");

  assert(reportHtml.includes('id="btnIpwlRefreshIp"'), "report.html missing #btnIpwlRefreshIp");
  assert(reportHtml.includes("refreshCurrentPublicIp(this)"), "report.html missing refreshCurrentPublicIp onclick");

  assert(reportJs.includes("/api/report/ip-whitelist?t=${Date.now()}"), "report/main.js missing cache-busting ?t=");
  assert(reportJs.includes('cache: "no-store"'), "report/main.js missing cache: no-store");
  assert(reportJs.includes("async function refreshCurrentPublicIp"), "report/main.js missing refreshCurrentPublicIp");
  assert(reportJs.includes("refreshCurrentPublicIp,"), "report/main.js must export refreshCurrentPublicIp");

  assert(traineeJs.includes("&_t=${Date.now()}"), "trainee/main.js missing cache-busting &_t=");
  assert(traineeJs.includes('id="checkinWhitelistBadge"'), "trainee/main.js missing #checkinWhitelistBadge");
  assert(traineeJs.includes(">Whitelist</span>"), "trainee/main.js missing literal Whitelist badge");
  assert(traineeJs.includes('badge.classList.toggle("d-none", !currentSectionCanBypassCode)'), "trainee/main.js must toggle #checkinWhitelistBadge strictly on currentSectionCanBypassCode");
  assert(traineeJs.includes('data-i18n="trainee.checkin.card_title"'), "trainee/main.js missing data-i18n for card_title");
  assert(traineeJs.includes('data-i18n="trainee.checkin.wifi_btn"'), "trainee/main.js missing data-i18n for wifi_btn");
  assert(!traineeJs.includes("btnRefreshCheckinIp"), "trainee/main.js must not include #btnRefreshCheckinIp");
  assert(!traineeJs.includes("checkinWifiStatus"), "trainee/main.js must not include #checkinWifiStatus");
  assert(!traineeJs.includes("trainee.checkin.wifi_code_required"), "trainee/main.js must not include wifi_code_required message");

  assert(i18nReport.includes("report.ipwl.refresh_btn") && i18nReport.includes("report.ipwl.refreshed"));
  assert(i18nTrainee.includes('"trainee.checkin.wifi_btn": "Điểm danh ngay"'), "i18n-trainee.js VI wifi_btn must be 'Điểm danh ngay' without (Wi-Fi)");
  assert(i18nTrainee.includes('"trainee.checkin.wifi_btn": "Check-in Now"'), "i18n-trainee.js EN wifi_btn must be 'Check-in Now' without (Wi-Fi)");
  assert(i18nTrainee.includes("trainee.checkin.wifi_fallback"));
  for (const key of [
    "trainee.checkin.card_title",
    "trainee.checkin.status_pending",
    "trainee.checkin.status_checked",
    "trainee.checkin.status_missed",
    "trainee.checkin.type_scheduled",
    "trainee.checkin.view_active_forms",
    "trainee.checkin.back_active"
  ]) {
    assert(i18nTrainee.includes(key), `i18n-trainee.js missing ${key}`);
  }
  assert(!i18nTrainee.includes("trainee.checkin.refresh_ip"), "i18n-trainee.js should remove unused refresh_ip key");
  assert(!i18nTrainee.includes("trainee.checkin.wifi_code_required"), "i18n-trainee.js should remove unused wifi_code_required key");

  // Simulate Refresh IP flow updating DOM state across consecutive fetches
  const mockIps = ["203.113.10.5", "118.69.77.22"];
  let idx = 0;
  const mockDom = { ipwlCurrentIp: { textContent: "-" }, btnIpwlQuickAdd: { disabled: true } };
  const fakeFetch = async (url, opts) => {
    assert(url.includes("?t="), "Refresh fetch must include ?t= cache-buster");
    assert.equal(opts.cache, "no-store");
    return {
      ok: true,
      json: async () => ({ success: true, data: { currentIp: mockIps[idx++], entries: [] } })
    };
  };
  for (const expectedIp of mockIps) {
    const res = await fakeFetch(`/api/report/ip-whitelist?t=${Date.now()}`, { cache: "no-store" });
    const data = await res.json();
    mockDom.ipwlCurrentIp.textContent = data.data.currentIp;
    mockDom.btnIpwlQuickAdd.disabled = !data.data.currentIp;
    assert.equal(mockDom.ipwlCurrentIp.textContent, expectedIp);
    assert.equal(mockDom.btnIpwlQuickAdd.disabled, false);
  }
});

const baseUrl = String(process.env.UAT_BASE_URL || "").trim().replace(/\/$/, "");
if (baseUrl) {
  console.log(`\n--- Running Live Preview M11 E2E Checks against ${baseUrl} ---`);

  await test("live_api_ip_whitelist_and_checkin_data_return_no_store_headers", async () => {
    const r1 = await fetch(`${baseUrl}/api/report/ip-whitelist?t=${Date.now()}`, { cache: "no-store" });
    assert(r1.status === 401 || r1.status === 403, `Expected 401/403, got ${r1.status}`);
    assertNoStoreHeaders(r1.headers, "LIVE /api/report/ip-whitelist");

    const r2 = await fetch(`${baseUrl}/api/trainee/checkin/data?sectionId=TEST&_t=${Date.now()}`, { cache: "no-store" });
    assert(r2.status === 401 || r2.status === 403, `Expected 401/403, got ${r2.status}`);
    assertNoStoreHeaders(r2.headers, "LIVE /api/trainee/checkin/data");
  });

  await test("live_preview_serves_refresh_ip_ui_and_no_store_client_bundles", async () => {
    const reportHtmlRes = await fetch(`${baseUrl}/report?_t=${Date.now()}`, { cache: "no-store" });
    assert.equal(reportHtmlRes.status, 200);
    const reportHtml = await reportHtmlRes.text();
    assert(reportHtml.includes("btnIpwlRefreshIp"), "Live /report missing btnIpwlRefreshIp");
    assert(reportHtml.includes("refreshCurrentPublicIp"), "Live /report missing refreshCurrentPublicIp");

    const reportJsRes = await fetch(`${baseUrl}/js/report/main.js?_t=${Date.now()}`, { cache: "no-store" });
    assert.equal(reportJsRes.status, 200);
    const reportJs = await reportJsRes.text();
    assert(reportJs.includes("refreshCurrentPublicIp"), "Live /js/report/main.js missing refreshCurrentPublicIp");
    assert(reportJs.includes('cache: "no-store"'), "Live /js/report/main.js missing cache: no-store");

    const traineeJsRes = await fetch(`${baseUrl}/js/trainee/main.js?_t=${Date.now()}`, { cache: "no-store" });
    assert.equal(traineeJsRes.status, 200);
    const traineeJs = await traineeJsRes.text();
    assert(traineeJs.includes('id="checkinWhitelistBadge"'), "Live /js/trainee/main.js missing checkinWhitelistBadge");
    assert(traineeJs.includes(">Whitelist</span>"), "Live /js/trainee/main.js missing Whitelist badge");
    assert(traineeJs.includes('data-i18n="trainee.checkin.card_title"'), "Live /js/trainee/main.js missing card_title data-i18n");
    assert(traineeJs.includes('data-i18n="trainee.checkin.wifi_btn"'), "Live /js/trainee/main.js missing wifi_btn data-i18n");
    assert(!traineeJs.includes("btnRefreshCheckinIp"), "Live /js/trainee/main.js must not include btnRefreshCheckinIp");
    assert(!traineeJs.includes("checkinWifiStatus"), "Live /js/trainee/main.js must not include checkinWifiStatus");
    assert(traineeJs.includes("_t="), "Live /js/trainee/main.js missing _t= cache-buster");
  });
} else {
  console.log("\nℹ️ UAT_BASE_URL not set; live Preview M11 HTTP checks skipped.");
}

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;

console.log("\n==================================================================");
console.log(`M11 E2E RESULTS: ${passed} passed, ${failed} failed.`);
console.log("==================================================================");
process.exit(failed > 0 ? 1 : 0);
