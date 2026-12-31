# PD One-Stop Hub — Portal Feature-Level 3-Tier Test Specification

> **Purpose:** Repeatable Maker-vs-Checker QA specification for all 5 existing portals (`/`, `/trainee/`, `/client/`, `/report/`, `/admin/`) across every Foundation Harmonization checkpoint (`dev-pt-00` → `dev-pt-07`, with `06a`/`06b`).  
> **Hard Separation (Zero DB Writes):**
> - **Tier 2 (Automated Headless Runner):** `test-script/test-foundation-tier2.mjs` (`playwright-core`, using system Chrome `channel: "chrome"` or cached Chromium in `%LOCALAPPDATA%\ms-playwright`). Intercepts **BOTH** read endpoints (`GET /api/auth/me` + data APIs) **AND** all write endpoints (`POST`/`PATCH`/`PUT`/`DELETE`) — **zero manual OAuth login, zero real DB hits**.
> - **Tier 3 (Live Preview Read-Only QA):** Real signed-in session on `https://dev.pd-onestop.pages.dev` at Desktop `1440×900` & Mobile `375×812` — read-only UI/UX verification only.

---

## 1. Tier 1 — Static Codebase Audit Matrix

### 1.1 Mandatory Static & Unit Commands
Run from `3. Cloudflare PDHub/step 44 - Production Stable`:

| # | Command | Scope / What It Enforces | Verified Baseline (`dev-pt-00`) |
| :--- | :--- | :--- | :--- |
| 1 | `node test-script/audit-esm-syntax.mjs` | Recursive `node --check` on all `public/js/**/*.js` + `public/portal-switcher.js` | **25 passed, 0 failed** (exit `0`) |
| 2 | `node test-script/audit-dom-ids.mjs` | Static `getElementById()` null-safety across all 5 portals *(Wave 1 updates it to scan all `public/js/<portal>/*.js` recursively)* | **0 unhandled chained dereferences** (exit `0`) |
| 3 | `node test-script/audit-module-boundaries.mjs` | 1:1 FE/BE Portal Registry parity, zero cross-portal imports, banned patterns, CSS `z-index > 10`, modal mount, **plus Wave 1 guards:** `window.*`, inline `on*=`, `bootstrap.bundle.min.js`, Indigo hex, `<= 600 lines/file`, zero internal circular imports | **5 portals matched 1:1, 0 violations, 19 legacy allowlist items** (exit `0`) |
| 4 | `node test-script/test-shared-core-f1.mjs` | Layer 1 shared core (`date-format`, `portal-registry`, `http/{response,pagination,validation}`, boundary audit negative tests) | **8 passed, 0 failed** (exit `0`) |
| 5 | `node test-script/test-f2-2-fixes.mjs` | `runWithIndependentDb`, 0 `Promise.all(queryPostgres)`, `/admin` `lang="vi"` & modal mount, scoped mobile CSS, `/report` GMT+7 TZ, `/client` balanced `<main>` | **8 passed, 0 failed** (exit `0`) |
| 6 | `node test-script/test-oauth-multirole.mjs` | Multi-role resolution, priority ordering, OAuth/RBAC invariants | **39 passed, 0 failed** (exit `0`) |
| 7 | `node test-script/test-foundation-tier2.mjs` *(Wave 1 deliverable)* | Automated `playwright-core` Tier 2 harness mocking reads & writes across harmonized portals | Starts in **Wave 1** (`H-1`..`H-3`) |

### 1.2 Exact Legacy Allowlist Breakdown (19 Items) & 9-Checkpoint Drop Schedule

Current 19 allowlisted items in `test-script/audit-module-boundaries.mjs`:
- **`bannedDuplicate` (7 items):** `functions/api/health.js:3`, `functions/api/auth/logout.js:25`, `functions/api/debug/psql/table.js:6`, `functions/api/auth/oauth/callback.js:8`, `functions/api/report/feedback-reminder.js:10`, `functions/_lib/otp.js:294`, `functions/_lib/webhook-email.js:1`.
- **`cssZIndex` (11 items):** `oce-theme.css:145,527,644`, `portal-trainee.css:117,199`, `portal-client.css:108`, `portal-report.css:123,275`, `portal-admin.css:244,300,424`.
- **`modalMount` (1 item):** `public/trainee/index.html:124`.

| Checkpoint Tag | Scope | Items Retired | Remaining Allowlist |
| :--- | :--- | :--- | :---: |
| `dev-pt-00-f2.2-baseline` | Baseline snapshot (F1 + F2.1 + F2.2) | 0 | **19** |
| `dev-pt-01-layer1-adapters` | Layer 1 adapters + `oce-theme.css` z-index (`145,527,644`) | −3 | **16** |
| `dev-pt-02-home-and-backend-core` | Backend `bannedDuplicate` (all 7) + `admin/roles.js` dedup + Home `api-client.js` | −7 | **9** |
| `dev-pt-03-client-harmonization` | `/client/` vertical split + modals/API + `portal-client.css:108` | −1 | **8** |
| `dev-pt-04-trainee-harmonization` | `/trainee/` vertical split + modal mount + `portal-trainee.css:117,199` | −3 | **5** |
| `dev-pt-05-admin-harmonization` | `/admin/` vertical split + modals/combobox/API + `portal-admin.css:244,300,424` | −3 | **2** |
| `dev-pt-06a-report-core` | `/report` core API/date/combobox/i18n/CSS + `portal-report.css:123,275` | −2 | **0** |
| `dev-pt-06b-report-modals-tabs` | `/report` vertical split + 10 modals + 6 tabs + `data-action` + remove `bootstrap.bundle.min.js` | 0 | **0** |
| `dev-pt-07-pre-pd-release-gate` | Final pre-`/pd/` release gate | 0 | **0** |

### 1.3 Anti-Regression Thresholds & Vertical Modularization Gate (`audit-module-boundaries.mjs` Wave 1+)
| Metric | Baseline (`dev-pt-00`) | Final Gate (`dev-pt-06b` / `07`) |
| :--- | :---: | :---: |
| `window.*` portal exports (global coupling) | **204** (`0` home, `32` client, `43` trainee, `60` admin, `69` report) | **0** |
| Inline `on*=` handlers (HTML + JS templates) | **248** (`0` home, `36` client, `46` trainee, `85` admin, `81` report) | **0** |
| `bootstrap.bundle.min.js` `<script>` tags | **3** (`client`, `trainee`, `report`) | **0** |
| Legacy Indigo hex (`#4f46e5` / `#3730a3`) | **14** (incl. `admin/index.html:252`) | **0** |
| Harmonized portal JS file size | Monoliths up to 3,959 lines | **`<= 600 lines/file`** (target `<= 500`) |
| Internal circular imports inside `public/js/<portal>/` | N/A | **0** (strict one-way `main → feature → state + Layer 1`) |

---

## 2. Tier 2 — Automated Network-Intercept Read & Write Tests (Zero Real DB Writes)

Implemented via `playwright-core` in `test-script/test-foundation-tier2.mjs`. Intercepts **both** read endpoints (`GET /api/auth/me` + initial data loads) **and** every write endpoint below — asserts `method`, `pathname`, `headers`, and JSON payload shape, then fulfills mocked `200`, `400`, `401` (or `403`), and `409` responses.

### 2.1 Home Portal (`/`) — `public/js/home/main.js`
| # | Write Flow | Method & Endpoint | Payload Contract | Mock Cases & Expected UI Assertions |
| :--- | :--- | :--- | :--- | :--- |
| H-1 | **OTP Send** | `POST /api/auth/send-otp` | `{ email, scope: "hub" }` | **200**: `#hubLoginStepOtp` visible, `#hubOtpEmailLabel` = email, input focused. **400/401/409**: `#hubAuthAlert` shows `.alert-danger`; stays on current step. |
| H-2 | **PIN Verify** | `POST /api/auth/verify-pin` | `{ email, pin, portal: "hub" }` | **200 `{ data: { ok: true } }`**: calls `hydrateHubSession({ forceRefresh: true })` → `#hubPortalSection` visible. **200 `{ data: { ok: false } }`** or **400/401/409**: `#hubAuthAlert` shows error, button re-enabled. |
| H-3 | **OTP Verify** | `POST /api/auth/verify-otp` | `{ email, otp, scope: "hub" }` | **200**: `syncMultiPortalSession` + `hydrateHubSession` → authorized cards rendered. **400/401/409**: `#hubAuthAlert` shows `.alert-danger`, button re-enabled. |

### 2.2 Admin Portal (`/admin/`) — `public/js/admin/`
| # | Write Flow | Method & Endpoint | Payload Contract | Mock Cases & Expected UI Assertions |
| :--- | :--- | :--- | :--- | :--- |
| A-1 | **Role Assign (New)** | `POST /api/admin/roles` | `{ email, roles[], companyId, companyName, clientScope }` | **200**: `#roleAssignMsg` `.empty.ok`, refreshes roles. **400/409**: `.empty.bad` + error. **401**: cookie retry → logout/reload. |
| A-2 | **Role Update (Edit Modal)** | `POST /api/admin/roles` | `{ email, roles[], companyId, companyName, clientScope }` | **200**: closes `#editUserRoleModal`, refreshes table, `.empty.ok`. **400/409**: modal error `.empty.bad`; stays open. **401**: cookie retry → logout. |
| A-3 | **Role Revoke** | `DELETE /api/admin/roles` | `{ email }` (JSON body) | 2-click confirm. **200**: refreshes table. **400/409**: `#roleAssignMsg` `.empty.bad`. **401**: cookie retry → logout. |
| A-4 | **RBAC Policy Save** | `POST /api/admin/rbac` | `{ policy: { pdadmin, report_viewer, client, trainee } }` | **200**: `#rbacSaveMsg` `.empty.ok`. **400/401/403/409**: `.empty.bad`, button re-enabled. |
| A-5 | **OAuth Settings Save** | `POST /api/admin/oauth-settings` | `{ googleEnabled, googleClientId, googleClientSecret?, msEnabled, msClientId, msClientSecret? }` | **200**: `#oauthSaveMsg` `.empty.ok`, reloads settings. **400/409**: `.empty.bad`. **401**: cookie retry → logout. |
| A-6 | **Pending Org Edit / Approve / Reject** | `POST /api/admin/pending-orgs` | `{ pd_id, name, name_en, status: "pending" \| "verified" \| "removed" }` | **200**: closes `#editPendingOrgModal`, refreshes table. **400/404/409**: modal error visible; stays open. **401**: cookie retry → logout. |
| A-7 | **Pending Org Merge / Batch Reassign** | `POST /api/admin/pending-orgs` | `{ action: "batch_reassign", sourceOrgId, sourceOrgName, traineeEmails[], targetCompanyId, targetCompanyName, pendingPdId }` | **200**: closes `#batchReassignOrgModal`, `.ok` message, refreshes table. **400/409**: modal error visible. **401**: cookie retry → logout. |
| A-8 | **PIN Setup & Change** | `POST /api/auth/set-pin` | `{ pin: "1234" }` | **200**: closes `#setupPinModal` / shows `#changePinMsg` `.empty.ok` & clears input. **400/401/409**: inline error shown. |
| A-9 | **Admin Local OTP** (`?local_login=1`) | `POST /api/admin/auth/send-otp` & `verify-otp` | `{ email }` / `{ email, otp }` | **200**: transitions `#adminStepOtp` / completes login. **400/401/409**: `#loginMsg` error. |

### 2.3 Client Portal (`/client/`) — `public/js/client/`
| # | Write Flow | Method & Endpoint | Payload Contract | Mock Cases & Expected UI Assertions |
| :--- | :--- | :--- | :--- | :--- |
| C-1 | **Corporate Profile Update** | `POST /api/client/profile/update` | Form entries + `{ "client updater email" }` | **200**: success alert/toast, reloads profile. **400/403/409**: error alert/toast. **401**: cookie retry → session-expired modal. |
| C-2 | **Training Inquiry Update** | `POST /api/client/inquiry/update` | Inquiry fields + `{ "client representative email" }` | **200**: success alert/toast, returns to list. **400/409** *(closed/terminal inquiry)*: error alert/toast, **keeps unsaved edits**. **401**: cookie retry → session-expired modal. |
| C-3 | **PIN Setup & Change** | `POST /api/auth/set-pin` | `{ pin: "1234" }` | **200**: closes `#setupPinModal` / success alert, clears `#changePinInput`. **400/409**: error alert. **401**: cookie retry → session-expired modal. |

### 2.4 Trainee Portal (`/trainee/`) — `public/js/trainee/`
| # | Write Flow | Method & Endpoint | Payload Contract | Mock Cases & Expected UI Assertions |
| :--- | :--- | :--- | :--- | :--- |
| T-1 | **Profile Update** | `POST /api/trainee/profile/update` | `{ email, formData }` | **200**: toast success, exits edit view. **400/409**: rolls back optimistic cache, error alert, button re-enabled. **403 (`PDADMIN_PREVIEW_READONLY`)**: readonly notice. **401**: cookie retry → session-expired modal. |
| T-2 | **Pending Org Register** | `POST /api/trainee/organizations/register-pending` | `{ name }` | **200**: selects org (`pd_id`, `name`), closes menu. **400/409**: `#useThisNameBtn` re-enabled with inline error. **401**: cookie retry → session-expired modal. |
| T-3 | **Course Registration** | `POST /api/trainee/register` | `{ email, sectionId }` | Optimistically increments capacity bar. **200 (`Success` / `Already Registered`)**: success toast. **200 (`Section Full`)** or **400/409**: rolls back capacity bar & button. **200 (`Forbidden`)**: rolls back & switches to `#viewProfile`. **401**: cookie retry. |
| T-4 | **Check-in Submit** (Modal & Wi-Fi Bypass) | `POST /api/trainee/checkin/submit` | `{ email, sectionId, code, slotId }` | **200**: marks slot checked, closes `#checkinModal`, success toast. **400/409**: `#checkinErrorMsg` visible; bypass fallback opens `#checkinModal` with info toast. **401**: cookie retry. |
| T-5 | **Feedback Submit** | `POST /api/trainee/forms/submit` | `{ formId, mappingId, email, answers }` | **200**: success toast, closes `#formSubmissionModal`, updates badge to Completed. **400/409**: error alert, button re-enabled. **403 (`PDADMIN_PREVIEW_READONLY`)**: readonly alert. **401**: cookie retry. |
| T-6 | **PIN Set** | `POST /api/trainee/pin/set` | `{ email, pin }` | **200**: closes `#setupPinModal` / toast success & clears `#changePinInput`. **400/401/409**: error alert. |
| T-7 | **PIN Verify** (local login) | `POST /api/trainee/pin/verify` | `{ email, pin }` | **200 `{ data: { ok: true } }`**: calls `initApp()`. **200 `{ data: { ok: false } }`** or **400/401/409**: error alert. |

### 2.5 Report Portal (`/report`) — `public/js/report/`
| # | Write Flow | Method & Endpoint | Payload Contract | Mock Cases & Expected UI Assertions |
| :--- | :--- | :--- | :--- | :--- |
| R-1 | **Trainee Profile Save** (step 1) | `POST /api/report/trainee-profile` | `{ email, fullName, phone, gender, organization, organizationId, position }` | **200**: proceeds to `R-2`. **400/401/403/409**: halts before `R-2`, shows `#staffRegMsg` error. |
| R-2 | **Register-on-Behalf** (step 2) | `POST /api/report/register-on-behalf` | `{ email, sectionId, overrideCapacity: true, overrideWindow: true }` | **200**: `#staffRegMsg` success, refreshes data + class modal. **400/401/403/409**: error banner; modal stays open. |
| R-3 | **Mass-Register** (Preview & Commit) | `POST /api/report/mass-register` | `{ mode: "preview" \| "commit", sectionId, rows[] }` | **200 (preview)**: populates `#massRegPreviewBox`. **200 (commit)**: summary banner, refreshes data. **400/401/403/409**: error in `#massRegMsg`. |
| R-4 | **Remove Registration** | `POST /api/report/remove-registration` | `{ email, sectionId }` | **200**: closes `#removeRegConfirmModal`, refreshes data. **400/401/403/409**: `#removeRegMsg` error; stays open. |
| R-5 | **Assisted Check-in** | `POST /api/report/assisted-checkin` | `{ sectionId, slotId, checkEmails[], uncheckEmails[] }` | **200**: `#assistedCheckinMsg` `+X / -Y`, refreshes data. **400/401/403/409**: error; button re-enabled. |
| R-6 | **Feedback Reminder** | `POST /api/report/feedback-reminder` | `{ sectionId, sectionName, emails[] }` | **200**: updates `lastRemindedAt` (GMT+7) in-place, success banner. **400/401/403/409**: error; does not mutate badge. |
| R-7 | **IP Whitelist Add** | `POST /api/report/ip-whitelist` | `{ ip, note }` | **200**: re-renders table, clears inputs, success. **400/401/403/409** *(duplicate CIDR)*: `#ipwlMsg` error; inputs preserved. |
| R-8 | **IP Whitelist Delete** | `DELETE /api/report/ip-whitelist?id=<id>` | Query param `id` | **200**: re-renders table, closes `#ipWhitelistDeleteModal`. **400/401/403/409**: `#ipwlDeleteMsg` error; stays open. |
| R-9 | **Business Role Assign** | `POST /api/report/business-roles` | `{ email, roles[], companyId, companyName, clientScope }` | **200**: `#businessRolesMsg` success, reloads list. **400/401/403/409** *(anti-escalation)*: error banner. |
| R-10 | **Business Role Revoke** | `DELETE /api/report/business-roles?email=<email>` | Query param `email` | **200**: reloads list. **400/401/403/409**: error banner. |
| R-11 | **Email View Audit Log** | `POST /api/report/log-email-view` | `{ sectionId, mappingId, action }` | Fire-and-forget once per reveal; assert JSON body & header. **400/401/403**: non-blocking. |
| R-12 | **PIN Setup / Change** | `POST /api/auth/set-pin` | `{ pin: "1234" }` | **200**: closes setup modal / success. **400/401/409**: error message. |

### 2.6 Navigation & Auth-Reveal Contract (`dev-pt-09i-hotfix-2`)
| # | Contract | Scope | Key Assertions |
| :--- | :--- | :--- | :--- |
| `C-NAV-NO-LOGIN-FLASH` | **No Login Flash, In-Place Switcher Nav & Home Onboarding Layout** | All 5 portals + `portal-switcher.js` | 400ms delayed `/api/auth/me` & `/api/trainee/profile` never expose `#hubAuthSection`/`#viewLogin`/`#loginCard`; `#psProfileBtn`, `#psSecurityPinBtn`, `#psHistoryBtn`, and active-portal clicks trigger `0` full reloads on `/trainee/`; authenticated `/?next=` never flashes `#hubAuthSection`; unauthenticated `/` reveals `#hubAuthSection`; Home `/` `gateMode === "onboarding"` hides `#hubLandingRow`, centers `#hubOnboardingSection` (`<=780px`, `delta<=4px`, `top<200` desktop / `<160` mobile, `0` overflow), and 1-portal Save auto-redirects to `/trainee/` (Option A). |
| `C-SINGLE-PORTAL-REDIRECT` | **Single-Portal Auto-Redirect & Option 2A Nav Hygiene** | `/`, `/trainee/`, `portal-registry.js`, `portal-switcher.js`, `portal-shell.js` | 1-portal `ready` on `/` redirects via `replace()` to `/trainee/` (`0` login/card flash), hides `Trang chủ` in dropdown & `#traineeShellNav`, intercepts `.pd-oce-logo-link` in-place (`0` reload); `?next=` takes priority; multi-portal stays on `/` & keeps `Trang chủ`; `0`-portal shows pure VI/EN `home.no_portal_access` notice with logout dropdown. |

---

## 3. Tier 3 — Live Preview Read-Only UI/UX Audit Checklist (`1440×900` & `375×812`)

1. `0` `console.error`, `0` uncaught `pageerror`, `0` failed static/API requests (`status >= 400`, excluding expected `401` probes when logged out).
2. `document.documentElement.scrollWidth <= window.innerWidth` on every tab/view at both viewports.
3. On `375×812`, interactive controls target `>= 44×44px` and header controls (`#pdLangToggle`, `#portalSwitcherBtn`) never stretch to `100%` width; header padding is `12px`.
4. **VI ↔ EN Toggle Preserves Form State:** Type unsaved values into a form, switch `VI` → `EN` → `VI`, and verify labels re-translate while unsaved inputs/checkboxes/selects remain **100% intact**.
5. **Modal & Combobox Layering:** All modals mounted under `<body>` / `#appModalRoot`, close cleanly via **`X`**, **`Escape`**, and **backdrop click**, restore focus, and leave `0` stuck backdrops/scroll-locks. Combobox inside stacked modal renders above modal (`activeDialogZ + 2 < 1090`).
6. **Toast Layering:** Toast fired while a modal/stacked modal is open has `z-index >= 1100` (`--z-toast`) and is unoccluded above the modal (`document.elementFromPoint`).

- **Deep Audit** (modified portal + touched Layer 1 module): Full Tier 1 + Tier 2 (`200/400/401/409`) + full Tier 3 Desktop & Mobile.
- **Smoke Regression** (other 4 untouched portals): Tier 1 + Preview load (`1440×900` & `375×812`), `0` errors, no overflow, header/switcher renders, VI↔EN toggle works, 1 modal open/close check.

---

## 4. Independent Auditor Protocol (Maker vs. Checker)

```markdown
You are an **Independent QA Auditor (Checker)**. You did NOT write this code and must verify it with zero trust.

### Inputs
- **Wave:** `<dev-pt-XX>` (Target Portal: `<portal-name>`, Mode: Deep Audit on `<portal-name>` + Smoke Regression on other 4 portals)
- **Git Diff:** Run `git diff <base-ref>..HEAD --stat` and `git diff <base-ref>..HEAD` inside `d:\Google Antigravity\261030 PD Onestop\3. Cloudflare PDHub\step 44 - Production Stable`
- **Preview URL:** `<https://<hash>.pd-onestop.pages.dev>`
- **Test Spec:** `docs/PORTAL_FEATURE_TEST_SPEC.md`

### Hard Rules
1. **ZERO Real DB Writes:** Run Tier 2 via `node test-script/test-foundation-tier2.mjs` (`playwright-core` intercepting reads & writes). Tier 3 Preview checks are strictly read-only.
2. **Raw Evidence Only:** Execute every check yourself and paste exact exit codes, counts, and observed DOM/network results.
3. **Scope Guard:** Flag any edits outside the wave's allowed scope, files > 600 lines, circular imports, or new `LEGACY_ALLOWLIST` entries.

### Required Output Format
1. **Verdict:** `PASS` | `FAIL (Blocking)`
2. **Tier 1 Table:** Command | Exit Code | Raw Summary Line | Allowlist & Threshold Counts
3. **Tier 2 Table:** Flow ID | Endpoint | Mock Statuses (`200/400/401/409`) | Payload Match | UI Assertion Observed | Status
4. **Tier 3 Table:** Portal | Viewport | Console/Page Errors | `scrollWidth/innerWidth` | Min Touch Target | VI<->EN Form State | Modal/Combobox/Toast Layering | Status
5. **Blocking Defects (if any):** Exact `file:line` or URL + reproduction steps + observed vs. expected.
```

---

## 5. Phase 8 (`dev-pt-08a` → `08c`) Hardening Regression Matrix

| Milestone | ID | Assertion | Expected Outcome |
| :--- | :--- | :--- | :--- |
| **`08a`** | `SEC-1` | `sanitizeNextPath` XSS rejection | Rejects `/</script><script>alert(1)</script>`, `/"`, `/'`, `` /` ``, `//evil.com`, control chars; allows `/client/?inquiry=INQ-1`, `/report`. |
| **`08a`** | `SEC-2` | OAuth callback inline `<script nonce>` & headers | `serializeInlineScriptJson` escapes `<`, `>`, `&`, `\u2028`, `\u2029`; emits `X-Content-Type-Options: nosniff` + per-request `Content-Security-Policy: ... script-src 'nonce-<hex>'` matching `<script nonce="<hex>">`; executes cleanly in Playwright with `0` CSP errors. |
| **`08a`** | `SEC-3` | `admin` → `super_user` escalation block | Plain `admin` gets `403` attempting to assign `super_user`/`admin`/`pdadmin` or revoke a `super_user` via `role-assignment-service` / `/api/report/business-roles`; `GET` omits `"super_user"` from `allowedRoles` for non-`super_user`. |
| **`08a`** | `RBAC-1` | `pdadmin` / `report_viewer` PIN & email-view log | Allowed (`200`, not `403`) on `/api/auth/set-pin` (preserving existing roles, never defaulting to `"client"`) and `/api/report/log-email-view`. |
| **`08a`** | `RBAC-2` | `pdadmin` preview-readonly on trainee writes | `403 { code: "PDADMIN_PREVIEW_READONLY" }` on `POST /api/trainee/organizations/register-pending` and `POST /api/trainee/pin/set` (in addition to existing 4 write routes). |
| **`08a`** | `RBAC-3` | `admin/rbac` write & `ip-whitelist` permission | Plain `admin` gets `403` on `POST /api/admin/rbac`; `/api/report/ip-whitelist` checks `requirePermission("classroom_checkin_reminder")`. |
| **`08a`** | `HDR-1` | Live Preview `Cache-Control` & `/api/health` | Static assets (`/oce-theme.css`, `/css/shared/tokens.css`, `/js/shared/auth-session.js`, `/portal-switcher.js`) do **NOT** contain `no-cache`; HTML routes (`/`, `/client/`, `/trainee/`, `/admin/`, `/report`) contain `no-cache`; `/api/health` omits `"mock-signed-session-token"`. |
| **`08b`** | `PERF-1` | Single `/api/auth/me` per load | Strictly `1` `/api/auth/me` call on `/`, `/client/`, `/trainee/`, `/admin/`, `/report`; `/admin/` falls back to `isAdminUser(me)`. |
| **`08b`** | `UI-1` | `combobox.js` `Esc`/`Enter`/race & debounce | `Esc` closes dropdown only (not modal); `Enter` on `#useThisNameBtn` triggers `onNoExactMatch`; stale async responses ignored; debounce clears stale options. |
| **`08b`** | `UI-2` | Mobile `375px` header & perf quick wins | Header controls fit within `375px` (`0px` clip); logo self-hosted; SheetJS lazy-loaded in `/report`. |
| **`08c`** | `UX-1` | Client cookie PIN, deep-link escape, double-submit | Cookie-only client can change PIN; `/client/?inquiry=INQ-1` Cancel/tab/save returns to list; double-click sends `1` POST. |
| **`08c`** | `UX-2` | Trainee registration & `pdadmin` preview UX | Double-click sends `1` POST; optimistic capacity not clobbered; `PDADMIN_PREVIEW_READONLY` keeps `.code` (`Notice` title); banner translates on `VI↔EN`. |
| **`08c`** | `UX-3` | Admin `VI↔EN` RBAC preservation & CTAs | Dirty `.rbac-toggle` checkboxes & dynamic `#message` survive `VI↔EN`; 3 primary CTAs (`assign-roles`, `save-oauth`, `update-admin-pin`) styled with `class="primary"`. |

---

## 6. Phase 9 (`dev-pt-09a` → `09f`) Official Contract Suites & Static Gates

| Contract / Gate | Layer | Viewports | Verified Invariants (`0` real DB writes) |
| :--- | :--- | :--- | :--- |
| **Static Gates (`audit-module-boundaries.mjs`)** | Tier 1 | N/A | Bans orphan `#profileBtn` (excl. `portal-switcher.js`), bans `<header class="pd-main-card-header">`, requires `portal-shell.js` + `unified-profile.js` + `enableEiuAcademicFields: true` on all 4 portals, enforces `public/_headers` `max-age=0, must-revalidate` on JS/CSS & `max-age=86400` on `/assets/*`, bans RBAC card on Profile, requires `format-detection` meta on all 5 HTML entrypoints, `<= 600` raw lines/file, All-Zeros `0/0`. |
| **i18n & Gender Lock (`test-foundation-adapters.mjs`)** | Tier 1 | N/A | 1:1 VI/EN key parity across all 6 `i18n*.js` dicts, zero VI deny-list leaks (`PD Hub Admin`, `Save Changes`, `Change PIN`, `Logged in as:`, `IP Wi-Fi`), enforces `"Wi-Fi Whitelist"`, zero bilingual `" / "` or parenthetical duplicates, locks 3-option Gender (`""`, `"Male"`, `"Female"`) between `#staffRegGender` and `unified-profile.js`. |
| **`C-SHELL`** | Tier 2 | `1280×800`, `1440×900` | Single `.pd-shell-nav-wrap`, `Trang chủ`/`Home` first → `Hồ sơ`/`Profile` last, `0` `#profileBtn`, `0` `<header class="pd-main-card-header">`, visible non-white `<h1>`, `/admin/` horizontal Quick/Deep buttons (`topDiff <= 2`), Page-First (`0` `.modal.show`), `?view=` F5/Back/Forward sync, live `max-age=0, must-revalidate` headers on `/js/admin/main.js` & `/css/portal-admin.css`. |
| **`C-I18N`** | Tier 2 | `1440×900` | `VI ↔ EN` toggle across all 5 portals (`/`, `/trainee/`, `/client/`, `/report`, `/admin/`) with `0` `pageerror`/`console.error`; pure VI/EN Role Matrix header, Add New User `super_note`, self-delete tooltip, and `"Wi-Fi Whitelist"` (zero `"IP Wi-Fi"`). |
| **`C-HYGIENE`** | Tier 2 | `1280×800` | `format-detection` meta on all 5 entrypoints, `ScopeBadge` single colon / zero `•` / zero raw `T\d{4}` or hex IDs, `!isEiu` hides EIU dept grid, `0` duplicate `fas fas` classes, `.pd-trainee-type-badge` nowrap & no underline. |
| **`C-MOBILE-COMBO`** | Tier 2 | `375×812`, `1280×800`, `1440×900` | `scrollWidth <= clientWidth` on `375px`, `/admin/` `.pd-subtabs-wrap` overflow fade & mobile Role Matrix cards, Profile `Cancel`/`Save` aligned (`topDiff <= 2`, `heightDiff <= 2`), DOM-anchored combobox No-Overlap & 1-row `#useThisNameBtn`. |
| **`C-PROFILE-KPI`** | Tier 2 | `1440×900` | Default locked View Mode + `Edit`, `0` RBAC card, `service_account` (`eoffice2@eiu.edu.vn`) hides PIN form & shows disabled notice (`403 SERVICE_ACCOUNT_PIN_DISABLED`), `isNew: true` auto-Edit + hides `Cancel`/`#traineeShellNav` + Save restores `#traineeShellNav` (`height > 0`). |
| **Phase 09g Static & Unit Gates** | Tier 1 | N/A | `public/version.json` valid JSON, `/version.json` `no-store`, all 5 HTML `<meta name="pd-build-version">` match, all 5 portals import/call `initVersionGuard()`, `version-guard.js <= 250` lines, `stampProject()` idempotency & CDN-skip, `_v` strip & 60s loop guard (`15/15` Adapters). |
| **`C-VERSION-GUARD`** | Tier 2 | `375×812`, `1440×900` | Live `GET /version.json` returns `200` + `no-store` and matches all 5 portal meta tags; idle auto-reload passes `_v=`, strips `_v` preserving `?view=wifi`, and stops loop within 60s; busy Profile Edit Mode shows non-destructive pure VI/EN `#pdVersionBanner` (`0px` overflow at `375px`), manual reload preserves `?view=profile`. |
| **`C-PD-VERIFIED-ORG`** | Tier 2 | `1280×800` | Unified `OCE + PD-only (verified)` search returns `pd_phoenix_talent_center` with pure VI/EN `.pd-org-source-badge` (`Đã xác minh PD`/`PD Verified`), zero raw `pd_*` leak, passes `exclude_id`, blocks self-merge `400`, marks emptied merged source `'removed'`. |
| **`C-SPA-SAVE-LOADING`** | Tier 2 | `1280×800` | Zero full-page reloads (`navCount === 0`) on Save across portals; `#pdGlobalLoader` appears in-flight and unwinds cleanly in `finally` on both `200` & `500`; `?view=` preserved; `version-guard.js` respects active saves & stays on manual banner. |
| **Phase 09i Static & Unit Gates** | Tier 1 | N/A | `sql_migrations/04_policy_versions_and_consents.sql` exists (`0` credentials, `OWNER TO appsheet`), `#psPolicyBtn` above `#psLogoutBtn`, new modules `<= 600L`, `org-search` acronyms, `profile-validation` (`phone` optional / `8-15` digits), `policy-repo` (`update_current` vs transactional `publish_new`), fake-DB `actor: "staff"` vs `"self"`, safe Markdown XSS (`18/18` Adapters). |
| **`C-PROFILE-VALIDATION`** | Tier 2 | `1280×800` | Red `*` on required fields, optional `phone`, 5-digit `phone` blocked inline without API call, 4-portal parity. |
| **`C-ORG-ACRONYM`** | Tier 2 | `1280×800` | `EWI` & `BIH` return exact acronym match #1 and suppress `+ Dùng tên này` footer (`exactAcronymMatch === true`). |
| **`C-POLICY-CONSENT`** | Tier 2 | `375×812`, `1280×800` | Non-dismissible Policy Consent Modal (`0` close button), Decline & Sign Out, `#psPolicyBtn` directly above `#psLogoutBtn`. |
| **`C-ADMIN-POLICY`** | Tier 2 | `1280×800` | Plain `admin` accesses `Cài đặt` → `Chính sách nền tảng` editor, Preview as User, `publish_new` triggers re-consent. |
| **`C-PD-PREREG-CHECKIN`** | Tier 2 | `375×812`, `1280×800` | PD pre-registered trainee opens `?action=checkin` → inline pre-filled Profile + Policy checkbox → Save → auto-resumes Check-in (`0` reloads, `0` `?view=profile` overwrite). |
