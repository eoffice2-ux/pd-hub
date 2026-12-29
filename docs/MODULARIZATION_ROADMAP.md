# PD One-Stop Hub — Phased Zero-Regression Adoption Roadmap

> **Status:** **Waves 0–7 Complete (`dev-pt-07-pre-pd-release-gate`)** — Foundation All-Zeros Gate PASSED on `dev/foundation` (`https://dev.pd-onestop.pages.dev`, Immutable Preview `https://d9859238.pd-onestop.pages.dev`). Ready for Manual UAT & Phase F3 (`/pd/`).  
> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Companions:** [`docs/ARCHITECTURE_BOUNDARIES.md`](./ARCHITECTURE_BOUNDARIES.md) | [`docs/UI_DESIGN_SYSTEM.md`](./UI_DESIGN_SYSTEM.md) | [`docs/DEV_CHECKPOINTS.md`](./DEV_CHECKPOINTS.md) | [`docs/PROJECT_STANDARDS.md`](./PROJECT_STANDARDS.md)

---

## Phase F1 — Foundation Only (Zero Risk to Existing Portals)

Create **only new additive Layer 1 modules** and the automated boundary audit script. **Zero edits** to any existing portal HTML, JS, CSS, or backend route — guaranteeing 0% regression risk to Production.

| Milestone | Scope & New Files | Inputs to Confirm | Definition of Done (DoD) | Verification Command |
| :--- | :--- | :--- | :--- | :--- |
| **F1.1: Shared Design Tokens & Shell CSS** | `[NEW]` `public/css/shared/tokens.css`, `shell.css`, `components.css` | Confirm `--surface-canvas` (`#f6f7f9` vs `#f8f7f5`) and `--z-*` scale | Valid CSS, zero `!important` on tokens, strictly covers all tokens in `UI_DESIGN_SYSTEM.md` | Static CSS check + `git status` confirms 0 edits to existing portals |
| **F1.2: Shared Frontend Core & UI Primitives** | `[NEW]` `public/js/shared/portal-registry.js`, `api-client.js`, `auth-session.js`, `date-format.js`, `ui/{modal-engine,data-table,combobox,form-utils,toast}.js` | Confirm whether `ui/modal-engine.js` should work without Bootstrap JS (recommended: YES — zero dependency) | All files pass `node --check` & unit sanity checks; no side effects on existing portals | `node test-script/audit-esm-syntax.mjs` |
| **F1.3: Shared Backend Helpers & Portal Registry** | `[NEW]` `functions/_lib/auth/portal-registry.js`, `functions/_lib/http/{response,pagination,validation}.js` | Confirm standard error envelope `{ success: false, error, code? }` | Pure ESM, Workers-compatible, unit-tested locally with Node | `node --check` across `functions/_lib/http/*.js` & `auth/portal-registry.js` |
| **F1.4: Automated Boundary Audit Script** | `[NEW]` `test-script/audit-module-boundaries.mjs` | Confirm legacy allowlist baseline for existing 5 portals | Exits `0` against current codebase using explicit allowlist; fails `1` on simulated cross-portal import / bad `z-index` / `Promise.all(queryPostgres)` | `node test-script/audit-module-boundaries.mjs` |

### Phase F1 Actionable Checklist
- [x] Create `public/css/shared/{tokens,shell,components}.css`
- [x] Create `public/js/shared/{portal-registry,api-client,auth-session,date-format}.js`
- [x] Create `public/js/shared/ui/{modal-engine,data-table,combobox,form-utils,toast}.js`
- [x] Create `functions/_lib/auth/portal-registry.js` and `functions/_lib/http/{response,pagination,validation}.js`
- [x] Create `test-script/audit-module-boundaries.mjs` with documented legacy baseline allowlist
- [x] Create `test-script/test-shared-core-f1.mjs` unit & simulated-violation tests

---

## Phase F2 — Selective Harmonization (Risk vs. Benefit Matrix)

Existing Production portals are working and verified. Use this matrix to decide which items to harmonize after F1 vs. leave untouched until naturally revisited:

| Target Surface | Severity | Specific Issues Worth Fixing | Recommended Action | Risk | Benefit | Rationale |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`public/portal-switcher.js`** + **`public/js/home/main.js`** | **LOW–MED** | Hardcoded nav/card lists (`portal-switcher.js:330-365`, `home/main.js:44-124`), `z-index: 10050` collision, duplicate `/api/auth/me` call | **[x] Completed (F2.1)** | Low | **High** | Unlocks declarative Portal Registry for `/pd/` and fixes the global header `z-index` collision across all portals at once. |
| **Backend `auth/oauth/callback.js`, `access-type.js`, `verify-pin.js`, `security.js`** | **MEDIUM** | Hardcoded `ALLOWED_PORTALS` / `portal` enums / `pdadmin` omission in `access-type.js:67` & `user-roles.js:222` | **[x] Completed (F2.1)** | Medium | **High** | Small, surgical switch to `functions/_lib/auth/portal-registry.js` so `/pd/` auth works without cross-file hacks. |
| **Backend `Promise.all` on shared `pg.Client` (8 sites)** | **MEDIUM** | Concurrent queries on single request-scoped `pg.Client` (`report-data.js`, `feedback-summary.js`, etc.) + `waitUntil` race | **[x] Completed (F2.2)** | Medium | **High** | Prevents rare connection-drop failures under concurrent load; sequentialized pattern already proven in M11.4.3. |
| **`/report` (`report.html` + `js/report/main.js`, 3,956 lines)** | **HIGH** | 32 raw `fetch()` calls, missing TZ at `L2460`, no `onLangChange`, no mobile filter/table CSS, `.loading-overlay` (`1090`) under header | **TZ Fixed (F2.2); rewrite deferred** | **High** | Medium–High | Full rewrite carries high regression risk (60+ `window.*` exports). Fixed GMT+7 TZ at `L2460` in F2.2. |
| **`/admin` (`admin/index.html` + `js/admin/main.js`, 2,729 lines)** | **HIGH** | `#editUserRoleModal` inside `#panelRoles` (`L376`), mobile `button { width: 100% }` leaking to header (`L540-544`), `<html lang="en">` drift, duplicate `roles.js` logic | **[x] Targeted Fixes (F2.2)** | Medium | **High** | Moved `#editUserRoleModal` to `<body>`, scoped mobile CSS button rule, fixed `lang="vi"`. Bootstrap unification deferred. |
| **`/trainee` (`trainee/index.html` + `js/trainee/main.js`, 3,180 lines)** | **MED–HIGH** | 3 modals inside `<main>`, `#orgDisambiguationModal` (`10050`) collision, off-brand gold `#c59b27`, no `onLangChange` | **Targeted Fixes (F2.3)** | Medium | Medium | Move `#orgDisambiguationModal` to `--z-modal-stacked`, fix gold token, and leave GAS-era `callCloudflareAction` untouched (stable in Production). |
| **`/client` (`client/index.html` + `js/client/main.js`, 1,518 lines)** | **MEDIUM** | Broken `</main>` nesting at `L978-981`, raw `substring(0, 10)` date slice | **[x] `</main>` Fixed (F2.2)** | Low–Med | Low–Med | Fixed broken `</main>` closing tag; left `apiJson`/`showToast` stable. |

---

## Phase F3 — New `/pd/` Portal Built Native on Layer 1

Once Phase F1 (and approved F2.1 items) are complete, the upcoming `/pd/` redesign will plug in cleanly with **zero cross-portal coupling**:

1. **Declarative Registration (no hacks):**
   - Add 1 entry to `public/js/shared/portal-registry.js` and 1 entry to `functions/_lib/auth/portal-registry.js`.
   - Add `/pd` and `/pd/index.html` cache rules to `public/_headers` (and `/pd -> /pd/index.html 200` to `public/_redirects`).
   - Add `/pd/` RBAC permission keys (e.g., `pd_pricing_write`) to `functions/_lib/auth/rbac-service.js`.
2. **Isolated Portal Slice (Zero Allowlist Exemptions):**
   - `public/pd/index.html` — loads `css/shared/{tokens,shell,components}.css` + `css/portal-pd.css`, declares `#appModalRoot` & `#appToastRoot` directly under `<body>`, zero inline `onclick`.
   - `public/js/pd/*` — ES Modules importing **only** from `/js/shared/*`; uses `api-client.js` (with `409` handling), `date-format.js` (GMT+7 / VND / `MM/DD/YYYY` ↔ ISO), `ui/{modal-engine,data-table,combobox,form-utils,toast}.js`, and `onLangChange`.
   - `functions/api/pd/*` — uses `functions/_lib/http/{response,pagination,validation}.js`, `COUNT(*) OVER()`, optimistic locking `409`, sequential queries on `pg.Client`, and `waitUntil` with dedicated client for logging.
3. **Zero-Violation Gate:** `node test-script/audit-module-boundaries.mjs` passes with **zero allowlist entries** for `/pd/`.

---

## Approval Gate (STOP — Decisions Needed Before Phase F1)

Please confirm before any code edits begin:
1. **Surface token:** Keep balanced `--surface-canvas: #f6f7f9`, cool `#f4f6f9` (current `oce-theme.css`), or warm `#f8f7f5` (original `OCE_DESIGN_SYSTEM.md`)?
2. **`z-index` scale & modal engine:** Approve the Bootstrap-5-safe `--z-*` scale (`1020..1100`) and zero-dependency `ui/modal-engine.js` mounting into `#appModalRoot`?
3. **Phase F1 approval:** Ready to execute Phase F1 (additive Layer 1 foundation + `audit-module-boundaries.mjs`, zero edits to existing portals)?
4. **Phase F2 selection:** Which targeted F2 items from the Risk vs. Benefit matrix above do you want to include after F1 (recommended: `F2.1` Portal Registry switch + targeted CSS/DOM bug fixes only)?
