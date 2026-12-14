# PD One-Stop Hub — M1–M4 Comprehensive Audit Report

> **Audit Date:** 2026-12-14  
> **Baseline:** Commit `e52fd4ce` (`main` == `origin/main` == `https://pd-onestop.pages.dev` verified 100% parity pre-audit)  
> **Scope:** All backend endpoints (`functions/`), all 5 UI portals + shared assets (`public/`), live read-only PostgreSQL (`centralhub`, PG 17.11) schema & indexes, and `wrangler.toml`.  
> **Security Hygiene:** Raw secrets/credentials are never printed in this report; see gitignored `credential.md` (maintained non-destructively, zero rotation).

---

## 1. Executive Scorecard

| Dimension | Grade | Key Risk Summary |
|---|---|---|
| **Security (M1)** | **D (Critical Gaps)** | `scope: "all"` OTP bypass grants admin/client access; 3 unauthenticated `/api/debug/*` routes (`dump.js`, `email-logs.js`, `schema.js`); fail-open `DEBUG_TOKEN`; `APPSHEET_WEBHOOK_SECRET` exposed in `public/docs/WEBHOOKS.md`; OAuth `state`/open-redirect; empty-PIN `"0000"` bypass; widespread `innerHTML` XSS. |
| **Performance & DB (M2)** | **D+ (High Churn)** | Per-query `pg.Client` connect/end (10–81 connections/request); severe N+1 loops (`history`, `sections`, `forms`); 9 unbounded `SELECT *` scans in `/api/report/*`; **zero secondary indexes** on all 24 PD Hub tables; runtime `ALTER TABLE` on hot GET routes; 113–181 KB HTML pages + `mermaid` blocking `<head>` + `MutationObserver` on `document.body`. |
| **Feature Logic (M3)** | **C- (Race & Data Bugs)** | Non-atomic course registration (overbooking race + withdrawn rows still active); non-atomic feedback submit (orphaned header locks out retries); client inquiry status/audit fields stripped in PSQL mode; check-in code leaked in `GET /api/trainee/checkin/data`; UTC+7 date-shift bugs; 98% of `trainee-gsheet.js` (1,678 lines) is dead code. |
| **UI/UX & A11y (M4)** | **C (Polish & Spec Drift)** | `#formsModal` white-on-white title; `#navItems` `!important` defeats `.d-none` new-user gate; mobile sticky nav clipped behind 64px header; `/report` A4 print 40/60 grid broken by `.col-12` cascade; undefined `.pd-oce-hero`/`.text-light-muted`; missing `<label for>`/landmarks/ARIA across all 5 UIs. |
| **Maintainability** | **D (Monolithic)** | 4 HTML monoliths (`trainee` 4,273L, `admin` 4,143L, `report` 3,565L, `client` 2,921L) + `trainee-gsheet.js` (1,678L) + duplicated helpers across all 5 pages. |

---

## 2. Live PostgreSQL Schema & Index Audit Summary (`readonly_user` @ `45.119.82.37:8123/centralhub`)

Inspected live PostgreSQL 17.11 (`centralhub`):
- **Row Volume Highlights (24 PD Hub tables):** `pdc_app_logs` (6,109 rows / 2.16 MB), `oce_industry_contact_list` (1,610 rows), `pdc_fb_responses` (1,417 rows), `temp_otp` (539 rows), `pdc_section attendee management` (419 rows), `pdc_logistic_log` (400 rows), `pdc_trainee general profile` (352 rows), `pdc_section checkin log` (273 rows), `pdc_fb_submissions` (137 rows), `pdc_email_log` (100 rows), `oce_industry_list` (59 rows), `pdc_pending_organizations` (30 rows).
- **Critical Index Finding:** Every single PD Hub table (`pdc_*`, `temp_otp`, `oce_industry_list`, `oce_industry_contact_list`) has **ONLY its Primary Key (`_pkey`)**! There are **0 secondary indexes** and **0 expression indexes** on `LOWER(TRIM("trainee email"))`, `LOWER(TRIM("section id"))`, `pdc_app_logs("timestamp")`, or trigram indexes on `oce_industry_list`.
- **Settings Isolation:** `readonly_user` properly receives `permission denied for table pdc_system_settings`.

---

## 3. Consolidated Findings — P0 (Critical)

| ID | Track | Issue | Exact Locations | Recommended Fix |
|---|---|---|---|---|
| **P0-1** | Security / Logic | **Privilege Escalation via `scope: "all"` in Public Auth:** `/api/auth/send-otp` & `verify-otp` accept `scope: "all"`, skip role checks, and issue tokens accepted by `requireClientSession`, `requireReportSession`, and `requireAdminSession`. | `functions/api/auth/send-otp.js:12-36`, `verify-otp.js:13-56`, `functions/_lib/security.js:72-100,134-158` | Restrict `/api/auth/*` to `["trainee", "client"]` only; remove `"all"` from `issueSessionToken` and `requireSessionScope`. |
| **P0-2** | Security | **Unauthenticated Debug Endpoints & Fail-Open `DEBUG_TOKEN`:** `dump.js`, `email-logs.js`, `schema.js` have zero auth and dump PII + plaintext PINs; `requireDebugToken` returns `{ ok: true }` when `DEBUG_TOKEN` is unset; `migrate-final-tables.js` allows `GET`-based DB overwrites. | `functions/api/debug/dump.js:1-9`, `email-logs.js:1-11`, `schema.js:1-9`, `migrate-final-tables.js:73-110`, `functions/_lib/security.js:33-37` | Disable/remove all `/api/debug/*` routes in production (return HTTP 404 via `functions/api/debug/_middleware.js` unless local dev flag set); make `requireDebugToken` fail closed. |
| **P0-3** | Security | **Live `APPSHEET_WEBHOOK_SECRET` Published in Static Docs:** Served publicly to anyone on the internet. | `public/docs/WEBHOOKS.md:41,62,91,106`, `wrangler.toml:33` | Replace value in `public/docs/WEBHOOKS.md` with `<APPSHEET_WEBHOOK_SECRET>` placeholder; move secret vars out of `[vars]` when ready. |
| **P0-4** | Security | **OAuth `state` Forgery, CSRF & Open Redirect:** Unsigned base64 `state`, unchecked `nonce`, and unvalidated `state.origin` passed to `Response.redirect` & `window.location.replace`. | `functions/api/auth/oauth/login.js:35-42`, `callback.js:35-57,262,284` | HMAC-sign `state`, bind `nonce` to `HttpOnly; SameSite=Lax` cookie, and validate `origin` against an explicit domain allowlist. |
| **P0-5** | Security | **Hardcoded HMAC Dev Fallback Secret & Empty-PIN `"0000"` Bypass:** Missing `API_SESSION_SECRET` falls back to a public constant; `trainee/pin/verify.js` skips `/^\d{4}$/` check so `""` pads to `"0000"`; 4-digit PINs stored plaintext & unthrottled. | `functions/_lib/security.js:266`, `otp.js:275`, `functions/api/trainee/pin/verify.js:42`, `trainee-profile-repo.js:26` | Fail closed if `API_SESSION_SECRET` is empty; enforce `/^\d{4}$/` before PIN lookup; hash PINs + add per-email/IP rate limiting. |
| **P0-6** | Security / UI | **Widespread DOM XSS & Non-`HttpOnly` Session Exposure:** Unescaped `innerHTML` and inline `onclick` string interpolation across `trainee`, `client`, `admin` (`marked.parse` without DOMPurify), and `report`; `pd_session` cookie lacks `HttpOnly`. | `public/trainee/index.html:2302,2826-2847,3258,4170`, `public/client/index.html:1424,2375`, `public/admin/index.html:2012,2450`, `public/report.html:1925`, `oauth/callback.js:257,270` | Escape all dynamic values via `escapeHtml()`, validate `https?://` on links, sanitize `marked.parse` with DOMPurify, replace inline `onclick` strings with `data-*` + `addEventListener`, remove implicit `event` reads (`trainee:1805,1859`, `report:2499`). |
| **P0-7** | Perf / DB | **Per-Query `pg.Client` Churn & Severe N+1 Loops:** `queryPostgres` connects/closes a fresh `pg.Client` per SQL query (up to 81 connections on `GET /api/trainee/history`, `2+K` on `/sections`, `6+Q` on feedback submit) with blocking `await client.end()`. | `functions/_lib/postgres.js:43-65`, `registration-repo.js:166-232`, `section-repo.js:46-163`, `feedback-repo.js:62-216` | Add request-scoped DB client reuse + `context.waitUntil(client.end())`; replace loops with SQL `JOIN` / `ANY($1::text[])` / `GROUP BY` / batch `INSERT`. |
| **P0-8** | Perf / DB | **Unbounded `SELECT *` Full-Table Scans in Reports:** `report-data.js` loads 9 full tables (`SELECT *`) and `feedback-summary.js` loads 5 full tables into Worker memory regardless of `?sectionId=`. | `functions/api/report/report-data.js:41-61,517-539`, `feedback-summary.js:42,78-83,504-518` | Push `sectionId` filters and `GROUP BY` aggregations down to PostgreSQL; remove stale `GOOGLE_SHEET_ID_CORE` guard in PSQL mode; remove pretty-print `JSON.stringify(..., 2)`. |
| **P0-9** | Feature Logic | **Non-Atomic Course Registration & Withdrawn-Row Bugs:** Capacity check & `INSERT` run on separate connections without `FOR UPDATE` (overbooking race); `'withdrawn'` rows are not filtered out, blocking re-registration and enabling withdrawn trainees to check in/submit surveys. | `functions/_lib/repos/registration-repo.js:23-93,142-150`, `section-repo.js:23-28`, `checkin-repo.js:134,166` | Wrap PSQL registration in `BEGIN ... SELECT ... FOR UPDATE ... INSERT ... ON CONFLICT ... COMMIT`; exclude `'withdrawn'` consistently across registration, active sections, check-in, feedback, and reports. |
| **P0-10** | Feature Logic | **Non-Atomic Feedback Submit & Client Inquiry Status Stripping:** `FB_SUBMISSIONS` commits before response `INSERT` loop (partial failure locks out retry); `updateClientInquiryPsql` strips `"inquiry status"`, `"inquiry completed datetime"`, `"inquiry completed by"` set by `inquiry/update.js`. | `functions/_lib/repos/feedback-repo.js:185-200`, `functions/_lib/repos/client-repo.js:163-175`, `functions/api/client/inquiry/update.js:70-80` | Wrap feedback submission header + batch responses in single SQL transaction; allow system-controlled status/audit fields in `updateClientInquiryPsql` and guard closed states. |
| **P0-11** | Feature Logic | **Check-In Secret Code Leaked to Trainee Browser:** `GET /api/trainee/checkin/data` returns raw `plans` rows including `"checkin code"`. | `functions/_lib/repos/checkin-repo.js:5-11`, `functions/api/trainee/checkin/data.js:60-65` | Explicitly omit `"checkin code"` / `"checkin_code"` from `/api/trainee/checkin/data` response in both PSQL and GSheet paths. |
| **P0-12** | UI / UX | **Broken Trainee Gate, Invisible Modal Title, Clipped Mobile Nav, & Broken Print Grid:** `#navItems` `!important` defeats `.d-none` new-user gate; `.modal-header h5` forces white text on white `#formsModal`; sticky sub-nav slides behind 64px header; `/report` print `.col-12` overrides `.col-md-5`/`.col-md-7` and omits FA/Be Vietnam Pro/hidden quotes. | `public/oce-theme.css:87-94,97-104,351-353`, `public/trainee/index.html:343-356,971-980,2011`, `public/client/index.html:253-259`, `public/admin/index.html:311-317,493-499`, `public/report.html:3038,3198,3337-3416` | Fix CSS specificity (`#navItems.d-none`, `.modal-header.bg-white .modal-title`), offset sticky sub-navs (`top: 64px`) or unstick inside scroll, fix A4 print CSS order + load fonts/icons + expand all quotes on print + `onafterprint` cleanup. |

---

## 4. Consolidated Findings — P1 (High) & P2 (Medium/Low)

### Security & Auth (P1/P2)
- **P1-S1:** No server-side rate limiting on OTP send/verify (`otp.js`, `send-otp.js`, `verify-otp.js`) or PIN verify; `temp_otp` allows unlimited concurrent active OTPs without failed-attempt counter.
- **P1-S2:** Plaintext OTPs written to `pdc_email_log` (`otp.js:220`, `email-log-repo.js:34-36`) and returned in `/api/admin/status`; `GET /api/admin/roles` returns plaintext `"pin"` (`user-roles.js:305,312`).
- **P1-S3:** Shared `"EIU"` client profile update IDOR (`client/profile/update.js:38-45` allows any `@eiu.edu.vn` client user to overwrite the shared `EIU` row).
- **P1-S4:** Missing security headers (`Content-Security-Policy`, `HSTS`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`) in `public/_headers`.
- **P2-S1:** Non-constant-time token/webhook comparisons (`security.js:46,246`, webhooks, keepalive); secrets accepted via URL query params; unauthenticated `/api/log/access` log flooding; role enumeration on `access-type`; unescaped HTML in webhook email templates; Google OAuth `email_verified` unchecked.

### Performance & PostgreSQL (P1/P2)
- **P1-P1:** Missing expression indexes (`LOWER(TRIM("col"))`) and trigram indexes (`pg_trgm` for `ILIKE '%...%'`), plus universal `SELECT *` in `psql-adapter.js`.
- **P1-P2:** Runtime `ALTER TABLE` / `CREATE TABLE` DDL executed on hot `GET` routes (`user-roles.js:296-301`, `pending-orgs.js:29-33`, `otp.js:47-56`, `email-log-repo.js:19-46`).
- **P1-P3:** Duplicate `getUserInfo` + `getUserRoles` calls per auth request; duplicate `loadRoles()` call (`public/admin/index.html:1972,1992`); synchronous `/api/log/access` awaiting DB insert.
- **P1-P4:** Monolithic HTML payloads (113–181 KB), synchronous `<script>` tags (`mermaid` ~2.7 MB, `prism`, `marked`) blocking `<head>` in `admin/index.html:632-636`, global `MutationObserver` scanning `document.body` on every DOM change across all 5 pages, and suboptimal `_headers` (`no-store` blocking `bfcache`/`304`, `s-maxage=15` on auth endpoints without `Vary: Authorization`).
- **P2-P1:** Dead `POST /api/trainee/organizations/prewarm` call on first login; `/* bypass=... */` SQL cache-busting; uncached Google Sheets OAuth JWT minting.

### Feature Logic & Edge Cases (P1/P2)
- **P1-L1:** UTC+7 date-parsing & storage bugs: `parsePsqlVietnamDate` (`repo-utils.js:78-91`) shifts `TIMESTAMPTZ` `-7h`, `feedback-repo.js` omits `isEndDate=true`, `buildCheckinTimeWindowPsql` (`checkin-repo.js:57-99`) breaks on `Date`/`DD/MM/YYYY`/`AM-PM`, `nowVietnamLocal()` written into `TIMESTAMPTZ` causes +7h/+14h drift, and `report-data.js:456-515` shifts slot expirations by 7h.
- **P1-L2:** Feedback math & status bugs: `feedback-repo.js` ignores `form.is_active` and hardcodes `"id"` instead of `"mapping_id"`; `feedback-summary.js` splits checkbox answers on commas (`"Leadership, Management"`), counts invalid numbers in `answeredCount` (skewing NPS), and forces 1–3/1–4 scales to 5.
- **P1-L3:** Leading-zero PIN mismatch in GSheet (`user-roles.js:480,548`), org diacritic `pd_id` collisions (`register-pending.js:6-14`), duplicate row fan-out in `listPendingOrgs` (`pending-org-repo.js:58-60`), and non-transactional partial org reassignment.
- **P1-L4:** Client profile/trainees resolution precedence mismatch (`client-repo.js:15-59` vs `123-131`), silent no-op `updateClientProfilePsql` on virtual profiles, case-sensitive `getClientInquiriesPsql`, over-broad `includes()` EIU dept filter, and `registration-mailer.js` reading wrong field names (`"full name"` vs `"trainee full name"`).
- **P2-L1:** `checkin/submit.js` defaults `dryRun` to `true` (`__dryRun !== false` — wait: verify runtime behavior carefully in M5!); `trainee-gsheet.js` has ~1,650 lines (98%) of dead legacy GSheet code while only `getUserType()` is used in production.

### UI/UX & Accessibility (P1/P2)
- **P1-U1:** `.pd-oce-hero` & `.text-light-muted` undefined across 4 portals; Font Awesome 6 used instead of Phosphor Icons (`OCE_DESIGN_SYSTEM.md`); em-dashes in `client/index.html`; `admin/index.html` uses Bootstrap `bg-*-subtle` classes without loading Bootstrap CSS, has unstacked inline `1fr 1fr` grids, and `button { width: 100% }` on `<=560px` breaks close/table buttons.
- **P1-U2:** `#catalogList > div:nth-child(odd) { grid-column: span 7 }` (`oce-theme.css:439-447`) shrinks empty-state banner to 7/12 columns; footer logo forced to `96px` vs `48px` spec; double borders on `.card`s.
- **P1-U3:** WCAG 2.1 gaps across all 5 portals: missing `lang`/`<title>`/`<main>`/`<h1>` on `trainee` & `client`; missing `<label for>` on inputs; unfocusable `<a>` tabs & clickable `<div>` cards; custom modals lacking `role="dialog"` / `aria-modal` / Escape / focus trap.
- **P1-U4:** `loadCatalog`/`loadHistory` lack loading skeletons and error retry UI; `client` form submits don't disable submit buttons directly.
- **P2-U1:** `"dang m?"` encoding typo in `report.html:1814,1918`; mixed EN/VI copy in `trainee` & `admin`; missing `/report -> /report.html 200` in `_redirects`; `table { display: block }` conflict at `<=576px`.

---

## 5. M5 Codebase Split Blueprint (Zero-Build Native ES Modules + Backend Domain Modules)

### Frontend (`public/` — Zero-Build Native ES Modules)
- **Shared CSS (`public/css/`):** `oce-theme.css`, `components.css` (toast, loader, modals, view-pane), `dev-theme.css`, `portal-home.css`, `portal-app.css`, `portal-report.css` (with fixed A4 `@media print`), `portal-admin.css`.
- **Shared JS (`public/js/shared/`):** `dom.js` (`escapeHtml`, `$`, safe modal helpers), `api.js` (Bearer fetch + 401 handling), `auth-storage.js`, `ui-feedback.js`, `otp-timer.js`, `date-utils.js`, `csv-export.js`, `scroll-reveal.js`, `access-log.js`, `portal-switcher.js`.
- **Portal JS Modules (`public/js/<portal>/`):**
  - `trainee/`: `main.js`, `api-bridge.js`, `auth.js`, `profile.js`, `catalog.js`, `history.js`, `checkin-forms.js`
  - `client/`: `main.js`, `auth.js`, `trainees.js`, `inquiries.js`, `profile.js`
  - `report/`: `main.js`, `auth.js`, `dashboard.js`, `detail-modal.js`, `report-tab.js`, `print-report.js`
  - `admin/`: `main.js`, `auth.js`, `status-logs.js`, `roles.js`, `oauth.js`, `docs.js`, `pending-orgs.js`
- **Test Compatibility Update:** Update `test-script/audit-dom-ids.mjs` and static syntax tests to scan `public/js/**/*.js` + HTML DOM IDs cleanly.

### Backend (`functions/`)
- **Disable `/api/debug/*` in Production:** Add `functions/api/debug/_middleware.js` returning HTTP `404` unless `env.ENABLE_DEBUG_ENDPOINTS === "true"` + fail-closed `requireDebugToken` + delete `dump.js`, `email-logs.js`, `schema.js`.
- **Request-Scoped Postgres Helper (`functions/_lib/postgres.js`):** Reuse one `pg.Client` per HTTP request with `context.waitUntil(client.end())` and transactional `withPostgresTransaction(env, fn)`.
- **Domain Splits:**
  - `trainee-gsheet.js` (1,678L) &rarr; `functions/_lib/domain/trainee-classification.js` (`getUserType`) + `functions/_lib/legacy/trainee-gsheet-fallback.js` (or prune dead GSheet functions if approved).
  - `client-repo.js` (640L) &rarr; `client-access-repo.js`, `client-inquiry-repo.js`, `client-trainee-analytics-repo.js`.
  - `user-roles.js` (597L) &rarr; `auth/rbac-service.js` + `auth/pin-service.js` (remove duplicate `_getToken` JWT signer).
  - `report-data.js` (544L) & `feedback-summary.js` (523L) &rarr; `repos/report-repo.js`, `repos/feedback-analytics-repo.js`, `domain/feedback-aggregator.js` + thin HTTP handlers.

---

## 6. Recommended M5 Execution Scope (For User Approval)

1. **M5.1 — P0 Security & Auth Hardening:** Fix `scope: "all"` privilege escalation, disable `/api/debug/*` in production, fix OAuth `state`/open-redirect, remove HMAC fallback secret, enforce `/^\d{4}$/` + rate-limiting on PIN/OTP, sanitize `public/docs/WEBHOOKS.md`, add security headers to `public/_headers`, fix XSS sinks.
2. **M5.2 — P0/P1 Performance & SQL/Hyperdrive Fixes:** Request-scoped Postgres client reuse + `ctx.waitUntil`, eliminate N+1 loops & full-table `SELECT *` scans in `/trainee/*` and `/report/*`, remove runtime `ALTER TABLE` DDL from request paths, generate a safe non-destructive SQL index migration script (`sql_migrations/`) for review.
3. **M5.3 — P0/P1 Feature Logic Fixes & Backend Split:** Transactional seat locking (`FOR UPDATE`) + `'withdrawn'` exclusion, transactional feedback submission, fix `updateClientInquiryPsql` status/audit fields, strip `"checkin code"` from `/api/trainee/checkin/data`, fix UTC+7 date parsing & feedback math, split `trainee-gsheet.js`, `client-repo.js`, `user-roles.js`, `report-data.js`, `feedback-summary.js`.
4. **M5.4 — Frontend ES Module Split & P0/P1 UI/UX Fixes:** Extract shared CSS/JS & portal ES modules across all 5 UIs; fix `#navItems` gate, `#formsModal` white-on-white title, mobile sticky nav overlap, `/report` A4 print layout, lazy-load `mermaid`/`prism`/`marked`, remove global `MutationObserver`, fix a11y/loading states, update `audit-dom-ids.mjs` & static test scripts.
