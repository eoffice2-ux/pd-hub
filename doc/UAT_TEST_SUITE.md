# PD One-Stop Hub — Post-Patch UAT Test Suite (M6)

> Comprehensive User Acceptance Testing specification covering all 5 UIs (`/`, `/trainee`, `/client`, `/report`, `/admin`), all 5 RBAC roles (`trainee`, `client`, `report_viewer`, `admin`, `super_user`), M5.1–M5.4 security/performance/logic/UI fixes, edge cases, and production guardrails.
>
> **Executable Test Runner:** `node test-script/uat-post-patch.mjs` (unit/integration checks) and `UAT_BASE_URL=http://127.0.0.1:8788 node test-script/uat-post-patch.mjs` (live HTTP assertions against local Cloudflare Pages dev).

---

## 1. Scope & Test Matrix

| Dimension | Covered Targets |
| --- | --- |
| **Portals (5 UIs)** | `/` (Home), `/trainee` (`/trainee/index.html`), `/client` (`/client/index.html`), `/report` (`/report.html`), `/admin` (`/admin/index.html`) |
| **RBAC Roles (5 Roles)** | `trainee`, `client`, `report_viewer`, `admin`, `super_user` |
| **Auth Flows** | Email OTP (`send-otp`, `verify-otp`), 4-digit PIN (`verify`, `verify-pin`, `set-pin`), Google & Microsoft OAuth (`oauth/login`, `oauth/callback`), cross-portal navigation (`portal-switcher.js`) |
| **Executable Scripts** | `audit-esm-syntax.mjs`, `audit-dom-ids.mjs`, `uat-post-patch.mjs`, plus 8 `test-*.mjs` regression suites |

---

## 2. Security & Auth UAT Cases (`UAT-SEC-*`)

| ID | Precondition & Action | Expected Result |
| --- | --- | --- |
| `UAT-SEC-01` | Production env (`ENABLE_DEBUG_ENDPOINTS` unset or `"false"`). Call `GET /api/debug/env`, `/api/debug/db`, `/api/debug/dump`. | All `/api/debug/*` routes return **HTTP 404** (`functions/api/debug/_middleware.js`). Deleted endpoints (`dump`, `email-logs`, `schema`) stay unreachable. |
| `UAT-SEC-02` | Call `POST /api/auth/send-otp` or `POST /api/auth/verify-otp` with `scope: "all"` or `scope: "admin"`. | Rejected with **HTTP 400** (`Invalid OTP scope. Allowed scopes: client, trainee.`). Admin OTP uses `/api/admin/*`. |
| `UAT-SEC-03` | Call `POST /api/trainee/pin/verify` with malformed PIN (`"12"`, `"abcd"`, `""`). | Rejected with **HTTP 400** (`PIN must be exactly 4 digits.`). Valid `4`-digit mismatch triggers rate-limit tracking after 5 failures / 15m. |
| `UAT-SEC-04` | Call `issueSessionToken()` / `signHmacPayload()` in production mode (`DB_MODE != "mock"` or `HYPERDRIVE` present) with empty `API_SESSION_SECRET`. | Throws / fails closed (`Server misconfiguration: API_SESSION_SECRET is required.`). Tampered tokens return `{ ok: false }`. |
| `UAT-SEC-05` | Inspect OAuth callback response (`functions/api/auth/oauth/callback.js`) and all files under `public/`. | Server sets `pd_session=...; HttpOnly; SameSite=Lax` (and `Secure` on HTTPS). Zero `document.cookie` reads exist anywhere in `public/` (`portal-switcher.js` only writes `max-age=0` on logout). |
| `UAT-SEC-06` | Unauthenticated requests to `/api/admin/roles`, `/api/admin/status`, `/api/report/report-data`. | Return **HTTP 401/403**. When authenticated, `GET /api/admin/roles` strips plaintext `pin` fields. |
| `UAT-SEC-07` | Render markdown docs containing `<script>`, `<iframe src=...>`, `onclick=...`, or `javascript:` URLs in `/admin`; render trainee/client data with `<img onerror=...>`. | `sanitizeMarkdownHtml()` strips active tags/handlers/URIs; `escapeHtml()` encodes dynamic strings; `mermaid` initializes with `securityLevel: "strict"`. |

---

## 3. Portal UI, Modularization & Accessibility UAT Cases (`UAT-UI-*`)

| ID | Portal & Test Steps | Expected Result |
| --- | --- | --- |
| `UAT-UI-01` | Load `/`, `/trainee`, `/client`, `/report`, `/admin` and all `/css/portal-*.css` + `/js/*/main.js` + `/js/shared/*.js` assets. | HTTP **200**, valid UTF-8 Vietnamese/English text, zero JS module syntax errors (`audit-esm-syntax.mjs`), zero missing DOM dereferences (`audit-dom-ids.mjs`). |
| `UAT-UI-02` | Inspect `/admin` initial `<head>` and switch to `Docs` / `Versions` tab. | `marked`, `prismjs`, and `mermaid` are NOT loaded in initial `<head>`; `ensureDocsAssets()` lazy-loads them only when `docs` or `versions` tab opens; `showTab("roles")` calls `loadRoles()` once. |
| `UAT-UI-03` | Test `/trainee` & `/client` mobile viewport (~390px wide) and sticky sub-nav scroll. | `#mainNav` sticks cleanly at `top: 64px` below `.pd-oce-header` without overlap; `#navItems.d-none` stays hidden until login. |
| `UAT-UI-04` | Test OTP/Refresh handlers (`requestOTP`, `submitOTP` in `/trainee`, `refreshClassDetail` in `/report`) in strict ES module mode. | No `ReferenceError: event is not defined`; buttons show loading states cleanly via explicit `btnEl` parameter. |
| `UAT-UI-05` | Open `#orgDisambiguationModal` (`/trainee`), `#editUserRoleModal` / `#batchReassignOrgModal` / `#editPendingOrgModal` (`/admin`), or portal switcher menu (`portal-switcher.js`) and press `Escape`. | Modals expose `role="dialog" aria-modal="true"` and close on `Escape` when open without side-effects when hidden. |
| `UAT-UI-06` | Trigger `loadCatalog()` / `loadHistory()` error state on `/trainee`. | Shows spinner while fetching and renders an inline error banner with working **Retry** button on failure. |
| `UAT-UI-07` | Open Class Detail Modal in `/report`, switch to `Report` tab, and invoke `printClassReport()`. | `.modal-dialog-scrollable` scrolls cleanly; status filter matches `"đang mở"`; print iframe renders A4 columns (`col-12` before `col-md-5`/`col-md-7`), `'Be Vietnam Pro'` font, expanded quotes, subtle badges, and cleans up via `onafterprint`. |

---

## 4. Feature Logic, Performance & DB UAT Cases (`UAT-LOG-*` / `UAT-DB-*`)

| ID | Module / Endpoint | Expected Result |
| --- | --- | --- |
| `UAT-LOG-01` | Concurrent / last-seat course registration (`registration-repo.js`). | Wrapped in `withPostgresTransaction` with `SELECT ... FOR UPDATE`; excludes `'withdrawn'` rows from seat counts, active courses, check-ins, feedback, and reports. |
| `UAT-LOG-02` | Feedback survey aggregation (`feedback-aggregator.js`) with options containing commas (e.g., `"Leadership, Management; Communication"`). | `parseMultiAnswerTokens` does NOT split on internal commas; scale average and NPS score (`Promoters% - Detractors%`) compute accurately. |
| `UAT-LOG-03` | Trainee classification (`trainee-classification.js`) and date parsing (`repo-utils.js`). | Correctly classifies EIU student emails (`Student`), non-student `@eiu.edu.vn` (`Staff`), and external domains (`Industry`); parses UTC+7 dates consistently. |
| `UAT-LOG-04` | Calendar `.ics` generation (`ics-builder.js`) & registration mailer (`registration-mailer.js`). | Produces valid RFC 5545 `VCALENDAR` / `VEVENT` output and valid UTF-8 base64 (`buildIcsBase64`). |
| `UAT-LOG-05` | Organization `pd_id` creation (`register-pending.js`) with Vietnamese diacritics vs ASCII near-collisions. | Uses full UTF-8 FNV-1a hash + suffix check so distinct diacritic names never collide onto identical `pd_*` IDs; client `"Completed"`/`"Closed"` inquiries reject edits with HTTP `409`. |
| `UAT-DB-01` | Hyperdrive per-request pooling (`postgres.js`) & index migration (`sql_migrations/010_add_performance_indexes.sql`). | One request-scoped `pg.Client` per invocation with `context.waitUntil(client.end())`; zero runtime DDL in hot paths; 20 non-destructive `CONCURRENTLY` index statements ready for DBA run. |

---

## 5. Edge Cases & Manual Sign-off Checklist

- [ ] Empty/whitespace email, invalid OTP (`< 6` digits), invalid PIN (`!= 4` digits) rejected cleanly with clear messages.
- [ ] Double-click prevention verified on login OTP, PIN submit, catalog reload, and batch org reassignment buttons.
- [ ] Direct navigation via `/report`, `/report/`, `/trainee`, `/client`, `/admin` resolves HTTP `200` via `_redirects`.
- [ ] Cross-portal OAuth redirect loop (`client` role-denied redirects with `?access_denied=1` and displays non-breaking error banner).

---

## 6. M7 Unified Hub, Dynamic RBAC & Classroom Operations (`UAT-M7-*`)

| ID | Scope & Action | Expected Result |
| --- | --- | --- |
| `UAT-M7-01` | Unauthenticated visit to `/`, `/trainee/`, `/client/`, `/report`, `/admin/`. | `/` displays centered unified login card (`#hubAuthCard`) with no Staff/Admin cards; sub-portals redirect to `/?next=...` (`?local_login=1` fallback preserved on `/admin` and `/report`). |
| `UAT-M7-02` | `GET /api/auth/me` with `pdadmin` vs `admin` session. | `pdadmin` receives `canAccessAdmin: false` and is blocked (`403`) from `/api/admin/rbac` & `/admin`. |
| `UAT-M7-03` | Toggle `pdadmin` permissions in `/admin` RBAC tab (`POST /api/admin/rbac`). | Policy persists in `pdc_system_settings` (`rbac_permissions_v1`); `super_user`/`admin` remain locked `true` (anti-lockout). |
| `UAT-M7-04` | `pdadmin` calls `POST /api/report/business-roles` to assign `admin`/`pdadmin` or modify privileged accounts. | Rejected with **HTTP 403** (anti-escalation). Assigning `client` or `report_viewer` succeeds when `assign_business_roles` is enabled. |
| `UAT-M7-05` | Staff operations in `/report` (`trainee-profile`, `register-on-behalf`, `assisted-checkin`, `feedback-reminder`) & Universal QR (`public/js/shared/qr.js`). | Controls strictly gated on live `permissions`; `register-on-behalf` supports `overrideCapacity`/`overrideWindow`; `assisted-checkin` logs `assisted_by` in `pdc_app_logs`; `feedback-reminder` logs `feedback_reminder_sent` and surfaces `"Đã nhắc lúc..."`. |
