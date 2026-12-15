# Admin Portal Deep Audit Report (`/admin/`)

> **Branch:** `feat/unified-hub-and-classroom-ops`  
> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Preview Target:** `https://dev.pd-onestop.pages.dev/admin/`  
> **Audit Mode:** Read-Only (`M10.1–M10.4`) — **No application code modified.**

---

## Executive Summary & Verification Coverage

| Check | Result | Notes |
| :--- | :--- | :--- |
| `node test-script/audit-dom-ids.mjs` | **PASS** | `0` unhandled chained dereferences across `public/admin/index.html` (`108` static IDs; `architectureContent` dynamic) |
| `node test-script/audit-esm-syntax.mjs` | **PASS** | `16 passed, 0 failed` |
| `node test-script/test-oauth-multirole.mjs` | **PASS** | `39 passed, 0 failed` |
| `node test-script/test-operational-logs-enhancements.mjs` | **PASS** | `19 passed, 0 failed` |
| `GET https://dev.pd-onestop.pages.dev/api/health` | **PASS (`200`)** | `dbMode: "psql"`, `authMode: "mock-signed-session-token"` |
| `GET https://dev.pd-onestop.pages.dev/docs/*.md` (7 files) + `/MAP_TABLE_PAGE_FUNCTION.md` | **PASS (`200`)** | All 8 Markdown assets return HTTP `200` on `dev` preview |
| Live Browser Walkthrough (`https://dev.pd-onestop.pages.dev/admin/`) | **BLOCKED (`AUTH_REQUIRED`)** | Unauthenticated `/admin/` redirects to `/?next=%2Fadmin/`; `OTP_MODE=email` & local `miniflare` PG hang prevented automated sign-in. `#adminApp` 9-tab / 4-modal findings below are from static HTML/CSS/JS inspection and require authenticated browser verification in `M10.5`. |

---

## Prioritized Findings (`P0`–`P3`)

> **Severity Legend:** `P0` Critical/Blocker · `P1` High (Security, Auth, Broken Core Feature, Mobile Overlap) · `P2` Medium (Logic Edge Case, Stale Docs, i18n/Token Gaps) · `P3` Low (Polish, Minor A11y/Perf)

### P1 — High Priority

| ID | Pillar | Finding | Location |
| :--- | :--- | :--- | :--- |
| **ADM-01** | **Logic / RBAC** | **Admin Self-Lockout Allowed:** `POST /api/admin/roles` and `DELETE /api/admin/roles` do not prevent the logged-in admin/super_user from removing or downgrading their own `admin`/`super_user` role; `#editUserRoleModal` (`saveModalUserRoles`) and `doRemoveRole` also lack UI guards. | `functions/api/admin/roles.js:55-120`, `public/js/admin/main.js:1087-1139, 1232-1311, 1522-1553` |
| **ADM-02** | **Logic / Auth** | **Cookie-Only `/api/auth/me` Forced Logout Loop:** When `localStorage` lacks `pdhub_admin_token` while `pd_session` cookie is valid, `boot()` opens `#adminApp` and calls `loadStatus(false)`, which sees empty `getAdminToken()` and immediately calls `logoutAdmin()`, clearing `pd_session` and reloading. | `public/js/admin/main.js:125-148, 452-456, 60-63` |
| **ADM-03** | **Operational Status** | **`summary.overall` Hardcoded `"ok"` on Quick Check:** In `deep=false`, `summary.overall` stays `"ok"` even when `psql` is `"not_configured"`, `googleSheets` is `"missing_config"`, or `logs.ok === false` / `emailOtpLogsResult.ok === false`. | `functions/api/admin/status.js:32-60, 119-123` |
| **ADM-04** | **Operational Status** | **Email/Keepalive Probes Are Env-Var Only:** `runDeepChecks()` does not probe Brevo, GAS1, GAS2, or Keepalive, yet `render()` displays `"GAS 1 Active: Yes"`, `"GAS 2 Active: Yes"`, `"Brevo Active: Yes"`, `"API Keep-Alive: Yes"` based solely on env-var presence. | `functions/api/admin/status.js:72-76, 139-180`, `public/js/admin/main.js:1626-1645` |
| **ADM-05** | **Operational Status** | **`data.deepChecks` Not Rendered Visually:** `render(data)` renders `googleSheets`, `otp`, `postgres`, and `sources` cards, but never renders `data.deepChecks` (`postgresConnection`, `coreSpreadsheet`, `feedbackSpreadsheet`, `durationMs`, `error`) outside Raw JSON. | `public/js/admin/main.js:1673-1691` |
| **ADM-06** | **Broken View / HTML** | **`panelOauth` Domain 2 Copy-Paste Duplicate & Duplicate `class` Attributes:** "Domain 2 (Cloudflare Pages)" displays `https://pd-onestop.centralhub.io.vn` instead of `https://pd-onestop.pages.dev`. Also 3 OAuth `<label>` elements have duplicate `class` attributes (`class="small muted" class="admin-field-label"`), dropping `.admin-field-label`. | `public/admin/index.html:526-541, 560, 574, 578` |
| **ADM-07** | **UI/UX / Mobile** | **Sticky Header Collision (`390x844`):** Both `#adminTopNav` and `.admin-nav` use `position: sticky; top: 64px; z-index: 1020;`, causing `.admin-nav` to overlap `#adminTopNav` on scroll. | `public/css/portal-admin.css:241-247, 421-427` |
| **ADM-08** | **UI/UX / Mobile** | **Non-Responsive 2-Column Inline Grids:** `#clientOrgConfigBox`, `#modalClientOrgConfigBox`, and two `panelOauth` grids use inline `grid-template-columns: 1fr 1fr` with no mobile collapse at `390px`. | `public/admin/index.html:318, 426, 508, 546` |
| **ADM-09** | **Docs Freshness** | **Stale `WEBHOOKS.md` & `SECURITY_AUTH.md`:** `WEBHOOKS.md` uses `your-domain.pages.dev` placeholders and omits `POST /api/webhooks/appsheet/new-registration`. `SECURITY_AUTH.md` omits `super_user`, `pdadmin`, Dynamic RBAC (`/api/admin/rbac`), OAuth SSO, and cites non-existent `POST /api/admin/pin/set` (actual: `/api/auth/set-pin`). | `public/docs/WEBHOOKS.md:89, 104`, `public/docs/SECURITY_AUTH.md:34, 55-60` |

---

### P2 — Medium Priority

| ID | Pillar | Finding | Location |
| :--- | :--- | :--- | :--- |
| **ADM-10** | **Operational Status** | **Missing Table & Source Coverage:** `public.pdc_system_settings` is omitted from `TABLES` in `data-source.js` (undercounting `activePsqlTables`), and `components.sources` only lists 7 of 22+ tables. | `functions/_lib/data-source.js:12-145`, `functions/api/admin/status.js:94-102` |
| **ADM-11** | **Operational Status** | **`0` vs `null` Masking & `[N items]` Truncation:** `render()` coerces `null` 24h KPI counts (when `logs.ok === false`) to `"0"` (`ok`), and `component()` renders `activeTables` / `missing` arrays as `[N items]` and `""` as blank pills. | `public/js/admin/main.js:1656-1666, 1707-1713` |
| **ADM-12** | **Operational Status / Edge** | **`testPostgresConnection` Bypasses Request-Scoped Pool:** `withPostgresClient` opens a second `pg.Client` instead of reusing `runWithRequestDb`'s request-scoped client. | `functions/_lib/postgres.js:46-69, 91-105` |
| **ADM-13** | **Logic / Auth** | **`verifyAdminOtp` & `submitAdminPin` Miss `pdadmin` Redirect:** `boot()` redirects both `report_viewer` and `pdadmin` to `/report.html`, but `submitAdminPin` and `finalizeAdminLogin` only check `report_viewer`. | `public/js/admin/main.js:105-117, 247, 284, 304` |
| **ADM-14** | **Logic / Roles** | **Stale `dataset.companyId` & Modal Init Order:** Typing in `#roleClientCompany` / `#modalRoleClientCompany` does not clear `dataset.companyId`/`dataset.companyName`. Also `openEditUserModal` calls `toggleModalClientOrg` before populating/clearing `#modalRoleClientCompany`. | `public/js/admin/main.js:1046-1050, 1103-1130, 1148-1164, 1191-1195` |
| **ADM-15** | **Logic / XSS-Safe Escaping** | **Broken `onclick` Apostrophe Escaping:** `escapeHtml(val).replace(/'/g, "\\'")` is a no-op because `escapeHtml` already encodes `'` to `&#39;`, which HTML decodes back inside `onclick="..."`, breaking JS string literals if an org/email contains `'`. | `public/js/admin/main.js:930, 1077, 1222, 2133, 2269` |
| **ADM-16** | **Logic / Pending Orgs** | **Batch Reassign Edge Cases:** Passing `traineeEmails: []` with `sourceOrgId` falls through to bulk-updating all trainees for that `sourceOrgId`. Auto-verify only checks `trainee organization id`, not name-matched trainees. | `functions/_lib/repos/pending-org-repo.js:186-239` |
| **ADM-17** | **Logic / OAuth** | **`loadOAuthSettings()` Error Masks as Green "Active":** On `403`/`500`, the `catch` block sets `#googleOauthStatus` and `#msOauthStatus` to `badge bg-success` (`Active`). | `public/js/admin/main.js:1479-1485` |
| **ADM-18** | **Broken View / Dead Code** | **Dead `loadArchitecture()` & Missing `#architectureContent`:** `loadArchitecture()` fetches `/MAP_TABLE_PAGE_FUNCTION.md` into `#architectureContent`, which does not exist in `public/admin/index.html` and is never called. | `public/js/admin/main.js:744-756`, `public/admin/index.html` |
| **ADM-19** | **Broken View / Z-Index & Alerts** | **Modal `z-index` Below Portal Switcher & Native `alert()`:** `#batchReassignOrgModal`, `#editPendingOrgModal`, and `#setupPinModal` use `z-index: 9999` (below `#portalSwitcherDropdown` `10050` and `#portalSwitcherMenu` `10060`). Native `alert()` is still used in `doRemoveRole` and `executeBatchReassignment`. | `public/admin/index.html:900, 997, 1070`, `public/js/admin/main.js:1548, 2343` |
| **ADM-20** | **Broken View / i18n** | **`toggleAdminProfile()` Breaks `data-i18n` on `#profileBtn`:** Overwrites `#profileBtn.innerHTML` with hardcoded English, destroying `<span data-i18n="common.profile">`. | `public/js/admin/main.js:430, 435, 516` |
| **ADM-21** | **UI/UX / Mobile** | **Stale Table Overflow IDs in CSS:** `portal-admin.css` applies `overflow-x: auto` to `#recentLogs`, `#emailOtpLogs`, `#pendingOrgsList`, `#usedTraineeOrgsList`, whereas actual IDs are `#logRecent`, `#logEmailOtp`, `#pendingOrgsTable`. | `public/css/portal-admin.css:573-577` |
| **ADM-22** | **UI/UX / Tokens & i18n** | **Undefined `var(--line)`, Hardcoded Hexes & Incomplete `VI / EN` i18n:** `admin/index.html:784` uses undefined `var(--line)`; inline hexes appear across HTML/CSS; `i18n-admin.js` covers only 31 keys, leaving most of `panelStatus`, `panelRoles`, `panelOauth`, `panelLogs`, `panelPendingOrgs`, `panelRbac`, `panelProfile`, and modals in hardcoded EN or mixed VI/EN. | `public/admin/index.html`, `public/css/portal-admin.css`, `public/js/shared/i18n-admin.js`, `public/js/admin/main.js` |
| **ADM-23** | **Docs Freshness** | **Outdated `OVERVIEW.md`, `DATABASE_MAP.md`, `ENVIRONMENT_VARS.md`, `CHANGELOG.md`:** `OVERVIEW.md` omits `super_user`/`pdadmin`/PIN/OAuth and cites `#F8F7F5` instead of `#f4f6f9`; `DATABASE_MAP.md` omits `pdc_system_settings`, `pdc_pending_organizations`, and `system` log scope; `ENVIRONMENT_VARS.md` omits `API_SESSION_SECRET`, `MOCK_OTP`, `OTP_*`, and misnames `GOOGLE_PRIVATE_KEY`/`DATABASE_URL`; `CHANGELOG.md` stops at Step 51 and lists old pending-org statuses. | `public/docs/*.md` |

---

### P3 — Low Priority

| ID | Pillar | Finding | Location |
| :--- | :--- | :--- | :--- |
| **ADM-24** | **RBAC** | `status.js:18-23` fallback check `if (role === "admin")` misses `super_user` (compare `pending-orgs.js:13`). | `functions/api/admin/status.js:18-23` |
| **ADM-25** | **Operational Status** | `app-logs.js` hardcodes `public.pdc_app_logs` instead of `getTablePsqlName(env, 'APP_LOG')`; `status.js` runs log queries & deep checks sequentially instead of `Promise.all`; `renderTables()` lacks `overflow-x:auto`; `isStale` relies on client clock. | `functions/_lib/app-logs.js`, `functions/api/admin/status.js`, `public/js/admin/main.js:1610, 1868` |
| **ADM-26** | **Logic / Pending Orgs** | `all_trainees` view leaves `#sortPendingOrgs_*` visible and top Refresh button always calls `loadPendingOrgs()`; `targetCompanyId` is not validated against `oce_industry_list`; `rbac.js` POST lacks `try/catch`; `DEBUG_TOKEN` only works for `loadStatus`. | `public/admin/index.html:738, 761-769`, `functions/api/admin/rbac.js:30-55`, `functions/_lib/repos/pending-org-repo.js:170-181`, `public/js/admin/main.js:443-458` |
| **ADM-27** | **A11y / Modals** | Modals lack `aria-labelledby`, focus trap, and backdrop click-to-close; `#setupPinModal` (`width: 340px`) lacks `max-width: 92vw` and is omitted from `setupModalEscape`. | `public/admin/index.html:1076`, `public/js/admin/main.js:2540-2542` |

---

### Confirmed Passing Guards
- **`pdadmin` Strictly Blocked Across `/api/admin/*`:** Verified `roles.js`, `rbac.js`, `oauth-settings.js`, `pending-orgs.js`, `status.js`, `email-keepalive.js`, and `admin/auth/{send,verify}-otp.js` all reject `pdadmin` with `403` (or `401` on keepalive token).
- **Operational Logs XSS & Filtering:** `renderEmailOtpLogs` and `filterAndRenderRecentLogs` escape all cells via `escapeHtml()`.
- **Static DOM & ESM Integrity:** `audit-dom-ids.mjs` (`0` unhandled dereferences) and `audit-esm-syntax.mjs` (`16/16` valid) pass.

---

> **Next Step (`M10.5` — Pending Your Approval):** Please review `ADMIN_AUDIT_REPORT.md` and confirm which `P1`/`P2`/`P3` items you want fixed in `M10.5` (plus whether you would like an authenticated session during `M10.5` to verify all 9 tabs and 4 modals live in the browser).
