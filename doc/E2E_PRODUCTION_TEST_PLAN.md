# PD One-Stop Hub — Complete Pre-Production E2E Test Plan

> **Target Branch:** `feat/unified-hub-and-classroom-ops`  
> **Codebase Root:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Preview Environment:** `https://dev.pd-onestop.pages.dev`  
> **Production Target:** `https://pd-onestop.centralhub.io.vn` (Cloudflare Pages project `pd-onestop`)  
> **Status:** Draft for Review — **Plan-Only (No code edits, no merge, no deploy)**

---

## 1. Test Scope, Environments & Test Accounts/Roles Matrix

### 1.1 Environments
| Environment | URL | Branch / Deployment | Purpose |
| :--- | :--- | :--- | :--- |
| **Local CLI / Static** | `localhost` (Node.js) | `feat/unified-hub-and-classroom-ops` | ESM syntax, DOM ID integrity, static/unit UAT gates, read-only SQL ground-truth parity |
| **Preview (`dev`)** | `https://dev.pd-onestop.pages.dev` | `--branch dev` | Full pre-production E2E browser & API verification across all 5 portals |
| **Production** | `https://pd-onestop.centralhub.io.vn` | `main` / `--branch production` | Post-deploy smoke verification & rollback readiness |

### 1.2 Authenticated Browser Testing Strategy (`OTP_MODE = "email"`)
`wrangler.toml` sets `OTP_MODE = "email"` and `OTP_EMAIL_PROVIDER = "brevo"`, which disables `MOCK_OTP` (`998855`) in `functions/_lib/otp.js` (`isRealOtpEnabled`) and blocks `/api/debug/otp` (`404` when `ENABLE_DEBUG_ENDPOINTS` is unset). To execute authenticated Playwright / Browser QA tests on Preview without manual inbox polling:
1. **PIN-Enabled Test Accounts (Primary — Recommended for E2E UI):** Configure a 4-digit PIN in `public.pdc_user_roles."pin number"` for each dedicated test role account. On `/`, entering the email triggers `GET /api/auth/access-type?email=...&portal=hub` (`hasPin: true`) → `#hubLoginStepPin` → `POST /api/auth/verify-pin`, issuing a real `HttpOnly` `pd_session` cookie.
2. **Pre-Minted `pd_session` Cookie (Fallback / API-driven):** If `API_SESSION_SECRET` is available to the test runner, sign a `v1.<payload>.<sig>` token matching `issueSessionToken()` and inject the `pd_session` cookie into the browser context.
3. **OTP Negative & Delivery Check:** Verify `POST /api/auth/send-otp` returns `200` (`source: "email"`) and `POST /api/auth/verify-otp` rejects wrong codes with `401`.

### 1.3 Test Accounts & Roles Matrix
> Do **not** store real passwords/PINs in git (`credential.md` is gitignored). Populate test credentials in local `credential.md` or CI secrets before Phase 2.

| Role Key | Portal Access | Required Test Fixture State | Auth Method for E2E |
| :--- | :--- | :--- | :--- |
| `trainee` (Industry) | `/`, `/trainee/` | Complete profile (`full name`, `gender`, `phone`, `organization new`, `position`), `userType = Industry` | 4-digit PIN |
| `trainee` (Incomplete / Student) | `/`, `/trainee/` | Incomplete profile (`isNew = true` or missing `position`) for profile-gate & registration tests | 4-digit PIN |
| `client` (Industry) | `/`, `/trainee/`, `/client/` | `isEiu = false` in `pdc_client_contract_info`, >=1 open inquiry, >=1 completed inquiry | 4-digit PIN |
| `client` (EIU Staff) | `/`, `/trainee/`, `/client/` | `isEiu = true`, multi-school trainee dataset with elapsed & future check-in slots | 4-digit PIN |
| `report_viewer` | `/`, `/trainee/`, `/report` | View/export/QR/print permissions only (no Staff Ops unless granted via Dynamic RBAC) | 4-digit PIN |
| `pdadmin` | `/`, `/trainee/`, `/report` | Staff Ops (`classroom_profile_register`, `classroom_checkin_reminder`, `assign_business_roles`), **blocked (`403`) on `/api/admin/*`** | 4-digit PIN |
| `admin` / `super_user` | All 5 portals (`/`, `/trainee/`, `/client/`, `/report`, `/admin/`) | Listed in `ADMIN_EMAILS` or `pdc_user_roles` as `super_user` | 4-digit PIN |

---

## 2. Phase 1 — Automated & CLI Verification Gate

All Phase 1 checks **must pass with 0 failures** before starting Phase 2 Browser QA on Preview. Run from `3. Cloudflare PDHub/step 44 - Production Stable`:

| Gate ID | Exact Command | Scope & Pass Criteria |
| :--- | :--- | :--- |
| **G1-ESM** | `node test-script/audit-esm-syntax.mjs` | Validates ESM syntax across `functions/` & `public/js/` — **0 failures** (`16+ passed`). |
| **G1-DOM** | `node test-script/audit-dom-ids.mjs` | Verifies static DOM IDs referenced in JS exist in HTML with 0 unhandled chained dereferences — **0 failures**. |
| **G1-RBAC** | `node test-script/test-oauth-multirole.mjs` | Validates OAuth state/nonce, 6-role priority, Dynamic RBAC, anti-escalation — **0 failures** (`39+ passed`). |
| **G1-PIN** | `node test-script/test-pin-login-static.mjs` | Validates Email → PIN/OTP flow and session cookie handling — **0 failures**. |
| **G1-LOGS** | `node test-script/test-operational-logs-enhancements.mjs` | Validates operational logging, 24h KPIs, and email OTP log handling — **0 failures** (`19+ passed`). |
| **G1-UAT** | `node test-script/uat-post-patch.mjs` | Validates debug middleware `404`, OTP/PIN/logout handlers, HMAC, feedback aggregator, VN dates, ICS builder — **0 failures**. |
| **G1-HYGIENE** | `git ls-files credential.md; Select-String -Path .gitignore -Pattern "credential.md"` | `git ls-files credential.md` returns **empty**; `.gitignore` contains `credential.md`. |
| **G1-SQL** | Read-only SQL ground-truth check against `OWNER_DB_URL` (`psql "$env:OWNER_DB_URL" -v ON_ERROR_STOP=1 -c "..."`) | Verify zero PostgreSQL `42703` (undefined column) or `42883` (operator type mismatch) errors on core queries: (1) `public.pdc_system_settings` exists (`rbac_permissions_v1`), (2) `public."pdc_section checkin management"."checkin date"` is safely comparable to `(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date`, (3) `public.pdc_fb_forms.is_active::text` & `pdc_client_contract_info` columns match `client-repo.js` queries, (4) `DISTINCT ("section id", "checkin slot id")` check-in counts match `registration-repo.js`. |

---

## 3. Phase 2 — End-to-End Functional Test Cases Table

### 3.1 Domain A — Auth, SSO, RBAC & Security

| Test ID | Priority | Role | Preconditions | Steps | Expected Result | Execution Mode |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **AUTH-01** | P0 | Unauth → `trainee` | Unauthenticated browser; `trainee` email has 4-digit PIN in `pdc_user_roles` | 1. Open `/`.<br>2. Enter email in `#hubEmailInput`, click `#hubContinueBtn`.<br>3. Enter 4-digit PIN in `#hubPinInput`, click `#hubVerifyPinBtn`. | `GET /api/auth/access-type` returns `200` (`hasPin: true`); `POST /api/auth/verify-pin` returns `200` + `Set-Cookie: pd_session=... HttpOnly`; `#hubPortalSection` renders Trainee card; `/api/auth/me` returns `authenticated: true`. | Browser QA |
| **AUTH-02** | P0 | Unauth → New user | `OTP_MODE="email"`; test email has `hasPin: false` | 1. On `/`, enter email without PIN, click `#hubContinueBtn`.<br>2. Observe `POST /api/auth/send-otp` (`scope: "hub"`).<br>3. Submit wrong OTP `000000` in `#hubOtpInput`. | Step 2 returns `200` (`source: "email"`) and shows `#hubLoginStepOtp`. Step 3 returns `401` (`Invalid or expired OTP.`) and displays error in `#hubAuthAlert`. | Browser QA |
| **AUTH-03** | P0 | Unauth (OAuth) | Preview URL `https://dev.pd-onestop.pages.dev` | 1. Request `GET /api/auth/oauth/login?provider=google&portal=hub&next=/report` (no follow).<br>2. Request `GET /api/auth/oauth/login?provider=microsoft&portal=hub&next=//evil.com`. | 1. `302` to Google OAuth with `Set-Cookie: pd_oauth_nonce=... HttpOnly` and signed `state` (`next: "/report"`).<br>2. `302` to Microsoft OAuth with `sanitizeNextPath` stripping `//evil.com`.<br>*(Full interactive OAuth callback sign-in verified Manual.)* | Auto + Manual |
| **AUTH-04** | P0 | `trainee` | Unauthenticated browser | 1. Navigate to `/trainee/` unauthenticated.<br>2. Sign in via PIN on `/?next=%2Ftrainee%2F`.<br>3. Clear `localStorage` and reload `/trainee/`. | 1. Redirects to `/?next=%2Ftrainee%2F`.<br>2. Redirects back to `/trainee/`.<br>3. Cookie-only `pd_session` hydrates via `/api/auth/me` with **no logout loop**. | Browser QA |
| **AUTH-05** | P0 | Any authenticated | Signed in on `/trainee/` | 1. Open `#portalSwitcherBtn`, click `#psLogoutBtn`.<br>2. Revisit `/trainee/`. | `POST /api/auth/logout` returns `200` clearing `pd_session` (`Max-Age=0; HttpOnly`); `localStorage` cleared; revisiting `/trainee/` redirects to `/?next=%2Ftrainee%2F`. | Browser QA |
| **RBAC-01** | P0 | `pdadmin` | Authenticated `pdadmin` session | 1. Call `GET /api/admin/status`, `/api/admin/roles`, `/api/admin/rbac`, `/api/admin/oauth-settings`, `/api/admin/pending-orgs`.<br>2. Navigate to `/admin/` in browser. | All `/api/admin/*` endpoints return `403` (never `500`). `/admin/` shows Access Denied banner and hides `#adminApp`. | Auto + Browser QA |
| **RBAC-02** | P0 | `super_user` + `report_viewer` | Authenticated sessions for both roles | 1. As `super_user`, `POST /api/admin/rbac` setting `report_viewer.classroom_checkin_reminder = true`.<br>2. Immediately as `report_viewer`, call `POST /api/report/feedback-reminder`.<br>3. Revert `classroom_checkin_reminder = false`.<br>4. Immediately as `report_viewer`, call `POST /api/report/feedback-reminder` again. | Step 2 passes RBAC check (does not return `403 Missing required permission`). Step 4 immediately returns `403` (`Missing required permission: classroom_checkin_reminder`). | Auto (API) |
| **RBAC-03** | P0 | `pdadmin` | `pdadmin` with `assign_business_roles: true` | 1. `POST /api/report/business-roles` `{ email: "test@eiu.edu.vn", roles: ["admin"] }`.<br>2. `POST /api/report/business-roles` targeting an existing `admin`/`super_user` email.<br>3. `DELETE /api/report/business-roles?email=<existing-admin>`. | All 3 requests return `403` (`Forbidden`). | Auto (API) |
| **RBAC-04** | P1 | `super_user` | Authenticated `super_user` session | 1. `POST /api/admin/roles` `{ email: "<self-email>", roles: ["report_viewer"] }`.<br>2. `DELETE /api/admin/roles` `{ email: "<self-email>" }`. | Both return `400` (`Cannot remove or downgrade your own admin/super_user role.` / `Cannot delete your own admin role.`). | Auto (API) |
| **RBAC-05** | P1 | `trainee`-only | Authenticated `trainee`-only session | 1. `POST /api/auth/send-otp` `{ email: "<trainee-only>", scope: "client" }`.<br>2. Navigate to `/client/` in browser. | 1. Returns `403`.<br>2. `/client/` displays Access Denied banner. | Auto + Browser QA |
| **SEC-01** | P0 | Unauth & `super_user` | `ENABLE_DEBUG_ENDPOINTS` unset | Call `GET /api/debug/env`, `/api/debug/otp`, `/api/debug/psql`, `/api/debug/data-source` (with & without `super_user` cookie). | All return `404` (`{ success: false, error: "Not found." }`). | Auto (API) |

### 3.2 Domain B — Trainee (`/trainee/`) & Client (`/client/`) Portals

| Test ID | Priority | Role | Preconditions | Steps | Expected Result | Execution Mode |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **TRN-01** | P0 | `trainee` | Complete profile; 1 open matching `sectionType` (`maxParticipants > 0`) and 1 non-matching section | 1. Open `/trainee/`, inspect `#catalogList`.<br>2. Click matching open section → `#viewReg` → `Confirm Registration`.<br>3. Reload `/trainee/`. | Only eligible `sectionType` / `community` sections shown. Card updates optimistically to `Registered` (`#catalog-badge-<id>`), capacity increments (`#catalog-capacity-text-<id>`), `POST /api/trainee/register` returns `200`, persists on reload. | Browser QA |
| **TRN-02** | P0 | `trainee` | (a) Incomplete profile; (b) Section with 1 remaining seat | 1. Call `POST /api/trainee/register` with incomplete profile.<br>2. Send 2 concurrent `POST /api/trainee/register` requests for the last 1 seat. | 1. Returns `403` (`status: "Forbidden"`), UI redirects to `#viewProfile`.<br>2. Exactly 1 request returns `200` (`Success`) and 1 returns `400` (`status: "Section Full"`), `rollbackRegistration()` reverts DOM. | Auto (API) + Browser QA |
| **TRN-03** | P0 | `trainee` | Registered in section with 1 active check-in slot (VN time) and 1 future/closed slot | 1. Open `/trainee/?action=checkin`.<br>2. Inspect `GET /api/trainee/checkin/data` response.<br>3. Submit wrong 6-digit code in `#checkinModal`.<br>4. Submit valid 6-digit code. | `checkin/data` omits `checkin code`. Wrong code returns `400` (`Incorrect Code`, `#checkinErrorMsg` shown). Valid code returns `200`, flips slot to `Checked`; closed slot remains disabled (`Not Active Yet`). | Browser QA + API |
| **TRN-04** | P1 | `trainee` | (a) >=2 active sections; (b) 0 active sections | 1. Open `/trainee/?action=checkin` with 2 active sections.<br>2. Repeat with 0 active sections. | (a) `#viewActive` shows `.alert-info` prompt (`trainee.checkin.select_class`) above `#activeList`.<br>(b) Empty-state card with buttons to `#viewCatalog` and `#viewHistory`. | Browser QA |
| **TRN-05** | P0 | `trainee` | Registered in `SEC_FB` with 1 `Active` mapped feedback form | 1. Open `/trainee/?action=feedback&sectionId=<SEC_FB>`.<br>2. Wait for `#formsModal` → click `#form-btn-<mappingId>`.<br>3. Answer required questions in `#dynamicFormContainer` → `#btnSubmitForm`. | `#viewActiveDetail` + `#formsModal` auto-open. `POST /api/trainee/forms/submit` returns `200`, `#form-badge-<mappingId>` updates to `Completed`, `#form-btn-<mappingId>` hides. | Browser QA |
| **TRN-06** | P1 | `trainee` | Attended section with multiple check-in logs (including duplicate/orphan rows if any) | 1. Open `/trainee/?view=history`.<br>2. Inspect `#historyList` and `#viewHistoryDetail`. | Completion rate never exceeds `100%` (`DISTINCT` slot check-in count / plan count). `registeredAt` renders valid `DD/MM/YYYY HH:MM:SS` in VN timezone without `Invalid Date`. | Browser QA + API |
| **CLI-01** | P0 | `client` (Industry, Staff) & `admin` | 1 Industry (`isEiu=false`), 1 Staff (`isEiu=true`), 1 Admin | 1. Open `/client/` as Industry, Staff, and Admin.<br>2. Toggle `VI <-> EN` in `#pdLangToggle`. | Industry: `Client Portal` / `Cổng Quản lý Doanh nghiệp` (`#eiuTypeSwitcher` hidden). Staff: `Office Portal` / `Cổng Quản lý Phòng ban` (`#eiuTypeSwitcher` & `#eiuSchoolGrid` visible). Admin fallback: `Client & Office Portal` / `Cổng Doanh nghiệp & Phòng ban`. | Browser QA |
| **CLI-02** | P0 | `client` (Staff/EIU) | Multi-school dataset with elapsed vs future slots and active vs inactive forms | 1. Open `/client/` → `#viewTrainees`, record `#kpiTotalTrainees`, `#kpiTotalEnrollments`, `#kpiAvgAttendance`, `#kpiAvgSurvey`.<br>2. Filter by `#btnTypeStaff`, `#schoolFilterSelect`, and `#traineeSearchInput`. | Initial KPIs match `GET /api/client/trainees` (denominator excludes future slots `checkin date > VN today` and inactive forms `is_active = false`). Each filter dynamically recomputes all 4 `#kpi*` values and `#traineeCountLabel` with `0` SQL errors. | Browser QA + API |
| **CLI-03** | P1 | `client` | >=1 open inquiry (`INQ_OPEN`) and >=1 `Completed` inquiry (`INQ_DONE`) | 1. Open `/client/?inquiryId=<INQ_OPEN>`, edit `#inquiryForm`, submit.<br>2. Call `POST /api/client/inquiry/update` on `<INQ_DONE>`. | `?inquiryId=` deep-links to `#viewInquiryDetail`. Open inquiry returns `200` (`Client updated`). Completed inquiry returns `409`. | Browser QA + API |
| **CLI-04** | P1 | `client` | Existing row in `pdc_client_contract_info` | 1. Open `/client/` → `#navCorporate` → `#editBtn`, update phone/address, check `#agreementCheckbox`, submit.<br>2. Call `POST /api/client/profile/update` with another tenant's `client id`. | Valid update returns `200` and persists in `#summaryContent`. Cross-tenant update returns `403`. *(Note: verify synthetic-context fallback edge case in `profile/update.js` is not triggered for real contracted clients.)* | Browser QA + API |

### 3.3 Domain C — Classroom Management (`/report`)

| Test ID | Priority | Role | Preconditions | Steps | Expected Result | Execution Mode |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RPT-01** | P0 | `report_viewer` | Sections with `DD/MMM/YYYY` dates, `"Chưa xếp lịch"`, and a walk-in section (`registeredCount === 0`, `checkinCount > 0`) | 1. Check `#cardsGrid` under `#sortSections` = `newest` and `oldest`.<br>2. Inspect walk-in card rate.<br>3. Open `#classDetailModal` and scroll page. | `"Chưa xếp lịch"` pinned at bottom in both `newest` & `oldest`; `DD/MMM/YYYY` sorted chronologically. Walk-in displays `— (<count>/0)`. `#classDetailModal` renders above `.pd-oce-header` (`z-index: 1030`) with no header clipping. | Browser QA |
| **RPT-02** | P0 | `pdadmin` | `#classDetailModal` open for active section | 1. Click `#btnStaffProfileReg`, verify `#staffRegFields` & `#btnStaffSaveAndRegister` are disabled.<br>2. Lookup email via `#btnStaffLookup`.<br>3. Fill Name, Gender, Org, Position (leave `#staffRegPhone` blank), submit.<br>4. Edit `#staffRegEmail` again. | Fields locked until `GET /api/report/trainee-profile` succeeds. Optional phone defaults to `"N/A"` and registers trainee. Editing email immediately re-locks `#staffRegFields`. | Browser QA |
| **RPT-03** | P1 | `pdadmin` | `#classDetailModal` open for ended section (`isSectionEndedPsql === true`) | 1. Lookup unregistered trainee in `#staffRegisterModal` and click `#btnStaffSaveAndRegister`. | `POST /api/report/register-on-behalf` returns `emailSkippedReason: "section_ended"`; `#staffRegMsg` displays `" (Không gửi email vì lớp đã kết thúc)"`. | Browser QA + API |
| **RPT-04** | P0 | `pdadmin` | `#tabStaffExcel` open for (a) Community section and (b) Industry section | 1. Click `downloadMassRegisterTemplate()`.<br>2. Upload `.xlsx` with `101` rows.<br>3. Upload `.xlsx` with `<=100` rows (new, existing, already registered, invalid, unmatched org).<br>4. Select org for `needs_org` (Community) and click `#btnMassRegCommit`. | 1. Downloads `PDHub_Mass_Register_Template.xlsx`.<br>2. Rejected with 100-row cap error.<br>3. Industry auto-fills org; Community renders `<select>` for `needs_org`.<br>4. Valid rows register; invalid rows isolated per row without aborting batch. | Browser QA + API |
| **RPT-05** | P0 | `pdadmin` | Active section with >=1 check-in slot and >=1 unchecked registered trainee | 1. Click `#btnStaffAssistedCheckin`.<br>2. Verify `#assistedCheckinSlot` shows clean `DD/MM/YYYY` date.<br>3. Check in trainees until 0 unchecked remain. | Modal stacks above `#classDetailModal` (`z-index: 1065`). Checked-in trainee disappears from `#assistedCheckinEmail`. When all checked, dropdown shows disabled `"Tất cả học viên đã điểm danh"` and `#btnAssistedCheckinSubmit` is disabled. | Browser QA |
| **RPT-06** | P0 | `pdadmin` | Section with >=1 trainee who has not submitted feedback | 1. Click `#btnStaffFeedbackReminder`.<br>2. Verify only incomplete trainees appear in `#fbRemList`.<br>3. Click `#btnFbRemOpenConfirm` → `#btnFbRemConfirmSend`.<br>4. Call `POST /api/report/feedback-reminder` with unregistered email. | Completed trainees excluded. Confirm box triggers send, updating `#modalLastRemindedBadge` and per-trainee `"Đã nhắc lúc"` badge. Backend returns `400` for unregistered email. | Browser QA + API |
| **RPT-07** | P1 | `report_viewer` | Logged into `/report`; `#classDetailModal` open | 1. Click `#btnShowCheckinQr` and `#btnCopyCheckinQr`.<br>2. Click `Xuất CSV` on `#tabReg`, `#tabCheckin`, `#tabFeedback`, and `#tabReport` (with `#reportShowEmail` checked).<br>3. Click `In báo cáo` on `#tabReport`. | `#checkinQrUrlInput` equals `https://pd-onestop.centralhub.io.vn/trainee/?action=checkin` with SVG QR in `#checkinQrSvgBox`. CSV downloads UTF-8 BOM; `#tabReport` logs `POST /api/report/log-email-view`. A4 print iframe opens cleanly. | Browser QA |

### 3.4 Domain D — Admin Portal (`/admin/`)

| Test ID | Priority | Role | Preconditions | Steps | Expected Result | Execution Mode |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **ADM-01** | P0 | `admin` / `super_user` | Authenticated on `/admin/` | 1. Load `/admin/` (`GET /api/admin/status`).<br>2. Trigger Deep Check (`?deep=true`).<br>3. Inspect `#summary` and `#details`. | Quick check shows `overall` (`ok` or `degraded`), `Configured` / `Not Configured` labels for GAS1/GAS2/Brevo/Keep-Alive, `—` for null 24h KPIs. Deep check prepends `card_deep` (`postgresConnection`, `coreSpreadsheet`, `feedbackSpreadsheet`) with `200` and 0 errors. | Browser QA + API |
| **ADM-02** | P0 | `admin` | Authenticated on `/admin/` | 1. Click all 8 `.admin-nav` tabs (`#tabStatus`, `#tabRoles`, `#tabOauth`, `#tabDocs`, `#tabLogs`, `#tabVersions`, `#tabPendingOrgs`, `#tabRbac`) and `#profileBtn` (`#panelProfile`).<br>2. Inspect `#panelOauth`. | All 9 panels render cleanly with 0 JS errors. `#panelOauth` displays Domain 1 (`https://pd-onestop.centralhub.io.vn` + `/api/auth/oauth/callback`) and Domain 2 (`https://pd-onestop.pages.dev` + `/api/auth/oauth/callback`). | Browser QA |
| **ADM-03** | P0 | `admin` | Authenticated on `/admin/` | 1. Open all 4 modals: `#editUserRoleModal`, `#batchReassignOrgModal`, `#editPendingOrgModal`, `#setupPinModal`.<br>2. Compare computed `z-index` vs `#portalSwitcherMenu` (`10060`). | Every modal renders above `#portalSwitcherMenu` (`10080` / `10075 > 10060`) with zero clipping or backdrop overlap. | Browser QA |
| **ADM-04** | P0 | `admin` | Valid admin session | 1. `POST /api/admin/pending-orgs` with `{ action: "batch_reassign", sourceOrgId: "pd_test", traineeEmails: [], targetCompanyId: "COMP001" }` (without `reassignAllByOrg: true`). | Returns `400` (`"traineeEmails must not be empty unless reassignAllByOrg is true."`). | Auto (API) |
| **ADM-05** | P1 | `admin` | Authenticated on `/admin/` | 1. Open `#tabDocs` and click all 6 doc buttons (`OVERVIEW.md`, `ARCHITECTURE.md`, `DATABASE_MAP.md`, `WEBHOOKS.md`, `SECURITY_AUTH.md`, `ENVIRONMENT_VARS.md`).<br>2. Open `#tabVersions` (`CHANGELOG.md`). | All 7 `/docs/*.md` requests return `200`; `#docBody` and `#changelogBody` render updated `M9–M10` documentation (canonical domain, 6-role RBAC, Dynamic RBAC, OAuth SSO). | Browser QA + API |

---

## 4. Phase 3 — UI/UX, i18n, Mobile & Canonical URL Audit Checklist

Run across **all 5 portals** (`/`, `/trainee/`, `/client/`, `/report/`, `/admin/`) on `https://dev.pd-onestop.pages.dev`:

- [ ] **Brand & Design System:**
  - Body background `#f4f6f9` (`--c-surface`), primary navy `#003087` (`--c-navy`), footer displays `Trường Đại học Quốc tế Miền Đông (EIU)` / `Phòng Kết Nối Cộng Đồng (OCE)` (`data-i18n-html="footer.org"`).
  - Sub-portal titles (`.pd-page-title h2`) compute to `1.5rem` (`24px`) on `/trainee/`, `/client/`, `/report/`, and `/admin/`.
- [ ] **`VI / EN` i18n (`i18n.js` + `#pdLangToggle`):**
  - Fresh browser context (`localStorage` cleared) defaults to `document.documentElement.lang === "vi"`.
  - Clicking `EN` and `VI` in `#pdLangToggle` updates visible text live across all 5 portals (including `#panelStatus`–`#panelProfile` on `/admin/` and dynamic client portal title) and persists `pd_lang`.
- [ ] **Desktop (`1440x900`) & Mobile (`390x844`) Responsive:**
  - `document.documentElement.scrollWidth <= window.innerWidth` on all 5 portals at both viewports (zero horizontal page overflow).
  - On `/admin/` at `390x844`: `.admin-nav` switches to `position: static` (zero sticky overlap with `#adminTopNav`), `.admin-two-col` stacks to 1 column, and tables (`#rolesList`, `#logRecent`, `#logEmailOtp`, `#pendingOrgsTable`, `#tables`) scroll inside their wrappers.
- [ ] **Canonical URL & Runtime Hygiene:**
  - Zero `console.error`, zero uncaught `pageerror`, zero CSP violations, and zero HTTP `5xx` responses across all tested flows.
  - Check-in QR modal on `/report` encodes `https://pd-onestop.centralhub.io.vn/trainee/?action=checkin`.
  - `/admin/` OAuth settings display Domain 1 (`https://pd-onestop.centralhub.io.vn`) and Domain 2 (`https://pd-onestop.pages.dev`).

---

## 5. Phase 4 — Go / No-Go Release Criteria, Production Deploy Sequence & Rollback Runbook

### 5.1 Go / No-Go Release Criteria
Release to Production (`main` / `--branch production`) is **GO** only when:
1. **100% of Phase 1 CLI/Static/SQL gates** pass with `0` failures.
2. **100% of `P0` test cases** in Phase 2 pass on `https://dev.pd-onestop.pages.dev` (with `OTP_MODE = "email"`).
3. **Zero unresolved `P0` or `P1` defects**, `0` HTTP `5xx` errors, `0` console/page errors, and Phase 3 Mobile (`390x844`) + `VI / EN` checks pass across all 5 portals.
4. Explicit user sign-off received.

### 5.2 Production Deploy Sequence (After Approval Only)
1. Confirm clean working tree on `feat/unified-hub-and-classroom-ops` (`git status`) and verify no secrets/credentials are staged (`git ls-files credential.md` empty).
2. Merge `feat/unified-hub-and-classroom-ops` into `main` (`git checkout main; git merge --no-ff feat/unified-hub-and-classroom-ops`).
3. Deploy from `3. Cloudflare PDHub/step 44 - Production Stable`:
   ```powershell
   npx wrangler pages deploy public --project-name=pd-onestop --branch=production
   ```
4. **Post-Deploy Smoke Tests on `https://pd-onestop.centralhub.io.vn`:**
   - `GET https://pd-onestop.centralhub.io.vn/api/health` → `200` (`dbMode: "psql"`).
   - `GET https://pd-onestop.centralhub.io.vn/api/debug/env` → `404`.
   - `GET https://pd-onestop.centralhub.io.vn/docs/CHANGELOG.md` → `200`.
   - Open `/`, `/trainee/`, `/client/`, `/report`, `/admin/` → verify `200`, `/?next=` redirect for unauthenticated child portals, default `vi` + `VI / EN` toggle, and authenticated `/admin/` Quick + Deep Health Check (`postgresConnection: ok`, `coreSpreadsheet: ok`, `feedbackSpreadsheet: ok`).

### 5.3 Rollback Runbook
If any `P0` regression, `5xx` spike, or auth/DB failure occurs after production deploy:
1. **Immediate Cloudflare Pages Rollback (Fastest, < 1 min):**
   - In Cloudflare Dashboard → Workers & Pages → `pd-onestop` → **Deployments**, locate the previous known-good `production` deployment and click **Rollback to this deployment** (or via CLI `npx wrangler pages deployment list --project-name=pd-onestop` then redeploy previous `main` commit).
2. **Git Revert (If code fix is needed):**
   - On `main`, run `git revert -m 1 <merge-commit-sha>` and redeploy `--branch=production`.
3. **Database / RBAC Policy Safety:**
   - If a Dynamic RBAC policy change caused unintended `403`s, restore `rbac_permissions_v1` in `/admin/` → `#tabRbac` (or via `pdc_system_settings`) without needing a code redeploy.
4. **Post-Rollback Verification:** Re-run `/api/health`, `/api/debug/env` (`404`), and one authenticated PIN login + `/admin/` Quick Check.
