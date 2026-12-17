import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { onRequest as debugMiddleware } from "../functions/api/debug/_middleware.js";
import { onRequestPost as sendOtpPost } from "../functions/api/auth/send-otp.js";
import { onRequestPost as verifyOtpPost } from "../functions/api/auth/verify-otp.js";
import { onRequestPost as traineePinVerifyPost } from "../functions/api/trainee/pin/verify.js";
import {
  onRequestPost as logoutPost,
  onRequestGet as logoutGet
} from "../functions/api/auth/logout.js";
import {
  issueSessionToken,
  verifySessionToken,
  signHmacPayload,
  verifyHmacPayload,
  timingSafeEqual
} from "../functions/_lib/security.js";
import {
  normalizeQuestionType,
  parseMultiAnswerTokens,
  aggregateQuestion
} from "../functions/_lib/domain/feedback-aggregator.js";
import { getUserType } from "../functions/_lib/domain/trainee-classification.js";
import {
  formatVietnamDateDdMmmYyyy,
  parsePsqlVietnamDate
} from "../functions/_lib/repos/repo-utils.js";
import { buildIcs, buildIcsBase64, parseSectionDateSlots } from "../functions/_lib/ics-builder.js";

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

console.log("==================================================================");
console.log("UAT POST-PATCH SUITE (M6): Security, Auth, Domain Logic & Frontend");
console.log("==================================================================\n");

// --- Part A: Always-Run Unit & Integration Tests (AAA Pattern) ---

await test("should_return_404_when_debug_endpoints_disabled_in_prod", async () => {
  // Arrange
  const req = new Request("https://pd-onestop.pages.dev/api/debug/env");
  const ctx = { request: req, env: {}, next: () => new Response("SHOULD_NOT_REACH") };
  // Act
  const res = await debugMiddleware(ctx);
  // Assert
  assert.equal(res.status, 404);
});

await test("should_reject_admin_or_all_scope_when_calling_public_send_and_verify_otp", async () => {
  // Arrange
  const makeReq = (url, body) =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body)
    });
  // Act
  const resSendAll = await sendOtpPost({
    request: makeReq("https://example.com/api/auth/send-otp", { email: "user@eiu.edu.vn", scope: "all" }),
    env: { DB_MODE: "mock" }
  });
  const resSendAdmin = await sendOtpPost({
    request: makeReq("https://example.com/api/auth/send-otp", { email: "user@eiu.edu.vn", scope: "admin" }),
    env: { DB_MODE: "mock" }
  });
  const resVerifyAll = await verifyOtpPost({
    request: makeReq("https://example.com/api/auth/verify-otp", { email: "user@eiu.edu.vn", otp: "123456", scope: "all" }),
    env: { DB_MODE: "mock" }
  });
  // Assert
  assert.equal(resSendAll.status, 400);
  assert.equal(resSendAdmin.status, 400);
  assert.equal(resVerifyAll.status, 400);
});

await test("should_reject_non_4_digit_pin_when_verifying_trainee_pin", async () => {
  // Arrange
  const env = { DB_MODE: "mock", API_SESSION_SECRET: "uat-secret-32chars-minimum-value" };
  const makePinReq = (pin) =>
    new Request("https://example.com/api/trainee/pin/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "trainee@eiu.edu.vn", pin })
    });
  // Act
  const shortRes = await traineePinVerifyPost({ request: makePinReq("12"), env });
  const alphaRes = await traineePinVerifyPost({ request: makePinReq("abcd"), env });
  // Assert
  assert.equal(shortRes.status, 400);
  assert.equal(alphaRes.status, 400);
});

await test("should_fail_closed_hmac_without_secret_when_non_mock_and_roundtrip_with_secret", async () => {
  // Arrange
  const prodEnvWithoutSecret = { DB_MODE: "psql" };
  const validEnv = { DB_MODE: "psql", API_SESSION_SECRET: "uat-prod-secret-value-1234567890" };
  // Act & Assert missing secret
  await assert.rejects(
    () => issueSessionToken("qa@eiu.edu.vn", prodEnvWithoutSecret, "trainee"),
    /API_SESSION_SECRET/
  );
  // Act roundtrip
  const issued = await issueSessionToken("qa@eiu.edu.vn", validEnv, "client", ["report_viewer"]);
  const verified = await verifySessionToken(issued.token, validEnv);
  assert.equal(verified.ok, true);
  assert.equal(verified.session.email, "qa@eiu.edu.vn");
  assert(verified.session.roles.includes("report_viewer"));

  const state = await signHmacPayload({ nonce: "n123", portal: "admin" }, validEnv, 300);
  const stateOk = await verifyHmacPayload(state, validEnv);
  assert.equal(stateOk.ok, true);
  assert.equal(stateOk.payload.nonce, "n123");

  const tampered = state.slice(0, -1) + (state.endsWith("A") ? "B" : "A");
  const stateBad = await verifyHmacPayload(tampered, validEnv);
  assert.equal(stateBad.ok, false);
  assert.equal(timingSafeEqual("abc123", "abc123"), true);
  assert.equal(timingSafeEqual("abc123", "abc124"), false);
});

await test("should_preserve_commas_in_checkbox_options_and_calculate_scale_nps_accurately", async () => {
  // Arrange
  assert.equal(normalizeQuestionType("Short Text"), "short_text");
  const opts = ["Leadership, Management", "Technical Skills", "Teamwork"];
  // Act multi
  const tokens = parseMultiAnswerTokens("Leadership, Management; Teamwork", opts);
  // Assert multi
  assert.deepEqual(tokens, ["Leadership, Management", "Teamwork"]);

  // Act NPS & Scale
  const npsQ = { questionId: "q_nps", type: "nps", text: "Recommend?", options: "" };
  const npsRes = aggregateQuestion(
    npsQ,
    [{ submissionId: "s1" }, { submissionId: "s2" }, { submissionId: "s3" }, { submissionId: "s4" }],
    {
      s1: { q_nps: "10" }, // promoter
      s2: { q_nps: "9" },  // promoter
      s3: { q_nps: "7" },  // passive
      s4: { q_nps: "4" }   // detractor -> (50 - 25) = 25
    }
  );
  assert.equal(npsRes.kind, "nps");
  assert.equal(npsRes.npsScore, 25);

  const scaleQ = { questionId: "q_scale", type: "scale", text: "Rate", options: "1 - 5" };
  const scaleRes = aggregateQuestion(
    scaleQ,
    [{ submissionId: "s1" }, { submissionId: "s2" }],
    { s1: { q_scale: "5" }, s2: { q_scale: "4" } }
  );
  assert.equal(scaleRes.kind, "scale");
  assert.equal(scaleRes.average, 4.5);
});

await test("should_classify_trainees_and_parse_vietnam_dates_consistently", async () => {
  // Arrange & Act & Assert classification
  assert.equal(getUserType("alice.cit22@eiu.edu.vn"), "Student");
  assert.equal(getUserType("staff.hr@eiu.edu.vn"), "Staff");
  assert.equal(getUserType("partner@company.com"), "Industry");

  // Date formatting & UTC+7 midnight end-date adjustment
  const d = parsePsqlVietnamDate(new Date("2026-08-20T00:00:00.000Z"), "2026-08-20", true);
  assert.equal(formatVietnamDateDdMmmYyyy(d), "20/Aug/2026");
  assert.equal(d.toISOString(), "2026-08-20T16:59:59.999Z");
});

await test("should_generate_valid_ics_and_base64_for_section_slots", async () => {
  // Arrange
  const slots = parseSectionDateSlots("19/Aug/2026 - Morning - 3 hrs | Lab B8.401");
  const opts = {
    slots,
    sectionId: "SEC-UAT-1",
    courseName: "Leadership & Management",
    baseDescription: "Section session overview",
    venue: "EIU Campus",
    traineeEmail: "learner@eiu.edu.vn",
    traineeName: "Nguyễn Văn A"
  };
  // Act
  const ics = buildIcs(opts);
  const b64 = buildIcsBase64(opts);
  // Assert
  assert.equal(slots.length, 1);
  assert(ics.includes("BEGIN:VCALENDAR") && ics.includes("BEGIN:VEVENT") && ics.includes("END:VCALENDAR"));
  assert(b64.length > 50 && !b64.includes(" "));
});

await test("should_enforce_httponly_pd_session_without_frontend_cookie_reads", async () => {
  // Arrange
  const callbackSrc = fs.readFileSync(path.join(process.cwd(), "functions/api/auth/oauth/callback.js"), "utf8");
  const secSrc = fs.readFileSync(path.join(process.cwd(), "functions/_lib/security.js"), "utf8");
  assert((callbackSrc.includes("pd_session=") && callbackSrc.includes("HttpOnly")) || (callbackSrc.includes("buildSessionCookieHeader") && secSrc.includes("pd_session=") && secSrc.includes("HttpOnly")), "OAuth callback must set HttpOnly pd_session");
  assert(secSrc.includes("pd_session="), "security.js must read pd_session server-side");

  // Walk public/ for any JS/HTML reading document.cookie
  const walk = (dir, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, out);
      else if (/\.(html|js)$/.test(e.name)) out.push(full);
    }
    return out;
  };
  const publicFiles = walk("public");
  const illegalReads = publicFiles.filter((file) => {
    const content = fs.readFileSync(file, "utf8");
    return /document\.cookie(?!\s*=\s*"pd_(session|user)=)/.test(content);
  });
  assert.deepEqual(illegalReads, []);

  // Verify server-side HttpOnly logout endpoint & portal-switcher wiring
  const switcherSrc = fs.readFileSync(path.join(process.cwd(), "public/portal-switcher.js"), "utf8");
  assert(switcherSrc.includes("/api/auth/logout"), "portal-switcher.js must call /api/auth/logout on logout");

  const resHttps = await logoutPost({
    request: new Request("https://pd-onestop.pages.dev/api/auth/logout", { method: "POST" })
  });
  assert.equal(resHttps.status, 200);
  const cookies = typeof resHttps.headers.getSetCookie === "function"
    ? resHttps.headers.getSetCookie().join(" | ")
    : (resHttps.headers.get("set-cookie") || "");
  assert(
    cookies.includes("pd_session=;") &&
      cookies.includes("Max-Age=0") &&
      cookies.includes("HttpOnly") &&
      cookies.includes("SameSite=Lax") &&
      cookies.includes("Secure"),
    "HTTPS logout must emit HttpOnly Max-Age=0 SameSite=Lax Secure Set-Cookie"
  );
  const resGet = await logoutGet();
  assert.equal(resGet.status, 405);
});

await test("should_validate_m7_auth_me_sanitize_next_and_rbac_anti_lockout_and_escalation", async () => {
  // Arrange
  const { onRequestGet: authMeGet } = await import("../functions/api/auth/me.js");
  const { onRequestPost: rbacPost } = await import("../functions/api/admin/rbac.js");
  const { onRequestPost: bizRolesPost } = await import("../functions/api/report/business-roles.js");
  const { sanitizeNextPath, requirePermission } = await import("../functions/_lib/security.js");
  const { mergeRbacPolicy, resolveUserPermissions } = await import("../functions/_lib/auth/rbac-service.js");
  const { generateQrSvg } = await import("../public/js/shared/qr.js");

  const env = {
    API_SESSION_SECRET: "uat-m7-secret",
    ADMIN_EMAILS: "eoffice2@eiu.edu.vn",
    DB_MODE: "mock"
  };

  // Act & Assert: sanitizeNextPath
  assert.equal(sanitizeNextPath("/trainee/?action=checkin"), "/trainee/?action=checkin");
  assert.equal(sanitizeNextPath("//evil.com"), "");
  assert.equal(sanitizeNextPath("https://evil.com"), "");
  assert.equal(sanitizeNextPath("javascript:alert(1)"), "");

  // Act & Assert: /api/auth/me unauthenticated vs authenticated
  const unauthJson = await (await authMeGet({ request: new Request("https://pd-onestop.pages.dev/api/auth/me"), env })).json();
  assert.equal(unauthJson.authenticated, false);
  assert.equal(unauthJson.canAccessAdmin, false);

  const pdadminTok = await issueSessionToken("staff@eiu.edu.vn", env, "hub", ["pdadmin", "trainee"]);
  const pdadminReq = new Request("https://pd-onestop.pages.dev/api/auth/me", {
    headers: { authorization: `Bearer ${pdadminTok.token}` }
  });
  const pdadminMe = await (await authMeGet({ request: pdadminReq, env })).json();
  assert.equal(pdadminMe.authenticated, true);
  assert.equal(pdadminMe.canAccessAdmin, false, "pdadmin must NEVER have canAccessAdmin");

  // Act & Assert: pdadmin blocked (403) from /api/admin/rbac
  const rbacDeniedRes = await rbacPost({
    request: new Request("https://pd-onestop.pages.dev/api/admin/rbac", {
      method: "POST",
      headers: { authorization: `Bearer ${pdadminTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ policy: {} })
    }),
    env
  });
  assert.equal(rbacDeniedRes.status, 403);

  // Act & Assert: anti-lockout — super_user/admin retains all permissions even if policy sets false
  const restrictivePolicy = mergeRbacPolicy({
    super_user: { classroom_view_export: false },
    admin: { classroom_view_export: false },
    pdadmin: { assign_business_roles: false }
  });
  const adminPerms = resolveUserPermissions(["admin"], restrictivePolicy, false);
  assert.equal(adminPerms.classroom_view_export, true);
  assert.equal(adminPerms.assign_business_roles, true);
  const pdadminPerms = resolveUserPermissions(["pdadmin"], restrictivePolicy, false);
  assert.equal(pdadminPerms.assign_business_roles, false);

  // Act & Assert: requirePermission denies trainee on classroom_profile_register (403)
  const traineeTok = await issueSessionToken("student@eiu.edu.vn", env, "trainee", ["trainee"]);
  const permCheck = await requirePermission(
    new Request("https://pd-onestop.pages.dev/api/report/register-on-behalf", {
      headers: { authorization: `Bearer ${traineeTok.token}` }
    }),
    env,
    "classroom_profile_register"
  );
  assert.equal(permCheck.ok, false);
  assert.equal(permCheck.response.status, 403);

  // Act & Assert: pdadmin anti-escalation (403 when trying to assign admin or pdadmin)
  const escRes = await bizRolesPost({
    request: new Request("https://pd-onestop.pages.dev/api/report/business-roles", {
      method: "POST",
      headers: { authorization: `Bearer ${pdadminTok.token}`, "content-type": "application/json" },
      body: JSON.stringify({ email: "target@eiu.edu.vn", roles: ["admin"] })
    }),
    env
  });
  assert.equal(escRes.status, 403);

  // Act & Assert: qr.js generates valid SVG
  const svg = generateQrSvg("https://pd-onestop.pages.dev/trainee/?action=checkin", { size: 220 });
  assert(svg.startsWith("<svg") && svg.includes("<path d=\"M") && svg.endsWith("</svg>"));

  // Act & Assert: repo & endpoint support overrideCapacity/overrideWindow, assisted_by, and feedback_reminder_sent
  const regRepoSrc = fs.readFileSync(path.join(process.cwd(), "functions/_lib/repos/registration-repo.js"), "utf8");
  const checkinApiSrc = fs.readFileSync(path.join(process.cwd(), "functions/api/report/assisted-checkin.js"), "utf8");
  const reportDataSrc = fs.readFileSync(path.join(process.cwd(), "functions/api/report/report-data.js"), "utf8");
  assert(regRepoSrc.includes("overrideCapacity") && regRepoSrc.includes("overrideWindow"));
  assert(checkinApiSrc.includes("assisted_by") && checkinApiSrc.includes("assisted_checkin"));
  assert(reportDataSrc.includes("feedback_reminder_sent") && reportDataSrc.includes("lastRemindedAt"));
});

await test("should_clear_stale_localstorage_and_hide_user_badge_when_auth_me_unauthenticated_and_fallback_to_cookie", async () => {
  const vm = await import("node:vm");
  const { onRequestGet: authMeGet } = await import("../functions/api/auth/me.js");
  const env = { DB_MODE: "mock", API_SESSION_SECRET: "uat-auth-me-secret-32chars-minimum" };

  // 1) Backend: expired/invalid Bearer token must fall back to valid HttpOnly pd_session cookie
  const issued = await issueSessionToken("eoffice2@eiu.edu.vn", env, "trainee", ["trainee"]);
  const meFallbackRes = await authMeGet({
    request: new Request("https://dev.pd-onestop.pages.dev/api/auth/me", {
      headers: {
        authorization: "Bearer invalid.expired.sig",
        cookie: `pd_session=${encodeURIComponent(issued.token)}`
      }
    }),
    env
  });
  assert.equal(meFallbackRes.status, 200);
  const meFallbackJson = await meFallbackRes.json();
  assert.equal(meFallbackJson.authenticated, true);
  assert.equal(meFallbackJson.email, "eoffice2@eiu.edu.vn");

  // 2) Frontend: stale localStorage keys with unauthenticated /api/auth/me must clear storage & hide badge
  const makeStorage = (initial = {}) => {
    const map = new Map(Object.entries(initial));
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
      _map: map
    };
  };
  const localStorage = makeStorage({
    userEmail: "eoffice2@eiu.edu.vn",
    pdhub_admin_email: "eoffice2@eiu.edu.vn",
    pd_user_email: "eoffice2@eiu.edu.vn",
    pdc_email: "eoffice2@eiu.edu.vn",
    sessionToken: "stale-token"
  });
  const sessionStorage = makeStorage({ pdhub_admin_debug_token: "stale-dbg" });

  let badgeAppended = false;
  let dropdownRemoved = false;
  const headerInner = {
    querySelector: () => null,
    insertBefore: () => {},
    appendChild: (el) => {
      if (el?.id === "portalSwitcherDropdown") badgeAppended = true;
    }
  };
  const existingNodes = new Map([
    ["portalSwitcherDropdown", { id: "portalSwitcherDropdown", remove: () => { dropdownRemoved = true; existingNodes.delete("portalSwitcherDropdown"); } }]
  ]);
  const makeEl = (tag) => ({
    tagName: tag,
    id: "",
    className: "",
    textContent: "",
    innerHTML: "",
    classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false },
    setAttribute: () => {},
    getAttribute: () => null,
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => []
  });

  const sandbox = {
    window: {
      location: { pathname: "/", replace: () => {} },
      addEventListener: () => {}
    },
    document: {
      readyState: "complete",
      cookie: "",
      head: { appendChild: () => {} },
      getElementById: (id) => existingNodes.get(id) || null,
      querySelector: (sel) => (sel === ".pd-oce-header-inner" ? headerInner : null),
      createElement: makeEl,
      addEventListener: () => {}
    },
    localStorage,
    sessionStorage,
    fetch: async () => ({
      ok: true,
      json: async () => ({ authenticated: false, email: "", roles: [] })
    }),
    console
  };
  sandbox.window.document = sandbox.document;
  sandbox.window.localStorage = localStorage;
  sandbox.window.sessionStorage = sessionStorage;

  const switcherCode = fs.readFileSync(path.join(process.cwd(), "public/portal-switcher.js"), "utf8");
  vm.runInNewContext(switcherCode, sandbox, { filename: "portal-switcher.js" });
  await new Promise((r) => setTimeout(r, 20));

  assert.equal(badgeAppended, false, "portal-switcher must NOT render user badge when /api/auth/me returns authenticated:false");
  assert.equal(dropdownRemoved, true, "portal-switcher must remove any existing #portalSwitcherDropdown");
  assert.equal(localStorage.getItem("userEmail"), null);
  assert.equal(localStorage.getItem("pdhub_admin_email"), null);
  assert.equal(localStorage.getItem("pd_user_email"), null);
  assert.equal(localStorage.getItem("pdc_email"), null);
  assert.equal(localStorage.getItem("sessionToken"), null);
  assert.equal(sessionStorage.getItem("pdhub_admin_debug_token"), null);

  // 3) Home module checks: showUnauthenticated clears local auth & hydrateHubSession guards next !== "/"
  const homeJs = fs.readFileSync(path.join(process.cwd(), "public/js/home/main.js"), "utf8");
  assert(homeJs.includes("window.clearLocalPortalAuth"), "home/main.js must invoke clearLocalPortalAuth in showUnauthenticated");
  assert(homeJs.includes('cache: "no-store"'), "home/main.js hydrateHubSession must use cache: no-store");
  assert(homeJs.includes('next !== "/"'), "home/main.js must guard against self-redirecting to /");
});

// --- Part B: Live HTTP Checks against Wrangler Pages Dev (when UAT_BASE_URL set) ---

const baseUrl = String(process.env.UAT_BASE_URL || "").replace(/\/+$/, "");

if (baseUrl) {
  console.log(`\n--- Running Live HTTP UAT against ${baseUrl} ---`);

  await test("should_serve_all_5_portals_with_extracted_assets_and_security_headers", async () => {
    const portals = [
      { path: "/", css: "/css/portal-home.css", js: "/js/home/main.js" },
      { path: "/trainee", css: "/css/portal-trainee.css", js: "/js/trainee/main.js" },
      { path: "/client", css: "/css/portal-client.css", js: "/js/client/main.js" },
      { path: "/report", css: "/css/portal-report.css", js: "/js/report/main.js" },
      { path: "/admin", css: "/css/portal-admin.css", js: "/js/admin/main.js" }
    ];
    for (const p of portals) {
      const res = await fetch(`${baseUrl}${p.path}`);
      assert.equal(res.status, 200, `${p.path} expected 200`);
      const html = await res.text();
      assert(html.includes(p.css), `${p.path} missing ${p.css}`);
      assert(html.includes(p.js), `${p.path} missing ${p.js}`);
      assert.equal(res.headers.get("x-frame-options"), "DENY", `${p.path} missing X-Frame-Options`);
      assert.equal(res.headers.get("x-content-type-options"), "nosniff", `${p.path} missing X-Content-Type-Options`);
      if (p.path === "/admin") {
        const head = html.split("</head>")[0];
        assert(!/mermaid|marked|prism/i.test(head), "/admin <head> must lazy-load docs assets");
      }
    }
  });

  await test("should_serve_all_shared_and_portal_css_js_assets_with_200", async () => {
    const assets = [
      "/oce-theme.css",
      "/dev-theme.css",
      "/portal-switcher.js",
      "/css/portal-home.css",
      "/css/portal-trainee.css",
      "/css/portal-client.css",
      "/css/portal-report.css",
      "/css/portal-admin.css",
      "/js/shared/dom.js",
      "/js/shared/scroll-reveal.js",
      "/js/shared/access-log.js",
      "/js/home/main.js",
      "/js/trainee/main.js",
      "/js/client/main.js",
      "/js/report/main.js",
      "/js/admin/main.js"
    ];
    for (const asset of assets) {
      const res = await fetch(`${baseUrl}${asset}`);
      assert.equal(res.status, 200, `Asset ${asset} expected 200`);
      const text = await res.text();
      assert(text.length > 20, `Asset ${asset} body must be non-empty`);
    }
  });

  await test("should_return_200_from_health_and_404_from_disabled_debug_routes", async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const body = await health.json();
    assert.equal(body.ok ?? body.success, true);

    for (const dbg of ["/api/debug/env", "/api/debug/db", "/api/debug/dump"]) {
      const res = await fetch(`${baseUrl}${dbg}`);
      assert.equal(res.status, 404, `${dbg} expected 404 in prod-default mode`);
    }
  });

  await test("should_enforce_auth_and_validation_on_live_api_endpoints", async () => {
    const badScopeRes = await fetch(`${baseUrl}/api/auth/send-otp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "qa@eiu.edu.vn", scope: "all" })
    });
    assert.equal(badScopeRes.status, 400);

    const badPinRes = await fetch(`${baseUrl}/api/trainee/pin/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "qa@eiu.edu.vn", pin: "12" })
    });
    assert.equal(badPinRes.status, 400);

    for (const protectedPath of ["/api/admin/roles", "/api/admin/status", "/api/report/report-data"]) {
      const res = await fetch(`${baseUrl}${protectedPath}`);
      assert(res.status === 401 || res.status === 403, `${protectedPath} expected 401/403, got ${res.status}`);
    }

    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: "POST" });
    assert.equal(logoutRes.status, 200);
    const logoutCookies = typeof logoutRes.headers.getSetCookie === "function"
      ? logoutRes.headers.getSetCookie().join(" | ")
      : (logoutRes.headers.get("set-cookie") || "");
    assert(
      logoutCookies.includes("pd_session=;") &&
        logoutCookies.includes("Max-Age=0") &&
        logoutCookies.includes("HttpOnly") &&
        logoutCookies.includes("SameSite=Lax"),
      "Live POST /api/auth/logout must clear HttpOnly pd_session cookie"
    );
  });
} else {
  console.log("\nℹ️ UAT_BASE_URL not set; Part B live HTTP checks skipped (pass UAT_BASE_URL=http://127.0.0.1:8788 to run live checks).");
}

const passed = results.filter((r) => r.ok).length;
const failed = results.filter((r) => !r.ok).length;

console.log("\n==================================================================");
console.log(`UAT RESULTS: ${passed} passed, ${failed} failed.`);
console.log("==================================================================");
process.exit(failed > 0 ? 1 : 0);
