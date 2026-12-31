# PD One-Stop Hub — Dev Checkpoints & Rollback Ledger (`dev/foundation`)

> **Dev Branch:** `dev/foundation` (branched cleanly from `main` @ `9013f37`)  
> **Preview Alias:** `https://dev.pd-onestop.pages.dev` (`--branch=dev --project-name=pd-onestop`)  
> **Production Guardrail:** `main` / `--branch=production` (`https://pd-onestop.pages.dev`) is **strictly isolated** and never modified by checkpoint deployments or rollbacks.  
> **Pre-Branch Reference (F2.2 Preview):** `https://cfdcb69e.pd-onestop.pages.dev` (deployed prior to branching `dev/foundation`).

---

## 1. Branch Topology & `.gitignore` Hygiene

### 1.1 Exact `.gitignore` Cleanup (Execute at `dev-pt-00`)
Currently `!test-script/test-*.mjs` exposes **69** untracked local/step test scripts. Replace that broad rule with explicit CI/foundation whitelists and ignore `docs/_archive-m12/`:

```gitignore
# Local credentials backup (non-destructive, never commit)
credential.md
.dev.vars
drive-proxy.json

# Local M12 archive scratch artifacts
docs/_archive-m12/

# Test scripts (local dev only — explicitly whitelist tracked foundation/CI suites)
test-*.mjs
!test-script/test-shared-core-f1.mjs
!test-script/test-f2-2-fixes.mjs
!test-script/test-oauth-multirole.mjs
!test-script/test-ip-whitelist-e2e.mjs
!test-script/test-foundation-*.mjs
test*.js
test2.js
pg-test.cjs
```

*(Non-`test-*.mjs` tooling like `audit-module-boundaries.mjs`, `audit-dom-ids.mjs`, `audit-esm-syntax.mjs`, and `uat-post-patch.mjs` stays tracked automatically; `.dev.vars`, `drive-proxy.json`, `credential.md`, `docs/_archive-m12/`, and ~65 legacy local scripts stay ignored.)*

### 1.2 Creating `dev/foundation` & Tagging `dev-pt-00-f2.2-baseline`
> **Remote Push Note:** Pushing `dev/foundation` to `origin` is purely a **remote Git backup**. Cloudflare Pages Preview deploys are triggered manually via `npx wrangler pages deploy public --branch=dev --project-name=pd-onestop` — confirm Cloudflare Pages auto-build branch settings before pushing so `main`/Production is never affected.

```powershell
Set-Location "d:\Google Antigravity\261030 PD Onestop\3. Cloudflare PDHub\step 44 - Production Stable"

# 1. Branch dev/foundation directly from clean main (9013f37) without committing to main
git checkout -b dev/foundation; if ($LASTEXITCODE -ne 0) { throw "Branch creation failed" }
git rev-parse --short main origin/main

# 2. Verify ONLY intended files appear after .gitignore cleanup, then commit & tag
git status --short
git add .gitignore dev2612_implementation_plan.md docs/ARCHITECTURE_BOUNDARIES.md docs/MODULARIZATION_ROADMAP.md docs/UI_DESIGN_SYSTEM.md docs/PORTAL_FEATURE_TEST_SPEC.md docs/DEV_CHECKPOINTS.md functions/ public/ test-script/audit-module-boundaries.mjs test-script/test-shared-core-f1.mjs test-script/test-f2-2-fixes.mjs test-script/test-oauth-multirole.mjs
git commit -m "chore(foundation): capture F1 + F2.1 + F2.2 baseline on dev/foundation"; if ($LASTEXITCODE -ne 0) { throw "Commit failed" }

# 3. Create immutable annotated tag (never force-move dev-pt-* tags)
git tag -a dev-pt-00-f2.2-baseline -m "Checkpoint dev-pt-00: F1 + F2.1 + F2.2 baseline (allowlist=19)"; if ($LASTEXITCODE -ne 0) { throw "Tag failed" }

# 4. Deploy dev preview & push branch + tag (remote Git backup only; never touches production / main)
npx wrangler pages deploy public --branch=dev --project-name=pd-onestop
git push -u origin dev/foundation; git push origin dev-pt-00-f2.2-baseline
```

---

## 2. Checkpoint Ledger (9 Checkpoints)

| Tag | Wave / Scope | Commit SHA | Immutable Preview URL | Cloudflare Deployment ID | Legacy Allowlist Count | Auditor Verdict | Date |
| :--- | :--- | :--- | :--- | :--- | :---: | :--- | :--- |
| `dev-pt-00-f2.2-baseline` | **Baseline:** F1 Layer 1 Shared Core + F2.1 Portal Registry + F2.2 PG `Promise.all`/DOM/TZ fixes + `PROJECT_STANDARDS.md` + `GEMINI.md` *(pre-branch ref: `https://cfdcb69e.pd-onestop.pages.dev`)* | `5c1c0ff` | `https://2b530b23.pd-onestop.pages.dev` | `2b530b23` | `19` | `PASS (Baseline)` | `2026-12-28` |
| `dev-pt-01-layer1-adapters` | **Wave 1:** Layer 1 adapters (`combobox` `activeDialogZ+2`, `modal-engine`, `api-client`, `tabs`, `form-utils`), `oce-theme.css` (`:root` `!important`, z-index `145,527,644`, `>=44px` / `12px` mobile header), recursive `audit-dom-ids.mjs`, expanded `audit-module-boundaries.mjs`, `playwright-core` + `test-foundation-tier2.mjs` (`H-1`..`H-3`) | `a04924f` | `https://07663b9b.pd-onestop.pages.dev` | `07663b9b` | `16` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-02-home-and-backend-core` | **Wave 2:** Retire all 7 `bannedDuplicate` backend entries + `functions/api/admin/roles.js` dedup (`role-assignment-service.js`) + Home `api-client.js` & Indigo cleanup (`indigo: 15 -> 13`) | `16c4b04` | `https://308d8190.pd-onestop.pages.dev` | `308d8190` | `9` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-03-client-harmonization` | **Wave 3:** `/client/` vertical split (`<=600` lines/file), 3 modals, API, toast, dates, 36 inline → `data-action`, Indigo/3 breakpoints, remove `bootstrap.bundle.min.js`, Layer 1 `#appModalRoot` & `#appToastRoot .pd-toast` CSS fix | `0284aa6` | `https://7ddd2bee.pd-onestop.pages.dev` | `7ddd2bee` | `8` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-04-trainee-harmonization` | **Wave 4:** `/trainee/` vertical split (`<=600` lines/file), 3 modals out of `<main>` (`modalMount->0`), 6 modals, `#orgDisambiguationModal`, `onLangChange`, gold/Indigo/3 breakpoints, `375/375` zero overflow, `44px` mobile nav targets, remove `bootstrap.bundle.min.js`, `courses.js` rollback race fix | `9c2c6f4` | `https://0215f5ba.pd-onestop.pages.dev` | `0215f5ba` | `5` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-05-admin-harmonization` | **Wave 5:** `/admin/` frontend-only vertical split (`<=600` lines/file), 4 modals (`X`/`Esc`/backdrop), 3 comboboxes (`menuZ=1067>1065`), unified `api-client.js`, `ui/toast.js`, 85 inline → `data-action`, Indigo/3 breakpoints/z-index, `combobox.js` `rawIdx` & `close()` fixes | `7d649ec` | `https://e8277ce8.pd-onestop.pages.dev` | `e8277ce8` | `2` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-06a-report-core` | **Wave 6a:** `/report` core (`state.js`, 32 raw `fetch()` → `api-client.js`, 5 dates → `date-format.js`, 2 comboboxes + Bootstrap `_focustrap` fix, `onLangChange`, `ui/toast.js`, mobile CSS `375/375` & `>=44px`, Indigo `7→0`, z-index `123,275`, `allowlist 2→0`, Tier 2 `32/32`) | `abee73e` | `https://4864f5f0.pd-onestop.pages.dev` | `4864f5f0` | `0` | `PASS (Independent Auditor)` | `2026-12-28` |
| `dev-pt-06b-report-modals-tabs` | **Wave 6b:** `/report` vertical split (10 modules `<=554` lines/file, `0` raw `fetch`), 10 modals → `modal-engine.js`, 6 tabs → `ui/tabs.js`, `window.* 0/0`, `on*= 0/0`, `bs.js 0/0`, `indigo 0/0`, `allowlist 0`, `modal-engine.js` `createOverlay` backdrop fix | `fc6293b` | `https://1bf85baa.pd-onestop.pages.dev` | `1bf85baa` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-07-pre-pd-release-gate` | **Wave 7 (Gate):** Pre-`/pd/` Release Gate — docs synced (`PROJECT_STANDARDS.md`, `GEMINI.md`, `PROGRESS.md`, `MODULARIZATION_ROADMAP.md`, `dev2612_implementation_plan.md`), `/client/` mobile nav `44px` fix (`portal-client.css:133-136`), All-Zeros `0/0`, Tier 2 `32/32`, 8-tag & SHA-256 parity + 5-portal Final Auditor PASS | `7ccfc9e` | `https://d9859238.pd-onestop.pages.dev` | `d9859238` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-08a-security-backend-headers` | **Phase 8a:** Security P0s (`P0-1` OAuth `next` XSS + callback nonce CSP + `nosniff`, `P0-2` `admin`→`super_user` escalation block), Backend P1s (`P1-1` `set-pin` & `log-email-view`, `P1-2` `pdadmin` preview-readonly on `register-pending` & `pin/set`), `public/_headers` (`P1-4`), backend P2 (`admin/rbac`, `ip-whitelist`, `health`), unit tests + CSP check | `6ae4382` | `https://007cb90d.pd-onestop.pages.dev` | `007cb90d` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-08b-layer1-perf-shell` | **Phase 8b:** Single `/api/auth/me` + `isAdminUser` (`P1-3`), `combobox.js` `Esc`/`Enter`/race/debounce (`P1-5`), `modal-engine.js` `insertBefore` guard, mobile `375px` header fit (`P1-11`), self-hosted `/assets/logo-white.png` (`-45%` Load), lazy-loaded SheetJS (`-307 KB` on `/report`), Tier 2 `36/36` | `ec86168` | `https://0710e68e.pd-onestop.pages.dev` | `0710e68e` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-08c-portal-ux-hardening` | **Phase 8c:** Client cookie PIN (`P1-6`), `?inquiry=` deep-link escape (`P1-7`), double-submit locks (`P1-8`), Trainee double-submit & optimistic capacity (`P1-9`), `PDADMIN_PREVIEW_READONLY` `.code`/banner (`P1-10`), Admin `VI↔EN` RBAC/`#message` (`P1-12`), 3 styled primary CTAs `>=44px` (`P1-13`), same-file P2 fixes, Tier 2 `42/42` | `00ac99e` | `https://c4506b67.pd-onestop.pages.dev` | `c4506b67` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-08d-uat-ux-ia-org-search` | **Phase 8d:** Admin 5-group IA + `#pendingOrgsBadge` + underline sub-tabs + VI/EN status, Report `.pd-utility-toolbar` + iOS date labels + Switcher PIN shortcut, modal `align-items: flex-start` (Client/Report `375px` fit, no `portal-report.css` override) + `--bs-primary: #003087`, NFC bilingual accent-insensitive org search + `mass-register.js` cols + `register-pending.js` dedupe/DDL, Tier 2 `46/46` | `60d7907` | `https://9f3d4189.pd-onestop.pages.dev` | `9f3d4189` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-08e-ios-combobox-ui-polish` | **Phase 8e:** Hide raw hex `company_id` from org dropdown labels (`showId: false`, secondary row only), `visualViewport` clamping & listener cleanup in `combobox.js`, inline `#profileBtn` on mobile `/admin/` & `/report` (no orphan row), `.pd-subtab` `gap: 6px`, `"QR Điểm danh"` / `"Check-in QR"`, `:focus-visible` modal close ring (zero backend/DB changes), Tier 2 `49/49` | `1ced5e7` | `https://08e9159c.pd-onestop.pages.dev` | `08e9159c` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09a-combobox-badge-i18n-fixes` | **Phase 9a:** Combobox strict No-Overlap (`computeMenuPosition`) + mobile focus scroll, Layer 1 `scope-badge.js` + `setting_school_office` name lookup (resolve `T0001`, 1 colon, zero `•`), `vi["admin.title"]` `"Quản Trị PD Hub"`, `"Wi-Fi Whitelist"`, `client/trainees.js` `t()` wiring, Tier 2 `52/52` | `f7a5bec` | `https://05f059eb.pd-onestop.pages.dev` | `05f059eb` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09a-hotfix-ios-combobox` | **Phase 9a Hotfix:** DOM-anchored `position: absolute` combobox inside `.pd-combobox-wrap` (eliminates iOS WebKit `position: fixed` drift) + modal clipping ancestor + `scrollIntoView(center)` resync, horizontal `.pd-combobox-option--action` (`#useThisNameBtn` 1-row), `09a-1` `offsetTop: 180` test, roadmap notes (`09b` Jakob/T0001 scan, `09c/e/f` pure VI rules), Tier 2 `52/52` | `530dbe3` | `https://f40ebaac.pd-onestop.pages.dev` | `f40ebaac` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09b-db-unified-profile-kpi` | **Phase 9b:** Live Postgres migration (`account_type`, `eoffice2` → `service_account` / `NULL` type, `v_active_trainees` Option A owned by `appsheet` + `GRANT SELECT`, `hung.leminh89` `departments: []` preserving `"traineeType":"all"` — `307` total / `148` EIU / `9` Jakob), shared `pin-service.js` (dual-write, mismatch tolerance, `403 SERVICE_ACCOUNT_PIN_DISABLED`) wired to all 5 PIN routes, unified `/api/profile`, KPI isolation (`client-repo`/`pending-org-repo`), `!isEiu` guard (`client-repo`/`scope-badge`/`roles-rbac`), Tier 2 `55/55` | `81a4b72` | `https://8196454b.pd-onestop.pages.dev` | `8196454b` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09c-shared-shell-primitives` | **Phase 9c:** Layer 1 `ui/portal-shell.js` (`Home`-first/`Profile`-last, overflow fade, `?view=`/`popstate`), `ui/unified-profile.js` (`service_account` PIN hide, `enableEiuAcademicFields` slot, DOM-anchored combobox), canonical 3-Tier Shell CSS, pure VI/EN `shell.*`/`profile.*` keys (46 keys, 0 ` / `), `portal-switcher.js` `pd:shell:navigate` hook + legacy fallback, track `sql_migrations/*.sql`, Adapters `12/12`, Tier 2 `55/55` | `8f6fe6c` | `https://ed77c318.pd-onestop.pages.dev` | `ed77c318` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09d-report-shell-page-first` | **Phase 9d:** `/report` → 3-Tier Unified Shell (`portal-shell.js`, `Home → Classes → [Roles] → [Wi-Fi Whitelist] → Profile`), Page-First `#viewReportRoles`/`#viewReportWifi`/`#viewReportProfile` (`mountUnifiedProfileView`), removed `#profileBtn`/`.pd-utility-toolbar`/legacy modals, `?view=` History API + RBAC deep-link guard, pure VI/EN `i18n-report.js`, `loadBusinessRoles({ clearMsg })` fix, Tier 2 `57/57` | `80c9c8d` | `https://9853a358.pd-onestop.pages.dev` | `9853a358` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09d-hotfix-visual-polish` | **Phase 9d Hotfix:** Fixed 3 Blocking + 3 Minor Browser UAT bugs (`<div class="pd-main-card-header">` + scoped `oce-theme.css` + deep-navy H1, mobile PIN `flex: 0 0 auto`, equal single-line `Cancel`/`Save` `44px` `topDiff: 0`, wrapped `.pd-profile-email-badge`, `.pd-scope-pill` `nowrap` label, `data-i18n` on Gender `<option>`s + localized `business-roles.js` badges/scope prefix), Tier 2 visual guards `57/57` + UAT screenshot PASS | `7baa3c6` | `https://dd02f552.pd-onestop.pages.dev` | `dd02f552` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09e-admin-client-trainee-shell` | **Phase 9e:** Migrated `/admin/`, `/client/`, `/trainee/` to 3-Tier Unified Portal Shell (`portal-shell.js`, `Home`-first/`Profile`-last, `<div class="pd-main-card-header">`, `?view=`/`popstate`), extracted `ui/unified-profile-fields.js`, mounted single-source `UnifiedProfileView` across all 4 portals (incl. `/trainee/` EIU academic slot + org combobox/disambiguation, `eoffice2` PIN hide on `/admin/`), removed orphan `#profileBtn` on `/admin/`, pure VI/EN `i18n-client.js`/`i18n-trainee.js`, `client/trainees.js` EN fallback, Tier 2 `60/60` + 12 UAT screenshots PASS | `d19dd3c` | `https://c925927e.pd-onestop.pages.dev` | `c925927e` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09e-hotfix` | **Phase 9e Hotfix:** `public/_headers` `max-age=0, must-revalidate` for JS/CSS (fixes stale HTML/JS cache split), `/admin/` horizontal status buttons at `1280px`/`1100px`, removed `"Tài khoản và Phân quyền"` card across all 4 Profile pages, added View Mode (default `disabled` + `Edit`) ↔ Edit Mode (`Cancel` restore/re-lock, independent PIN, Student `position` lock), fixed Trainee `isNew` onboarding save unhiding `#traineeShellNav` + `popstate` guard + `Forbidden` `forceEdit: true`, localized `client/profile.js:68`, Tier 2 `63/63` + 5 UAT screenshots PASS | `f929c10` | `https://1be52355.pd-onestop.pages.dev` | `1be52355` | `0` | `PASS (Independent Auditor)` | `2026-12-29` |
| `dev-pt-09e-hotfix-2` | **Phase 9e Hotfix-2:** iPhone `375px` UAT fixes — `.pd-subtabs-wrap` left/right overflow fade, pure VI/EN Role Matrix header + extracted `admin/role-matrix-view.js` (`198L`; `roles-rbac.js` `595→514L`) with mobile `<=768px` card layout & balanced desktop 9-col table, `<meta name="format-detection">` + iOS data-detector underline suppression + Font Awesome `.pd-trainee-type-badge` (fixes `S taff`/`St aff` ZWJ offset split) + coarse-pointer sticky `:hover` reset, Trainee Detail Modal `(count)` attached + mobile stacked course cards + desktop `<colgroup>` wrapping table, Tier 2 `66/66` (`0` DB writes) + 9 UAT screenshots PASS | `1e90bd9` | `https://df0e4bf7.pd-onestop.pages.dev` | `df0e4bf7` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09e-hotfix-3` | **Phase 9e Hotfix-3:** 4-portal `UnifiedProfileView` parity — live `03_restore_eoffice2_student_type.sql` (`eoffice2` `account_type='service_account'` + `"trainee type"='Student'`, `v_active_trainees=0`), `enableEiuAcademicFields: true` on `/admin/`/`/client/`/`/report` (eliminates raw `T0001`), `ALL_SCOPES` on `schools`/`programs`/`organizations/search`, 2-way `GET`/`POST /api/profile` & `/api/trainee/profile` (`service_account` PIN hide + DB `traineeType` preserved), 3-option Gender (`9013f37`), digits-only `phone`, safe external org save, `/trainee/` `VI↔EN` `TypeError` & double `fas` fix, `/client/` modal `Khảo Sát` col `12%→15%` (`0px` overflow), Tier 1 `13/13` Adapters, Tier 2 `69/69` + 6 UAT screenshots + QA PASS | `156b047` | `https://40854de8.pd-onestop.pages.dev` | `40854de8` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09f-contract-tests-governance` | **Phase 9f (Final Phase 9 Gate):** 4 minor cleanups (`format-detection` on all 5 entrypoints, `admin.roles.super_note` & `admin.roles.err_self_delete` localized w/ backtick fix, `escapeHtml(t(...))` in `client/trainees.js`), `IP Wi-Fi` → `Wi-Fi Whitelist` & `(Client Portal)` cleanup, `#staffRegGender` 3-option parity (`""`/`Male`/`Female`), 6 static gates in `audit-module-boundaries.mjs` (`#profileBtn`, `<header>`, 4-portal parity, `_headers`, RBAC card, `format-detection`), 6-dict pure VI/EN & Gender lock (`14/14` Adapters), 5 Tier 2 Contract Suites (`C-SHELL`, `C-I18N`, `C-HYGIENE`, `C-MOBILE-COMBO`, `C-PROFILE-KPI`, `74/74`, `0` DB writes), 8 permanent `UI/UX & Profile Invariants` in `GEMINI.md` & `PROJECT_STANDARDS.md` | `94672c3` | `https://884fabac.pd-onestop.pages.dev` | `884fabac` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09g-deploy-force-refresh` | **Phase 9g (Deploy Force-Refresh):** `scripts/stamp-version.mjs` (idempotent `public/version.json` + `<meta name="pd-build-version">` + local `?v=` only, skipping CDN), `package.json` `stamp:version`/`deploy:dev`/`deploy:prod`, `/version.json` `no-store, no-cache, must-revalidate` + HTML `no-cache, no-store, must-revalidate`, `public/js/shared/version-guard.js` (`246L`, zero SW/inline/`window.*`, `_v` strip preserving query params, 4 triggers, 60s loop guard, non-destructive pure VI/EN `#pdVersionBanner` w/ `onLangChange`) wired across all 5 portals, `public/index.html` `components.css`, Phase 09g static/unit gates (`59/59` ESM, `15/15` Adapters), Tier 2 `C-VERSION-GUARD` (`75/75`, `0` DB writes), 4 visual UAT banner PNGs + QA PASS | `5bc1df4` | `https://45162f04.pd-onestop.pages.dev` | `45162f04` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09h-pd-verified-orgs-and-spa-save` | **Phase 9h (PD-Verified Orgs & SPA Save Loader):** Unified `OCE + PD-only (verified)` org search (`searchUnifiedOrganizationsPsql`, `mergeUnifiedOrgResults`), read-path name resolution (`resolveOrganizationNameByIdPsql`, `resolveOrganizationNamesMapPsql`), `batchReassignTraineesOrganization` allowing `pd_*` verified targets + self-merge `400` + emptied duplicate → `'removed'`, `.pd-org-source-badge` (`Đã xác minh PD` / `PD Verified`, zero raw `pd_*` leak), `exclude_id` on Batch Reassign, `verified_only=1` on Report Roles & Staff Register, Layer 1 ref-counted `loading-overlay.js` (`91L`, `#pdGlobalLoader`, `finally`-safe) across all 5 portals w/ awaited in-place refresh, EIU `schools`/`programs` cache, `#dynamicFormContainer` `e.preventDefault()`, `version-guard.js` post-save race lock, Tier 1 (`60/60` ESM, `16/16` Adapters), Tier 2 `C-PD-VERIFIED-ORG` & `C-SPA-SAVE-LOADING` (`77/77`, `0` DB writes), 6 UAT PNGs + QA PASS | `6cac50b` | `https://184cdbcc.pd-onestop.pages.dev` | `184cdbcc` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09h-hotfix` | **Phase 9h Hotfix:** Fixed `batchReassignTraineesOrganization()` remaining-count name-fallback bug (`NULLIF(TRIM(COALESCE("trainee organization id"::text, '')), '') IS NULL` + `COALESCE("account_type", 'person') = 'person'`, matching `listPendingOrgs()`) so emptied `pd_*` duplicates merged into same-name `OCE`/`pd_*` verified targets auto-flip to `'removed'`; optional `db` DI param for real fake-DB unit test (`17/17` Adapters); disabled `Reassign (0)` (`aria-disabled="true"`) + removed clickable `data-action` on `0 trainee(s)` badge + empty guard in `openBatchReassignModal` + `#pendingOrgsBadge` refresh; deterministic `C-VERSION-GUARD` busy trigger; Tier 2 `77/77` (`0` DB writes) + QA PASS | `dd98cae` | `https://756886fd.pd-onestop.pages.dev` | `756886fd` | `0` | `PASS (Independent QA Verifier)` | `2026-12-30` |
| `dev-pt-09i-profile-validation-acronym-policy` | **Phase 9i (Validation, Acronym Search, Policy & PD Check-in):** Live migration `04_policy_versions_and_consents.sql` (`appsheet` owner, `v1.0` active, `engagement@eiu.edu.vn`), 2-layer profile validation (`phone` optional / `8-15` digits, removed `"trainee phone"` from registration, `actor: "staff"` & `""` on Report routes), acronym org search (`org-search.js`, `deleted_at IS NULL`, `exactAcronymMatch` suppresses `+ Dùng tên này`), Global Access Gate (`onboarding-gate.js` + `policy-consent.js` `openModal({ content, footer })`, hides `#viewLogin`/`#loginCard`, preserves deep-link URLs, fixes `BUG-DL1`/`BUG-DL2`, `#psPolicyBtn` above `#psLogoutBtn`, `report/pin.js` `reportApi`), Admin `Cài đặt` 2 subtabs (`#subtabOauth` \| `#subtabPolicy` for `admin`+`super_user`), Tier 1 (`65/65` ESM, `18/18` Adapters), Tier 2 (`82/82`, `0` DB writes), 7 Visual UAT PNGs + QA PASS | `262beb2` | `https://67288471.pd-onestop.pages.dev` | `67288471` | `0` | `PASS (Independent QA Verifier)` | `2026-12-31` |
| `dev-pt-09i-hotfix` | **Phase 9i Hotfix:** Synced policy unit name (`Phòng Kết nối Cộng đồng (OCE) - Bộ phận Phát triển Chuyên môn (PD Hub)` / `Office of Community Engagement (OCE) - Professional Development Hub (PD Hub)`, zero standalone `PDC`) across `04_policy_versions_and_consents.sql`, `functions/_lib/domain/policy.js`, `public/js/shared/policy-content.js`, and live `public.pdc_policy_versions` `v1.0` (`rowCount: 1`, `pdc_policy_consents` untouched `0→0`); added live VI/EN `policy.profile_service_exempt` label (`Tài khoản hệ thống (Miễn xác nhận)` / `Service account (Exempt)`) with `data-i18n` for `service_account` accounts (`eoffice2@eiu.edu.vn`), keeping `Xem chính sách` link; Tier 1 (`65/65` ESM, `18/18` Adapters), Tier 2 (`82/82`, `0` DB writes), 4 VI/EN UAT PNGs + QA PASS | `01e5f85` | `https://73b7a34d.pd-onestop.pages.dev` | `73b7a34d` | `0` | `PASS (Independent QA Verifier)` | `2026-12-31` |
| `dev-pt-09i-hotfix-2` | **Phase 9i Hotfix-2 (No Login Flash, In-Place Switcher Nav & Home Onboarding Centered Layout):** Default-hid `#hubAuthSection`/`#viewLogin`/`#loginCard` in all 5 HTML entrypoints + pure-CSS `html.auth-checking` OCE spinner (`var(--z-loading)`, `prefers-reduced-motion`); deferred `auth-checking` removal until post-render/post-gate/explicit-login across all 5 portals + `onboarding-gate.js` with `try/catch` fail-safes & `prevDisplay` restore in both `policy` & `onboarding` cases; switched `trainee`/`client` boot to `DOMContentLoaded` + removed dead listener + supported `?focus=pin`; 1-time transient retry in `auth-session.js`; in-place `pd:shell:navigate` (`portal-switcher.js` `566L <= 600L`); hid `#hubLandingRow` on `/` during onboarding and centered 1-column `#hubOnboardingSection` (`max-width: 780px`, `centerDelta: 0`, `375/375` & `1280/1280`); Tier 1 (`65/65` ESM, `18/18` Adapters, All-Zeros `0/0`), Tier 2 (`83/83` incl. extended `C-NAV-NO-LOGIN-FLASH`, `0` DB writes), 2 Visual UAT PNGs + QA PASS | `602b0a3` | `https://56b024f8.pd-onestop.pages.dev` | `56b024f8` | `0` | `PASS (Independent QA Verifier)` | `2026-12-31` |
| `dev-pt-09i-hotfix-3` | **Phase 9i Hotfix-3 (Single-Portal Auto-Redirect & Option 2A Nav Hygiene):** Added unified `getAuthorizedWorkPortals(me)` (`portal-registry.js`, `trainee.access` rejects empty `roles: []`) + pure VI/EN `home.no_portal_access` (`i18n-home.js`); Home `/` priority (`?next=` → 1-portal `window.location.replace()` keeping `auth-checking` ON → `>=2` cards → `0`-portal safe notice w/ logout dropdown); `shouldRestoreOnReady` in `onboarding-gate.js` (`0` flash on post-onboarding/policy redirect); hid `Trang chủ` in dropdown (`portal-switcher.js` `577L <= 600L`) & intercepted `.pd-oce-logo-link` in-place for 1-portal users; Option 2A `hideHome` in `portal-shell.js` + `trainee/main.js`; `oauth/callback.js` untouched; Tier 1 (`65/65` ESM, `18/18` Adapters, All-Zeros `0/0`), Tier 2 (`84/84` incl. `C-SINGLE-PORTAL-REDIRECT`, `0` DB writes), 3 Visual UAT PNGs + QA PASS | `b3a7494` | `https://556b17c3.pd-onestop.pages.dev` | `556b17c3` | `0` | `PASS (Independent QA Verifier)` | `2026-12-31` |
| `prod-v2026-12-31-phase9` | **Production Release (Phase 9 `09a`→`09i-hotfix-3`):** Merged `dev/foundation` (`b3a7494`) into `main`, stamped build **`20261231-090058-b3a7494`**, tagged rollback **`prod-pre-phase9-9013f37`** (`9013f37`), deployed `--branch=production` (`https://pd-onestop.pages.dev`); cleaned up `uat.student.cit2601@eiu.edu.vn` (`0` rows across all 8 tables, `v_active_trainees` `306→306`); live `/api/health` (`psql`), `/version.json` (`no-store`), `/api/policy/active` (`v1.0` OCE - PD Hub), `max-age=0, must-revalidate` JS/CSS, 5-portal smoke (`0` console/page errors), Tier 2 **`84/84`** (`0` real DB writes) | `1b91c9f` | `https://de6d2527.pd-onestop.pages.dev` | `de6d2527` | `0` | `PASS (Production Live)` | `2026-12-31` |

---

## 3. Non-Destructive Restore Runbook (Windows PowerShell 5.1 Safe)

### Step A — Archive Failed State First
```powershell
Set-Location "d:\Google Antigravity\261030 PD Onestop\3. Cloudflare PDHub\step 44 - Production Stable"
$FailedWave = "dev-pt-03"                # wave being rolled back
$TargetTag  = "dev-pt-02-home-and-backend-core"
$Stamp      = Get-Date -Format "yyyyMMdd-HHmm"
$ArchiveRef = "archive/$FailedWave-failed-$Stamp"

$CurrentBranch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($CurrentBranch -ne "dev/foundation") { throw "Abort: expected dev/foundation, got $CurrentBranch" }

$Dirty = git status --porcelain
if ($Dirty) {
  $SecretLeak = $Dirty | Select-String -Pattern '\.dev\.vars|drive-proxy\.json|credential\.md'
  if ($SecretLeak) { throw "ABORT: Sensitive file detected in git status: $SecretLeak" }
  git add -A; git commit -m "wip($FailedWave): snapshot failed state prior to rollback to $TargetTag"
  if ($LASTEXITCODE -ne 0) { throw "Snapshot commit failed" }
}

git branch $ArchiveRef HEAD; if ($LASTEXITCODE -ne 0) { throw "Archive branch failed" }
git tag -a "tag-$ArchiveRef" -m "Archived failed state of $FailedWave before reset to $TargetTag"; if ($LASTEXITCODE -ne 0) { throw "Archive tag failed" }
Write-Output "Archived failed state at branch '$ArchiveRef' ($(git rev-parse --short HEAD))"
```

### Step B — Reset `dev/foundation` to Target Tag
```powershell
git rev-parse --verify "refs/tags/$TargetTag"; if ($LASTEXITCODE -ne 0) { throw "Unknown tag: $TargetTag" }
git reset --hard $TargetTag; if ($LASTEXITCODE -ne 0) { throw "Reset failed" }
node test-script/audit-esm-syntax.mjs; if ($LASTEXITCODE -ne 0) { throw "ESM audit failed" }
node test-script/audit-module-boundaries.mjs; if ($LASTEXITCODE -ne 0) { throw "Boundary audit failed" }
# Sync remote dev/foundation only if already pushed (never force-push main!):
# git push --force-with-lease origin dev/foundation
```

### Step C — Re-Deploy Dev Preview & Verify SHA-256 Parity
```powershell
npx wrangler pages deploy public --branch=dev --project-name=pd-onestop
if ($LASTEXITCODE -ne 0) { throw "Wrangler preview deploy failed" }

$Health = Invoke-RestMethod -Uri "https://dev.pd-onestop.pages.dev/api/health" -Method Get -Headers @{ "Cache-Control" = "no-cache" }
if (-not $Health.success -or $Health.dbMode -ne "psql") { throw "Preview /api/health failed" }
Write-Output "Preview /api/health OK: dbMode=$($Health.dbMode) timestamp=$($Health.timestamp)"

$Assets = @(
  @{ Url = "https://dev.pd-onestop.pages.dev/portal-switcher.js";           Local = "public/portal-switcher.js" },
  @{ Url = "https://dev.pd-onestop.pages.dev/js/shared/portal-registry.js"; Local = "public/js/shared/portal-registry.js" },
  @{ Url = "https://dev.pd-onestop.pages.dev/css/shared/tokens.css";        Local = "public/css/shared/tokens.css" },
  @{ Url = "https://dev.pd-onestop.pages.dev/";                             Local = "public/index.html" }
)
$Sha = [System.Security.Cryptography.SHA256]::Create()
foreach ($a in $Assets) {
  $RemoteBytes = (Invoke-WebRequest -Uri $a.Url -UseBasicParsing -Headers @{ "Cache-Control" = "no-cache" }).RawContentStream.ToArray()
  $LocalBytes  = [System.IO.File]::ReadAllBytes((Resolve-Path $a.Local))
  $RemoteHash  = [System.BitConverter]::ToString($Sha.ComputeHash($RemoteBytes)).Replace("-", "")
  $LocalHash   = [System.BitConverter]::ToString($Sha.ComputeHash($LocalBytes)).Replace("-", "")
  if ($RemoteHash -ne $LocalHash) { throw "Asset mismatch on $($a.Local): remote=$RemoteHash local=$LocalHash" }
  Write-Output "MATCH $($a.Local) ($($LocalBytes.Length) bytes, SHA256=$($LocalHash.Substring(0,12)))"
}
```

### Step D — Confirm Production (`main` / `--branch=production`) Is Untouched
```powershell
$LocalMain  = (git rev-parse main).Trim()
$OriginMain = (git rev-parse origin/main).Trim()
if ($LocalMain -ne $OriginMain) { throw "ALERT: local main ($LocalMain) diverged from origin/main ($OriginMain)!" }
Write-Output "Git Production parity OK: main == origin/main == $($LocalMain.Substring(0,7))"

$ProdHealth = Invoke-RestMethod -Uri "https://pd-onestop.pages.dev/api/health" -Method Get -Headers @{ "Cache-Control" = "no-cache" }
if (-not $ProdHealth.success -or $ProdHealth.dbMode -ne "psql") { throw "Production /api/health failed!" }
Write-Output "Production live OK: https://pd-onestop.pages.dev (dbMode=$($ProdHealth.dbMode))"
```
