# PD One-Stop Hub — Root Cleanup, Full Audit & Refactoring Plan

> **Active Codebase:** `d:\Google Antigravity\261030 PD Onestop\3. Cloudflare PDHub\step 44 - Production Stable`  
> **Stack:** Cloudflare Pages + Pages Functions (`nodejs_compat`), PostgreSQL via `env.HYPERDRIVE` (`pg ^8.13.0`), Google Sheets v4 fallback, Brevo + GAS email rotation.  
> **Status:** Draft for Review — **No code changes or file moves will occur until approved.**

---

## Goal Description

Reorganize the 171-file root directory of the active codebase into a clean, maintainable layout (`archive/`, `bin/`, `test-script/`, `doc/`), then perform a comprehensive, parallelized review and analysis of the entire application across **Security**, **Performance & PostgreSQL/Hyperdrive**, **Feature Logic**, and **UI/UX**. Once findings are reviewed and prioritized, modularize the oversized frontend HTML portals and backend libraries, apply approved P0/P1 fixes, and verify the full application through an independent QA pass before production deployment.

---

## User Review Required

> [!IMPORTANT]
> **Approval Required Before Execution:**
> - **M0 (Root Folder Cleanup & Credential Backup)** moves ~165 files into `archive/`, `bin/`, `test-script/`, and `doc/` using `git mv` so git history is preserved, and non-destructively backs up all secrets, API keys, and credentials into `credential.md` (with `credential.md` added to `.gitignore` so it is never pushed to GitHub).
> - **No Secret Rotation Policy:** All existing secrets, API keys, tokens, and credentials will be kept **as-is (no rotation)**, and `credential.md` will be maintained non-destructively (append/update only, never deleting existing entries).
> - **M1–M4 (Deep Audit)** are 100% read-only and run in parallel to produce a prioritized `AUDIT_REPORT.md` before any source code is edited in **M5**.

> [!WARNING]
> **Pre-Audit Findings Flagged During Workspace Scan (To Be Audited in Detail in M1–M4):**
> 1. **Committed Secrets in `wrangler.toml`:** `EMAIL_CENTER_SECRET_2`, `KEEPALIVE_TOKEN`, `APPSHEET_WEBHOOK_SECRET`, and `MOCK_OTP` are defined in plaintext `[vars]`.
> 2. **Service Account JSON in Parent Workspace:** `pd-hub-cloudflare-95ab80339ab1.json` exists in `d:\Google Antigravity\PD Onestop\`.
> 3. **Debug Endpoints Exposure:** 11 files under `functions/api/debug/` (`dump.js`, `env.js`, `otp.js`, `schema.js`, `psql.js`, `psql/table.js`, `sheets.js`, `migrate-final-tables.js`, `adapters.js`, `data-source.js`, `email-logs.js`) need auth/exposure verification.
> 4. **Per-Query Client Churn (`functions/_lib/postgres.js`):** `queryPostgres()` opens and closes a new `pg.Client` per query instead of reusing a per-request client across multi-query endpoints.
> 5. **Monolithic Frontend & Backend Files:**
>    - `public/trainee/index.html` (3,915 lines / 160.6 KB)
>    - `public/admin/index.html` (3,898 lines / 176.9 KB)
>    - `public/report.html` (3,308 lines / 138.6 KB)
>    - `public/client/index.html` (2,716 lines / 110.8 KB)
>    - `functions/_lib/trainee-gsheet.js` (1,462 lines / 76.1 KB)
>    - `functions/_lib/repos/client-repo.js` (588 lines), `functions/_lib/user-roles.js` (539 lines), `functions/api/report/report-data.js` (488 lines), `functions/api/report/feedback-summary.js` (465 lines)

---

## Confirmed Decisions

> [!NOTE]
> All planning questions are resolved and locked in:
> 1. **No Secret Rotation:** Keep all existing secrets, API keys, tokens, and credentials as-is; back them up non-destructively to gitignored `credential.md` in M0.
> 2. **Test Script Paths after M0:** Yes — update any broken relative paths so all 5 active scripts run cleanly from the project root (`node test-script/<name>.mjs`).
> 3. **Frontend Modularization (M5):** Zero-build native ES Modules (`public/js/...`, `public/css/...`) for direct Cloudflare Pages deployment.
> 4. **Database Inspection in M2 (`DIRECT_DB_URL` Provided):** Read-only `DIRECT_DB_URL` (`readonly_user` @ `45.119.82.37:8123/centralhub?sslmode=disable`) has been provided for M2 read-only `psql` schema/index/`EXPLAIN` checks (to be backed up non-destructively in gitignored `credential.md` during M0; password never committed to git). Note: `env.HYPERDRIVE` remains runtime-only inside Workers/Pages.
> 5. **Debug Routes Policy (M1/M5):** Disable all `/api/debug/*` endpoints in production (gate behind an explicit local-only flag or return HTTP 404 in production).

---

## Pre-M1 Production Parity Verification (Verified)

> [!NOTE]
> Verified prior to starting M1 that the local codebase matches `origin/main` and the live Cloudflare Pages production deployment (`https://pd-onestop.pages.dev`):
> - **Git Parity:** Local `main` (`e52fd4ce`) matches `origin/main` (`e52fd4ce`).
> - **Live Health Endpoint:** `GET https://pd-onestop.pages.dev/api/health` &rarr; HTTP `200` (`dbMode: "psql"`).
> - **Live UI Asset Parity (100% Exact UTF-8 Match):**
>   - `public/index.html` (`/`) — `16,574` chars (`ExactMatch=True`)
>   - `public/trainee/index.html` (`/trainee/`) — `163,899` chars (`ExactMatch=True`)
>   - `public/client/index.html` (`/client/`) — `111,746` chars (`ExactMatch=True`)
>   - `public/report.html` (`/report`) — `140,603` chars (`ExactMatch=True`)
>   - `public/admin/index.html` (`/admin/`) — `180,269` chars (`ExactMatch=True`)
>   - `public/portal-switcher.js` (`/portal-switcher.js`) — `10,697` chars (`ExactMatch=True`)
>   - `public/oce-theme.css` (`/oce-theme.css`) — `11,459` chars (`ExactMatch=True`)
>   - `public/dev-theme.css` (`/dev-theme.css`) — `5,551` chars (`ExactMatch=True`)

---

## Complete UI Inventory in Scope (M4 & M5)

Every single UI surface in `public/` is explicitly included in M4 (audit) and M5 (modularization/fixes):
1. **Landing Portal (`public/index.html` — 486 lines):** Portal entry cards, role-based navigation, shared header/branding.
2. **Trainee Portal (`public/trainee/index.html` — 3,915 lines):** OTP/PIN/OAuth login, onboarding guidance banner, Profile & Organization Autocomplete + Disambiguation Modal (`#orgDisambiguationModal`) + Pending Org declaration, Course Catalog & Registration modal, Active Classes, In-Class Check-in, Feedback Surveys & History.
3. **Corporate Client Portal (`public/client/index.html` — 2,716 lines):** OTP/OAuth login + `access_denied` banner, Corporate Contract Profile, Training Inquiry Pipeline, Client Trainees/KPI views.
4. **Executive Report Portal (`public/report.html` — 3,308 lines):** OTP/OAuth login, Operational Course Metrics Grid, Class Detail Modal ("Report" Tab: KPI cards, Attendance & Survey donuts, `radio`/`checkbox`/`scale`/`nps`/`text` analytics, Email Reveal Privacy Switch + audit logging, CSV Export, isolated-iframe A4 Print layout).
5. **Admin & Developer Hub (`public/admin/index.html` — 3,898 lines):** OTP/OAuth/`DEBUG_TOKEN` auth, System Diagnostics, Pending Organizations Review (approve/reject/edit/merge), Role Matrix & RBAC (`trainee`, `client`, `report_viewer`, `admin`, `super_user`), OAuth Settings manager, Operational Audit Logs (4 scopes, live search, IP/provider columns), Markdown Developer Docs viewer (`public/docs/*.md`).
6. **Shared UI & Edge Routing Assets:** `public/portal-switcher.js` (247 lines), `public/oce-theme.css` (444 lines), `public/dev-theme.css` (253 lines), `public/_headers`, `public/_redirects`.

---

## Phased Roadmap (Cloudflare + Postgres + Hyperdrive)

| Milestone | Scope & Target Files | Inputs to Confirm | Definition of Done (DoD) | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **M0: Root Folder Cleanup & Credential Backup** | 171 root files in `step 44 - Production Stable` &rarr; `archive/`, `bin/`, `test-script/`, `doc/`; back up local secrets/API keys/credentials (`wrangler.toml`, `pd-hub-cloudflare-95ab80339ab1.json`, `.dev.vars` if present, `MAP_enviroment_var.md`) into `credential.md` + `.gitignore` | Confirm root keep-list (`wrangler.toml`, `package.json`, `package-lock.json`, `.gitignore`, `README.md`, `PROJECT_HANDOFF.md`, `implementation_plan.md`, `credential.md`) | Root contains only essential config/entry files + clean subdirectories; `credential.md` contains non-destructive backup (no rotation) and is gitignored; all 5 active test scripts pass from `test-script/` | `Get-ChildItem -File` + `git check-ignore -v credential.md` + `node test-script/audit-dom-ids.mjs` + 4 active `test-*.mjs` |
| **M1: Security Audit** *(Parallel Agent A)* | `wrangler.toml`, `public/_headers`, `functions/_lib/security.js`, `otp.js`, `user-roles.js`, `functions/api/debug/*`, `auth/*`, `webhooks/*` | Confirmed: disable `/api/debug/*` in production; keep credentials as-is (no rotation); update `credential.md` non-destructively if new keys/secrets found | Complete severity-ranked security findings (auth/RBAC, debug routes, XSS/CSP, webhook auth, CORS, exposure risks without rotating keys) + updated `credential.md` | Static trace + `node test-script/audit-dom-ids.mjs` |
| **M2: Performance & DB/Hyperdrive Audit** *(Parallel Agent B)* | `functions/_lib/postgres.js`, `psql-adapter.js`, `functions/_lib/repos/*`, `report-data.js`, `feedback-summary.js` | Confirmed: read-only `DIRECT_DB_URL` (`readonly_user` @ `45.119.82.37:8123/centralhub`) provided for live `psql` schema/index/`EXPLAIN` checks | Findings on per-query `pg.Client` churn, N+1 queries, missing indexes, full-table scans, payload bloat, and caching gaps | `psql "$DIRECT_DB_URL"` (read-only schema/index/`EXPLAIN`) + SQL/code trace |
| **M3: Feature Logic & Edge-Case Audit** *(Parallel Agent C)* | `functions/api/trainee/*`, `client/*`, `report/*`, `admin/*`, `trainee-gsheet.js` | Known production bugs or deprecated GSheet fallback paths | Findings on race conditions (seat locking, concurrent OTP, check-in windows, org disambiguation, survey math) & dead code | Static trace + edge-case review |
| **M4: UI/UX & Accessibility Audit** *(Parallel Agent D)* | All 5 HTML UIs (`public/index.html`, `trainee/index.html`, `client/index.html`, `report.html`, `admin/index.html`) + `oce-theme.css`, `dev-theme.css`, `portal-switcher.js`, `_headers`, `_redirects` | Target breakpoints & `OCE_DESIGN_SYSTEM.md` alignment | Findings on every UI surface (visual consistency, mobile UX, loading/error states, DOM null-safety, a11y, duplicated UI utilities) | `node test-script/audit-dom-ids.mjs` + full UI review |
| **M5.1: Security & Auth Hardening** | `functions/api/debug/*`, `functions/_lib/security.js`, `otp.js`, `user-roles.js`, `auth/*`, `trainee/pin/*`, `admin/roles.js`, `admin/status.js`, `client/profile/update.js`, `webhooks/appsheet/*`, `public/docs/WEBHOOKS.md`, `public/_headers` | Confirm PIN storage policy (AppSheet compatibility) | `scope: "all"` closed; `/api/debug/*` disabled in prod (`404`); OAuth `state`/open-redirect fixed; HMAC fallback removed; `/^\d{4}$/` + rate-limiting on PIN/OTP; `WEBHOOKS.md` sanitized; security headers set | `wrangler pages dev` + `curl` security checks + `test-oauth-multirole.mjs` |
| **M5.2: Perf, Hyperdrive & SQL Optimization** | `functions/_lib/postgres.js`, `registration-repo.js`, `section-repo.js`, `feedback-repo.js`, `report-data.js`, `feedback-summary.js`, `client-repo.js`, `user-roles.js`, `admin/pending-orgs.js`, `app-logs.js`, `api/log/access.js`, `[NEW] sql_migrations/010_add_performance_indexes.sql` | Review non-destructive SQL index migration before applying | Request-scoped `pg.Client` reuse + `ctx.waitUntil(client.end())`; N+1 loops & full-table `SELECT *` scans replaced with SQL joins/aggregations; runtime `ALTER TABLE` removed from hot paths | `test-registration-otp-fixes.mjs` + `test-class-report-tab.mjs` + `wrangler pages dev` |
| **M5.3: Feature Logic Fixes & Backend Split** | `registration-repo.js`, `section-repo.js`, `feedback-repo.js`, `checkin-repo.js`, `checkin/data.js`, `repo-utils.js`, `client-repo.js`, `client/inquiry/update.js`, `register-pending.js`, `pending-org-repo.js`, `registration-mailer.js`, `ics-builder.js`, `update-schedule.js`, `report-data.js`, `feedback-summary.js`, `trainee-gsheet.js`, `user-roles.js` | Confirm archiving vs. pruning dead GSheet fallback code | Transactional registration (`FOR UPDATE`) & feedback submit; `'withdrawn'` excluded; inquiry status/audit fields preserved; `"checkin code"` stripped; UTC+7 & feedback math fixed; backend cleanly split | `test-section-status-type-expansion.mjs` + `test-trainee-profile-org-disambig.mjs` + `test-operational-logs-enhancements.mjs` |
| **M5.4: Frontend ES Module Split & UI/UX Fixes** | All 5 HTML portals (`index`, `trainee`, `client`, `report`, `admin`), `public/css/*`, `public/js/shared/*`, `public/js/{trainee,client,report,admin}/*`, `_headers`, `_redirects`, `test-script/audit-dom-ids.mjs`, `[NEW] test-script/audit-esm-syntax.mjs` | Confirm retiring stale Step 51 `git status` guard in `test-class-report-tab.mjs` | Zero-build native ES Modules extracted from all 4 monoliths; P0/P1 XSS, UI, print, mobile sticky nav, lazy-load, a11y, and `MutationObserver` fixes applied | `node test-script/audit-dom-ids.mjs` + `audit-esm-syntax.mjs` + all active `test-script/*.mjs` |
| **M6: UAT Suite, QA Verification & Deploy** | Draft UAT Test Suite (`doc/UAT_TEST_SUITE.md` + `test-script/uat-post-patch.mjs`); full app QA across all 5 UIs & `/api/*` | Deployment approval (existing secrets kept as-is, no rotation) | Post-patch UAT suite drafted & executed; Independent QA Verifier passes all portals; live `/api/health` and key flows verified | `node test-script/uat-post-patch.mjs` + `npx wrangler pages deploy public --branch production` + `curl https://pd-onestop.pages.dev/api/health` |

---

## Parallel Execution Strategy (Teamwork / Subagents)

```mermaid
flowchart TD
    M0["M0: Root Folder Cleanup\n(archive/, bin/, test-script/, doc/)"] --> Gate1{"M0 Verified\n(5 tests pass)"}
    Gate1 --> T1["Agent A: M1 Security Audit"]
    Gate1 --> T2["Agent B: M2 Perf & DB Audit"]
    Gate1 --> T3["Agent C: M3 Feature Logic Audit"]
    Gate1 --> T4["Agent D: M4 UI/UX Audit"]
    T1 & T2 & T3 & T4 --> Report["Consolidated AUDIT_REPORT.md\n& Prioritized Fix List"]
    Report --> Gate2{"User Approval Gate\nfor M5 Scope"}
    Gate2 --> M5["M5: Codebase Split & P0/P1 Fixes\n(Parallel by Portal / Backend Domain)"]
    M5 --> M6["M6: Independent QA Verifier\n& Production Deploy"]
```

- **M0** runs sequentially first so all file paths are settled and git history is preserved via `git mv`.
- **M1–M4** run in parallel via 4 dedicated `research` subagents (Security, Performance/DB, Feature Logic, UI/UX) and converge into a single prioritized `AUDIT_REPORT.md` for user review before any source edits.
- **M5** can parallelize portal modularization (`trainee`, `client`, `report`, `admin`) and backend splitting once `AUDIT_REPORT.md` fixes are approved.

---

## Proposed Changes

### M0: Root Folder Cleanup & Credential Backup (`3. Cloudflare PDHub/step 44 - Production Stable`)

**Keep in Root:**
- Config & Dependencies: `wrangler.toml`, `package.json`, `package-lock.json`, `.gitignore`
- Primary Entry, Credential Backup & Tracking Docs: `README.md`, `PROJECT_HANDOFF.md`, `implementation_plan.md`, `credential.md` (gitignored local backup)
- Core Directories: `functions/`, `public/`, `sql_migrations/`, `gas/`, `.github/`, `.wrangler/`, `node_modules/`

**Credential Backup (`credential.md` — Non-Destructive, No Rotation):**
- Inventory all secrets, API keys, tokens, webhook secrets, and service account credentials from `wrangler.toml`, `pd-hub-cloudflare-95ab80339ab1.json`, `.dev.vars` (if present), and `MAP_enviroment_var.md` into `credential.md`.
- Keep all credential values **as-is (no rotation)** and document Cloudflare Dashboard-only secret names (`BREVO_API_KEY`, `GOOGLE_PRIVATE_KEY`, `API_SESSION_SECRET`, `DATABASE_URL`, etc.) as placeholders if not stored locally.
- Add `credential.md` to `.gitignore` so it is never committed or pushed to GitHub.
- Maintain `credential.md` strictly non-destructively across all future milestones (append/update only; never overwrite or delete existing entries).

**Move to `archive/` (~89 files):**
- `VERSION_STEP*.md`, `VERSION_STABLE_*.md`
- `DEPLOY_NOTES*.txt`
- `STEP37_*.md`, `STEP38_*.md`
- `OLD_SYSTEM_*.md`, `OLD_WORKER_*.md`, `SHUTDOWN_*.md`
- `FINAL_*`, `GO_LIVE_*`, `GOLIVE_*`, `HYBRID_*`, `POST_DEPLOY_*`, `POST_GOLIVE_*`, `PRODUCTION_ROLLBACK_*`
- `wrangler.toml.bak`
- Obsolete `scratch/` directory contents (to be inspected before moving)

**Move to `bin/` (~4 files):**
- `check-schema.cjs`, `compare-schemas.cjs`, `pg-test.cjs`
- `setup-calendar-column.sql`

**Move to `test-script/` (~64 files):**
- `audit-dom-ids.mjs`
- All `test-*.mjs` scripts
- `test.js`, `test2.js`

**Move to `doc/` (~8 files):**
- `README_CUTOVER_CLIENT.md`, `README_DEPLOY.md`, `README_NEXT.md`, `README_STEP27_HYBRID_STABLE.md`, `README_STEP31_GOLIVE_HARDENING.md`, `README_STEP32_PRODUCTION_CUTOVER.md`, `README_TESTING.md`, `SECURITY_AND_TESTING.md`

---

### M5: Detailed Fix & Modularization Plan (Derived from `AUDIT_REPORT.md`)

#### Pre-M5 Decision Check (2 Quick Confirmations)
> [!IMPORTANT]
> Before executing M5.1–M5.4, confirm:
> 1. **PIN Hashing vs. AppSheet Compatibility:** Does AppSheet read `pdc_trainee general profile."trainee pin"` or `pdc_user_roles."pin number"` directly? If yes, keep plaintext PIN storage compatible with AppSheet while enforcing `/^\d{4}$/` validation, stripping PINs from all API responses (`GET /api/admin/roles`, `/api/debug/*`), and adding strict per-email/IP rate limiting + lockout. Otherwise, hash PINs with PBKDF2/SHA-256.
> 2. **Step 51 Scope Guard in `test-script/test-class-report-tab.mjs`:** Confirm we should retire the historical Step 51 `git status --porcelain` working-tree guard (`lines 170-199`) so `test-class-report-tab.mjs` exits `0` during M5 refactoring.

---

#### M5.1: Security & Auth Hardening
- **[NEW] `functions/api/debug/_middleware.js` & [DELETE] `functions/api/debug/{dump,email-logs,schema}.js`:**
  - Delete unauthenticated PII/PIN dump routes (`dump.js`, `email-logs.js`, `schema.js`).
  - Gate remaining `/api/debug/*` routes behind `env.ENABLE_DEBUG_ENDPOINTS === "true"` (returns HTTP `404` in production) + fail-closed `requireDebugToken` + `super_user` session check; reject `?debugToken=` query parameters.
- **[MODIFY] `functions/_lib/security.js`, `functions/api/auth/{send-otp,verify-otp,verify-pin}.js`, `functions/api/trainee/pin/verify.js`, `functions/_lib/repos/trainee-profile-repo.js`:**
  - Close `scope: "all"` privilege escalation: restrict `/api/auth/send-otp` and `verify-otp` to `["trainee", "client"]` and remove `"all"` from `issueSessionToken` / `requireSessionScope`.
  - Remove hardcoded dev HMAC fallback (`"pd-onestop-dev-secret-change-me"`) in `security.js:266` and `otp.js:275`; fail closed if `API_SESSION_SECRET` is unset (outside explicit mock mode).
  - Enforce `/^\d{4}$/` validation in `trainee/pin/verify.js` before `verifyTraineePinPsql()` to eliminate the empty-PIN `"0000"` bypass; add constant-time `timingSafeEqual` for all secret/HMAC/webhook checks.
- **[MODIFY] `functions/_lib/otp.js`, `functions/_lib/repos/email-log-repo.js`, `functions/api/admin/{roles,status,email-keepalive}.js`, `functions/_lib/user-roles.js`:**
  - Add server-side rate-limiting/attempt tracking (`attempts` cap) on OTP/PIN verification and send throttling; atomic OTP redemption (`UPDATE ... WHERE used_at IS NULL ... RETURNING *`).
  - Mask OTPs in `pdc_email_log` (`"******"`), omit `otp` from `/api/admin/status`, and replace plaintext `"pin"` with `hasPin: Boolean(...)` in `GET /api/admin/roles`.
- **[MODIFY] `functions/api/auth/oauth/{login,callback}.js`:**
  - HMAC-sign OAuth `state`, bind `nonce` to an `HttpOnly; Secure; SameSite=Lax` cookie verified on callback, enforce domain allowlist on redirect `origin` (blocking open redirect / `javascript:`), assert Google `email_verified !== false`, and set `HttpOnly` on `pd_session`.
- **[MODIFY] `functions/api/client/profile/update.js`, `functions/api/webhooks/appsheet/*.js`, `functions/_lib/webhook-email.js`, `public/docs/WEBHOOKS.md`, `public/_headers`:**
  - Fix shared `"EIU"` profile overwrite IDOR (`client/profile/update.js`) by requiring direct `client updater email` match or `admin`/`super_user` role.
  - Escape HTML in webhook email templates; replace plaintext `APPSHEET_WEBHOOK_SECRET` in `public/docs/WEBHOOKS.md` with `<APPSHEET_WEBHOOK_SECRET>`.
  - Add security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `HSTS`, `Permissions-Policy`, and `Content-Security-Policy`) to `public/_headers`.

---

#### M5.2: Performance, Hyperdrive & SQL Optimization
- **[MODIFY] `functions/_lib/postgres.js` & `functions/_lib/psql-adapter.js`:**
  - Introduce request-scoped Postgres client lifecycle (`runWithRequestDb(context, fn)` / `getRequestClient`) + `context.waitUntil(client.end())` and transactional helper `withPostgresTransaction(env, fn)` so each HTTP request reuses a single connection instead of opening 10–81 connections.
  - Remove startup `statement_timeout` / `idle_in_transaction_session_timeout` options that conflict with transaction pooling (use `SET LOCAL` inside transactions when needed) and remove `/* bypass=... */` SQL comments.
- **[MODIFY] `functions/_lib/repos/{registration-repo,section-repo,feedback-repo,client-repo}.js`, `functions/api/report/{report-data,feedback-summary}.js`:**
  - Eliminate N+1 loops: replace `getTraineeHistoryPsql`, `getTraineeSectionsPsql`, `getTraineeActiveSectionsPsql`, `getFormsForSectionPsql`, and `submitFeedbackFormPsql` loops with SQL `JOIN` / `ANY($1::text[])` / `GROUP BY` / batch multi-row `INSERT`.
  - Replace full-table `SELECT *` scans in `feedback-summary.js` and `report-data.js` with SQL-filtered queries (`WHERE section_id`) and SQL aggregations; remove stale `GOOGLE_SHEET_ID_CORE` guard in PSQL mode and pretty-printing `JSON.stringify(data, null, 2)`.
- **[MODIFY] `functions/_lib/user-roles.js`, `functions/api/admin/pending-orgs.js`, `functions/_lib/otp.js`, `functions/_lib/repos/email-log-repo.js`, `functions/_lib/app-logs.js`, `functions/api/log/access.js`:**
  - Remove runtime `ALTER TABLE` / `CREATE TABLE` DDL from hot GET/POST handlers; compute `summarizeAppLogs` 24h/7d KPIs via SQL `FILTER (WHERE ...)` instead of JS over top 40 rows; offload `/api/log/access` DB write to `context.waitUntil(...)`.
- **[NEW] `sql_migrations/010_add_performance_indexes.sql`:**
  - Non-destructive `CREATE INDEX CONCURRENTLY IF NOT EXISTS` definitions (expression `LOWER(TRIM(...))` indexes for `pdc_trainee general profile`, `temp_otp`, `pdc_section attendee management`, `pdc_fb_submissions`, `pdc_app_logs("timestamp" DESC)`, and `pg_trgm` GIN indexes for `oce_industry_list` / `pdc_pending_organizations`) ready for DBA/admin execution.

---

#### M5.3: Feature Logic Fixes & Backend Domain Split
- **Feature Logic Fixes:**
  - **[MODIFY] `registration-repo.js` & `section-repo.js`:** Wrap course registration in `BEGIN ... SELECT ... FOR UPDATE ... INSERT ... ON CONFLICT ... COMMIT`; exclude `'withdrawn'` rows consistently in `getRegistrationPsql`, `listRegistrationsForTraineePsql`, `getRegisteredSectionsForTraineePsql`, and `report-data.js`.
  - **[MODIFY] `feedback-repo.js` & `feedback-summary.js`:** Wrap feedback header + response batch `INSERT` in a single transaction; enforce `form.is_active` and support `mapping_id`/`id`; fix checkbox comma-splitting (`"Leadership, Management"`), invalid-number denominator inflation in `scale`/`nps`, and `1..3`/`1..4` scale max override.
  - **[MODIFY] `checkin-repo.js` & `functions/api/trainee/checkin/data.js`:** Strip `"checkin code"` / `"checkin_code"` from `/api/trainee/checkin/data` response; unify `buildCheckinTimeWindowPsql` with `repo-utils.js` (`parseVietnamDateParts`/`parseTimeParts`/`vietnamLocalToUtcMs`).
  - **[MODIFY] `repo-utils.js`:** Fix `parsePsqlVietnamDate` double-shift on `TIMESTAMPTZ` `Date` objects, `DD/MM/YYYY` parsing, and `isEndDate=true` usage in `feedback-repo.js`.
  - **[MODIFY] `client-repo.js` & `functions/api/client/inquiry/update.js`:** Preserve system-controlled `"inquiry status"`, `"inquiry completed datetime"`, `"inquiry completed by"` in `updateClientInquiryPsql`, enforce closed-state checks, use `eqTrimLower` in `getClientInquiriesPsql`, align `resolveClientAccessContextPsql` vs `getClientProfilePsql` precedence, fix virtual-profile `updateClientProfilePsql` silent no-op, and tighten EIU department matching.
  - **[MODIFY] `register-pending.js`, `pending-org-repo.js`, `organization-repo.js`:** Prevent diacritic `pd_id` collisions, fix duplicate row fan-out in `listPendingOrgs`, wrap batch org reassignment in a transaction with `oce_industry_list` validation, and hide merged/reassigned pending orgs cleanly.
  - **[MODIFY] `registration-mailer.js`, `ics-builder.js`, `update-schedule.js`:** Fix `"trainee full name"` and `"facility name"`/`"room title"` lookups, prevent skipping confirmation email when date slots are `TBD`, diff schedule slots by date/UID instead of array slice, and fix `String.fromCharCode` spread stack risk.
- **Backend Domain Split:**
  - Split `functions/_lib/trainee-gsheet.js` (1,678L) &rarr; **[NEW]** `functions/_lib/domain/trainee-classification.js` (`getUserType`) + **[NEW]** `functions/_lib/legacy/trainee-gsheet-fallback.js` (isolated/archived legacy fallback).
  - Split `functions/_lib/repos/client-repo.js` (640L) &rarr; **[NEW]** `client-access-repo.js`, `client-inquiry-repo.js`, `client-trainee-analytics-repo.js` (with `client-repo.js` re-export shim if needed).
  - Split `functions/_lib/user-roles.js` (597L) &rarr; **[NEW]** `functions/_lib/auth/rbac-service.js` + `functions/_lib/auth/pin-service.js` (remove duplicate `_getToken`).
  - Split `functions/api/report/report-data.js` (544L) & `feedback-summary.js` (523L) &rarr; **[NEW]** `functions/_lib/repos/report-repo.js`, `functions/_lib/repos/feedback-analytics-repo.js`, `functions/_lib/domain/feedback-aggregator.js`.

---

#### M5.4: Frontend Zero-Build ES Module Split & UI/UX Fixes
- **CSS & Shared Assets (`public/css/` & `public/js/shared/`):**
  - **[NEW]** `public/css/{components,portal-home,portal-app,portal-report,portal-admin}.css` + **[MODIFY]** `public/oce-theme.css`, `public/dev-theme.css`, `public/_redirects` (add `/report /report.html 200`), `public/_headers` (optimal caching for `/js/*`, `/css/*`, `/admin*`, `/report.html`).
  - **[NEW]** `public/js/shared/{dom,api,auth-storage,ui-feedback,otp-timer,date-utils,csv-export,scroll-reveal,access-log}.js` + modularized `public/portal-switcher.js`.
- **Portal Splits (`public/index.html`, `trainee/index.html`, `client/index.html`, `report.html`, `admin/index.html`):**
  - **[NEW]** `public/js/trainee/{main,api-bridge,auth,profile,catalog,history,checkin-forms}.js`
  - **[NEW]** `public/js/client/{main,auth,trainees,inquiries,profile}.js`
  - **[NEW]** `public/js/report/{main,auth,dashboard,detail-modal,report-tab,print-report}.js`
  - **[NEW]** `public/js/admin/{main,auth,status-logs,roles,oauth,docs,pending-orgs}.js`
- **P0/P1 UI/UX, XSS, Performance & A11y Fixes Across All 5 UIs:**
  - Fix `#formsModal` white-on-white title (`oce-theme.css`), `#navItems` `!important` defeating `.d-none` new-user gate, sticky mobile sub-navs clipped behind 64px header, and `#catalogList` odd-child `span 7` breaking empty state.
  - Fix `/report` A4 print iframe (`.col-12` cascade breaking 40/60 grid, load `Be Vietnam Pro` + icons, expand hidden qualitative quotes on print, `onafterprint` cleanup) and `"dang m?"` encoding typo.
  - Escape all `innerHTML` interpolations via `escapeHtml()`, validate `https?://` on links, sanitize `marked.parse` in `/admin`, replace inline `onclick` strings with `data-*` + `addEventListener`, remove implicit `event` reads (`trainee:1805,1859`, `report:2499`).
  - Lazy-load `mermaid`/`prism`/`marked` in `/admin`, remove duplicate `loadRoles()` (`admin:1992`), fix admin responsive grids/tables/`button { width: 100% }` and missing Bootstrap badge classes, replace global `document.body` `MutationObserver` across all 5 portals, add loading/retry UI in `trainee` (`loadCatalog`/`loadHistory`), and fix WCAG 2.1 (`lang`, `<title>`, `<main>`, `<h1>`, `<label for>`, keyboard-accessible tabs/cards, modal `role="dialog"`/`aria-modal`/Escape).
- **Test Compatibility Updates (`test-script/`):**
  - **[MODIFY]** `test-script/audit-dom-ids.mjs` to map each HTML portal to its `public/js/<portal>/*.js` + `shared/*.js` modules.
  - **[NEW]** `test-script/audit-esm-syntax.mjs` to syntax-check every `public/js/**/*.js` module (`node --check`).
  - **[MODIFY]** Static assertion scripts (`test-class-report-tab.mjs`, `test-oauth-multirole.mjs`, `test-section-status-type-expansion.mjs`, `test-trainee-profile-org-disambig.mjs`, `test-pin-login-static.mjs`, `test-operational-logs-enhancements.mjs`) to read extracted JS module paths.

---

## Granular Execution Checklist

### M0: Root Folder Cleanup & Credential Backup
- [x] Inspect `scratch/` and confirm exact file categorization for all 171 root files.
- [x] Inventory and non-destructively back up all secrets, API keys, and credentials used by the app (from `wrangler.toml`, `pd-hub-cloudflare-95ab80339ab1.json`, `.dev.vars` if present, and `MAP_enviroment_var.md`) into `credential.md` (keep all values as-is, **no rotation**; note Cloudflare-only secrets not stored locally as placeholders).
- [x] Ensure `credential.md` is listed in `.gitignore` so it stays local-only and is never committed to GitHub.
- [x] Maintain `credential.md` non-destructively across all subsequent milestones (append/update only, never delete existing entries).
- [x] Create `archive/`, `bin/`, `test-script/`, and `doc/` directories in `step 44 - Production Stable`.
- [x] Move categorized files using `git mv` to preserve commit history.
- [x] Verify relative paths inside the 5 active test scripts (`test-trainee-profile-org-disambig.mjs`, `test-class-report-tab.mjs`, `audit-dom-ids.mjs`, `test-operational-logs-enhancements.mjs`, `test-registration-otp-fixes.mjs`) and run all 5 from project root.
- [x] Update `PROJECT_HANDOFF.md` verification commands to point to `test-script/`.

### M1: Security Audit (Parallel Agent A — Read-Only)
- [x] Audit `wrangler.toml` vars vs. secrets and root-level `pd-hub-cloudflare-95ab80339ab1.json`.
- [x] Audit all 11 endpoints under `functions/api/debug/*` for auth checks and sensitive data exposure.
- [x] Audit `functions/_lib/security.js`, `otp.js`, `user-roles.js`, and `functions/api/auth/*` (token signing, timing-safe secret comparison, OTP brute-force limits, RBAC enforcement).
- [x] Audit `functions/api/webhooks/appsheet/*` for webhook secret validation and replay/spoofing protection.
- [x] Audit `public/_headers` (CSP, HSTS, X-Frame-Options) and frontend `innerHTML` usage across all 4 portals for XSS vectors.

### M2: Performance & DB/Hyperdrive Audit (Parallel Agent B — Read-Only)
- [x] Audit `functions/_lib/postgres.js` and `functions/_lib/repos/*` for per-request client reuse vs. per-query `pg.Client` connect/end churn under Hyperdrive.
- [x] Audit `functions/api/report/report-data.js`, `feedback-summary.js`, and `admin/status.js` for N+1 queries, full-table scans, unbounded queries, and Worker memory/CPU limits.
- [x] Audit frontend asset sizes, inline script parsing overhead, redundant API calls on page load, and caching headers.

### M3: Feature Logic & Edge-Case Audit (Parallel Agent C — Read-Only)
- [x] Audit atomic seat locking and capacity checks in `functions/api/trainee/register.js` and `registration-repo.js` for race conditions.
- [x] Audit OTP concurrency/expiration (`otp.js`), check-in time-window validation (`checkin/submit.js`), and survey submission idempotency (`forms/submit`).
- [x] Audit organization disambiguation, pending-org approval/merge flows, and client inquiry pipeline state transitions.
- [x] Identify unused/dead Google Sheets fallback paths in `functions/_lib/trainee-gsheet.js` and `data-source.js`.

### M4: UI/UX & Accessibility Audit (Parallel Agent D — Read-Only)
- [x] Audit `/`, `/trainee`, `/client`, `/report`, `/admin` against `OCE_DESIGN_SYSTEM.md` for visual consistency, typography, spacing, and contrast.
- [x] Audit mobile responsiveness (navigation, tables, modals, print layout in `/report`).
- [x] Audit loading states, empty states, error recovery, bilingual copy consistency, and keyboard/ARIA accessibility.
- [x] Catalog duplicated frontend helper functions across the 4 portals for extraction in M5.

### Consolidated Review Gate & Continuous Credential Maintenance (Pre-M5)
- [x] Non-destructively update `credential.md` with any newly discovered secrets, API keys, webhook tokens, or OAuth/DB credentials surfaced during M1–M4 (append/update only; keep all credentials as-is, zero rotation).
- [x] Synthesize M1–M4 outputs into `AUDIT_REPORT.md` ranked by severity (**P0 Critical**, **P1 High**, **P2 Medium/Low**) with exact file/line references and recommended fixes.
- [x] Review `AUDIT_REPORT.md` with user and confirm exact M5 scope before writing application code.

### M5: Codebase Split & P0/P1 Fixes

#### M5.1: Security & Auth Hardening
- [x] Delete `functions/api/debug/{dump,email-logs,schema}.js` and add `functions/api/debug/_middleware.js` returning `404` in production; make `requireDebugToken` fail-closed.
- [x] Close `scope: "all"` privilege escalation in `send-otp.js`, `verify-otp.js`, and `security.js`; remove hardcoded HMAC dev fallback secret.
- [x] Enforce `/^\d{4}$/` validation on `trainee/pin/verify.js`, add constant-time `timingSafeEqual`, and add OTP/PIN rate limiting + atomic OTP redemption.
- [x] Mask OTPs in `pdc_email_log`, strip `otp` from `/api/admin/status`, and strip plaintext `pin` from `GET /api/admin/roles`.
- [x] Fix OAuth `state` HMAC signing + `HttpOnly` nonce cookie + domain allowlist + `email_verified` + `HttpOnly` `pd_session` cookie.
- [x] Fix shared `"EIU"` profile overwrite IDOR, sanitize `public/docs/WEBHOOKS.md`, escape webhook email HTML, and add security headers to `public/_headers`.

#### M5.2: Performance, Hyperdrive & SQL Optimization
- [x] Implement request-scoped `pg.Client` reuse + `context.waitUntil(client.end())` + `withPostgresTransaction` in `functions/_lib/postgres.js`.
- [x] Eliminate N+1 loops in `registration-repo.js`, `section-repo.js`, and `feedback-repo.js` via SQL `JOIN`/`ANY`/`GROUP BY`/batch `INSERT`.
- [x] Replace full-table `SELECT *` scans in `report-data.js` and `feedback-summary.js` with SQL-filtered queries and aggregations.
- [x] Remove runtime `ALTER TABLE` / `CREATE TABLE` DDL from hot paths (`user-roles.js`, `pending-orgs.js`, `otp.js`, `email-log-repo.js`) and optimize `app-logs.js` + `/api/log/access`.
- [x] Draft non-destructive `sql_migrations/010_add_performance_indexes.sql` (`CREATE INDEX CONCURRENTLY IF NOT EXISTS`).

#### M5.3: Feature Logic Fixes & Backend Domain Split
- [x] Wrap course registration in `SELECT ... FOR UPDATE` transaction and exclude `'withdrawn'` rows consistently across registration, active sections, check-in, feedback, and reports.
- [x] Wrap feedback submission in a single transaction, enforce `is_active`, and fix `feedback-summary.js` checkbox/scale/NPS math.
- [x] Strip `"checkin code"` from `/api/trainee/checkin/data` and unify UTC+7 date parsing (`repo-utils.js`, `checkin-repo.js`, `feedback-repo.js`, `report-data.js`).
- [x] Fix `updateClientInquiryPsql` status/audit field stripping, client access/profile precedence, org `pd_id` collisions, pending-org transaction/reassignment, and registration mailer field names.
- [x] Split `trainee-gsheet.js`, `client-repo.js`, `user-roles.js`, `report-data.js`, and `feedback-summary.js` into focused domain modules.

#### M5.4: Frontend Zero-Build ES Module Split & UI/UX Fixes
- [x] Extract shared CSS (`public/css/*`) and shared ES modules (`public/js/shared/*`) plus `portal-switcher.js`.
- [x] Extract domain ES modules for all 5 UIs (`public/index.html`, `public/js/trainee/*`, `client/*`, `report/*`, `admin/*`).
- [x] Fix P0/P1 UI/XSS/Print/A11y/Performance issues (`#navItems` gate, `#formsModal` title, clipped sticky nav, `/report` A4 print CSS, DOM XSS & DOMPurify, lazy-load `mermaid`/`prism`/`marked`, remove global `MutationObserver`, WCAG landmarks/labels/ARIA, `_headers` + `_redirects`).
- [x] Update `test-script/audit-dom-ids.mjs` and static assertion tests for extracted modules, and add `test-script/audit-esm-syntax.mjs`.

### M6: Post-Patch UAT, Live DB Indexes, `HttpOnly` Logout & Browser QA *(Pre-Deploy — Completed at `d6d0a56`)*
- [x] Draft comprehensive **Post-Patch UAT Test Suite** (`doc/UAT_TEST_SUITE.md` + executable `test-script/uat-post-patch.mjs`) covering all 5 UIs (`/`, `/trainee`, `/client`, `/report`, `/admin`), all 5 baseline roles (`trainee`, `client`, `report_viewer`, `admin`, `super_user`), auth flows (OTP, PIN, Google/MS OAuth, `portal-switcher.js`), core workflows, edge cases, and security checks (`/api/debug/*` disabled in prod).
- [x] Apply `sql_migrations/010_add_performance_indexes.sql` against Live PG Owner DB (20 `CREATE INDEX CONCURRENTLY IF NOT EXISTS` statements + `pg_trgm` `1.6` + 3 GIN trigram indexes; verified `0` invalid indexes); back up `OWNER_DB_URL` non-destructively to gitignored `credential.md`.
- [x] Add server-side `HttpOnly` logout endpoint (`functions/api/auth/logout.js`, wired into `public/portal-switcher.js`, commit `20dd63b`) and resolve Pages bundle/redirect blockers (`functions/api/debug/migrate-final-tables.js`, `public/_redirects`, commit `701e916`).
- [x] Run full automated test suite (all 10 scripts including `test-script/uat-post-patch.mjs`) against live `wrangler pages dev` (`http://127.0.0.1:8788`).
- [x] Invoke `Independent QA Verifier` subagents against `wrangler pages dev` across all 5 UIs. *(Code/security QA Verifier PASSED; live Chrome UI Verifier PASSED across `/`, `/trainee`, `/client`, `/report`, `/admin` on desktop + `390x844` mobile with 0 console errors.)*

---

### M7: Unified Hub Login, Dynamic RBAC & Classroom Staff Operations *(New Feature Branch `feat/unified-hub-and-classroom-ops` from `d6d0a56`)*

> **Locked-In Design Decisions (Pre-Approved for Execution):**
> 1. **Branch & Baseline:** Create branch `feat/unified-hub-and-classroom-ops` from `d6d0a56`; zero DB DDL changes (100% AppSheet-safe).
> 2. **Dynamic RBAC Storage:** Store policy JSON in existing `public.pdc_system_settings` under `key = "rbac_permissions_v1"`, `category = "rbac"` with safe code defaults merged at read time.
> 3. **Assisted Check-in & Reminder Audit:** Store `assisted_by` (`event: "assisted_checkin"`, `scope: "pdadmin"`) and `"Đã nhắc lúc..."` (`event: "feedback_reminder_sent"`) exclusively in `public.pdc_app_logs` (leveraging `idx_pdc_app_logs_event_ts_email`).
> 4. **Register-on-Behalf Overrides:** Allow `overrideCapacity: true` + `overrideWindow: true` by default for classroom staff while requiring a valid/complete trainee profile and preserving `SELECT ... FOR UPDATE` + `.ics` confirmation email.
> 5. **Sub-Portal Auth Redirects:** Unauthenticated visits to `/trainee`, `/client`, `/report`, `/admin` redirect to `/?next=<safe_relative_path>`, preserving `?local_login=1` on `/admin` and `/report` as an emergency fallback.
> 6. **Zero-Build QR Code:** Use a self-contained zero-dependency SVG QR encoder (`public/js/shared/qr.js`, ~4KB, offline/CSP-safe).
> 7. **Strict Role Boundaries & Guards:** Default every newly self-registered user strictly to `["trainee"]`. `pdadmin` is a business role (**not** a system admin): strictly blocked (`403`) from `/admin` & `/api/admin/*` and never sees the top-right Admin Gear badge. `admin`/`super_user` access to `/admin` & RBAC tab is locked `true` (anti-lockout). Business role assignment by `pdadmin` strictly allows `client` and `report_viewer` only (`403` anti-escalation if assigning `pdadmin`/`admin`/`super_user` or modifying existing privileged accounts).

#### M7.1: Phase 1 — Unified Home Login, Navigation & Visual Balance

**Target Files:**
- `[NEW]` `functions/api/auth/me.js`
- `[MODIFY]` `functions/_lib/security.js`, `functions/_lib/auth/rbac-service.js`
- `[MODIFY]` `functions/api/auth/{access-type.js,verify-pin.js,verify-otp.js,send-otp.js,oauth/login.js,oauth/callback.js}`, `functions/api/trainee/pin/verify.js`
- `[MODIFY]` `public/{index.html,oce-theme.css,portal-switcher.js,report.html}`, `public/css/portal-home.css`, `public/js/{home,trainee,client,report,admin}/main.js`

**Checklist:**
- [x] Create feature branch `feat/unified-hub-and-classroom-ops` from `d6d0a56`.
- [x] Add `buildSessionCookieHeader(token, request, ttlSeconds)` and `sanitizeNextPath(raw)` (`^\/(?!\/)`) in `functions/_lib/security.js`; emit `HttpOnly; SameSite=Lax` (+ `; Secure` on HTTPS) `pd_session` across all OTP, PIN, and OAuth login endpoints.
- [x] Create `GET /api/auth/me` (`functions/api/auth/me.js`) validating `HttpOnly` `pd_session` (or Bearer token), returning fresh roles (defaulting new users strictly to `["trainee"]`) and effective dynamic permissions (`{ authenticated, email, roles, permissions, canAccessAdmin, expiresAt }`).
- [x] Update `functions/api/auth/{access-type.js,verify-pin.js,verify-otp.js}` and `functions/api/trainee/pin/verify.js` to support `portal: "hub"` / `scope: "hub"` (unified PIN lookup checking `pdc_user_roles."pin number"` first, then `pdc_trainee general profile."trainee pin"`).
- [x] Update `functions/api/auth/oauth/{login.js,callback.js}` to validate/preserve `?next=` inside HMAC-signed `state` and redirect back after setting `HttpOnly` `pd_session` and syncing `localStorage`.
- [x] Refactor `public/index.html`, `public/css/portal-home.css`, and `public/js/home/main.js`: show only the centered unified login card (Email -> PIN/OTP + Google/MS OAuth) when unauthenticated; once authenticated, render only authorized module cards (`trainee` -> `/trainee/`, `client` -> `/client/`, `classroom_view_export` -> **Classroom Management** `/report` with subtitle **Quản lý lớp học**) in a balanced 1/2/3-card centered grid.
- [x] Remove Admin Panel from the main module grid on `/`; render a top-right Gear icon badge (`aria-label="Admin Panel"`, `<a href="/admin/">`) inside `.pd-oce-header-inner` visible strictly to `admin` and `super_user` (never `pdadmin`).
- [x] Update `public/portal-switcher.js` & `public/report.html` to rename `"Report Dashboard"` / `"Staff & System"` to `"Classroom Management"` (`Quản lý lớp học`), include `pdadmin`, exclude `pdadmin` from Admin links, and render the Admin Gear badge consistently.
- [x] Update `public/js/{trainee,client,report,admin}/main.js` to hydrate via `/api/auth/me` and redirect unauthenticated visits to `/?next=${encodeURIComponent(location.pathname + location.search)}` (retaining `?local_login=1` emergency fallback on `/admin` & `/report`).
- [x] Fix floating/empty footer in `public/oce-theme.css` (`body { display: flex; flex-direction: column; min-height: 100vh; }`, `main, .pd-oce-hero { flex: 1 0 auto; }`, `48px` `.pd-oce-footer-logo`).
- [x] Verify Phase 1 via automated test suites (`audit-esm-syntax.mjs`, `audit-dom-ids.mjs`, `test-oauth-multirole.mjs`, `uat-post-patch.mjs`) and Chrome Browser QA across all 5 portals (desktop + `390x844` mobile) before starting Phase 2.

#### M7.2: Phase 2 — Dynamic RBAC, Section Dashboard, Universal QR & `pdadmin` Operations

**Dynamic RBAC Permission Matrix (`pdc_system_settings` key `rbac_permissions_v1`, category `rbac`):**

| Permission Key | Capability | `super_user` / `admin` (Locked) | `pdadmin` (Default) | `report_viewer` (Default) | `client` / `trainee` (Default) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| `classroom_view_export` | Classroom View & Report Export/Print | `true` (locked) | `true` | `true` | `false` |
| `classroom_profile_register` | Create/Edit Trainee Profile & Register on Behalf (`overrideCapacity` + `overrideWindow`) | `true` (locked) | `true` | `false` | `false` |
| `classroom_checkin_reminder` | Assisted Check-in & Feedback Reminder Emails | `true` (locked) | `true` | `false` | `false` |
| `assign_business_roles` | Assign Business Roles (`client`, `report_viewer` only) | `true` (locked) | `true` | `false` | `false` |

**Target Files:**
- `[MODIFY]` `functions/_lib/auth/rbac-service.js`, `functions/_lib/repos/system-settings-repo.js`, `functions/_lib/security.js`
- `[NEW]` `functions/api/admin/rbac.js` (`GET`, `POST`)
- `[MODIFY]` `public/admin/index.html`, `public/js/admin/main.js`
- `[NEW]` `public/js/shared/qr.js`
- `[MODIFY]` `public/report.html`, `public/js/report/main.js`, `public/js/trainee/main.js`
- `[MODIFY]` `functions/_lib/repos/{registration-repo.js,checkin-repo.js,trainee-profile-repo.js}`
- `[NEW]` `functions/api/report/{trainee-profile.js,register-on-behalf.js,assisted-checkin.js,feedback-reminder.js,business-roles.js}`
- `[MODIFY]` `functions/api/report/report-data.js`
- `[MODIFY]` `doc/UAT_TEST_SUITE.md`, `test-script/{audit-esm-syntax.mjs,audit-dom-ids.mjs,test-oauth-multirole.mjs,test-class-report-tab.mjs,uat-post-patch.mjs}`

**Checklist:**
- [x] Add `"pdadmin"` (`PDAdmin` UI label) to `VALID_ROLES`, `ROLE_PRIORITY` (`super_user > admin > pdadmin > report_viewer > client > trainee`), and `ALLOWED_TOKEN_SCOPES`; add `DEFAULT_RBAC_POLICY`, `getRbacPolicy(env)`, `saveRbacPolicy(env, policy, updatedBy)`, `resolveUserPermissions(roles, policy, isEnvAdmin)`, and `requirePermission(request, env, permKey)`.
- [x] Create `GET/POST /api/admin/rbac` (`functions/api/admin/rbac.js`, strictly `admin`/`super_user` only; `pdadmin` -> `403`): persist toggles for `["pdadmin", "report_viewer", "client"]` in `pdc_system_settings` (`rbac_permissions_v1`), reject/ignore attempts to disable `admin`/`super_user` (anti-lockout), and audit `event: "admin_rbac_update"` in `pdc_app_logs`.
- [x] Update `/admin` (`public/admin/index.html`, `public/js/admin/main.js`): add `PDAdmin` checkbox (`value="pdadmin"`) & badge in Role Matrix + add **RBAC** tab with toggle switches for business roles and locked indicators for `admin`/`super_user`.
- [x] Create `public/js/shared/qr.js` (self-contained zero-dependency MIT SVG QR generator) and add **"Check-in Link"** button + modal (SVG QR + Copy Link button) in Section Dashboard (`public/report.html`, `public/js/report/main.js`) pointing to `${origin}/trainee/?action=checkin`.
- [x] Polish Section Dashboard (`public/report.html`, `public/js/report/main.js`): rename **"Report Dashboard"** -> **"Section Dashboard"**, fix filter/sort state consistency (preserve active filters on refresh, clearable filter controls), and polish visual hierarchy.
- [x] Implement universal `?action=checkin` and `?action=feedback&sectionId=<id>` handlers in `public/js/trainee/main.js`: resolve strictly the logged-in trainee's active registered sections (`1` -> direct check-in view, `>1` -> quick selector of active registered sections, `0` -> clear bilingual message with Catalog/History links; feedback link -> section active detail view + `viewActiveForms(sectionId)`).
- [x] Implement Staff Write Endpoint 1 — `GET/POST /api/report/trainee-profile` (`functions/api/report/trainee-profile.js`, `requirePermission(..., "classroom_profile_register")`) reusing `updateTraineeProfileFromUiPsql` with `updated by` / `updated at` & `pdc_app_logs` audit.
- [x] Implement Staff Write Endpoint 2 — `POST /api/report/register-on-behalf` (`functions/api/report/register-on-behalf.js` + `overrideCapacity`/`overrideWindow` options in `functions/_lib/repos/registration-repo.js`, `requirePermission(..., "classroom_profile_register")`) keeping `SELECT ... FOR UPDATE`, profile completeness check, `context.waitUntil(sendRegistrationConfirmation(...))` (`.ics` + GAS/Brevo email), and `pdc_app_logs` audit.
- [x] Implement Staff Write Endpoint 3 — `POST /api/report/assisted-checkin` (`functions/api/report/assisted-checkin.js` + `submitAssistedCheckinPsql` in `functions/_lib/repos/checkin-repo.js`, `requirePermission(..., "classroom_checkin_reminder")`) bypassing check-in code, inserting `pdc_section checkin log`, and recording `assisted_by: <manager_email>` exclusively in `pdc_app_logs` (`event: "assisted_checkin"`).
- [x] Implement Staff Write Endpoint 4 — `POST /api/report/feedback-reminder` (`functions/api/report/feedback-reminder.js`, `requirePermission(..., "classroom_checkin_reminder")`) + `report-data.js` update returning `lastRemindedAt` (**"Đã nhắc lúc..."**) from `pdc_app_logs` and live `permissions` map; send bilingual emails via `sendEmail(env, ...)` with direct link `${origin}/?next=${encodeURIComponent('/trainee/?action=feedback&sectionId=' + sectionId)}` and log `feedback_reminder_sent`.
- [x] Implement Conditional Role Assignment — `GET/POST/DELETE /api/report/business-roles` (`functions/api/report/business-roles.js`, `requirePermission(..., "assign_business_roles")`) with hard backend anti-escalation (`pdadmin` can only assign/revoke `client` and `report_viewer`, returning `403` on any `pdadmin`/`admin`/`super_user` assignment or modification of privileged accounts).
- [x] Render the 4 staff controls + conditional **"Role Assignment / Phân quyền người dùng"** UI in `public/report.html` & `public/js/report/main.js` strictly gated on live `permissions` (hidden from `report_viewer`; Role Assignment hidden when `assign_business_roles` is off for `pdadmin`).
- [x] Update/expand `test-script/` suites (`audit-esm-syntax.mjs`, `audit-dom-ids.mjs`, `test-oauth-multirole.mjs`, `test-class-report-tab.mjs`, `uat-post-patch.mjs`) and `doc/UAT_TEST_SUITE.md` with AAA unit/integration/HTTP tests covering `GET /api/auth/me`, `sanitizeNextPath`, `pdadmin` `/admin` block (`403`), dynamic RBAC toggle (`403`/`200`), anti-escalation (`403`), anti-lockout, `overrideCapacity`/`overrideWindow`, `assisted_by`, `feedback_reminder_sent` + `"Đã nhắc lúc..."`, and `qr.js` SVG output.

---

### M8: Final Pre-Deploy UAT/Browser QA & Production Deploy
- [x] Run full automated test suite (all 10 `test-script/*.mjs` suites including expanded RBAC, anti-escalation, QR, and SSO tests in `test-script/uat-post-patch.mjs`) against local `wrangler pages dev`.
- [x] Invoke `Independent QA Verifier` (code audit + live Chrome Browser QA on desktop & `390x844` mobile across all 5 portals via `wrangler pages dev`) and verify zero console errors or regressions.
- [x] Merge verified feature branch `feat/unified-hub-and-classroom-ops` into `main` with clean checkpoint commits (`M7.1`, `M7.2`).
- [x] Deploy to Cloudflare Pages (`npx wrangler pages deploy public --branch production`) and verify `/api/health` + core portal flows on live `https://pd-onestop.pages.dev`.

---

## Verification Plan

### Automated Tests
Run from `d:\Google Antigravity\PD Onestop\3. Cloudflare PDHub\step 44 - Production Stable`:
```powershell
node test-script/audit-esm-syntax.mjs
node test-script/audit-dom-ids.mjs
node test-script/test-oauth-multirole.mjs
node test-script/test-section-status-type-expansion.mjs
node test-script/test-trainee-profile-org-disambig.mjs
node test-script/test-class-report-tab.mjs
node test-script/test-operational-logs-enhancements.mjs
node test-script/test-registration-otp-fixes.mjs
node test-script/test-pin-login-static.mjs
$env:UAT_BASE_URL = "http://127.0.0.1:8788"; node test-script/uat-post-patch.mjs
```

### Manual Verification
- **Post-M0:** Verify `git status` shows clean renames (`R`) with zero accidental deletions and clean root directory listing.
- **Post-M6 / Pre-M7 / Post-M8:** Smoke-test `/`, `/trainee`, `/client`, `/report`, `/admin`, and `/api/health` locally via `npx wrangler pages dev public` (desktop + `390x844` mobile) and on live `https://pd-onestop.pages.dev` after M8 final deploy.

---

## M9: UI/UX Polish, Dynamic Client Naming & Calculation Logic Fixes (Branch `feat/unified-hub-and-classroom-ops`)

> **Target Environment:** Preview only (`npx wrangler pages deploy public --branch dev` → `https://dev.pd-onestop.pages.dev`). Do **not** deploy to `--branch production` until approved.

### Milestone Roadmap

| Milestone | Scope & Target Files | Inputs Confirmed | Definition of Done (DoD) | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **M9.1: Part A — UI/UX & Dynamic Naming** | `public/oce-theme.css`, `public/css/portal-{report,trainee,admin}.css`, `public/{index,report}.html`, `public/{trainee,client,admin}/index.html`, `public/portal-switcher.js`, `public/js/shared/i18n*.js`, `public/js/{home,client}/main.js`, `functions/api/auth/me.js` | Official name: `"Trường Đại học Quốc tế Miền Đông (EIU)"`; `.pd-page-title h2` = `1.5rem`; Dynamic Client/Office naming via `clientContext` in `/api/auth/me` | All 6 university names updated; text colors & `.modal-header` defaults normalized; all 4 sub-portal titles identical (`24px`); `Client Portal` / `Office Portal` switches by `isEiu` | `node test-script/audit-esm-syntax.mjs` + `node test-script/audit-dom-ids.mjs` + `node test-script/uat-post-patch.mjs` |
| **M9.2: Part B — Calculation & Logic Fixes** | `functions/_lib/repos/client-repo.js`, `functions/_lib/repos/registration-repo.js`, `functions/api/report/report-data.js`, `public/js/client/main.js` | Q1: Dynamic filtered KPIs in `/client/`; Q2: `total_slots` counts elapsed/open slots (`checkin date <= today` in `Asia/Ho_Chi_Minh`) | Zero `42703` SQL errors in `client-repo.js`; `checked_slots` & `submitted_surveys` match live DB ground truth; `getTraineeHistoryPsql` uses `DISTINCT "checkin slot id"` & safe VN date parsing; `report-data.js` handles `registeredCount === 0` cleanly | `node test-script/uat-post-patch.mjs` + read-only `OWNER_DB_URL` ground-truth script |
| **M9.3: Preview Deploy & Browser QA** | `public/**`, `functions/**` | Preview branch `dev` (`--branch dev`) | Deployed to `https://dev.pd-onestop.pages.dev`; Desktop (`1440x900`) & Mobile (`390x844`) Browser QA passes with 0 console errors | `npx wrangler pages deploy public --branch dev` + Browser QA |

---

### M9.1: Part A — UI/UX & Naming Fixes (`A1–A4`)
- [x] **A1 (Official University Name):** Update `"Đại học Quốc tế Miền Đông (EIU)"` → `"Trường Đại học Quốc tế Miền Đông (EIU)"` in `public/index.html`, `public/trainee/index.html`, `public/client/index.html`, `public/report.html`, `public/admin/index.html`, and `public/js/shared/i18n.js` (`"footer.org"`).
- [x] **A2 (Text Color & Modal Header Normalization):**
  - Replace hardcoded `#10b981`, `#f43f5e`, `#cbd5e1`, `#1e293b`, `#64748b`, `#334155` in `public/css/portal-report.css` and `#0056b3` in `public/css/portal-trainee.css` with `--st-*` and `--c-text-*` tokens.
  - Ensure `.modal-header` in `public/oce-theme.css` does not force white text on light/default Bootstrap modal headers (only dark `.modal-header.pd-modal-dark` or `.modal-header.bg-primary`/gradient headers use `--c-white`).
  - Replace inline `style="color: ..."` in `public/index.html`, `public/report.html`, and `public/admin/index.html` with token-backed classes.
- [x] **A3 (Unified Sub-Portal Title Size):** Set `.pd-page-title h2 { margin: 0; font-size: 1.5rem; font-weight: 700; line-height: 1.2; letter-spacing: -0.02em; color: var(--c-deep-navy) !important; }` in `public/oce-theme.css` and remove conflicting `letter-spacing` / `h2` overrides so `/trainee/`, `/client/`, `/report`, and `/admin/` render identically (`24px`).
- [x] **A4 (Dynamic Client Portal Naming by User Type):**
  - Update `functions/api/auth/me.js` to include `clientContext: { isEiu, userType: isEiu ? "staff" : "industry" }` by wrapping `resolveClientAccessContextPsql(env, email)` in a fail-open `try/catch` (defaulting to `clientContext: null` on error or when `admin`/`super_user` has no specific org mapping so `/api/auth/me` and session hydration never break).
  - Add `vi`/`en` keys in `i18n.js`, `i18n-home.js`, and `i18n-client.js`:
    - Industry (`isEiu === false`): `Cổng Quản lý Doanh nghiệp` (`vi`) / `Client Portal` (`en`)
    - EIU Staff (`isEiu === true`): `Cổng Quản lý Phòng ban` (`vi`) / `Office Portal` (`en`)
    - Fallback (`admin`/`super_user` without org): `Cổng Doanh nghiệp & Phòng ban` (`vi`) / `Client & Office Portal` (`en`)
  - Apply dynamically in `public/js/home/main.js` (portal card), `public/portal-switcher.js` (dropdown item), and `public/js/client/main.js` (`.pd-page-title h2`).
- [x] **A5 (Fix Header `z-index` Clipping Modals):**
  - Lower `.pd-oce-header` in `public/oce-theme.css` from `z-index: 10050` to `z-index: 1030` (Bootstrap sticky-top standard — above all page cards, sub-navs, and dropdowns, while cleanly below `.modal-backdrop` `1050` and `.modal` `1055`) so `#classDetailModal` and all portal modals are never clipped at the top.
- [x] **A6 (Complete `VI / EN` i18n Inside `/report` Class Detail Modal):**
  - Translate all remaining hardcoded English and stacked bilingual strings inside `#classDetailModal` (`public/report.html`, `public/js/report/main.js`, `public/js/shared/i18n-report.js`) when `VI` is active:
    - Staff ops toolbar: `Thao tác lớp học / Staff Actions:`, `Profile & Register on Behalf`, `Assisted Check-in`, `Send Feedback Reminder`
    - Modal actions & headings: `Export CSV`, `Refresh Data`, `MỤC TIÊU ĐÀO TẠO / OBJECTIVES`
    - Tabs: `Registered Trainees`, `Attendance Details`, `Feedback Details`, `Report`
    - Table headers: `Học viên / Trainee`, `Thời gian đăng ký / Registered At`
- [x] **A7 (Fix Stacked Staff Action Modals Appearing Under `#classDetailModal`):**
  - **Root Cause:** In `public/report.html`, `#staffRegisterModal` (`line 528`) and `#assistedCheckinModal` (`line 580`) appear **before** `#classDetailModal` (`line 673`) in the DOM, and all three share Bootstrap's default `.modal { z-index: 1055 }`, causing `#classDetailModal` to paint on top of the newly opened staff action modals.
  - **Fix (`public/report.html`, `public/css/portal-report.css`, `public/js/report/main.js`):**
    1. Move `#staffRegisterModal` and `#assistedCheckinModal` after `#classDetailModal` in `public/report.html` and set `#staffRegisterModal, #assistedCheckinModal { z-index: 1065; }` in `portal-report.css`.
    2. On `show.bs.modal` / `hidden.bs.modal` in `public/js/report/main.js`, elevate the newly created second `.modal-backdrop` to `z-index: 1060` (dimming `#classDetailModal` cleanly) and restore `document.body.classList.add("modal-open")` when the child modal closes while `#classDetailModal` is still open.

### M9.2: Part B — Targeted Logic & Calculation Fixes
- [x] **Client Portal SQL & Calculation Fixes (`functions/_lib/repos/client-repo.js`):**
  - Fix `sa."certificate status"` → `COALESCE(NULLIF(sa."certificate file issued", ''), NULLIF(sa."cert file id", ''), '') AS certificate_link`.
  - Fix `sf."mapping id"` / `sf."mapping_id"` → `LOWER(TRIM(sf."id"::text)) = LOWER(TRIM(sub."mapping_id"::text))` in `FB_SUBMISSIONS` join, and exclude inactive forms (`COALESCE(LOWER(TRIM(f.is_active::text)), 'true') <> 'false'`) in `formCountMap`.
  - Inner-join `pdc_section checkin log` with `pdc_section checkin management` on `(LOWER(TRIM("section id"::text)), TRIM("checkin slot id"::text))` and filter **both** `total_slots` and `checked_slots` to the exact same **elapsed/open slots set** (`"checkin date"` verified as PostgreSQL `date` in `information_schema.columns`: `"checkin date" <= (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, with `NULL` dates excluded or handled safely via `parsePsqlVietnamDate`), ensuring future sessions do not deflate attendance % and attendance % never exceeds 100%.
  - Normalize `trainee_id` ↔ `email` lookup across `SECTION_ATTENDEE`, `CHECKIN_LOG`, and `FB_SUBMISSIONS` so code-ID rows (`2` rows in DB) never miss email-keyed check-ins/feedbacks.
  - Surface sub-query failures via `console.error` + non-silent `warning` field instead of silently returning `0`s.
- [x] **Client Portal Dynamic Filtered KPIs (`public/js/client/main.js`):**
  - Recalculate `kpiTotalTrainees`, `kpiTotalEnrollments`, `kpiAvgAttendance`, and `kpiAvgSurvey` dynamically inside `applyTraineeFilters()` for the currently filtered cohort (displaying `—` or `0%` cleanly when `totalSlots === 0` or `totalSurveys === 0`).
- [x] **Trainee History Fixes (`functions/_lib/repos/registration-repo.js`):**
  - In `getTraineeHistoryPsql`, count `COUNT(DISTINCT cl."checkin slot id")` inner-joined with `CHECKIN_PLAN` slots (instead of raw row `COUNT`) so duplicate/orphaned logs cannot exceed 100%.
  - Parse `registered at` with `parsePsqlVietnamDate` fallback before `new Date(regDateStr)` so `"DD/MM/YYYY HH:mm"` strings do not produce `Invalid Date`.
- [x] **Classroom Management Walk-in Edge Case (`functions/api/report/report-data.js` + `public/js/report/main.js`):**
  - When `registeredCount === 0` and walk-in check-in/feedback count > 0, return `null` for `checkinRate` / `feedbackRate` in `report-data.js` and render `—` in the UI (`public/js/report/main.js`) instead of `0%` or forcing `100%`.

### M9.3: Verification & Preview Deploy
- [x] Run `node test-script/audit-esm-syntax.mjs`, `node test-script/audit-dom-ids.mjs`, `node test-script/test-oauth-multirole.mjs`, `node test-script/test-pin-login-static.mjs`, and `node test-script/uat-post-patch.mjs`.
- [x] Run a read-only SQL ground-truth verification script against `OWNER_DB_URL` confirming `getClientTraineesPsql` returns `0` SQL errors and exact check-in/feedback counts for EIU and Industry clients.
- [x] Commit on `feat/unified-hub-and-classroom-ops`, deploy to Preview (`npx wrangler pages deploy public --branch dev`), and run Browser QA on `https://dev.pd-onestop.pages.dev` (Desktop `1440x900` & Mobile `390x844`).

---

## M10: Admin Portal Deep Audit (UI/UX, Logic, Broken Views & Operational Status)

> **Scope:** Read-only audit first (`M10.1–M10.4`), consolidated into `ADMIN_AUDIT_REPORT.md` with severity rankings (`P0` Critical, `P1` High, `P2` Medium, `P3` Low) and user approval gate before any code edits in `M10.5+`.  
> **Target Surface:** `/admin/` (`public/admin/index.html`, `public/js/admin/main.js`, `public/css/portal-admin.css`, `public/js/shared/i18n-admin.js`, `public/portal-switcher.js`, `public/oce-theme.css`, `public/docs/*.md`) + Backend (`functions/api/admin/*.js`, `functions/_lib/security.js`, `functions/_lib/user-roles.js`, `functions/_lib/app-logs.js`, `functions/_lib/repos/email-log-repo.js`).

### Milestone Roadmap

| Milestone | Scope & Target Files | Inputs to Confirm | Definition of Done (DoD) | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **M10.1: Operational Status & Diagnostics Audit** | `functions/api/admin/status.js`, `email-keepalive.js`, `public/js/admin/main.js` (`loadStatus`, `render`, `component`, `renderTables`), `public/admin/index.html` (`#panelStatus`) | Target Hyperdrive/PostgreSQL & Brevo/GAS health expectations | Every metric, deep check, table source, and error/degraded state in `#panelStatus` audited against live `dev` & local `wrangler pages dev` | `curl` `/api/admin/status?deep=true` + `psql "$DIRECT_DB_URL"` |
| **M10.2: Admin Logic & API Contract Audit** | `public/js/admin/main.js`, `functions/api/admin/{roles,rbac,oauth-settings,pending-orgs,email-keepalive}.js`, `functions/_lib/{security,user-roles,app-logs}.js` | Expected RBAC roles (`trainee`, `client`, `report_viewer`, `pdadmin`, `admin`, `super_user`) & auth modes | Auth (OTP/PIN/OAuth/Debug), RBAC matrix, User Role edit/assign/remove, Client Org/Dept scoping, Pending Orgs + Batch Reassign, OAuth settings, and Log filtering traced end-to-end | Static trace + `node test-script/test-oauth-multirole.mjs` + `node test-script/test-operational-logs-enhancements.mjs` |
| **M10.3: Broken Views, Assets & Runtime Integrity Audit** | `public/admin/index.html` (all 9 panels + 4 modals), `public/js/admin/main.js`, `public/docs/*.md`, `public/portal-switcher.js` | Target preview URL (`https://dev.pd-onestop.pages.dev/admin/`) | All 9 tabs (`status`, `roles`, `oauth`, `docs`, `logs`, `versions`, `pendingOrgs`, `rbac`, `profile`) and 4 modals (`#editUserRoleModal`, `#batchReassignOrgModal`, `#editPendingOrgModal`, `#setupPinModal`) inspected for 404s, missing DOM IDs, console errors, clipped overlays, and dead handlers | `node test-script/audit-dom-ids.mjs` + `node test-script/audit-esm-syntax.mjs` + live Browser inspection |
| **M10.4: UI/UX, i18n & Responsive Audit** | `public/admin/index.html`, `public/css/portal-admin.css`, `public/oce-theme.css`, `public/js/shared/i18n-admin.js` | `OCE_DESIGN_SYSTEM.md` & `VI / EN` parity standard | Visual consistency, `VI / EN` translation coverage, Desktop (`1440x900`) & Mobile (`390x844`) layout/overflow, loading/empty/error states, and a11y audited; findings compiled in `ADMIN_AUDIT_REPORT.md` | Browser QA screenshots + `ADMIN_AUDIT_REPORT.md` |
| **M10.5a: Batch 1 — Core Security, Status, Logic & Responsive Fixes** | `functions/api/admin/{roles,status,rbac}.js`, `functions/_lib/{data-source,postgres}.js`, `functions/_lib/repos/pending-org-repo.js`, `public/admin/index.html`, `public/js/admin/main.js`, `public/css/portal-admin.css` | Preview deploy only (`--branch dev`); 5 explicit guardrails (`ADM-01`, `ADM-02`, `ADM-04/05`, `ADM-15`, `ADM-16`) | All `P1` (`ADM-01`–`ADM-08`), `P2` (`ADM-10`–`ADM-21`), and `P3` (`ADM-24`, `ADM-26`, `ADM-27`) resolved; static/unit tests pass; deployed to `--branch dev` & verified by Independent QA Verifier (`flash`) | `audit-dom-ids.mjs` + `audit-esm-syntax.mjs` + `test-oauth-multirole.mjs` + `test-operational-logs-enhancements.mjs` + `uat-post-patch.mjs` + Preview QA (`--branch dev`) |
| **M10.5b: Batch 2 — Admin `VI / EN` i18n & `/docs/*.md` Refresh** *(Deferred until after M10.5a QA)* | `public/js/shared/i18n-admin.js`, `public/admin/index.html`, `public/js/admin/main.js`, `public/docs/{WEBHOOKS,SECURITY_AUTH,OVERVIEW,DATABASE_MAP,ENVIRONMENT_VARS,CHANGELOG}.md` | M10.5a QA passed | Full `/admin/` `VI / EN` i18n parity (`ADM-22`) & all `/docs/*.md` refreshed (`ADM-09`, `ADM-23`); deployed to `--branch dev` & verified | `audit-dom-ids.mjs` + `audit-esm-syntax.mjs` + Browser `VI / EN` & Docs QA (`--branch dev`) |

---

### M10.1: Operational Status & Diagnostics Audit (`#panelStatus` & `/api/admin/status`)
- [x] **Backend Status Logic (`functions/api/admin/status.js`)** — Audited; findings `ADM-03`, `ADM-04`, `ADM-10`, `ADM-12`, `ADM-25` logged in `ADMIN_AUDIT_REPORT.md`.
- [x] **Frontend Rendering (`public/js/admin/main.js` & `#panelStatus`)** — Audited; findings `ADM-04`, `ADM-05`, `ADM-11`, `ADM-25` logged in `ADMIN_AUDIT_REPORT.md`.

### M10.2: Admin Logic & API Contract Audit
- [x] **Authentication, Self-Lockout & RBAC Guard** — Verified `pdadmin` strictly blocked (`403`) across `/api/admin/*`; logged `ADM-01`, `ADM-02`, `ADM-13`, `ADM-24` in `ADMIN_AUDIT_REPORT.md`.
- [x] **Role Matrix, RBAC Policy, Pending Orgs, OAuth Settings & Logs** — Audited end-to-end + `test-oauth-multirole.mjs` (`39/39`) & `test-operational-logs-enhancements.mjs` (`19/19`); logged `ADM-14`–`ADM-17`, `ADM-26`.

### M10.3: Broken Views, Assets & Runtime Integrity Audit
- [x] **Asset & Doc Fetches + Docs Freshness** — Verified all 7 `/docs/*.md` + `/MAP_TABLE_PAGE_FUNCTION.md` return HTTP `200` on `dev`; logged `ADM-09`, `ADM-18`, `ADM-23` for stale docs & dead `loadArchitecture()`.
- [x] **Tab & Modal Integrity** — Audited all 9 panels & 4 modals statically + `audit-dom-ids.mjs` / `audit-esm-syntax.mjs`; live authenticated walkthrough on `dev` blocked by `AUTH_REQUIRED` (deferred to `M10.5` post-fix QA).

### M10.4: UI/UX, `VI / EN` i18n & Responsive Audit
- [x] **Design System, `VI / EN` i18n, Responsive (`1440x900` & `390x844`) & Report** — Audited and consolidated into `ADMIN_AUDIT_REPORT.md` (`ADM-06`–`ADM-08`, `ADM-19`–`ADM-22`, `ADM-27`). **HALTED** for user approval before `M10.5`.

---

### M10.5a: Batch 1 — Core Security, Status, Logic & Responsive Fixes (Preview `--branch dev` Only)

> **Scope:** `P1` (`ADM-01`–`ADM-08`), `P2` (`ADM-10`–`ADM-21`), `P3` (`ADM-24`, `ADM-26`, `ADM-27`). Do **not** deploy to `--branch production`.

#### Backend Guardrails & Fixes
- [x] **`ADM-01` (Anti-Self-Lockout — `functions/api/admin/roles.js`):** In `onRequestPost` and `onRequestDelete`, compare normalized `targetEmail` against the authenticated caller's email (`auth.session.email`); reject with HTTP `400` (`{ success: false, error: "Cannot remove or downgrade your own admin/super_user role." }`) if the caller attempts to delete their own row or remove `admin`/`super_user` from their own roles.
- [x] **`ADM-03`, `ADM-04`, `ADM-10`, `ADM-24` (Operational Status — `functions/api/admin/status.js`, `functions/_lib/data-source.js`):**
  - Update `summary.overall` in quick check (`deep=false`) to `"degraded"` when `psql === "not_configured"` (with active `psql` tables), `googleSheets === "missing_config"` (with active `gsheet` tables), `logs.ok === false`, or `emailOtpLogsResult.ok === false`.
  - Add `SYSTEM_SETTINGS` (`public.pdc_system_settings`) to `TABLES` in `functions/_lib/data-source.js`, and populate `components.sources` from `tables` (all active tables, not just 7).
  - Accept `role === "super_user"` in `status.js` fallback role check (`ADM-24`).
- [x] **`ADM-12` (Hyperdrive Pool Reuse — `functions/_lib/postgres.js`):** Update `testPostgresConnection(env)` to reuse the request-scoped `pg.Client` when inside `runWithRequestDb` (falling back to `withPostgresClient` only outside request context).
- [x] **`ADM-16` (Batch Reassign Guard — `functions/_lib/repos/pending-org-repo.js`):** Reject empty `traineeEmails: []` with a `400` validation error unless an explicit `reassignAllByOrg: true` flag is provided; validate `targetCompanyId` against `oce_industry_list` and check name-matched trainees before auto-verifying `pdc_pending_organizations`.
- [x] **`ADM-26` (RBAC Error Handling — `functions/api/admin/rbac.js`):** Wrap `onRequestPost` `saveRbacPolicy` in `try/catch` returning structured `500` JSON on DB failure.

#### Frontend Logic, Status, Broken Views & Responsive Fixes
- [x] **`ADM-01` & `ADM-02` (Auth & Self-Lockout UI — `public/js/admin/main.js`):**
  - Allow cookie-only `/api/auth/me` sessions to call `/api/admin/*` seamlessly via `credentials: "same-origin"` without requiring `localStorage` `pdhub_admin_token` or triggering `logoutAdmin()` in `loadStatus()` / `api()`.
  - Disable/guard self-demotion in `#editUserRoleModal` (`openEditUserModal` / `saveModalUserRoles`) and `removeRole()`/`doRemoveRole()` when `targetEmail === currentAdminEmail`.
  - Add `pdadmin` redirect alongside `report_viewer` in `submitAdminPin` & `finalizeAdminLogin` (`ADM-13`), and handle `DEBUG_TOKEN` cleanly across tabs (`ADM-26` via `sessionStorage` `pdhub_admin_debug_token` + `x-debug-token` propagation & `?debug=1` boot guard).
- [x] **`ADM-04`, `ADM-05`, `ADM-11` (Operational Status UI — `public/js/admin/main.js`):**
  - Label Brevo/GAS1/GAS2/Keepalive env-var checks honestly as `"Configured"` / `"Not configured"` (not `"Active: Yes"`) on quick check (`deep=false`).
  - Render a dedicated visual card for `data.deepChecks` (`postgresConnection`, `coreSpreadsheet`, `feedbackSpreadsheet`, `durationMs`, `error`).
  - Render `null` 24h KPI metrics as `"—"` (`warn`) instead of `"0"` (`ok`), expand small arrays/empty strings cleanly in `component()`, and wrap `renderTables()` in `overflow-x: auto`.
- [x] **`ADM-14`, `ADM-15`, `ADM-17`, `ADM-18`, `ADM-19`, `ADM-20` (Role Matrix, Modals & Dead Code — `public/js/admin/main.js`, `public/admin/index.html`):**
  - Clear `dataset.companyId`/`dataset.companyName` when typing in `#roleClientCompany`/`#modalRoleClientCompany`, and clear/populate `#modalRoleClientCompany` before `toggleModalClientOrg()` in `openEditUserModal`.
  - Replace broken `escapeHtml(val).replace(/'/g, "\\'")` inside inline `onclick="..."` with `data-*` attributes + delegated event listeners (or safe `JSON.stringify` encoding) across Role Matrix, company autocomplete, Pending Orgs, and Batch Reassign (`ADM-15`).
  - Fix `loadOAuthSettings()` `catch` block so errors show `"Error"` / `"Restricted"` badge instead of green `"Active"` (`ADM-17`).
  - Remove dead `loadArchitecture()` (`ADM-18`); replace native `alert()` in `doRemoveRole` / `executeBatchReassignment` with inline UI messages (`ADM-19`); preserve `<span data-i18n="common.profile">` inside `#profileBtn` (`ADM-20`).
- [x] **`ADM-06`, `ADM-07`, `ADM-08`, `ADM-19`, `ADM-21`, `ADM-26`, `ADM-27` (HTML, CSS & Mobile `390x844` — `public/admin/index.html`, `public/css/portal-admin.css`):**
  - Fix Domain 2 copy box in `panelOauth` to `https://pd-onestop.pages.dev` and merge duplicate `class` attributes on the 3 OAuth `<label>` elements (`ADM-06`).
  - Fix sticky collision between `#adminTopNav` and `.admin-nav` on mobile (`ADM-07`), collapse the 4 inline `1fr 1fr` grids to `1fr` on `< 768px` (`ADM-08`), update stale table overflow selectors in `portal-admin.css` to `#logRecent, #logEmailOtp, #pendingOrgsTable` (`ADM-21`), and replace `var(--line)` with `var(--pd-border)`.
  - Raise `#batchReassignOrgModal`, `#editPendingOrgModal`, `#setupPinModal` above `#portalSwitcherMenu` (`z-index: 10070+`), add `max-width: 92vw` & ESC close to `#setupPinModal`, and hide `#sortPendingOrgs_*` in `all_trainees` view (`ADM-19`, `ADM-26`, `ADM-27`).
- [x] **Verification & Preview Deploy (`M10.5a` Gate):**
  - Run `audit-dom-ids.mjs`, `audit-esm-syntax.mjs`, `test-oauth-multirole.mjs`, `test-operational-logs-enhancements.mjs`, and `uat-post-patch.mjs`.
  - Deploy to Preview (`npx wrangler pages deploy public --branch dev`) and run Independent QA Verifier (`flash`) on `https://dev.pd-onestop.pages.dev/admin/` (Desktop `1440x900` & Mobile `390x844`).

---

### M10.5b: Batch 2 — Admin `VI / EN` i18n & `/docs/*.md` Refresh
- [x] **`ADM-22` (Full `/admin/` `VI / EN` i18n Parity):** Expand `public/js/shared/i18n-admin.js` and add `data-i18n` attributes / `t()` calls across all 9 panels, 4 modals, and `public/js/admin/main.js` status/role/log strings.
- [x] **`ADM-09` & `ADM-23` (`/docs/*.md` Refresh):** Update `WEBHOOKS.md`, `SECURITY_AUTH.md`, `OVERVIEW.md`, `DATABASE_MAP.md`, `ENVIRONMENT_VARS.md`, and `CHANGELOG.md` with canonical `pd-onestop.centralhub.io.vn` URLs, `pdadmin`/`super_user`/Dynamic RBAC/OAuth SSO, `/api/auth/set-pin`, `pdc_system_settings`, `pdc_pending_organizations`, `system` log scope, and current env vars.
- [x] **Verification & Preview Deploy (`M10.5b` Gate):** Re-run `audit-dom-ids.mjs`, `audit-esm-syntax.mjs`, deploy `--branch dev`, and verify `VI / EN` toggle + `/docs/*.md` rendering in browser.

---

## M11: Public IP Whitelist Check-in Code Bypass (Branch `feat/checkin-ip-whitelist-bypass`)

> **Target Environment:** Preview only (`npx wrangler pages deploy public --project-name=pd-onestop --branch=dev` → `https://dev.pd-onestop.pages.dev`). Do **not** merge to `main` or deploy to `--branch production` until approved.

### Milestone Roadmap

| Milestone | Scope & Target Files | Inputs Confirmed | Definition of Done (DoD) | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **M11.1: Shared IP Whitelist Helper & Management API** | `[NEW]` `functions/_lib/checkin-ip-whitelist.js`, `[NEW]` `functions/api/report/ip-whitelist.js` | CIDR `/16`–`/32` (IPv4) & `/48`–`/128` (IPv6); `pdc_system_settings` key `checkin_ip_whitelist_v1` | Exact + CIDR matcher works in Edge runtime; `GET`/`POST`/`DELETE /api/report/ip-whitelist` enforces `pdadmin`/`admin`/`super_user` (`403` for `report_viewer`/`client`), logs to `pdc_app_logs` | `node --check` on both files |
| **M11.2: Server-Side Check-in Bypass Enforcement** | `[MODIFY]` `functions/api/trainee/checkin/data.js`, `functions/api/trainee/checkin/submit.js`, `functions/_lib/repos/checkin-repo.js` | Only `"industry"` / `"community"` section types eligible | `GET /data` returns `canBypassCode` + `bypassReason`; `POST /submit` independently re-verifies section type + `CF-Connecting-IP`, keeps `"checkin source" = 'self'`, logs `{ bypassedCode, ip }`, preserves `PDADMIN_PREVIEW_READONLY` | `node --check` + `Independent QA Verifier` static audit |
| **M11.3: `/report` Management UI & `/trainee/` 1-Tap UX** | `[MODIFY]` `public/report.html`, `public/css/portal-report.css`, `public/js/report/main.js`, `public/js/shared/i18n-report.js`, `public/js/trainee/main.js`, `public/js/shared/i18n-trainee.js` | 1-tap `Check-in Now (Wi-Fi)` button directly on active slot row with auto-fallback to 6-digit modal | Role-gated `#btnOpenIpWhitelist`, `#ipWhitelistModal`, delegated `.js-del-ipwl` listener, `#ipWhitelistDeleteModal` (`z-index: 1065`), `VI / EN` keys, 1-tap Wi-Fi check-in + 4G fallback | `audit-esm-syntax.mjs` + `audit-dom-ids.mjs` + `test-oauth-multirole.mjs` + `uat-post-patch.mjs` |
| **M11.4: Preview Deploy & Live UAT** | Preview branch `dev` (`993567b`) | Wrangler auth (`CLOUDFLARE_API_TOKEN` or interactive login) | Deployed to `https://dev.pd-onestop.pages.dev`; live `uat-post-patch.mjs` & browser QA pass | `npx wrangler pages deploy public --project-name=pd-onestop --branch=dev` + `UAT_BASE_URL=https://dev.pd-onestop.pages.dev node test-script/uat-post-patch.mjs` |

### Execution Checklist
- [x] **M11.1:** Create `functions/_lib/checkin-ip-whitelist.js` and `functions/api/report/ip-whitelist.js` (`node --check` passed).
- [x] **M11.2:** Update `functions/api/trainee/checkin/{data,submit}.js` and `functions/_lib/repos/checkin-repo.js` (`node --check` passed).
- [x] **M11.3:** Update `/report` IP Wi-Fi modal (`public/report.html`, `public/css/portal-report.css`, `public/js/report/main.js`, `public/js/shared/i18n-report.js`) and `/trainee/` 1-tap check-in + fallback (`public/js/trainee/main.js`, `public/js/shared/i18n-trainee.js`).
- [x] **Static/Unit QA & Commit (`993567b`):** `audit-esm-syntax.mjs` (`16/16`), `audit-dom-ids.mjs` (`122/122` on `report.html`, 0 chained deref errors), `test-oauth-multirole.mjs` (`39/39`), `uat-post-patch.mjs` (`9/9`), and `Independent QA Verifier` static audit passed; committed on `feat/checkin-ip-whitelist-bypass`.
- [x] **M11.4:** Preview deployed (`npx wrangler pages deploy public --project-name=pd-onestop --branch=dev` from `d284280` → `https://35135971.pd-onestop.pages.dev` / `https://dev.pd-onestop.pages.dev`), live `uat-post-patch.mjs` (`13/13` passed), live `/api/report/ip-whitelist` (`401`) & asset checks (`200`), and browser QA on `/report` & `/trainee/` (0 console/asset errors) passed. Awaiting user approval before merging to `main` and deploying `--branch=production`.
- [x] **M11.4.1 (No-Store IP Caching Fix + Refresh IP UI):** Added `NO_STORE_HEADERS` (`Cache-Control: no-store, no-cache, must-revalidate, max-age=0`, `Pragma: no-cache`, `Expires: 0`, `CDN-Cache-Control: no-store`) + `true-client-ip` fallback (`functions/_lib/security.js`, `functions/api/report/ip-whitelist.js`, `functions/api/trainee/checkin/data.js`), `#btnIpwlRefreshIp` / `refreshCurrentPublicIp()` in `/report`, `#btnRefreshCheckinIp` / `#checkinWifiStatus` / `refreshCheckinIpStatus()` in `/trainee/`, and VI/EN i18n keys (`public/js/shared/i18n-{report,trainee}.js`). Committed `96bae43`, deployed `--branch=dev` (`https://87c1dd84.pd-onestop.pages.dev` / `https://dev.pd-onestop.pages.dev`), and verified `audit-esm-syntax` (`16/16`), `audit-dom-ids` (`0` errors), `test-oauth-multirole` (`39/39`), `uat-post-patch.mjs` (`13/13`), `test-ip-whitelist-e2e.mjs` (`7/7`), and browser QA (`0` console/asset errors).
- [x] **M11.4.2 (CDN Cache-Control, `/js/*` Revalidation, `serverTime` & `ADM-26` `DEBUG_TOKEN` Cross-Tab Fix):** Added `Cloudflare-CDN-Cache-Control: no-store`, `cf-connecting-ipv6` fallback, `serverTime` + `ipSource`, `/js/*` `Cache-Control: no-cache, must-revalidate` (`public/_headers`), `...` loading state + `HH:mm:ss` timestamp in `#ipwlMsg` (`c71a487`), and `sessionStorage`-backed `x-debug-token` propagation across `/admin/` tabs (`ADM-26` in `public/js/admin/main.js`). Verified via live `curl -i` headers, all 6 automated scripts, and `/admin/` browser QA (`1440x900` & `390x844`).
- [x] **M11.4.3 (Check-in IP Bypass Detection, Desktop/Mobile UI Sync & VI/EN i18n — `fix/checkin-ip-bypass-detection` → `main`):** Sequentialized `getSectionPsql` + `getCheckinIpWhitelist` on request `pg.Client` (`data.js`, `submit.js`), broadened `Industry`/`Community` matching (`checkin-ip-whitelist.js`), added `getSystemSetting` error logging (`system-settings-repo.js`), removed `#checkinWifiStatus` / `#btnRefreshCheckinIp` in favor of unified `#checkinWhitelistBadge` (`Whitelist` with `text-nowrap`), shortened 1-tap button to `Điểm danh ngay` / `Check-in Now`, and wired `data-i18n` across check-in detail UI (`public/js/trainee/main.js`, `public/js/shared/i18n-trainee.js`). Merged into `main`, deployed `--branch=production` (`https://f20cc3a4.pd-onestop.pages.dev` / `https://pd-onestop.pages.dev`), and verified live `/api/health` (`200`), `test-ip-whitelist-e2e.mjs` (`9/9`), and `uat-post-patch.mjs` (`14/14`).


