/**
 * test-script/test-foundation-adapters.mjs
 * Unit tests for Wave 1 Layer 1 adapter enhancements.
 */

import assert from "node:assert/strict";
import fs from "node:fs";
import { createApiClient, ApiError } from "../public/js/shared/api-client.js";
import { mountExistingModal, closeModalByElement, getTopModalZIndex } from "../public/js/shared/ui/modal-engine.js";
import { createCombobox, renderBilingualOrgOption, computeMenuPosition } from "../public/js/shared/ui/combobox.js";
import { renderScopeBadge } from "../public/js/shared/ui/scope-badge.js";
import { initTabs, showTab } from "../public/js/shared/ui/tabs.js";
import { bindDataActions, bindDigitsOnly } from "../public/js/shared/ui/form-utils.js";
import { escapeHtml } from "../functions/_lib/html-escape.js";
import { onRequestGet as healthGet } from "../functions/api/health.js";
import { onRequestPost as logoutPost } from "../functions/api/auth/logout.js";
import { sanitizeNextPath, issueSessionToken } from "../functions/_lib/security.js";
import { buildOAuthCallbackResponse, serializeInlineScriptJson } from "../functions/api/auth/oauth/callback.js";
import { isSuperUserCaller, assignUserRolesShared, revokeUserRolesShared } from "../functions/_lib/auth/role-assignment-service.js";
import { onRequestGet as businessRolesGet } from "../functions/api/report/business-roles.js";
import { onRequestPost as setPinPost } from "../functions/api/auth/set-pin.js";
import { onRequestPost as logEmailViewPost } from "../functions/api/report/log-email-view.js";
import { onRequestPost as registerPendingPost } from "../functions/api/trainee/organizations/register-pending.js";
import { onRequestPost as traineePinSetPost } from "../functions/api/trainee/pin/set.js";
import { onRequestPost as adminRbacPost } from "../functions/api/admin/rbac.js";
import { VN_ACCENTED_FROM, VN_ACCENTED_TO, normalizeVnText as beNormalizeVnText, tokenizeSearchQuery, sqlNormalizeVn } from "../functions/_lib/text-normalize.js";
import { normalizeVnText as feNormalizeVnText, stripOrgNoiseWordsNormalized } from "../public/js/shared/text-normalize.js";
import { isServiceAccount, normalizePin4, setUserPinUnified, verifyUserPinUnified } from "../functions/_lib/auth/pin-service.js";
import { getUserType } from "../functions/_lib/domain/trainee-classification.js";
import { onRequestGet as profileGet, onRequestPost as profilePost } from "../functions/api/profile.js";

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`✅ ${name}`);
}

console.log("=== Wave 1 Layer 1 Adapter Unit Tests ===");

await test("adapter exports exist on modal-engine, combobox, tabs, form-utils", () => {
  assert.equal(typeof mountExistingModal, "function");
  assert.equal(typeof closeModalByElement, "function");
  assert.equal(typeof getTopModalZIndex, "function");
  assert.equal(getTopModalZIndex(), 0);
  assert.equal(closeModalByElement(null), false);
  assert.equal(typeof createCombobox, "function");
  assert.equal(typeof initTabs, "function");
  assert.equal(typeof showTab, "function");
  assert.equal(typeof bindDataActions, "function");
  assert.equal(typeof bindDigitsOnly, "function");
});

await test("createApiClient: Bearer injection, success:false throw, and 200 {ok:false} preserved", async () => {
  const origFetch = globalThis.fetch;
  const seenHeaders = [];
  let mode = "pin_fail";

  globalThis.fetch = async (url, opts) => {
    seenHeaders.push(opts?.headers || {});
    if (url === "/api/auth/me") {
      return new Response(JSON.stringify({ authenticated: true, email: "u@eiu.edu.vn" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "pin_fail") {
      return new Response(JSON.stringify({ success: true, data: { ok: false } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "env_fail") {
      return new Response(JSON.stringify({ success: false, message: "Bad payload" }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "conflict") {
      return new Response(JSON.stringify({ success: false, error: "Stale row", code: "CONFLICT" }), {
        status: 409,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "readonly") {
      return new Response(JSON.stringify({ success: false, error: "Blocked", code: "PDADMIN_PREVIEW_READONLY" }), {
        status: 403,
        headers: { "content-type": "application/json" }
      });
    }
    if (mode === "retry_401") {
      mode = "retry_ok";
      return new Response(JSON.stringify({ success: false, error: "Expired" }), {
        status: 401,
        headers: { "content-type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ success: true, data: { recovered: true } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };

  try {
    let conflictCaught = false;
    const client = createApiClient({
      getToken: () => "tok-123",
      onConflict: () => { conflictCaught = true; },
      mapError: (err) => {
        if (err.code === "PDADMIN_PREVIEW_READONLY") {
          return new ApiError("READONLY_MAPPED", { status: err.status, code: err.code, payload: err.payload });
        }
        return err;
      }
    });

    // 1. Preserve HTTP 200 { success: true, data: { ok: false } }
    const pinRes = await client.post("/api/auth/verify-pin", { pin: "0000" });
    assert.deepEqual(pinRes, { success: true, data: { ok: false } });
    assert.equal(seenHeaders[0].Authorization, "Bearer tok-123");

    // 2. Throw on HTTP 200 { success: false, message }
    mode = "env_fail";
    await assert.rejects(() => client.get("/api/x"), (err) => err instanceof ApiError && err.message === "Bad payload");

    // 3. 409 triggers onConflict
    mode = "conflict";
    await assert.rejects(() => client.post("/api/x", {}), (err) => err.isConflict === true);
    assert.equal(conflictCaught, true);

    // 4. mapError hook maps PDADMIN_PREVIEW_READONLY
    mode = "readonly";
    await assert.rejects(() => client.post("/api/trainee/register", {}), (err) => err.message === "READONLY_MAPPED");

    // 5. 401 cookie recovery retries WITHOUT stale Bearer header
    seenHeaders.length = 0;
    mode = "retry_401";
    const rec = await client.get("/api/protected");
    assert.deepEqual(rec, { success: true, data: { recovered: true } });
    assert.equal(seenHeaders[0].Authorization, "Bearer tok-123");
    assert.equal(seenHeaders[2].Authorization, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});

await test("Wave 2 backend: shared html-escape, health, logout cookies & roles.js reuse", async () => {
  assert.equal(escapeHtml(`<script>'\"&`), "&lt;script&gt;&#39;&quot;&amp;");

  const healthRes = await healthGet({ env: { DB_MODE: "psql" } });
  assert.equal(healthRes.status, 200);
  assert.match(healthRes.headers.get("cache-control") || "", /no-store/);
  assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");
  const healthJson = await healthRes.json();
  assert.equal(healthJson.success, true);
  assert.equal(healthJson.dbMode, "psql");
  assert.ok(healthJson.timestamp);

  const logoutRes = await logoutPost({ request: new Request("https://dev.pd-onestop.pages.dev/api/auth/logout", { method: "POST" }) });
  assert.equal(logoutRes.status, 200);
  assert.match(logoutRes.headers.get("cache-control") || "", /no-store/);
  assert.equal(logoutRes.headers.get("x-content-type-options"), "nosniff");
  const setCookies = typeof logoutRes.headers.getSetCookie === "function"
    ? logoutRes.headers.getSetCookie()
    : [logoutRes.headers.get("set-cookie") || ""];
  const joined = setCookies.join(" | ");
  assert.ok(joined.includes("pd_session="), "logout must clear pd_session");
  assert.ok(joined.includes("pd_user="), "logout must clear pd_user");

  const rolesSrc = fs.readFileSync("functions/api/admin/roles.js", "utf8");
  assert.ok(rolesSrc.includes("assignUserRolesShared"), "roles.js must reuse assignUserRolesShared");
  assert.ok(rolesSrc.includes("revokeUserRolesShared"), "roles.js must reuse revokeUserRolesShared");
  assert.equal(healthJson.authMode, undefined, "health.js must not leak stale authMode mock note");
  assert.ok(!JSON.stringify(healthJson).includes("mock-signed-session-token"));
});

await test("Phase 08a SEC-1 & SEC-2: sanitizeNextPath XSS rejection + OAuth callback escaped JSON & nonce CSP", async () => {
  assert.equal(sanitizeNextPath("/client/?inquiry=INQ-1"), "/client/?inquiry=INQ-1");
  assert.equal(sanitizeNextPath("/report"), "/report");
  assert.equal(sanitizeNextPath("/</script><script>alert(1)</script>"), "");
  assert.equal(sanitizeNextPath("/foo\"bar"), "");
  assert.equal(sanitizeNextPath("/foo'bar"), "");
  assert.equal(sanitizeNextPath("/foo`bar"), "");
  assert.equal(sanitizeNextPath("//evil.com"), "");
  assert.equal(sanitizeNextPath("/foo\nbar"), "");

  const escaped = serializeInlineScriptJson("</script>&\u2028\u2029");
  assert.ok(!escaped.includes("<"), "must escape <");
  assert.ok(!escaped.includes(">"), "must escape >");
  assert.ok(!escaped.includes("&"), "must escape &");
  assert.ok(escaped.includes("\\u003c"), "must emit \\u003c");
  assert.ok(escaped.includes("\\u2028") && escaped.includes("\\u2029"));

  const cbRes = buildOAuthCallbackResponse({
    verifiedEmail: "u@eiu.edu.vn",
    token: "v1.abc.def",
    expiresAt: "2026-12-30T00:00:00Z",
    roles: ["trainee"],
    finalRedirectUrl: "https://dev.pd-onestop.pages.dev/</script><script>alert(1)</script>",
    request: new Request("https://dev.pd-onestop.pages.dev/api/auth/oauth/callback"),
    expiresInSeconds: 3600,
    clearNonceCookie: "pd_oauth_nonce=; Path=/api/auth/oauth; Max-Age=0"
  });
  assert.equal(cbRes.headers.get("x-content-type-options"), "nosniff");
  assert.match(cbRes.headers.get("cache-control") || "", /no-store/);
  const csp = cbRes.headers.get("content-security-policy") || "";
  const nonceMatch = csp.match(/script-src 'nonce-([a-f0-9]+)'/);
  assert.ok(nonceMatch, `expected nonce CSP, got: ${csp}`);
  const html = await cbRes.text();
  assert.ok(html.includes(`<script nonce="${nonceMatch[1]}">`), "script tag must match CSP nonce");
  assert.ok(!html.includes("</script><script>alert(1)</script>"), "raw XSS payload must not appear");
  assert.ok(html.includes("\\u003c/script\\u003e"), "redirect URL must be unicode-escaped");
});

await test("Phase 08a SEC-3: admin cannot escalate to super_user or revoke privileged accounts", async () => {
  const mockEnv = { DB_MODE: "mock", API_SESSION_SECRET: "unit-test-secret-08a", ADMIN_EMAILS: "root@eiu.edu.vn,super@eiu.edu.vn" };
  assert.equal(isSuperUserCaller({ isEnvAdmin: false, roles: ["admin"] }), false);
  assert.equal(isSuperUserCaller({ isEnvAdmin: false, roles: ["super_user"] }), true);
  assert.equal(isSuperUserCaller({ isEnvAdmin: true, roles: [] }), true);

  const plainAdminAuth = { email: "plain.admin@eiu.edu.vn", isEnvAdmin: false, roles: ["admin"] };
  for (const targetRole of ["super_user", "admin", "pdadmin"]) {
    const out = await assignUserRolesShared(mockEnv, plainAdminAuth, { email: "victim@eiu.edu.vn", roles: [targetRole] });
    assert.equal(out.ok, false);
    assert.equal(out.status, 403, `plain admin must get 403 assigning ${targetRole}`);
  }
  const revokeEnvAdmin = await revokeUserRolesShared(mockEnv, plainAdminAuth, "root@eiu.edu.vn");
  assert.equal(revokeEnvAdmin.ok, false);
  assert.equal(revokeEnvAdmin.status, 403);

  // Verify business-roles.js uses isSuperUserCaller (not isPrivilegedCaller) for allowedRoles & editable
  const brSrc = fs.readFileSync("functions/api/report/business-roles.js", "utf8");
  assert.ok(brSrc.includes("isSuperUserCaller"), "business-roles.js must use isSuperUserCaller");
  assert.ok(!brSrc.includes("isPrivilegedCaller"), "business-roles.js must not use isPrivilegedCaller");

  const adminTok = await issueSessionToken("plain.admin@eiu.edu.vn", mockEnv, "admin", ["admin"]);
  const brAdminDenied = await businessRolesGet({
    env: mockEnv,
    request: new Request("https://dev.pd-onestop.pages.dev/api/report/business-roles", {
      headers: { Authorization: `Bearer ${adminTok.token}` }
    })
  });
  // In mock mode without DB row, requirePermission resolves ['trainee'] -> 403
  assert.equal(brAdminDenied.status, 403);

  const superTok = await issueSessionToken("super@eiu.edu.vn", mockEnv, "admin", ["super_user"]);
  const brSuperRes = await businessRolesGet({
    env: mockEnv,
    request: new Request("https://dev.pd-onestop.pages.dev/api/report/business-roles", {
      headers: { Authorization: `Bearer ${superTok.token}` }
    })
  });
  assert.equal(brSuperRes.status, 200);
  const brSuperJson = await brSuperRes.json();
  assert.ok(brSuperJson.data.allowedRoles.includes("super_user"), "super_user should see super_user in allowedRoles");
});

await test("Phase 08a RBAC-1..3: pdadmin/report_viewer PIN & log-email-view, preview-readonly 403, admin/rbac super_user write", async () => {
  const mockEnv = { DB_MODE: "mock", API_SESSION_SECRET: "unit-test-secret-08a" };
  const pdTok = await issueSessionToken("pd@eiu.edu.vn", mockEnv, "report", ["pdadmin"]);
  const rvTok = await issueSessionToken("rv@eiu.edu.vn", mockEnv, "report", ["report_viewer"]);
  const adminTok = await issueSessionToken("plain.admin@eiu.edu.vn", mockEnv, "admin", ["admin"]);

  for (const [label, tok] of [["pdadmin", pdTok], ["report_viewer", rvTok]]) {
    const pinRes = await setPinPost({
      env: mockEnv,
      request: new Request("https://dev.pd-onestop.pages.dev/api/auth/set-pin", {
        method: "POST",
        headers: { Authorization: `Bearer ${tok.token}`, "content-type": "application/json" },
        body: JSON.stringify({ pin: "1234" })
      })
    });
    assert.equal(pinRes.status, 200, `${label} must be allowed on /api/auth/set-pin`);

    const logRes = await logEmailViewPost({
      env: mockEnv,
      request: new Request("https://dev.pd-onestop.pages.dev/api/report/log-email-view", {
        method: "POST",
        headers: { Authorization: `Bearer ${tok.token}`, "content-type": "application/json" },
        body: JSON.stringify({ sectionId: "S1", mappingId: "M1", action: "show" })
      })
    });
    assert.equal(logRes.status, 200, `${label} must be allowed on /api/report/log-email-view`);
  }

  // pdadmin preview-readonly guard present on register-pending & trainee/pin/set
  const pdTraineeTok = await issueSessionToken("pd@eiu.edu.vn", mockEnv, "trainee", ["pdadmin", "trainee"]);
  for (const file of [
    "functions/api/trainee/organizations/register-pending.js",
    "functions/api/trainee/pin/set.js"
  ]) {
    const src = fs.readFileSync(file, "utf8");
    assert.ok(src.includes("isPdadminPreviewOnly"), `${file} must call isPdadminPreviewOnly`);
    assert.ok(src.includes("pdadminPreviewReadonlyResponse"), `${file} must return pdadminPreviewReadonlyResponse`);
  }
  // Confirm non-trainee pdadmin token is rejected 403 on trainee write routes
  const regRes = await registerPendingPost({
    env: mockEnv,
    request: new Request("https://dev.pd-onestop.pages.dev/api/trainee/organizations/register-pending", {
      method: "POST",
      headers: { Authorization: `Bearer ${pdTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "Test Org" })
    })
  });
  assert.equal(regRes.status, 403);

  const trPinRes = await traineePinSetPost({
    env: mockEnv,
    request: new Request("https://dev.pd-onestop.pages.dev/api/trainee/pin/set", {
      method: "POST",
      headers: { Authorization: `Bearer ${pdTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ email: "pd@eiu.edu.vn", pin: "1234" })
    })
  });
  assert.equal(trPinRes.status, 403);
  assert.ok(pdTraineeTok.token.startsWith("v1."));

  // admin/rbac POST blocked for plain admin
  const rbacRes = await adminRbacPost({
    env: mockEnv,
    request: new Request("https://dev.pd-onestop.pages.dev/api/admin/rbac", {
      method: "POST",
      headers: { Authorization: `Bearer ${adminTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ policy: {} })
    })
  });
  assert.equal(rbacRes.status, 403, "plain admin must be blocked from updating RBAC policy");
});

await test("Phase 08b: self-hosted logo PNG, zero postimg/eager sheetjs, combobox race & modal-engine insertBefore guards", () => {
  // 1. Self-hosted logo exists & is valid PNG
  const logoBuf = fs.readFileSync("public/assets/logo-white.png");
  assert.ok(logoBuf.length > 1000, "logo-white.png must be non-empty");
  assert.deepEqual([...logoBuf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  // 2. Zero postimg.cc references across all 5 HTML entrypoints
  for (const html of ["public/index.html", "public/admin/index.html", "public/client/index.html", "public/trainee/index.html", "public/report.html"]) {
    const src = fs.readFileSync(html, "utf8");
    assert.ok(!src.includes("postimg.cc"), `${html} must not reference postimg.cc`);
    assert.ok(src.includes("/assets/logo-white.png"), `${html} must reference /assets/logo-white.png`);
  }

  // 3. No eager SheetJS script tag in report.html; lazy loader exists in enrollment.js
  const reportHtml = fs.readFileSync("public/report.html", "utf8");
  assert.ok(!reportHtml.includes("cdn.sheetjs.com"), "report.html must not eagerly load SheetJS");
  const enrollmentSrc = fs.readFileSync("public/js/report/enrollment.js", "utf8");
  assert.ok(enrollmentSrc.includes("ensureXlsxLoaded"), "enrollment.js must lazy-load SheetJS via ensureXlsxLoaded");

  // 4. Static source guards for combobox race/Esc/Enter & modal-engine insertBefore
  const comboSrc = fs.readFileSync("public/js/shared/ui/combobox.js", "utf8");
  assert.ok(comboSrc.includes("seq !== querySeq || !isOpen"), "combobox.js must guard stale async responses");
  assert.ok(comboSrc.includes("e.stopPropagation();"), "combobox.js Escape must stopPropagation when open");
  assert.ok(comboSrc.includes('new MouseEvent("mousedown"'), "combobox.js Enter must trigger custom footerAction");

  const modalSrc = fs.readFileSync("public/js/shared/ui/modal-engine.js", "utf8");
  assert.ok(modalSrc.includes("entry.originalNextSibling.parentElement === entry.originalParent"), "modal-engine.js must guard insertBefore refNode");

  // 5. Single /api/auth/me & isAdminUser fallback
  const adminMain = fs.readFileSync("public/js/admin/main.js", "utf8");
  assert.ok(!adminMain.includes('fetch("/api/auth/me"'), "admin/main.js must use getSessionMe()");
  assert.ok(adminMain.includes("isAdminUser(me)"), "admin/main.js must use isAdminUser(me)");
  const traineeMain = fs.readFileSync("public/js/trainee/main.js", "utf8");
  assert.ok(!traineeMain.includes('fetch("/api/auth/me"'), "trainee/main.js must use getSessionMe()");
  const switcherSrc = fs.readFileSync("public/portal-switcher.js", "utf8");
  assert.ok(switcherSrc.includes("preserveSessionCache: true"), "portal-switcher.js must preserve unauth cache during boot");
});

await test("Phase 08d: bilingual text-normalize parity, NFC sqlNormalizeVn, mass-register cols & --bs-primary tokens", () => {
  // 1. Exact 1:1 translate() character parity
  assert.equal(VN_ACCENTED_FROM.length, VN_ACCENTED_TO.length, "VN translate strings must have exact 1:1 length parity");
  assert.ok(VN_ACCENTED_FROM.length >= 67);

  // 2. NFC & NFD Vietnamese normalization + FE/BE 1:1 parity
  const samples = [
    ["Đại học Quốc tế Miền Đông", "dai hoc quoc te mien dong"],
    ["Đại học Quốc tế Miền Đông".normalize("NFD"), "dai hoc quoc te mien dong"],
    ["Đắk Lắk — Công ty Cổ phần", "dak lak cong ty co phan"],
    ["Eastern International University", "eastern international university"]
  ];
  for (const [input, expected] of samples) {
    assert.equal(beNormalizeVnText(input), expected, `BE normalize failed for ${input}`);
    assert.equal(feNormalizeVnText(input), expected, `FE normalize failed for ${input}`);
  }
  assert.equal(
    stripOrgNoiseWordsNormalized("Trường Đại học Quốc tế Miền Đông"),
    stripOrgNoiseWordsNormalized("dai hoc quoc te mien dong")
  );
  assert.deepEqual(tokenizeSearchQuery("Công ty TNHH Đại học Quốc tế Miền Đông"), ["dai", "hoc", "quoc", "te", "mien", "dong"]);

  // 3. sqlNormalizeVn wraps normalize(..., NFC)
  const sqlExpr = sqlNormalizeVn('p."name"');
  assert.ok(sqlExpr.includes("normalize(lower(COALESCE(") && sqlExpr.includes("NFC"), "sqlNormalizeVn must wrap normalize(..., NFC)");
  assert.ok(sqlExpr.includes("translate("), "sqlNormalizeVn must use pure translate()");

  // 4. mass-register.js fixed oce_industry_list column names
  const mrSrc = fs.readFileSync("functions/api/report/mass-register.js", "utf8");
  const orgLoaderMatch = mrSrc.match(/async function loadOrganizationOptions[\s\S]*?catch \(err\)/);
  assert.ok(orgLoaderMatch, "loadOrganizationOptions must exist in mass-register.js");
  const orgLoaderSql = orgLoaderMatch[0];
  assert.ok(orgLoaderSql.includes('"company_id"'), "loadOrganizationOptions must query company_id");
  assert.ok(orgLoaderSql.includes('"company_name_VN"') && orgLoaderSql.includes('"company_name_GB"'), "loadOrganizationOptions must query company_name_VN/GB");
  assert.ok(!orgLoaderSql.includes('"client id"') && !orgLoaderSql.includes('"client name vn"') && !orgLoaderSql.includes('"client name en"'), "loadOrganizationOptions must not query non-existent oce_industry_list client columns");

  // 5. tokens.css maps --bs-primary to OCE Navy without !important
  const tokensCss = fs.readFileSync("public/css/shared/tokens.css", "utf8");
  const tokensNoComments = tokensCss.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(tokensNoComments.includes("--bs-primary: #003087;"), "tokens.css must define --bs-primary: #003087");
  assert.ok(tokensNoComments.includes("--bs-primary-rgb: 0, 48, 135;"), "tokens.css must define --bs-primary-rgb");
  assert.ok(!tokensNoComments.includes("!important"), "tokens.css rules must not use !important");

  // 6. components.css uses align-items: flex-start for mounted Bootstrap modals (no portal override)
  const compCss = fs.readFileSync("public/css/shared/components.css", "utf8");
  assert.ok(compCss.includes("align-items: flex-start;"), "components.css must use align-items: flex-start on .modal.pd-modal--open");
  const rptCss = fs.readFileSync("public/css/portal-report.css", "utf8");
  const rptModalMatch = rptCss.match(/\.pd-modal-backdrop\s*>\s*\.modal\.pd-modal--open\s*\{[^}]*\}/);
  assert.ok(!rptModalMatch || !rptModalMatch[0].includes("align-items: center"), "portal-report.css must not override modal alignment back to center");
});

await test("Phase 08e: hide hex IDs, visualViewport combobox clamp, :focus-visible close, subtab gap & Check-in QR", () => {
  // 1. renderBilingualOrgOption hides raw hex IDs by default and never appends inline on main line
  const htmlDefault = renderBilingualOrgOption({
    id: "1af60c56",
    name_vn: "Công ty TNHH Polytex Far Eastern (Việt Nam)",
    name_gb: "Polytex Far Eastern (Vietnam) Ltd."
  }, 0, { lang: "vi" });
  assert.ok(!htmlDefault.includes("1af60c56"), "renderBilingualOrgOption must hide raw hex ID by default");
  assert.ok(htmlDefault.includes("Công ty TNHH Polytex Far Eastern (Việt Nam)"), "must include VN org name");

  // Explicit showId renders only as secondary muted row, never inline inside .pd-combobox-option-main
  const htmlWithId = renderBilingualOrgOption({ id: "1af60c56", name_vn: "Polytex" }, 0, { showId: true });
  const mainPart = htmlWithId.match(/<div class="pd-combobox-option-main">[\s\S]*?<\/div>/)?.[0] || "";
  assert.ok(!mainPart.includes("1af60c56"), "showId must never render inline inside .pd-combobox-option-main");
  assert.ok(htmlWithId.includes('<div class="pd-combobox-option-sub">1af60c56</div>'), "showId must render on secondary row");

  const callers = [
    "public/js/report/enrollment.js",
    "public/js/admin/pending-orgs.js",
    "public/js/admin/roles-rbac.js",
    "public/js/trainee/profile-org.js",
    "public/js/report/business-roles.js"
  ];
  for (const rel of callers) {
    const src = fs.readFileSync(rel, "utf8");
    assert.ok(!src.includes("showId: true"), `${rel} must not pass showId: true`);
  }

  // 2. combobox.js is DOM-anchored (.pd-combobox-wrap + position:absolute), uses window.visualViewport, and cleans up listeners
  const comboSrc = fs.readFileSync("public/js/shared/ui/combobox.js", "utf8");
  assert.ok(comboSrc.includes("pd-combobox-wrap"), "combobox.js must wrap input inside .pd-combobox-wrap");
  assert.ok(comboSrc.includes("window.visualViewport"), "combobox.js must read window.visualViewport");
  assert.ok(comboSrc.includes("attachViewportListeners") && comboSrc.includes("detachViewportListeners"), "combobox.js must attach/detach visualViewport listeners");
  assert.ok(comboSrc.includes("calc(100% + 4px)"), "combobox.js must anchor relative to wrapper using calc(100% + 4px)");

  // 3. components.css DOM-anchored menu, horizontal custom action row, close button :focus-visible & subtab gap + i18n-report short QR label
  const compCss = fs.readFileSync("public/css/shared/components.css", "utf8");
  const menuBlock = compCss.match(/\.pd-combobox-menu\s*\{[^}]*\}/)?.[0] || "";
  assert.ok(menuBlock.includes("position: absolute;"), ".pd-combobox-menu must use position: absolute (not fixed)");
  const actionBlock = compCss.match(/\.pd-combobox-option--action\s*\{[^}]*\}/)?.[0] || "";
  assert.ok(actionBlock.includes("flex-direction: row;"), ".pd-combobox-option--action must use flex-direction: row");
  const profileFieldsSrc = fs.readFileSync("public/js/shared/ui/unified-profile-fields.js", "utf8");
  assert.ok(profileFieldsSrc.includes("pd-combobox-option--action") && profileFieldsSrc.includes("</i><span>"), "#useThisNameBtn must use horizontal action class and wrap text in <span>");
  assert.ok(compCss.includes(".modal-header .btn-close:focus:not(:focus-visible)"), "components.css must suppress touch focus ring");
  assert.ok(compCss.includes(".modal-header .btn-close:focus-visible"), "components.css must keep keyboard :focus-visible ring");
  const subtabBlock = compCss.match(/\.pd-subtab\s*\{[^}]*\}/)?.[0] || "";
  assert.ok(subtabBlock.includes("gap: 6px;"), ".pd-subtab must define gap: 6px");
  assert.ok(compCss.includes(".pd-page-header-row") && compCss.includes(".pd-profile-btn-inline"), "components.css must define inline header row rules");

  const i18nRpt = fs.readFileSync("public/js/shared/i18n-report.js", "utf8");
  assert.ok(i18nRpt.includes('"report.btn.checkin_link": "QR Điểm danh"'), "VI report button must be QR Điểm danh");
  assert.ok(i18nRpt.includes('"report.btn.checkin_link": "Check-in QR"'), "EN report button must be Check-in QR");
});

await test("Phase 09a: computeMenuPosition no-overlap, ScopeBadge resolution & full VI/EN i18n parity", () => {
  // 1. No-Overlap combobox math across 5 extreme iOS visualViewport cases
  const vp = { vvTop: 0, vvLeft: 0, vvHeight: 360, vvWidth: 375 };
  // Normal below
  const c1 = computeMenuPosition({ top: 60, bottom: 100, left: 16, width: 343 }, vp, 180);
  assert.equal(c1.openUp, false);
  assert.ok(c1.top >= 100 && c1.top + Math.min(c1.maxHeight, 180) <= 352);
  // Tight below -> flips above
  const c2 = computeMenuPosition({ top: 280, bottom: 320, left: 16, width: 343 }, vp, 180);
  assert.equal(c2.openUp, true);
  assert.ok(c2.top + Math.min(c2.maxHeight, 180) <= 280, `Flip-up overlapped input: top=${c2.top} h=${c2.maxHeight}`);
  // Very tight above (avail = 30px) -> must cap strictly to 30px, NEVER force 48px over input
  const c3 = computeMenuPosition({ top: 42, bottom: 340, left: 16, width: 343 }, vp, 180);
  assert.equal(c3.openUp, true);
  assert.equal(c3.maxHeight, 30, `Must cap strictly to avail=30, got ${c3.maxHeight}`);
  assert.ok(c3.top + c3.maxHeight <= 42, `Tight above overlapped input: top=${c3.top} h=${c3.maxHeight}`);
  // Extremely cramped (avail = 10px) -> hidden: true, zero overlap
  const c4 = computeMenuPosition({ top: 22, bottom: 350, left: 16, width: 343 }, vp, 180);
  assert.equal(c4.hidden, true, "Must hide menu when avail < 24px instead of overlapping input");
  // Input scrolled slightly above vvTop -> spaceBelow still clean, never overlaps input
  const c5 = computeMenuPosition({ top: -10, bottom: 30, left: 16, width: 343 }, vp, 180);
  assert.equal(c5.openUp, false);
  assert.ok(c5.top >= 30, `Scrolled-above input overlapped: top=${c5.top}`);

  // 2. ScopeBadge resolution (EIU, non-EIU, EN, empty)
  const eiuHtml = renderScopeBadge({
    isEiu: true,
    clientScope: { departments: ["T0001"], traineeTypes: ["Staff"] },
    resolvedDepartments: [{ id: "T0001", name: "Becamex Business School" }],
    lang: "vi"
  });
  assert.ok(eiuHtml.includes("Becamex Business School") && !eiuHtml.includes("T0001"), "Must resolve T0001");
  assert.ok(eiuHtml.includes("Khoa/Đơn vị:") && !eiuHtml.includes("•"), "EIU uses Khoa/Đơn vị with no bullet");
  const corpHtml = renderScopeBadge({
    isEiu: false,
    clientScope: { departments: ["T0001"], traineeTypes: ["Industry"] },
    resolvedDepartments: [{ id: "T0001", name: "Office of Community Engagement" }],
    lang: "vi"
  });
  assert.ok(!corpHtml.includes("Office of Community Engagement") && !corpHtml.includes("T0001"), "Non-EIU must suppress EIU departments pill completely");
  assert.ok(!corpHtml.includes("Khoa/Đơn vị"), "Non-EIU must not show Khoa/Đơn vị");
  const pills = corpHtml.match(/<span class="pd-scope-pill">[\s\S]*?<\/span>/g) || [];
  assert.equal(pills.length, 1);
  assert.equal((pills[0].match(/:/g) || []).length, 1, `Pill must have exactly 1 colon: ${pills[0]}`);
  const enHtml = renderScopeBadge({
    isEiu: true,
    clientScope: { departments: ["T0001"] },
    resolvedDepartments: [{ id: "T0001", name: "Office of Community Engagement" }],
    lang: "en"
  });
  assert.ok(enHtml.includes("Unit:") && enHtml.includes("Office of Community Engagement"));
  assert.equal(renderScopeBadge({ isEiu: false, clientScope: null }), "");

  // 3. VI/EN key parity across all 6 i18n dictionaries + title/spelling rules
  const dictFiles = ["i18n.js", "i18n-home.js", "i18n-client.js", "i18n-trainee.js", "i18n-admin.js", "i18n-report.js"];
  for (const f of dictFiles) {
    const src = fs.readFileSync(`public/js/shared/${f}`, "utf8");
    const viBlock = src.match(/\bvi:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*en:/)?.[1] || "";
    const enBlock = src.match(/\ben:\s*\{([\s\S]*?)\n\s*\}\s*\n\s*\}/)?.[1] || "";
    const viKeys = new Set([...viBlock.matchAll(/"([^"]+)":/g)].map((m) => m[1]));
    const enKeys = new Set([...enBlock.matchAll(/"([^"]+)":/g)].map((m) => m[1]));
    assert.deepEqual([...viKeys].filter((k) => !enKeys.has(k)), [], `${f} missing EN keys`);
    assert.deepEqual([...enKeys].filter((k) => !viKeys.has(k)), [], `${f} missing VI keys`);
  }
  const i18nAdm = fs.readFileSync("public/js/shared/i18n-admin.js", "utf8");
  const i18nRpt = fs.readFileSync("public/js/shared/i18n-report.js", "utf8");
  assert.ok(i18nAdm.includes('"admin.title": "Quản Trị PD Hub"'), "VI admin.title must be Quản Trị PD Hub");
  assert.ok(i18nAdm.includes('"admin.title": "PD Hub Admin"'), "EN admin.title must stay PD Hub Admin");
  assert.ok(i18nRpt.includes('"report.btn.ip_whitelist": "Wi-Fi Whitelist"'), "report Wi-Fi Whitelist spelling required");
});

await test("Phase 09b: service_account PIN lockout, dual-write/dual-read PIN, /api/profile, v_active_trainees & !isEiu guards", async () => {
  const mockEnv = { API_SESSION_SECRET: "test-secret-09b", DB_MODE: "mock", MOCK_PIN: "2468" };

  // 1. normalizePin4 handles integer / leading zeros cleanly
  assert.equal(normalizePin4(123), "0123");
  assert.equal(normalizePin4("0042"), "0042");
  assert.equal(normalizePin4(""), "");
  assert.equal(normalizePin4("abcd"), "");

  // 2. isServiceAccount detects eoffice2, account_type='service_account', and SERVICE_ACCOUNT_EMAILS
  assert.equal(isServiceAccount("eoffice2@eiu.edu.vn"), true);
  assert.equal(isServiceAccount("ops@eiu.edu.vn", { account_type: "service_account" }), true);
  assert.equal(isServiceAccount("bot@eiu.edu.vn", null, { SERVICE_ACCOUNT_EMAILS: "bot@eiu.edu.vn" }), true);
  assert.equal(isServiceAccount("hung.le@eiu.edu.vn", { account_type: "person" }), false);

  // 3. setUserPinUnified blocks service_account with 403 SERVICE_ACCOUNT_PIN_DISABLED
  const blocked = await setUserPinUnified(mockEnv, "eoffice2@eiu.edu.vn", "1234");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.code, "SERVICE_ACCOUNT_PIN_DISABLED");
  const okPin = await setUserPinUnified(mockEnv, "haw.chiang@eiu.edu.vn", "1234");
  assert.equal(okPin.ok, true);

  // 4. All 3 PIN write endpoints reject eoffice2 with 403 SERVICE_ACCOUNT_PIN_DISABLED
  const svcTok = await issueSessionToken("eoffice2@eiu.edu.vn", mockEnv, "admin", ["super_user", "admin"]);
  const svcHdr = { authorization: `Bearer ${svcTok.token}`, "content-type": "application/json" };
  const rAuthPin = await setPinPost({ request: new Request("https://test/api/auth/set-pin", { method: "POST", headers: svcHdr, body: JSON.stringify({ pin: "1234" }) }), env: mockEnv });
  assert.equal(rAuthPin.status, 403);
  assert.equal((await rAuthPin.json()).code, "SERVICE_ACCOUNT_PIN_DISABLED");
  const svcTrTok = await issueSessionToken("eoffice2@eiu.edu.vn", mockEnv, "trainee", ["trainee"]);
  const rTrPin = await traineePinSetPost({ request: new Request("https://test/api/trainee/pin/set", { method: "POST", headers: { authorization: `Bearer ${svcTrTok.token}`, "content-type": "application/json" }, body: JSON.stringify({ pin: "1234" }) }), env: mockEnv });
  assert.equal(rTrPin.status, 403);
  assert.equal((await rTrPin.json()).code, "SERVICE_ACCOUNT_PIN_DISABLED");
  const rProfPin = await profilePost({ request: new Request("https://test/api/profile", { method: "POST", headers: svcHdr, body: JSON.stringify({ pin: "1234" }) }), env: mockEnv });
  assert.equal(rProfPin.status, 403);
  assert.equal((await rProfPin.json()).code, "SERVICE_ACCOUNT_PIN_DISABLED");

  // 5. /api/profile GET flags service_account & pdadmin can edit own profile
  const rSvcGet = await profileGet({ request: new Request("https://test/api/profile", { headers: svcHdr }), env: mockEnv });
  const svcBody = await rSvcGet.json();
  assert.equal(svcBody.data.isServiceAccount, true);
  assert.equal(svcBody.data.canChangePin, false);

  const pdTok = await issueSessionToken("thao.luu@eiu.edu.vn", mockEnv, "pdadmin", ["pdadmin", "report_viewer"]);
  const rPdPost = await profilePost({
    request: new Request("https://test/api/profile", {
      method: "POST",
      headers: { authorization: `Bearer ${pdTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ fullName: "Thao Luu", organizationId: "FAKE_ORG" })
    }),
    env: mockEnv
  });
  assert.equal(rPdPost.status, 200);

  // 6. verifyUserPinUnified mock & dual-read code contract
  const vOk = await verifyUserPinUnified(mockEnv, "user@eiu.edu.vn", "2468");
  assert.equal(vOk.ok, true);
  const vBad = await verifyUserPinUnified(mockEnv, "user@eiu.edu.vn", "9999");
  assert.equal(vBad.ok, false);
  const pinSvcSrc = fs.readFileSync("functions/_lib/auth/pin-service.js", "utf8");
  assert.ok(pinSvcSrc.includes('matchedSource: "profile"') && pinSvcSrc.includes('matchedSource: "roles"'), "verifyUserPinUnified must allow either source during mismatch");
  assert.ok(pinSvcSrc.includes("setTraineePinPsql"), "setUserPinUnified must upsert canonical trainee pin safely");

  // 7. Hardcoded eoffice2 -> Student removed, v_active_trainees & account_type filtering in place
  assert.equal(getUserType("eoffice2@eiu.edu.vn"), "Staff", "eoffice2 must no longer be hardcoded as Student");
  const clientRepoSrc = fs.readFileSync("functions/_lib/repos/client-repo.js", "utf8");
  assert.ok(clientRepoSrc.includes("FROM public.v_active_trainees t"), "client-repo.js must query v_active_trainees");
  assert.ok(!clientRepoSrc.includes('cleanE === "eoffice2@eiu.edu.vn"'), "client-repo.js must not hardcode eoffice2 as Student");
  assert.ok(clientRepoSrc.includes("if (isEiu && Array.isArray(clientScope?.departments)"), "client-repo.js must gate dept lookup on isEiu");
  const pendingRepoSrc = fs.readFileSync("functions/_lib/repos/pending-org-repo.js", "utf8");
  assert.ok(pendingRepoSrc.includes("COALESCE(t.\"account_type\", 'person') = 'person'"), "pending-org-repo.js must exclude service_account");
  const profRepoSrc = fs.readFileSync("functions/_lib/repos/trainee-profile-repo.js", "utf8");
  assert.ok(profRepoSrc.includes("Number.parseInt"), "setTraineePinPsql must cast integer trainee pin");
  assert.ok(fs.readFileSync("sql_migrations/02_unified_profile_kpi_isolation.sql", "utf8").includes("OWNER TO appsheet"), "migration must grant ownership to appsheet");
  assert.ok(fs.readFileSync("public/js/admin/roles-rbac.js", "utf8").includes("MIỀN ĐÔNG"), "admin/roles-rbac.js must match MIỀN ĐÔNG");
});

await test("Phase 09c: PortalShell ordering/history, UnifiedProfileView service_account/EIU slot & pure VI/EN i18n", async () => {
  const { normalizePortalNavItems, resolvePortalView } = await import("../public/js/shared/ui/portal-shell.js");
  const { buildUnifiedProfileModel, renderUnifiedProfileMarkup } = await import("../public/js/shared/ui/unified-profile.js");

  // 1. normalizePortalNavItems always locks Home first and Profile last
  const outOfOrder = normalizePortalNavItems([
    { id: "profile", label: "Profile" },
    { id: "sections", label: "Classes" },
    { id: "roles", label: "Roles" },
    { id: "home", label: "Home" }
  ]);
  assert.equal(outOfOrder[0].id, "home");
  assert.equal(outOfOrder[0].href, "/");
  assert.equal(outOfOrder[1].id, "sections");
  assert.equal(outOfOrder[2].id, "roles");
  assert.equal(outOfOrder[outOfOrder.length - 1].id, "profile");

  const missingAnchors = normalizePortalNavItems([{ id: "trainees", label: "Trainees" }]);
  assert.deepEqual(missingAnchors.map((i) => i.id), ["home", "trainees", "profile"]);

  // 2. resolvePortalView validates against validViews and falls back cleanly
  assert.equal(
    resolvePortalView("?view=profile&foo=1", { defaultView: "classes", validViews: ["classes", "roles", "profile"] }),
    "profile"
  );
  assert.equal(
    resolvePortalView("?view=invalid", { defaultView: "classes", validViews: ["classes", "roles", "profile"] }),
    "classes"
  );
  assert.equal(
    resolvePortalView("", { defaultView: "classes", validViews: ["classes", "roles", "profile"] }),
    "classes"
  );

  // 3. UnifiedProfileView hides PIN form for service_account and shows it for person
  const svcData = {
    email: "eoffice2@eiu.edu.vn",
    fullName: "EIU Central Hub",
    accountType: "service_account",
    isServiceAccount: true,
    canChangePin: false,
    roles: ["super_user"],
    rbacScope: {
      companyId: "EIU",
      companyName: "Eastern International University",
      clientScope: { departments: ["T0001"] },
      resolvedDepartments: [{ id: "T0001", name: "Office of Community Engagement" }]
    }
  };
  const svcModel = buildUnifiedProfileModel(svcData, { enableEiuAcademicFields: false, lang: "vi" });
  assert.equal(svcModel.showPinSection, false);
  const svcHtml = renderUnifiedProfileMarkup(svcData, { enableEiuAcademicFields: false, lang: "vi" });
  assert.ok(!svcHtml.includes("data-profile-pin-form"), "service_account must NOT render PIN form");
  assert.ok(!svcHtml.includes("data-profile-pin-input"), "service_account must NOT render PIN input");
  assert.ok(svcHtml.includes("data-profile-pin-disabled"), "service_account must show disabled notice");
  assert.ok(!svcHtml.includes("data-profile-roles"), "Account/RBAC card must be removed from UnifiedProfileView");
  assert.ok(!svcHtml.includes("Tài khoản và Phân quyền"), "Account/RBAC heading must be removed");
  assert.ok(svcHtml.includes("data-profile-edit"), "Default View Mode must render Edit button");
  assert.ok(!svcHtml.includes("data-profile-save"), "Default View Mode must NOT render Save button");

  const personData = {
    email: "student@eiu.edu.vn",
    fullName: "Nguyen Van A",
    accountType: "person",
    isServiceAccount: false,
    canChangePin: true,
    traineeType: "Student",
    roles: ["trainee"]
  };
  const personHtmlNoSlot = renderUnifiedProfileMarkup(personData, { enableEiuAcademicFields: false, lang: "vi" });
  assert.ok(personHtmlNoSlot.includes("data-profile-pin-form"), "person must render PIN form");
  assert.ok(!personHtmlNoSlot.includes('data-slot="eiu-academic"'), "slot must be hidden when disabled");
  assert.ok(!personHtmlNoSlot.includes("data-profile-roles"), "person profile must NOT render RBAC card");

  const personEditHtml = renderUnifiedProfileMarkup(personData, { enableEiuAcademicFields: true, isEditing: true, lang: "vi" });
  assert.ok(personEditHtml.includes("data-profile-cancel") && personEditHtml.includes("data-profile-save"), "Edit Mode must render Cancel & Save");
  assert.match(personEditHtml, /name="position"[^>]*disabled/, "Student position must remain disabled even in Edit Mode");

  const personForcedHtml = renderUnifiedProfileMarkup(personData, { enableEiuAcademicFields: true, isEditing: true, forceEditMode: true, lang: "vi" });
  assert.ok(!personForcedHtml.includes("data-profile-cancel"), "forceEditMode must hide Cancel button");

  const personHtmlWithSlot = renderUnifiedProfileMarkup(personData, { enableEiuAcademicFields: true, lang: "vi" });
  assert.ok(personHtmlWithSlot.includes('data-slot="eiu-academic"'), "EIU academic slot must render when enabled for @eiu.edu.vn");

  const extHtmlWithSlot = renderUnifiedProfileMarkup({ ...personData, email: "rep@jakob.vn" }, { enableEiuAcademicFields: true, lang: "vi" });
  assert.ok(!extHtmlWithSlot.includes('data-slot="eiu-academic"'), "EIU academic slot must NOT render for non-EIU emails");

  // _headers must force revalidation on JS/CSS to prevent HTML/JS cache splits
  const headersSrc = fs.readFileSync("public/_headers", "utf8");
  for (const route of ["/css/*", "/js/*", "/oce-theme.css", "/dev-theme.css", "/portal-switcher.js"]) {
    const idx = headersSrc.indexOf(route);
    assert.ok(idx !== -1, `_headers missing ${route}`);
    const block = headersSrc.slice(idx, idx + 100);
    assert.ok(block.includes("public, max-age=0, must-revalidate"), `_headers ${route} must use max-age=0, must-revalidate`);
  }

  // 4. Pure VI/EN contract on all new shell.* and profile.* keys (no " / ", no leaked EN labels in VI)
  const i18nSrc = fs.readFileSync("public/js/shared/i18n.js", "utf8");
  const viBlock = i18nSrc.match(/\bvi:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*en:/)?.[1] || "";
  const enBlock = i18nSrc.match(/\ben:\s*\{([\s\S]*?)\n\s*\}\s*\n\s*\}/)?.[1] || "";
  const parseNewKeys = (block) =>
    [...block.matchAll(/"((?:shell|profile)\.[^"]+)":\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const viNew = new Map(parseNewKeys(viBlock));
  const enNew = new Map(parseNewKeys(enBlock));
  assert.ok(viNew.size >= 40, `Expected >= 40 new shell/profile VI keys, got ${viNew.size}`);
  assert.deepEqual([...viNew.keys()].filter((k) => !enNew.has(k)), [], "Missing EN keys for shell/profile");
  assert.deepEqual([...enNew.keys()].filter((k) => !viNew.has(k)), [], "Missing VI keys for shell/profile");
  const bannedEnInVi = ["Gender", "Phone", "Organization", "Save Changes", "Cancel", "Change PIN", "Logged in as:"];
  for (const [k, v] of viNew.entries()) {
    assert.ok(!v.includes(" / "), `VI key ${k} contains slash-concatenated bilingual text: ${v}`);
    for (const word of bannedEnInVi) {
      assert.ok(!v.includes(word), `VI key ${k} leaked English label "${word}": ${v}`);
    }
  }
  for (const [k, v] of enNew.entries()) {
    assert.ok(!v.includes(" / "), `EN key ${k} contains slash-concatenated bilingual text: ${v}`);
  }

  // 5. Switcher & CSS primitive invariants
  const switcherSrc = fs.readFileSync("public/portal-switcher.js", "utf8");
  assert.ok(switcherSrc.includes('new CustomEvent("pd:shell:navigate"'), "portal-switcher must dispatch pd:shell:navigate");
  assert.ok(switcherSrc.includes('[data-shell-nav-id="profile"]'), "portal-switcher must support shell profile button");
  assert.ok(switcherSrc.includes('id="psPolicyBtn"') && switcherSrc.includes('pd:open-policy'), "portal-switcher must dispatch pd:open-policy from #psPolicyBtn");

  const cssSrc = fs.readFileSync("public/css/shared/components.css", "utf8");
  for (const cls of [".pd-shell-nav-wrap", ".has-overflow-right::after", ".pd-main-card", ".pd-profile-actions"]) {
    assert.ok(cssSrc.includes(cls), `components.css missing ${cls}`);
  }
});

await test("Phase 09e-hotfix-3: 3-option gender, digits-only phone, ALL_SCOPES lookup routes & service_account DB type preservation", async () => {
  const { renderUnifiedProfileMarkup } = await import("../public/js/shared/ui/unified-profile.js");
  const html = renderUnifiedProfileMarkup(
    { email: "eoffice2@eiu.edu.vn", accountType: "service_account", isServiceAccount: true, canChangePin: false, traineeType: "Student", position: "Student", school: "T0002", department: "T0001" },
    { enableEiuAcademicFields: true, isEditing: true }
  );
  assert.ok(!html.includes('value="Other"'), "Gender dropdown must only contain '', Male, Female (9013f37 parity)");
  assert.ok(html.includes('value="Male"') && html.includes('value="Female"'), "Gender dropdown must include Male and Female");
  assert.match(html, /name="phone"[^>]*data-digits-only/, "Phone input must enforce data-digits-only");
  assert.match(html, /name="position"[^>]*disabled/, "Student position must stay disabled even for service_account");
  assert.ok(!html.includes("data-profile-pin-form") && html.includes("data-profile-pin-disabled"), "service_account must hide PIN form");

  for (const route of [
    "functions/api/trainee/schools.js",
    "functions/api/trainee/programs.js",
    "functions/api/trainee/organizations/search.js"
  ]) {
    const src = fs.readFileSync(route, "utf8");
    assert.ok(src.includes("requireSessionScope") && src.includes("ALL_SCOPES"), `${route} must allow ALL_SCOPES authenticated sessions`);
  }
  const traineeMain = fs.readFileSync("public/js/trainee/main.js", "utf8");
  assert.ok(!traineeMain.includes("shellNavHandle.refresh()"), "trainee/main.js must not call non-existent shellNavHandle.refresh()");
  assert.ok(!traineeMain.includes('icon: "fas fa-'), "trainee/main.js must not duplicate fas prefix");

  for (const pMain of ["public/js/admin/main.js", "public/js/client/main.js", "public/js/report/main.js"]) {
    const src = fs.readFileSync(pMain, "utf8");
    assert.ok(src.includes("enableEiuAcademicFields: true"), `${pMain} must enable EIU academic dropdowns`);
  }
});

await test("Phase 09f: All 6 i18n dicts pure VI/EN parity + 3-option Gender lock", async () => {
  const dictFiles = [
    "public/js/shared/i18n.js",
    "public/js/shared/i18n-home.js",
    "public/js/shared/i18n-client.js",
    "public/js/shared/i18n-trainee.js",
    "public/js/shared/i18n-admin.js",
    "public/js/shared/i18n-report.js"
  ];
  const denyVi = ["PD Hub Admin", "Save Changes", "Change PIN", "Logged in as:", "IP Wi-Fi"];
  const vnDiacriticRe = /[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/iu;
  const enPrefixVnParensRe = /^[A-Za-z][A-Za-z\s-]{3,}\s*\([^)]*[àáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ]/iu;
  const vnPrefixEnUiParensRe = /\((?:Profile|Role Matrix|Status|Settings|Client Portal|Admin|Full Name|Gender|Phone|Organization|Save Changes|Change PIN)\)/;
  const allowedMonolingualSlash = new Set([
    "switcher.security_pin",
    "client.trainees.showing_count",
    "client.trainees.col_dept",
    "client.trainees.col_position",
    "client.lbl.trainee_email",
    "client.lbl.course_class",
    "client.lbl.dept_school",
    "client.lbl.pos_major",
    "trainee.profile.eiu_dept",
    "trainee.profile.eiu_dept_opt",
    "trainee.profile.eiu_major",
    "trainee.profile.eiu_major_opt",
    "trainee.profile.field.position",
    "admin.status.card_postgres",
    "admin.roles.company_name",
    "admin.roles.user_types",
    "admin.roles.eiu_depts",
    "admin.roles.col_depts",
    "admin.logs.sys_access",
    "admin.versions.title",
    "admin.orgs.search_ph",
    "admin.orgs.current_wrong",
    "report.ipwl.manual_lbl",
    "report.ipwl.col_ip",
    "report.staff.org",
    "report.staff.position"
  ]);
  const parseEntries = (block) =>
    [...block.matchAll(/"([^"]+)":\s*"((?:\\.|[^"\\])*)"/g)].map((m) => [m[1], m[2]]);

  for (const file of dictFiles) {
    const src = fs.readFileSync(file, "utf8");
    const viBlock = src.match(/\bvi:\s*\{([\s\S]*?)\n\s*\},\s*\n\s*en:/)?.[1] || "";
    const enBlock = src.match(/\ben:\s*\{([\s\S]*?)\n\s*\}\s*\n\s*\}/)?.[1] || "";
    const vi = new Map(parseEntries(viBlock));
    const en = new Map(parseEntries(enBlock));
    assert.ok(vi.size > 0 && en.size > 0, `${file}: failed to parse vi/en blocks`);
    assert.deepEqual([...vi.keys()].filter((k) => !en.has(k)), [], `${file}: missing EN keys`);
    assert.deepEqual([...en.keys()].filter((k) => !vi.has(k)), [], `${file}: missing VI keys`);

    for (const [k, v] of vi.entries()) {
      for (const bad of denyVi) {
        assert.ok(!v.includes(bad), `${file} vi[${k}] leaked banned term "${bad}": ${v}`);
      }
      assert.ok(!enPrefixVnParensRe.test(v), `${file} vi[${k}] has bilingual EN (VI) duplicate: ${v}`);
      assert.ok(!vnPrefixEnUiParensRe.test(v), `${file} vi[${k}] has bilingual (EN UI) parenthetical: ${v}`);
      if (v.includes(" / ")) {
        assert.ok(!k.startsWith("shell.") && !k.startsWith("profile."), `${file} vi[${k}] must not contain " / ": ${v}`);
        assert.ok(allowedMonolingualSlash.has(k), `${file} vi[${k}] unexpected " / " separator: ${v}`);
      }
    }
    for (const [k, v] of en.entries()) {
      assert.ok(!vnDiacriticRe.test(v), `${file} en[${k}] contains Vietnamese diacritics: ${v}`);
      if (v.includes(" / ")) {
        assert.ok(!k.startsWith("shell.") && !k.startsWith("profile."), `${file} en[${k}] must not contain " / ": ${v}`);
        assert.ok(allowedMonolingualSlash.has(k), `${file} en[${k}] unexpected " / " separator: ${v}`);
      }
    }

    if (file.endsWith("i18n-report.js")) {
      for (const reqKey of ["report.btn.ip_whitelist", "report.nav.wifi", "report.ipwl.title"]) {
        assert.ok((vi.get(reqKey) || "").includes("Wi-Fi Whitelist"), `vi[${reqKey}] must include "Wi-Fi Whitelist"`);
        assert.ok((en.get(reqKey) || "").includes("Wi-Fi Whitelist"), `en[${reqKey}] must include "Wi-Fi Whitelist"`);
      }
    }
  }

  // 3-option Gender parity lock between public/report.html (#staffRegGender) and unified-profile.js
  const reportHtml = fs.readFileSync("public/report.html", "utf8");
  const staffSel = reportHtml.match(/<select[^>]*id=["']staffRegGender["'][^>]*>([\s\S]*?)<\/select>/i)?.[1] || "";
  const staffOpts = [...staffSel.matchAll(/<option[^>]*value=["']([^"']*)["']/gi)].map((m) => m[1]);
  assert.deepEqual(staffOpts, ["", "Male", "Female"], `#staffRegGender options drifted: ${JSON.stringify(staffOpts)}`);

  const { renderUnifiedProfileMarkup } = await import("../public/js/shared/ui/unified-profile.js");
  const profHtml = renderUnifiedProfileMarkup(
    { email: "a@eiu.edu.vn", accountType: "person", canChangePin: true },
    { enableEiuAcademicFields: true, isEditing: true }
  );
  const profSel = profHtml.match(/<select[^>]*data-profile-gender[^>]*>([\s\S]*?)<\/select>/i)?.[1] || "";
  const profOpts = [...profSel.matchAll(/<option[^>]*value=["']([^"']*)["']/gi)].map((m) => m[1]);
  assert.deepEqual(profOpts, ["", "Male", "Female"], `[data-profile-gender] options drifted: ${JSON.stringify(profOpts)}`);
});

await test("Phase 09g: stamp-version.mjs idempotency + version-guard URL strip & 60s loop guard", async () => {
  const os = await import("node:os");
  const pathMod = await import("node:path");
  const { stampProject, HTML_ENTRYPOINTS } = await import("../scripts/stamp-version.mjs");
  const {
    stripVersionParam,
    buildReloadUrl,
    shouldSuppressAutoReload,
    recordAutoReload
  } = await import("../public/js/shared/version-guard.js");

  // 1. Test stampProject on isolated temp copy
  const tmpDir = fs.mkdtempSync(pathMod.join(os.tmpdir(), "pd-stamp-test-"));
  try {
    for (const rel of HTML_ENTRYPOINTS) {
      const dst = pathMod.join(tmpDir, rel);
      fs.mkdirSync(pathMod.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, fs.readFileSync(rel, "utf8"), "utf8");
    }
    stampProject({ rootDir: tmpDir, version: "20261230-120000-abc1234" });
    const vJson = JSON.parse(fs.readFileSync(pathMod.join(tmpDir, "public/version.json"), "utf8"));
    assert.equal(vJson.version, "20261230-120000-abc1234");
    for (const rel of HTML_ENTRYPOINTS) {
      const html = fs.readFileSync(pathMod.join(tmpDir, rel), "utf8");
      assert.ok(html.includes('content="20261230-120000-abc1234"'), `${rel} missing stamped meta`);
      assert.ok(!/https:\/\/cdn\.jsdelivr\.net[^"']*\?v=/.test(html), `${rel} must NOT stamp external CDN URLs`);
    }
    // Re-stamp idempotently with a second version (no duplicate ?v=&v=)
    stampProject({ rootDir: tmpDir, version: "20261230-120500-def5678" });
    const reportHtml = fs.readFileSync(pathMod.join(tmpDir, "public/report.html"), "utf8");
    assert.ok(reportHtml.includes('href="/css/portal-report.css?v=20261230-120500-def5678"'));
    assert.ok(!reportHtml.includes("20261230-120000-abc1234"));
    assert.ok(!reportHtml.includes("?v=?v="));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. Test stripVersionParam & buildReloadUrl preserve query params & hash
  const stripped = stripVersionParam("https://dev.pd-onestop.pages.dev/report?view=wifi&_v=20261230-1&inquiry=INQ-9#sec1");
  assert.equal(stripped.changed, true);
  assert.equal(stripped.cleanedRelativeUrl, "/report?view=wifi&inquiry=INQ-9#sec1");
  const unchanged = stripVersionParam("https://dev.pd-onestop.pages.dev/admin/?local_login=1");
  assert.equal(unchanged.changed, false);
  assert.equal(
    buildReloadUrl("https://dev.pd-onestop.pages.dev/client/?inquiry=INQ-1#top", "20261230-999"),
    "/client/?inquiry=INQ-1&_v=20261230-999#top"
  );

  // 3. Test 60s loop-guard cooldown
  const mem = new Map();
  const mockStorage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v))
  };
  assert.equal(shouldSuppressAutoReload(mockStorage, "v2", 1000), false);
  recordAutoReload(mockStorage, "v2", 1000);
  assert.equal(shouldSuppressAutoReload(mockStorage, "v2", 30_000), true);
  assert.equal(shouldSuppressAutoReload(mockStorage, "v2", 62_000), false);
  assert.equal(shouldSuppressAutoReload(mockStorage, "v3", 10_000), false);
});

await test("Phase 09h: unified OCE+PD-verified merge/dedup, self-merge guard & ref-counted loader", async () => {
  const { mergeUnifiedOrgResults } = await import("../functions/_lib/repos/organization-repo.js");
  const { runRefCounted } = await import("../public/js/shared/ui/loading-overlay.js");

  const official = [
    { id: "OCE1", name: "BIHQ Pte Ltd", name_vn: "", name_gb: "BIHQ Pte Ltd", source: "official" }
  ];
  const pdRows = [
    { id: "pd_phoenix_talent_center", name: "Trung tâm Ngoại ngữ Phoenix Talent", name_vn: "Trung tâm Ngoại ngữ Phoenix Talent", name_gb: "Phoenix Talent Language Center", source: "pd_verified", resolved_status: "Verified" },
    { id: "pd_dup_name", name: "BIHQ Pte Ltd", name_vn: "BIHQ Pte Ltd", name_gb: "", source: "pd_verified", resolved_status: "Verified" },
    { id: "pd_trung_tam_ngoai_ngu_phoenix_talent", name: "Trung tâm ngoại ngữ Phoenix Talent", name_vn: "Trung tâm ngoại ngữ Phoenix Talent", name_gb: "", source: "pending", resolved_status: "Unverified" }
  ];

  // verifiedOnly (includePending: false) includes pd_verified, deduplicates OCE name match, excludes pending
  const verifiedOut = mergeUnifiedOrgResults(official, pdRows, { includePending: false, excludeIds: [] });
  assert.deepEqual(verifiedOut.map((r) => [r.id, r.source]), [
    ["OCE1", "official"],
    ["pd_phoenix_talent_center", "pd_verified"]
  ]);

  // excludeIds omits self-merge target
  const excludedOut = mergeUnifiedOrgResults(official, pdRows, { includePending: false, excludeIds: ["pd_phoenix_talent_center"] });
  assert.deepEqual(excludedOut.map((r) => r.id), ["OCE1"]);

  // pending-org-repo enforces self-merge 400 & marks emptied duplicate 'removed'
  const repoSrc = fs.readFileSync("functions/_lib/repos/pending-org-repo.js", "utf8");
  assert.ok(repoSrc.includes("Cannot reassign an organization to itself."), "Missing self-merge 400 guard");
  assert.ok(repoSrc.includes("SET \"status\" = 'removed'"), "Emptied merged duplicate must become 'removed'");

  // ref-counted loader always unwinds even on thrown error
  let depth = 0;
  const hooks = { onStart: () => { depth++; }, onEnd: () => { depth = Math.max(0, depth - 1); } };
  await runRefCounted(hooks, async () => {
    assert.equal(depth, 1);
    await assert.rejects(
      runRefCounted(hooks, async () => {
        assert.equal(depth, 2);
        throw new Error("BOOM");
      }),
      /BOOM/
    );
    assert.equal(depth, 1);
  });
  assert.equal(depth, 0);
});

await test("Phase 09h-hotfix: batchReassignTraineesOrganization auto-removes emptied pd_* duplicate", async () => {
  const { batchReassignTraineesOrganization } = await import("../functions/_lib/repos/pending-org-repo.js");

  function makeFakeDb({ trainees, pendingOrgs, oceOrgs = [] }) {
    const queries = [];
    const exec = async (sql, params = []) => {
      queries.push({ sql, params });
      const norm = sql.replace(/\s+/g, " ").trim();
      if (norm.includes("FROM public.oce_industry_list")) {
        const hit = oceOrgs.find((o) => o.company_id.toLowerCase() === String(params[0] || "").trim().toLowerCase());
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      if (norm.includes("FROM public.pdc_pending_organizations") && norm.startsWith("SELECT")) {
        const hit = pendingOrgs.find(
          (p) => p.pd_id.toLowerCase() === String(params[0] || "").trim().toLowerCase() && p.status.toLowerCase() === "verified"
        );
        return { rows: hit ? [{ company_name_vn: hit.name, company_name_en: hit.name_en }] : [], rowCount: hit ? 1 : 0 };
      }
      if (norm.startsWith('UPDATE public."pdc_trainee general profile"')) {
        const [targetId, targetName, emailsOrSrc] = params;
        const matched = [];
        for (const t of trainees) {
          if (norm.includes("ANY($3::text[])")) {
            if (emailsOrSrc.includes(t.email.toLowerCase().trim())) matched.push(t);
          } else if (t.orgId.toLowerCase() === String(emailsOrSrc || "").toLowerCase().trim()) {
            matched.push(t);
          }
        }
        for (const t of matched) {
          t.orgId = targetId;
          t.orgName = targetName;
        }
        return {
          rows: matched.map((t) => ({ "trainee id": t.id, "trainee email": t.email, "trainee full name": t.fullName })),
          rowCount: matched.length
        };
      }
      if (norm.startsWith("SELECT COUNT(*)::int AS cnt")) {
        const pdId = String(params[0] || "").trim().toLowerCase();
        const srcName = String(params[1] || "").trim().toLowerCase();
        const hasNullIdGuard = /NULLIF\(TRIM\(COALESCE\("trainee organization id"::text,\s*''\)\),\s*''\)\s+IS\s+NULL/i.test(norm);
        const cnt = trainees.filter((t) => {
          if ((t.accountType || "person") !== "person") return false;
          const oid = String(t.orgId || "").trim().toLowerCase();
          const oname = String(t.orgName || "").trim().toLowerCase();
          if (oid === pdId) return true;
          if (srcName && oname === srcName) {
            return hasNullIdGuard ? oid === "" : true;
          }
          return false;
        }).length;
        return { rows: [{ cnt }], rowCount: 1 };
      }
      if (norm.startsWith("UPDATE public.pdc_pending_organizations SET \"status\" = 'removed'")) {
        const pdId = String(params[0] || "").trim().toLowerCase();
        const hit = pendingOrgs.find((p) => p.pd_id.toLowerCase() === pdId);
        if (hit) hit.status = "removed";
        return { rows: hit ? [hit] : [], rowCount: hit ? 1 : 0 };
      }
      throw new Error("Unexpected SQL in fake DB: " + norm);
    };
    return {
      queries,
      db: {
        queryPostgres: (_env, sql, params) => exec(sql, params),
        withPostgresTransaction: async (_env, cb) => cb({ query: exec })
      }
    };
  }

  // Case A: Phoenix Talent same-name PD -> PD merge empties source and marks it 'removed'
  const caseA = makeFakeDb({
    trainees: [
      { id: "TR1", email: "hugh23295@gmail.com", fullName: "NGUYEN VAN HIEU", orgId: "pd_trung_tam_ngoai_ngu_phoenix_talent", orgName: "Trung tâm ngoại ngữ Phoenix Talent", accountType: "person" },
      { id: "TR2", email: "phuong@example.com", fullName: "Bùi Thị Phượng", orgId: "pd_phoenix_talent_center", orgName: "Trung tâm Ngoại ngữ Phoenix Talent", accountType: "person" }
    ],
    pendingOrgs: [
      { pd_id: "pd_trung_tam_ngoai_ngu_phoenix_talent", name: "Trung tâm ngoại ngữ Phoenix Talent", name_en: "", status: "pending" },
      { pd_id: "pd_phoenix_talent_center", name: "Trung tâm Ngoại ngữ Phoenix Talent", name_en: "Phoenix Talent Language Center", status: "verified" }
    ]
  });
  const resA = await batchReassignTraineesOrganization({}, {
    sourceOrgId: "pd_trung_tam_ngoai_ngu_phoenix_talent",
    sourceOrgName: "Trung tâm ngoại ngữ Phoenix Talent",
    traineeEmails: ["hugh23295@gmail.com"],
    targetCompanyId: "pd_phoenix_talent_center",
    targetCompanyName: "Trung tâm Ngoại ngữ Phoenix Talent",
    pendingPdId: "pd_trung_tam_ngoai_ngu_phoenix_talent"
  }, caseA.db);
  assert.equal(resA.updatedCount, 1);
  assert.equal(resA.remainingCount, 0);
  assert.equal(resA.markedRemoved, true);
  assert.equal(resA.markedStatus, "removed");
  const removeQueryA = caseA.queries.find((q) => q.sql.includes("UPDATE public.pdc_pending_organizations SET \"status\" = 'removed'"));
  assert.ok(removeQueryA, "Must execute UPDATE pdc_pending_organizations SET status = 'removed'");
  assert.deepEqual(removeQueryA.params, ["pd_trung_tam_ngoai_ngu_phoenix_talent"]);

  // Case B: Partial merge (remaining = 1) must NOT mark source as removed
  const caseB = makeFakeDb({
    trainees: [
      { id: "TR1", email: "a@example.com", fullName: "A", orgId: "pd_dup", orgName: "Dup Co", accountType: "person" },
      { id: "TR2", email: "b@example.com", fullName: "B", orgId: "pd_dup", orgName: "Dup Co", accountType: "person" }
    ],
    pendingOrgs: [
      { pd_id: "pd_dup", name: "Dup Co", name_en: "", status: "pending" },
      { pd_id: "pd_target", name: "Target Co", name_en: "", status: "verified" }
    ]
  });
  const resB = await batchReassignTraineesOrganization({}, {
    sourceOrgId: "pd_dup",
    sourceOrgName: "Dup Co",
    traineeEmails: ["a@example.com"],
    targetCompanyId: "pd_target",
    targetCompanyName: "Target Co",
    pendingPdId: "pd_dup"
  }, caseB.db);
  assert.equal(resB.remainingCount, 1);
  assert.equal(resB.markedRemoved, false);
  assert.equal(resB.markedStatus, "");
  assert.equal(caseB.queries.some((q) => q.sql.includes("SET \"status\" = 'removed'")), false);

  // Case C: Self-merge blocked with HTTP 400
  await assert.rejects(
    batchReassignTraineesOrganization({}, {
      sourceOrgId: "pd_phoenix_talent_center",
      sourceOrgName: "Phoenix Talent",
      traineeEmails: ["a@example.com"],
      targetCompanyId: "pd_phoenix_talent_center",
      targetCompanyName: "Phoenix Talent"
    }, caseB.db),
    (err) => err.status === 400 && /Cannot reassign an organization to itself/.test(err.message)
  );
});

await test("Phase 09i: org-search acronyms, profile-validation (phone optional), policy-repo, actor tracking & safe Markdown XSS", async () => {
  const { rankOrganizations, findUniqueAcronymMatch } = await import("../functions/_lib/domain/org-search.js");
  const { validateProfilePayload } = await import("../functions/_lib/domain/profile-validation.js");
  const { updateCurrentPolicyPsql, publishNewPolicyVersionPsql } = await import("../functions/_lib/repos/policy-repo.js");
  const { updateTraineeProfileFromUiPsql } = await import("../functions/_lib/repos/trainee-profile-repo.js");
  const { renderSafePolicyMarkdown, BUNDLED_POLICY_VERSION, BUNDLED_POLICY_DEFAULT } = await import("../public/js/shared/policy-content.js");
  const { DEFAULT_POLICY_VERSION, DEFAULT_POLICY_VI, DEFAULT_POLICY_EN } = await import("../functions/_lib/domain/policy.js");
  const viUnit = "Phòng Kết nối Cộng đồng (OCE) - Bộ phận Phát triển Chuyên môn (PD Hub)";
  const enUnit = "Office of Community Engagement (OCE) - Professional Development Hub (PD Hub)";
  assert.ok(DEFAULT_POLICY_VI.content.includes(viUnit) && BUNDLED_POLICY_DEFAULT.contentVi.includes(viUnit), "VI policy unit name mismatch");
  assert.ok(DEFAULT_POLICY_EN.content.includes(enUnit) && BUNDLED_POLICY_DEFAULT.contentEn.includes(enUnit), "EN policy unit name mismatch");
  assert.ok(!/\bPDC\b/.test(DEFAULT_POLICY_VI.content) && !/\bPDC\b/.test(BUNDLED_POLICY_DEFAULT.contentVi), "VI policy must not contain standalone PDC");
  assert.ok(!/\bPDC\b/.test(DEFAULT_POLICY_EN.content) && !/\bPDC\b/.test(BUNDLED_POLICY_DEFAULT.contentEn), "EN policy must not contain standalone PDC");

  // 1. Acronym search ranking
  const fixtureOrgs = [
    { id: "EIU", name: "Eastern International University", name_vn: "Trường Đại học Quốc tế Miền Đông", name_gb: "Eastern International University", source: "official" },
    { id: "1af60c191", name: "East West Industries Vietnam", name_vn: "CÔNG TY TNHH EAST WEST INDUSTRIES VIỆT NAM", name_gb: "East West Industries Vietnam", source: "official" },
    { id: "1af60c286", name: "Becamex International Hospital", name_vn: "", name_gb: "Becamex International Hospital", source: "official" },
    { id: "1af60c24", name: "BIHQ Pte Ltd", name_vn: "", name_gb: "BIHQ Pte Ltd", source: "official" },
    { id: "pd_phoenix_talent_center", name: "Trung tâm Ngoại ngữ Phoenix Talent", name_vn: "Trung tâm Ngoại ngữ Phoenix Talent", name_gb: "Phoenix Talent Language Center", source: "pd_verified" }
  ];
  assert.equal(rankOrganizations(fixtureOrgs, "EIU")[0].id, "EIU");
  const ewiHits = rankOrganizations(fixtureOrgs, "EWI");
  assert.equal(ewiHits[0].id, "1af60c191");
  assert.equal(ewiHits[0].exactAcronymMatch, true);
  assert.equal(rankOrganizations(fixtureOrgs, "BIH")[0].id, "1af60c286");
  assert.equal(rankOrganizations(fixtureOrgs, "BIH")[1].id, "1af60c24");
  assert.equal(rankOrganizations(fixtureOrgs, "PTLC")[0].id, "pd_phoenix_talent_center");
  assert.equal(findUniqueAcronymMatch(fixtureOrgs, "EWI").id, "1af60c191");

  // 2. Profile validation (phone optional, 8-15 digits if provided, EIU Student dept required vs Staff optional)
  assert.equal(validateProfilePayload({ fullName: "A", gender: "Male", phone: "", position: "Lead", organizationId: "O1" }, { email: "a@acme.vn", traineeType: "Industry" }).ok, true);
  assert.equal(validateProfilePayload({ fullName: "A", gender: "Male", phone: "N/A", position: "Lead", organizationId: "O1" }, { email: "a@acme.vn", traineeType: "Industry" }).ok, true);
  const badPhone = validateProfilePayload({ fullName: "A", gender: "Male", phone: "12345", position: "Lead", organizationId: "O1" }, { email: "a@acme.vn", traineeType: "Industry" });
  assert.equal(badPhone.ok, false);
  assert.deepEqual(badPhone.invalidFields, ["phone"]);
  assert.equal(validateProfilePayload({ fullName: "S", gender: "Female", phone: "", position: "Student", organizationId: "EIU", school: "T0002", department: "" }, { email: "s@eiu.edu.vn", traineeType: "Student" }).ok, false);
  assert.equal(validateProfilePayload({ fullName: "S", gender: "Female", phone: "", position: "Student", organizationId: "EIU", school: "T0002", department: "P001" }, { email: "s@eiu.edu.vn", traineeType: "Student" }).ok, true);
  assert.equal(validateProfilePayload({ fullName: "T", gender: "Male", phone: "", position: "Lecturer", organizationId: "EIU", school: "T0002", department: "" }, { email: "t@eiu.edu.vn", traineeType: "Staff" }).ok, true);

  // 3. Policy repo update_current vs publish_new transaction order (deactivate BEFORE insert)
  assert.equal(BUNDLED_POLICY_VERSION, DEFAULT_POLICY_VERSION);
  const sqlLog = [];
  const fakePolicyDb = {
    queryPostgres: async (_env, sql, params) => {
      sqlLog.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
      return { rows: [{ version: "v1.0", title_vi: "VI", title_en: "EN", content_vi: "CV", content_en: "CE", contact_email: "engagement@eiu.edu.vn", is_active: true }] };
    },
    withPostgresTransaction: async (_env, cb) => cb({
      query: async (sql, params) => {
        sqlLog.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
        if (sql.includes("SELECT version")) return { rows: [] };
        return { rows: [{ version: "v1.1", title_vi: "VI", title_en: "EN", content_vi: "CV", content_en: "CE", contact_email: "engagement@eiu.edu.vn", is_active: true }] };
      }
    })
  };
  await updateCurrentPolicyPsql({}, { titleVi: "VI", titleEn: "EN", contentVi: "CV", contentEn: "CE", actorEmail: "admin@eiu.edu.vn" }, fakePolicyDb);
  assert.ok(sqlLog[0].sql.includes("UPDATE public.pdc_policy_versions SET title_vi"));
  sqlLog.length = 0;
  await publishNewPolicyVersionPsql({}, { newVersion: "v1.1", titleVi: "VI", titleEn: "EN", contentVi: "CV", contentEn: "CE", actorEmail: "admin@eiu.edu.vn" }, fakePolicyDb);
  const deactIdx = sqlLog.findIndex((q) => q.sql.includes("SET is_active = FALSE"));
  const insIdx = sqlLog.findIndex((q) => q.sql.startsWith("INSERT INTO public.pdc_policy_versions"));
  assert.ok(deactIdx >= 0 && insIdx > deactIdx, "publish_new must deactivate old version BEFORE inserting new active row");

  // 4. Actor tracking in trainee-profile-repo (staff omits user updated datetime; self stamps it)
  let captured = null;
  const fakeProfDb = {
    psqlFindOne: async () => null,
    psqlUpsertByKey: async (_env, _t, _k, _v, fields) => { captured = fields; return { action: "upsert", row: fields }; }
  };
  await updateTraineeProfileFromUiPsql({}, "new@acme.vn", { fullName: "New", gender: "Male", phone: "", organization: "Jakob", organizationId: "b6bcd918", position: "Eng" }, { actor: "staff", actorEmail: "pd@eiu.edu.vn", db: fakeProfDb });
  assert.equal("user updated datetime" in captured, false, "staff insert must leave user updated datetime omitted (NULL)");
  assert.equal(captured["updated by"], "pd@eiu.edu.vn");
  assert.ok(captured["updated at"]);
  await updateTraineeProfileFromUiPsql({}, "new@acme.vn", { fullName: "New", gender: "Male", phone: "", organization: "Jakob", organizationId: "b6bcd918", position: "Eng" }, { actor: "self", actorEmail: "new@acme.vn", db: fakeProfDb });
  assert.ok(captured["user updated datetime"], "self save must stamp user updated datetime");
  assert.equal(captured["updated by"], "new@acme.vn");

  // 5. Safe Markdown XSS escaping
  const xssOut = renderSafePolicyMarkdown("## Heading\n<script>alert(1)</script><img src=x onerror=alert(2)>\n- **Bold** contact engagement@eiu.edu.vn");
  assert.ok(!xssOut.includes("<script>") && !xssOut.includes("<img "), "renderSafePolicyMarkdown must escape raw HTML");
  assert.ok(xssOut.includes("&lt;script&gt;") && xssOut.includes("<strong>Bold</strong>") && xssOut.includes('href="mailto:engagement@eiu.edu.vn"'));
});

console.log(`\nResult: ${passed} passed, 0 failed.`);
