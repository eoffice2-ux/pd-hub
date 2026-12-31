# PD One-Stop Hub — Full Foundation Harmonization Master Plan (`dev2612`)

> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Base Commit (Pre-Phase 9 Rollback Tag):** `prod-pre-phase9-9013f37` @ `9013f37` (`9013f379fa6b78dcfc5fe0b561721a915c4df2ac`).  
> **Scope:** Harmonize all 5 existing portals (`/`, `/trainee/`, `/client/`, `/report/`, `/admin/`) onto Layer 1 Shared Core **with vertical internal modularization** **BEFORE** building `/pd/`.  
> **Status:** **PROMOTED TO PRODUCTION (`prod-v2026-12-31-phase9` @ `1b91c9f`)** — Build `20261231-090058-b3a7494`, Live `https://pd-onestop.pages.dev` (`https://de6d2527.pd-onestop.pages.dev`), `main` & `dev/foundation` synchronized.  
> **Companions:** [`docs/PORTAL_FEATURE_TEST_SPEC.md`](./docs/PORTAL_FEATURE_TEST_SPEC.md) | [`docs/DEV_CHECKPOINTS.md`](./docs/DEV_CHECKPOINTS.md) | [`docs/ARCHITECTURE_BOUNDARIES.md`](./docs/ARCHITECTURE_BOUNDARIES.md) | [`docs/UI_DESIGN_SYSTEM.md`](./docs/UI_DESIGN_SYSTEM.md)

---

## 1. Locked Architecture Decisions & Key Audit Discoveries

### 1.1 Locked Decisions
1. **Zero-DB-Mutation Write Testing (Tier 2 vs. Tier 3):**
   - **Tier 2 (Automated Headless Runner — `test-script/test-foundation-tier2.mjs`):** Uses `playwright-core` (devDependency only, launches local Chrome `channel: "chrome"` or cached Chromium from `%LOCALAPPDATA%\ms-playwright` with zero download). Intercepts **BOTH** read endpoints (`GET /api/auth/me` + data APIs) **AND** all write endpoints (`POST`/`PATCH`/`PUT`/`DELETE`) — **zero manual OAuth login, zero real DB hits**.
   - **Tier 3 (Live Preview Read-Only UI/UX QA):** Uses a real signed-in session on `https://dev.pd-onestop.pages.dev` at Desktop `1440×900` & Mobile `375×812` — read-only checks only.
2. **Bootstrap Strategy:** **Keep `bootstrap.min.css`** for grid/utilities in the 4 Bootstrap portals (avoiding layout regression), while **unifying all JS** onto Layer 1 (`public/js/shared/ui/*`) and **removing `bootstrap.bundle.min.js`** portal-by-portal (**3** active script tags verified in `client/index.html`, `trainee/index.html`, `report.html`; `index.html` and `admin/index.html` do not load it → threshold `3 → 0`).
3. **Wave Order & Restore Points:** Execute wave-by-wave on isolated branch **`dev/foundation`** with **9 immutable annotated checkpoints** (`dev-pt-00` → `dev-pt-07`, splitting Wave 6 into `06a`/`06b`), Preview deploys only (`--branch=dev`), and fresh-context **Maker-vs-Checker** Independent Auditor sign-off after every wave.

### 1.2 Feasibility & Audit Discoveries
- **Bootstrap 5 JS Plugin Discovery:** Across all 4 Bootstrap portals (`index.html`, `trainee/index.html`, `client/index.html`, `report.html`), there are **28 `bootstrap.Modal` calls** and **ONLY 1 non-Modal Bootstrap JS plugin: `bootstrap.Tab`** (2 JS calls in `public/js/report/main.js:842-843`, 1 `shown.bs.tab` listener at `L2389`, 1 `data-bs-target` read at `L1484`, and 6 tab buttons in `report.html:836-876,994-997`). **Zero usage** of `Collapse`, `Dropdown`, `Tooltip`, `Popover`, `Toast`, or `Offcanvas`.
- **Browser Runner Availability (Check 0.1):** Node `v24.16.0`; `playwright`/`playwright-core`/`puppeteer` are not yet installed in `node_modules` or global npm, **but** `%LOCALAPPDATA%\ms-playwright` already caches `chromium-1248`/`1254` & `chromium_headless_shell-1248`/`1254`, and system Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`) + Edge are installed. Wave 1 setup: `npm install -D playwright-core` (zero Pages bundle impact).
- **Recursive Audit Script Check (Check 0.2):**
  - `test-script/audit-esm-syntax.mjs` is **already recursive** (`collectJsFiles("public/js")`).
  - `test-script/audit-dom-ids.mjs` (`L48-70`) is **hardcoded to `main.js` only** → updating it to recursively scan all `.js` files under `public/js/<portal>/` is added to **Wave 1 (`dev-pt-01`)**.
- **`window.*` & Inline Event Handler Baseline:**
  | Portal | HTML Inline (`on*=`) | JS Template Inline (`on*=`) | Total Inline | `Object.assign(window)` | Direct `window.*` | Total Unique `window.*` |
  | :--- | ---: | ---: | ---: | ---: | ---: | ---: |
  | **Home** (`/`) | 0 | 0 | **0** | 0 | 0 | **0** |
  | **Client** (`/client/`) | 33 | 3 | **36** | 30 | 3 | **32** |
  | **Trainee** (`/trainee/`) | 23 | 23 | **46** | 40 | 6 | **43** |
  | **Admin** (`/admin/`) | 76 | 13 | **85** *(76+9 raw attrs)* | 55 | 6 | **60** |
  | **Report** (`/report`) | 62 | 19 | **81** | 69 | 0 | **69** |
  | **Total** | **194** | **54** | **248** | **194** | **15** | **204** |
- **CSS `!important`, Breakpoints & Legacy Indigo:** `oce-theme.css` (**228** `!important`), `portal-admin.css` (**57**), `portal-client.css` (**57**), `portal-trainee.css` (**53**), `portal-report.css` (**53**); **14** legacy Indigo literals (`#4f46e5`/`#3730a3`, incl. `admin/index.html:252`); 6 fragmented breakpoints (`1024/991/900/768/576/560px`).

---

## 2. Vertical Portal Modularization Standard (4 Heavy Portals)

- **One-Way Internal Dependency Rule (Zero Circular Imports):**
  `main.js` *(thin bootstrap, tabs, `onLangChange`, `data-action` router)* → feature sub-modules → `state.js` *(portal store + portal `api-client` instance)* + Layer 1 (`/js/shared/*`). Feature sub-modules must **NOT** mutate each other directly (communicate via `state.js` or explicit callbacks).
- **File Size Ceiling:** Target `<= 500 lines` per portal JS file; hard cap **`<= 600 lines`** enforced by `audit-module-boundaries.mjs` for every harmonized portal.
- **Target Sub-Module Map** *(`public/js/home/main.js` stays 286 lines as-is)*:
  - **Wave 3 (`dev-pt-03` — `/client/`, 1,519 lines):** `public/js/client/{main,state,profile,inquiry,trainees,pin}.js`
  - **Wave 4 (`dev-pt-04` — `/trainee/`, 3,181 lines):** `public/js/trainee/{main,state,profile-org,courses,checkin,feedback,pin}.js` *(`profile-org.js` owns `#orgDisambiguationModal`)*
  - **Wave 5 (`dev-pt-05` — `/admin/`, 2,730 lines):** `public/js/admin/{main,state,status-logs,roles-rbac,oauth-settings,pending-orgs,pin}.js`
  - **Wave 6a (`dev-pt-06a`) & Wave 6b (`dev-pt-06b` — `/report/`, 3,959 lines):** `public/js/report/{main,state,sections-table,enrollment,checkin-feedback,ip-whitelist,business-roles,export}.js` *(introduce `state.js` + core API/date/combobox/i18n/CSS extraction in `6a`; finish full sub-module split + 10 modals + 6 tabs + `data-action` + remove `bootstrap.bundle.min.js` in `6b`)*

---

## 3. Layer 1 Adapter & Tooling Specifications (Wave 1 Prerequisites)

1. **`public/js/shared/api-client.js`:** Add `createApiClient({ getToken, clearToken, onUnauthorized, onConflict, mapError, checkSuccess = true })`. Inject Bearer token only when `_retried !== true` (skip stale token after 401 cookie recovery). Throw `ApiError` on `!response.ok || (checkSuccess && payload?.success === false)`, while **preserving** HTTP `200 { success: true, data: { ok: false } }` for PIN verification.
2. **`public/js/shared/ui/modal-engine.js`:** Add `mountExistingModal(el, { closeOnBackdrop, closeOnEsc, onOpen, onClose, stacked })` mounting into `#appModalRoot` and **hiding** (never `.remove()`) on close so static form IDs/listeners survive. Replace binary `isStacked` with **stack-depth math** (`backdropZ = 1060 + depth * 10`, `dialogZ = 1065 + depth * 10`, capped below `--z-loading: 1090`).
3. **`public/js/shared/ui/combobox.js`:** Add `minQueryLength` (`2` for trainee), `loadingText`, `renderOption(item, idx)`, `footerAction` / `onNoExactMatch(query, items)`, and `getLastResults()`. Inside stacked modals, dynamically set **`z-index = activeDialogZ + 2`** (capped below `--z-loading: 1090`) so dropdowns never hide behind depth-2 modals (`1085`).
4. **`public/js/shared/ui/tabs.js` *(NEW, ~40 lines)*:** Lightweight replacement for `bootstrap.Tab` (`[data-pd-tab]` / `[data-bs-toggle="tab"]`, `.active`/`.show`, `aria-selected`, `pd:tab:shown` event, `showTab()`).
5. **`public/js/shared/ui/form-utils.js`:** Add `bindDataActions(root, handlers)` (`click`/`change`/`input`/`keydown` delegation via `dataset.*`) and `bindDigitsOnly(root)` for `[data-digits-only]`.
6. **Global CSS (`oce-theme.css`):** Remove `:root` `!important` flags (verified against `bootstrap.min.css`), move `.pd-toast-container` (`527`) → `var(--z-toast)` (`1100`), `.pd-loading-overlay` (`644`) → `var(--z-loading)` (`1090`), `.pd-oce-header` (`145`) → `var(--z-header)` (`1030`), enforce mobile header touch targets **`>= 44px`** (`.pd-lang-btn`, `#portalSwitcherBtn`), and set `375px` header horizontal padding to **`12px`** (instead of `2rem`).
7. **Tooling (`test-script/`):**
   - Update `audit-dom-ids.mjs` to recursively collect all `.js` files under `public/js/<portal>/`.
   - Expand `audit-module-boundaries.mjs` with wave-tightening thresholds down to `0` by `dev-pt-06b`: `window.*` portal exports (`204 → 0`), inline `on*=` handlers (`248 → 0`), `bootstrap.bundle.min.js` tags (`3 → 0`), legacy Indigo `#4f46e5`/`#3730a3` (`14 → 0`), harmonized portal JS file size **`<= 600 lines`**, and **zero internal circular imports**.
   - Install `npm install -D playwright-core` and create reusable Tier 2 runner `test-script/test-foundation-tier2.mjs` (passing on `/` Home `H-1`..`H-3` before Wave 2).
   - Add `"verify:foundation"` npm script in `package.json` + zero-dependency `.githooks/pre-commit` script (activated via `git config core.hooksPath .githooks`) running `audit-esm-syntax.mjs`, `audit-dom-ids.mjs`, and `audit-module-boundaries.mjs`.

---

## 4. Phased 9-Checkpoint Wave Roadmap (`dev-pt-00` → `dev-pt-07`)

| Tag / Wave | Scope & Key Deliverables | Allowlist Target | Verification Gate |
| :--- | :--- | :---: | :--- |
| **`dev-pt-00-f2.2-baseline`** | Branch `dev/foundation` from `main` (`9013f37`); narrow `.gitignore`; commit F1+F2.1+F2.2 + planning docs; deploy `--branch=dev` | **19** | `git status --short` + Tier 1 + Preview `/api/health` |
| **`dev-pt-01-layer1-adapters`** | Layer 1 adapters (`api-client`, `modal-engine`, `combobox` `activeDialogZ+2`, `tabs`, `form-utils`), `oce-theme.css` (`:root` `!important`, z-index `145,527,644`, `>= 44px` header targets, `12px` mobile header padding), recursive `audit-dom-ids.mjs`, expanded `audit-module-boundaries.mjs`, `npm i -D playwright-core` + `test-foundation-tier2.mjs` passing on Home (`H-1`..`H-3`) | **16** *(−3)* | Tier 1 + Tier 2 Home + Independent Auditor (Smoke all 5) |
| **`dev-pt-02-home-and-backend-core`** | Retire all 7 `bannedDuplicate` backend entries (`health`, `logout`, `debug/psql/table`, `oauth/callback`, `feedback-reminder`, `otp`, `webhook-email`); **move `functions/api/admin/roles.js` deduplication** (reuse `role-assignment-service.js`) here; migrate `home/main.js` → `api-client.js`; clean legacy Indigo in `portal-home.css` | **9** *(−7)* | Tier 1 + Home Tier 2 (`H-1`..`H-3`) + Auditor |
| **`dev-pt-03-client-harmonization`** | `/client/` **vertical split** (`{main,state,profile,inquiry,trainees,pin}.js`, `<= 600` lines/file), 3 modals → `modal-engine.js`, `apiJson` → `api-client.js`, `ui/toast.js`, `date-format.js`, 36 inline handlers → `data-action`, Indigo cleanup + 3 breakpoints (`1024/768/576px`), `portal-client.css:108` z-index, remove `bootstrap.bundle.min.js` | **8** *(−1)* | Tier 1 + Client Tier 2 (`C-1`..`C-3`) + Deep Tier 3 + Auditor |
| **`dev-pt-04-trainee-harmonization`** | `/trainee/` **vertical split** (`{main,state,profile-org,courses,checkin,feedback,pin}.js`, `<= 600` lines/file), move 3 modals out of `<main>`, 6 modals → `modal-engine.js`, `combobox.js` + `#orgDisambiguationModal`, `onLangChange`, brand gold `#c9a84c`, Indigo cleanup + 3 breakpoints, 46 inline handlers → `data-action`, remove `bootstrap.bundle.min.js` | **5** *(−3)* | Tier 1 + Trainee Tier 2 (`T-1`..`T-7`) + Deep Tier 3 + Auditor |
| **`dev-pt-05-admin-harmonization`** | `/admin/` **100% frontend** **vertical split** (`{main,state,status-logs,roles-rbac,oauth-settings,pending-orgs,pin}.js`, `<= 600` lines/file), 4 modals → `modal-engine.js`, 3 comboboxes → `ui/combobox.js`, unify `api`/`apiBearerRequest` → `api-client.js`, `ui/toast.js`, 85 inline handlers → `data-action`, Indigo cleanup (incl. `admin/index.html:252`), 3 breakpoints + z-index | **2** *(−3)* | Tier 1 + Admin Tier 2 (`A-1`..`A-9`) + Deep Tier 3 + Auditor |
| **`dev-pt-06a-report-core`** | `/report` **Core & CSS:** introduce `state.js` + core extraction, 32 raw `fetch()` → `api-client.js`, 5 date formatters → `date-format.js`, 2 comboboxes, `onLangChange` (preserving filters), `ui/toast.js`, mobile filter/table CSS, Indigo cleanup + 3 breakpoints, `portal-report.css` z-index (`123,275`). *(Keep 10 modals & Bootstrap JS untouched in `6a`.)* | **0** *(−2)* | Tier 1 + Report Tier 2 (`R-1`..`R-12`) + Deep Tier 3 + Auditor |
| **`dev-pt-06b-report-modals-tabs`** | `/report` **Modals, Tabs & Split:** complete vertical split (`{main,state,sections-table,enrollment,checkin-feedback,ip-whitelist,business-roles,export}.js`, `<= 600` lines/file), 10 modals → `modal-engine.js`, 6 tabs → `ui/tabs.js`, 81 inline handlers / 69 `window.*` → `data-action`, remove `bootstrap.bundle.min.js` | **0** | Tier 1 (`window.*=0`, `on*=0`, `bs.js=0`, `indigo=0`) + Report Tier 2 + Deep Tier 3 + Auditor |
| **`dev-pt-07-pre-pd-release-gate`** | Full-repo audit & sign-off; update `PROGRESS.md` & `DEV_CHECKPOINTS.md`; ready to build native `/pd/` (Phase F3) | **0** | Full Tier 1 + Tier 2 + Tier 3 across all 5 portals + Auditor |

---

## 5. Risk Mitigations & Approval Gate (STOP)

| Risk | Mitigation |
| :--- | :--- |
| Breaking `bootstrap.min.css` grid/utility layout | Keep `bootstrap.min.css` loaded in all 4 Bootstrap portals; only remove `bootstrap.bundle.min.js` after modal/tab parity is verified. |
| Destroying static modal DOM/event bindings on close | `mountExistingModal(el)` **hides** elements instead of `.remove()`. |
| Stacked modal combobox hidden behind depth-2 modal | `combobox.js` dynamically sets `z-index = activeDialogZ + 2` (capped below `--z-loading: 1090`). |
| Accidental DB writes during QA testing | Tier 2 (`playwright-core`) intercepts **both** reads & writes (`zero OAuth, zero DB writes`); Tier 3 is live read-only QA. |
| Bad wave corrupting Preview or Production | Work strictly on `dev/foundation` (`--branch=dev`); secret-leak abort guard before `git add -A` in Restore Runbook; `main` / `--branch=production` untouched. |

### Final Sign-Off (STOP)
Confirm to execute **Wave 0 (`dev-pt-00-f2.2-baseline`)**:
1. Approve the **9-checkpoint roadmap (`dev-pt-00` → `dev-pt-07` with `06a`/`06b`)**, vertical sub-module split (`<= 600 lines/file`), and allowlist schedule (`19 → 16 → 9 → 8 → 5 → 2 → 0 → 0 → 0`)?
2. Approve the **Layer 1 adapter enhancements** (§3, including `activeDialogZ + 2`, `ui/tabs.js`, recursive `audit-dom-ids.mjs`, and `npm install -D playwright-core`)?
3. Approve the **narrow `.gitignore` cleanup** in [`docs/DEV_CHECKPOINTS.md` §1.1](./docs/DEV_CHECKPOINTS.md) and branching `dev/foundation` from clean `main` (`9013f37`)?

---

## 6. Phase 8 — Pre-Human-UAT Hardening (`dev-pt-08a` → `dev-pt-08c`)

Follows the 5-Agent Parallel Pre-Human-UAT Audit on `dev/foundation` @ `da8e627` (Option A+: 2 P0 + all 13 P1 + selected high-ROI P2 perf/hardening fixes). Executed as 3 independently verified milestones on `dev/foundation` (`--branch=dev` Preview only, `main == 9013f37` untouched, zero real DB writes, All-Zeros invariants preserved).

| Milestone Tag | Scope & Target Files | Definition of Done (DoD) | Verification Gate |
| :--- | :--- | :--- | :--- |
| **`dev-pt-08a-security-backend-headers`** | Security P0s (`P0-1`, `P0-2`), Backend P1s (`P1-1`, `P1-2`), `public/_headers` (`P1-4`), small backend P2 hardening (`admin/rbac.js`, `report/ip-whitelist.js`, `health.js`), unit tests | `sanitizeNextPath` & callback nonce CSP + `nosniff`, `admin`→`super_user` blocked (`403`), `pdadmin`/`report_viewer` PIN & email-log working, trainee preview-readonly on all 6 writes, static CSS/JS without `no-cache` | `npm run verify:foundation` + live headers + Tier 2 `32/32` + CSP Playwright check + Independent Auditor PASS |
| **`dev-pt-08b-layer1-perf-shell`** | Layer 1 & Shell P1s (`P1-3` single `/api/auth/me` + `isAdminUser`, `P1-5` `combobox.js` `Esc`/`Enter`/stale-race, `P1-11` mobile header `375px` fit), Perf quick wins (self-host `Logo-white-021.png`, lazy-load SheetJS), Layer 1 P2 guards (`combobox.js` debounce flash, `modal-engine.js` out-of-order `insertBefore`) | `1` `/api/auth/me` per load across all 5 portals, `combobox` keyboard/race clean, `375px` header `0px` clip, logo self-hosted, SheetJS lazy-loaded | Tier 1 + Tier 2 `32/32` + targeted Playwright checks + perf delta + Independent Auditor PASS |
| **`dev-pt-08c-portal-ux-hardening`** | Portal P1s (`P1-6` cookie-only client PIN, `P1-7` `?inquiry=` deep-link escape, `P1-8` client double-submit locks, `P1-9` trainee double-submit + optimistic capacity clobber, `P1-10` `PDADMIN_PREVIEW_READONLY` `.code` + banner i18n, `P1-12` admin `VI↔EN` RBAC preservation + `#message`, `P1-13` 3 unstyled admin primary CTA buttons) + small same-file P2 fixes | All 7 portal P1 flows pass Desktop + `375×812` Mobile with `0` regressions | Tier 1 + Tier 2 `42/42` + targeted UAT checks + Independent Auditor PASS |
| **`dev-pt-08d-uat-ux-ia-org-search`** | Post-iPhone-UAT fixes: Admin 5-group IA + underline `.pd-subtabs` + `#pendingOrgsBadge` + VI/EN status, Report `.pd-utility-toolbar` + iOS date labels + Switcher PIN shortcut, shared modal `align-items: flex-start` (`components.css` + `portal-report.css` override removed) + `--bs-primary: #003087`, NFC bilingual accent-insensitive org search (`text-normalize.js`, `organization-repo.js`, `register-pending.js` dedupe/DDL, `mass-register.js` cols, `renderBilingualOrgOption`) | `375×812` modals fit w/ clickable `X`, brand navy `rgb(0,48,135)`, bilingual unaccented/EN search suppresses duplicates, `roles-rbac.js <= 600` | Tier 1 + Tier 2 `46/46` + Independent Auditor PASS |
| **`dev-pt-08e-ios-combobox-ui-polish`** | Frontend-only iPhone UAT polish (zero backend/DB changes): hide raw hex `company_id` from org dropdown labels (`showId: false`), `visualViewport` keyboard clamping & listener cleanup in `combobox.js`, inline `#profileBtn` on `/admin/` & `/report` title row, `.pd-subtab` `gap: 6px`, `"QR Điểm danh"` / `"Check-in QR"`, `.btn-close:focus-visible` ring | `0` hex IDs in org dropdowns, `menuTop >= vvTop + 8` & `0` listener leaks, `topDiff: 0` inline `#profileBtn`, `subtabGap: 6`, `QR Điểm danh` + `Phân quyền` same row | Tier 1 + Tier 2 `49/49` + Independent Auditor PASS |

### 6.1 Milestone `dev-pt-08a-security-backend-headers` Checklist
- [x] `functions/_lib/security.js`: Tighten `sanitizeNextPath` to reject `<`, `>`, `"`, `'`, `` ` ``, control chars, `\`, and `//`.
- [x] `functions/api/auth/oauth/login.js`: Add `Cache-Control: no-store` on both 302 redirect responses.
- [x] `functions/api/auth/oauth/callback.js`: Add `serializeInlineScriptJson`, per-request cryptographic `nonce` CSP (`script-src 'nonce-...'`), and `X-Content-Type-Options: nosniff`.
- [x] `functions/_lib/auth/role-assignment-service.js` & `functions/api/report/business-roles.js`: Introduce `isSuperUserCaller`, block plain `admin` from granting/modifying/revoking `super_user` or privileged accounts, hide `"super_user"` from `allowedRoles` for non-`super_user`, add `try/catch` in POST/DELETE.
- [x] `functions/api/auth/set-pin.js`: Allow `pdadmin`/`report_viewer`/`super_user` scopes while preserving existing DB roles (never default to `"client"`).
- [x] `functions/api/report/log-email-view.js`: Switch `requireAdminSession` → `requireReportSession` and include `"pdadmin"` in `hasReportAccess`.
- [x] `functions/api/trainee/organizations/register-pending.js` & `functions/api/trainee/pin/set.js`: Enforce `isPdadminPreviewOnly` → `403 PDADMIN_PREVIEW_READONLY`.
- [x] `public/_headers`: Remove `Cache-Control: no-cache` from `/*`, cache static assets (`/css/*`, `/js/*`, `/oce-theme.css`, `/dev-theme.css`, `/portal-switcher.js`, `/assets/*`), pin `no-cache, must-revalidate` to all HTML entrypoints.
- [x] `functions/api/admin/rbac.js`: Enforce `super_user` / `ADMIN_EMAILS` on `onRequestPost`.
- [x] `functions/api/report/ip-whitelist.js`: Replace `requireSessionScope` with `requirePermission(..., "classroom_checkin_reminder")`.
- [x] `functions/api/health.js`: Remove stale `"mock-signed-session-token"` & `sheetsDebug` text while preserving `success`, `dbMode`, `timestamp`.
- [x] `test-script/test-foundation-adapters.mjs`: Add security & RBAC regression unit tests for all `08a` fixes.

### 6.2 Milestone `dev-pt-08d-uat-ux-ia-org-search` Checklist
- [x] Shared Layer 1 modal fix (`components.css`: `align-items: flex-start`, `margin: auto`, `.table-responsive` scroll; `portal-report.css` override removed; `portal-client.css` scoped bare `table`) + `--bs-primary: #003087` (`tokens.css`).
- [x] Admin 5-group primary nav + `#message` below nav + subordinate `.pd-subtabs` + `#pendingOrgsBadge` (base-scope margin) + VI/EN localized status banner + mobile top padding.
- [x] Report `.pd-utility-toolbar`, separated `#profileBtn`, explicit iOS `Từ ngày`/`Đến ngày` `<label>`s, VI filter/clear/sort & Trainee empty catalog labels, and `#psSecurityPinBtn` in-place Switcher shortcut.
- [x] Bilingual NFC accent-insensitive org search (`functions/_lib/text-normalize.js`, `public/js/shared/text-normalize.js`, `organization-repo.js`, `renderBilingualOrgOption` across 5 callers, `register-pending.js` dedupe + `"name_en"` DDL, `pending-orgs.js`, `mass-register.js` fixed columns).

### 6.3 Milestone `dev-pt-08e-ios-combobox-ui-polish` Checklist
- [x] Hide raw hex `company_id` from org dropdown labels (`combobox.js` default `showId: false` + secondary row only; removed `showId: true` in `enrollment.js`, `pending-orgs.js`, `roles-rbac.js`).
- [x] iOS `visualViewport` clamping (`top >= vvTop + 8`, `bottom: auto`, dynamic `maxHeight`) + clean `attachViewportListeners()` / `detachViewportListeners()` in `combobox.js`.
- [x] Inline `#profileBtn` (`.pd-page-header-row`, `.pd-profile-btn-inline`, `>= 44×44px`) on `/admin/` & `/report` (zero orphan row).
- [x] `.pd-subtab` `gap: 6px`, `"QR Điểm danh"` / `"Check-in QR"` in `report.html` + `i18n-report.js`, and `:focus-visible`-only ring on `.modal-header .btn-close`.

### 6.4 Deferred Post-UAT P2 Backlog
1. **Bulk Static HTML VI/EN i18n Wiring:** Remaining hardcoded labels/placeholders/empty states across `/client/`, `/trainee/`, `/report`, and `/admin/`.
2. **Client Update Column Allowlist Rewrite:** Replace column denylist with explicit editable-column allowlist in `functions/api/client/profile/update.js` and `functions/api/client/inquiry/update.js` (pending live Postgres schema verification).
3. **Secondary Mobile Touch-Target Polish:** Minor `34–42px` secondary body/modal buttons and inputs on `375×812` across `/admin/`, `/report`, and `/trainee/`.
4. **Google Fonts Weight Trimming:** Trim unused `Be Vietnam Pro` italic/extra weights (~180 KB across ~11 `.woff2` files).

---

## 7. Phase 9 — Unified Portal Shell, Unified Profile, Policy & UI/UX Hardening (`dev-pt-09a` → `09i-hotfix`)

### 7.1 Locked Decisions & Architectural Refinements
1. **Live Schema Check (`DIRECT_DB_URL`):** Read-only `\d+` + `v_active_trainees` delta counts run at Pre-Flight Step 0 of `dev-pt-09b`.
2. **Client Portal Nav (5 items):** `Trang chủ` → `Học viên` → `Yêu cầu` → `Doanh nghiệp` → `Hồ sơ` (rename `Cá nhân` → `Hồ sơ`).
3. **KPI Isolation (`v_active_trainees`):** **Option A** — `account_type = 'person'` AND `>= 1` row in `pdc_section attendee`.
4. **Canonical PIN Storage:** Dual-write helper targeting `public."pdc_trainee general profile"."trainee pin"` + syncing `pdc_user_roles."pin number"` (if present), dual-read fallback on verify, block PIN change for `service_account` (`eoffice2@eiu.edu.vn`). Reuse helper in `/api/profile`, `/api/auth/set-pin.js`, and `/api/trainee/pin/set.js` in `09b`.
5. **Release Isolation:** Keep `main` (`9013f37`) untouched until `dev-pt-09f` passes full QA/UAT.
6. **Refinements:** `UnifiedProfileView` provides EIU dept/disambiguation slot reused directly by `/trainee/` in `09e`; `.pd-shell-nav-wrap` adds right-edge scroll fade on `375px` mobile.

| Milestone Tag | Scope | Status |
| :--- | :--- | :--- |
| **`dev-pt-09a-combobox-badge-i18n-fixes`** | Combobox strict No-Overlap (`computeMenuPosition`) + mobile focus scroll, Layer 1 `scope-badge.js` + `setting_school_office` lookup (`T0001`, 1 colon, no `•`), `vi["admin.title"]` `"Quản Trị PD Hub"`, `"Wi-Fi Whitelist"`, `client/trainees.js` `t()` wiring | `[x]` Verified (`52/52` Tier 2, Auditor PASS) |
| **`dev-pt-09b-db-unified-profile-kpi`** | Live migration `02_unified_profile_kpi_isolation.sql` (`account_type`, `eoffice2` → `service_account`, `v_active_trainees` Option A owned by `appsheet` `307/148/9`, `hung.leminh89` `departments: []`), removed hardcoded `eoffice2` Student, KPI isolation (`client-repo`/`pending-org-repo`), `/api/profile`, shared `pin-service.js` (5 routes, `403 SERVICE_ACCOUNT_PIN_DISABLED`), `!isEiu` guard (`client-repo`/`scope-badge`/`roles-rbac`) | `[x]` Verified (`55/55` Tier 2, `11/11` Adapters, Auditor PASS) |
| **`dev-pt-09c-shared-shell-primitives`** | Layer 1 `ui/portal-shell.js` (`Home`-first, `Profile`-last, `?view=`/`popstate`), `ui/unified-profile.js` (with EIU slot; strictly localized VI/EN — ban slash-concatenated bilingual strings & untranslated EN labels in VI), `.pd-shell-nav-wrap` mobile scroll fade, `portal-switcher.js` alignment, track `sql_migrations/*.sql` | `[x]` Verified (`55/55` Tier 2, `12/12` Adapters, Auditor PASS) |
| **`dev-pt-09d-report-shell-page-first`** | `/report` → 3-Tier Unified Shell + Page-First (`#viewReportRoles`, `#viewReportWifi`, `#viewReportProfile`), removed `#profileBtn`/`.pd-utility-toolbar`, `?view=` History + RBAC guard, pure VI/EN, + `dev-pt-09d-hotfix-visual-polish` (all 6 UAT visual fixes) | `[x]` Verified (`57/57` Tier 2, UAT Screenshot PASS, Auditor PASS) |
| **`dev-pt-09e-admin-client-trainee-shell`** | `/admin/`, `/client/`, `/trainee/` → 3-Tier Unified Shell + `UnifiedProfileView` + `dev-pt-09e-hotfix` (JS/CSS `max-age=0`, Admin `1280px` horizontal buttons, removed RBAC card, default View Mode + Edit, new-user onboarding nav/Back/Student `position` lock) | `[x]` Verified (`63/63` Tier 2, UAT Screenshot PASS, Auditor PASS) |
| **`dev-pt-09f-contract-tests-governance`** | 5 Tier 2 UI/UX & Data Contracts (`C-SHELL`, `C-I18N`, `C-HYGIENE`, `C-MOBILE-COMBO`, `C-PROFILE-KPI`), 6 static gates, 6-dict pure VI/EN & 3-option Gender lock, 4 minor cleanups, `GEMINI.md` / `PROJECT_STANDARDS.md` 8 `UI/UX & Profile Invariants` | `[x]` Verified (`74/74` Tier 2, `14/14` Adapters, QA PASS) |
| **`dev-pt-09g-deploy-force-refresh`** | `scripts/stamp-version.mjs`, `public/version.json` + HTML `?v=` + `deploy:dev`/`deploy:prod`, `/version.json` `no-store`, `version-guard.js` (`246L`, 4 triggers, 60s loop guard, busy `#pdVersionBanner`), `C-VERSION-GUARD` | `[x]` Verified (`75/75` Tier 2, `15/15` Adapters, 4 UAT PNGs, QA PASS) |
| **`dev-pt-09h-pd-verified-orgs-and-spa-save`** | Unified `OCE + PD-only (verified)` org search + read-path name resolution + `batchReassignTraineesOrganization` self-merge `400` / emptied→`'removed'`, `.pd-org-source-badge`, Layer 1 ref-counted `loading-overlay.js` (`91L`) + awaited in-place SPA refresh across all 5 portals, `version-guard.js` post-save race lock, `C-PD-VERIFIED-ORG` & `C-SPA-SAVE-LOADING` | `[x]` Verified (`77/77` Tier 2, `16/16` Adapters, 6 UAT PNGs, QA PASS) |
| **`dev-pt-09h-hotfix`** | Fixed `batchReassignTraineesOrganization()` remaining-count name-fallback bug (`NULLIF(..., '') IS NULL` + `account_type = 'person'`), auto-remove emptied `pd_*` dup to `'removed'`, disabled `Reassign (0)` + badge refresh, fake-DB unit test (`17/17` Adapters), deterministic `C-VERSION-GUARD` busy check | `[x]` Verified (`77/77` Tier 2, `17/17` Adapters, QA PASS) |
| **`dev-pt-09i-profile-validation-acronym-policy`** | Live migration `04_policy_versions_and_consents.sql` (`appsheet` owner, `v1.0` active), 2-layer validation (`phone` optional / `8–15` digits, removed `"trainee phone"` from registration, `actor: "staff"` & `""` on Report routes), acronym org search (`org-search.js`, `deleted_at IS NULL`, `exactAcronymMatch`), Global Access Gate (`onboarding-gate.js` + `policy-consent.js` `openModal({ content, footer })`, `#psPolicyBtn` above `#psLogoutBtn`, `BUG-DL1`/`BUG-DL2` fixed), Admin `Cài đặt` 2 subtabs (`admin` + `super_user`), 5 new Tier 2 contracts (`C-PROFILE-VALIDATION`, `C-ORG-ACRONYM`, `C-POLICY-CONSENT`, `C-ADMIN-POLICY`, `C-PD-PREREG-CHECKIN`) | `[x]` Verified (`82/82` Tier 2, `18/18` Adapters, 7 PNGs, QA PASS) |
| **`dev-pt-09i-hotfix`** | Synced OCE - PD Hub unit name across 3 files + live `public.pdc_policy_versions` `v1.0` (`rowCount: 1`, `pdc_policy_consents` `0→0`, `0` standalone `PDC`); added live VI/EN `policy.profile_service_exempt` label (`Tài khoản hệ thống (Miễn xác nhận)` / `Service account (Exempt)`) with `data-i18n` for `service_account` (`eoffice2@eiu.edu.vn`) | `[x]` Verified (`82/82` Tier 2, `18/18` Adapters, 4 PNGs, QA PASS) |
| **`dev-pt-09i-hotfix-2`** | Eliminated login screen flash (default-hidden login containers in 5 HTML + pure-CSS `html.auth-checking` OCE spinner w/ `var(--z-loading)` & `prefers-reduced-motion`, safe reveal ordering + fail-safes, `DOMContentLoaded` boot, `?focus=pin`), 1-time transient `/api/auth/me` retry, in-place `portal-switcher.js` (`566L`), centered 1-col Home `/` onboarding hiding `#hubLandingRow` + `policy` `prevDisplay` restore, `C-NAV-NO-LOGIN-FLASH` | `[x]` Verified (`83/83` Tier 2, `18/18` Adapters, 2 PNGs, QA PASS) |
| **`dev-pt-09i-hotfix-3`** | Single-portal auto-redirect (`getAuthorizedWorkPortals`, pure VI/EN `home.no_portal_access`, `shouldRestoreOnReady` redirect guard), Option 2A `hideHome` in `portal-shell.js` + `trainee/main.js`, hid `Trang chủ` in dropdown & logo in-place nav (`portal-switcher.js` `577L`), `oauth/callback.js` untouched, `C-SINGLE-PORTAL-REDIRECT` | `[x]` Verified (`84/84` Tier 2, `18/18` Adapters, 3 PNGs, QA PASS) |
| **`prod-v2026-12-31-phase9`** | **Production Release (`1b91c9f`):** Merged `dev/foundation` (`b3a7494`) → `main`, stamped build `20261231-090058-b3a7494`, tagged rollback `prod-pre-phase9-9013f37` (`9013f37`), deployed `https://de6d2527.pd-onestop.pages.dev` (`https://pd-onestop.pages.dev`), cleaned up `uat.student.cit2601@eiu.edu.vn` (`0` rows, `v_active_trainees` `306→306`), 5-portal smoke `0` errors | `[x]` Live on Production (`84/84` Tier 2, `18/18` Adapters) |

### 7.2 Milestone `dev-pt-09a-combobox-badge-i18n-fixes` Checklist
- [x] `public/js/shared/ui/combobox.js`: `computeMenuPosition()` strict No-Overlap math + mobile focus scroll + `repositionTimer` cleanup.
- [x] `functions/_lib/repos/client-repo.js`: Parameterized `setting_school_office` lookup returning `clientInfo.resolvedDepartments`.
- [x] `public/js/shared/ui/scope-badge.js` + `public/css/shared/components.css`: Dedicated `.pd-scope-badge-row`/`.pd-scope-pill` (no `•`, 1 colon, contextual EIU vs non-EIU label).
- [x] `public/js/client/trainees.js` + `public/js/client/main.js` + `public/js/shared/i18n-client.js`: Replace inline scope badge, wire 29 VI/EN keys, re-render on `onLangChange`.
- [x] `public/js/shared/i18n-admin.js` + `public/admin/index.html` (`"Quản Trị PD Hub"`), `public/js/shared/i18n-report.js` + `public/report.html` (`"Wi-Fi Whitelist"`), plus short-nav keys.
- [x] `test-script/test-foundation-adapters.mjs` (`10/10`) & `test-script/test-foundation-tier2.mjs` (`09a-1..3`, `52/52`).

### 7.3 Session Handoff Snapshot (Phase 9a–9i-hotfix-3 Promoted to Production & Synchronized)
- **Production Release:** Immutable tag **`prod-v2026-12-31-phase9`** @ **`1b91c9f`** (merged from `dev-pt-09i-hotfix-3` @ `b3a7494`; build **`20261231-090058-b3a7494`**, Deployment ID **`de6d2527`**, Immutable URL **`https://de6d2527.pd-onestop.pages.dev`**, Live URL **`https://pd-onestop.pages.dev`**).
- **Rollback Baseline:** Immutable tag **`prod-pre-phase9-9013f37`** @ **`9013f379fa6b78dcfc5fe0b561721a915c4df2ac`**.
- **Live DB State:** `sql_migrations/04_policy_versions_and_consents.sql` executed (`pdc_policy_versions` & `pdc_policy_consents` owned by `appsheet`, `v1.0` active with updated OCE - PD Hub unit name, `contact_email = 'engagement@eiu.edu.vn'`); `uat.student.cit2601@eiu.edu.vn` cleaned up (**`0`** rows across all 8 PD Hub tables, `v_active_trainees` `306 → 306` / self `0`); `hung.leminh89@gmail.com` clean (**`0`** rows across 9 PD Hub tables, `pdc_app_logs` preserved).
- **Health & Invariants:** Tier 1 `npm run verify:foundation` exit `0` (`65/65` ESM, `0` violations across `09f`–`09i`, `8/8` F1 Core, `8/8` F2.2, `39/39` OAuth/RBAC, `18/18` Adapters, All-Zeros `0/0`, `portal-switcher.js` `577L <= 600L`); live Production `/api/health` (`psql`), `/version.json` (`no-store`, `20261231-090058-b3a7494`), `/api/policy/active` (`v1.0`), `max-age=0, must-revalidate` JS/CSS, 5-portal smoke (`0` console/page errors), Tier 2 **`84/84 PASS` (`0` real DB writes)**.
- **Next Actions:**
  1. Monitor Production logs and user feedback on `https://pd-onestop.pages.dev`.
  2. Start next phase (`/pd/` native portal or deferred §6.4 P2 backlog) on `dev/foundation`.
