# PD One-Stop Hub — Architecture Boundaries & Modularization Blueprint

> **Status:** Read-Only Audit & Blueprint (Pending Approval)  
> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Scope:** `/`, `/trainee/`, `/client/`, `/report/`, `/admin/`, `functions/_lib/`, `functions/api/`  
> **Constraint:** Zero runtime code, database, or deployment changes were performed during this audit.

---

## 1. Duplication & Coupling Inventory (Evidence-Backed)

### 1.1 Frontend Duplication Matrix (`public/`)

| Concern / Pattern | `/` Home | `/trainee/` | `/client/` | `/report/` | `/admin/` | Impact |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`fetch` / API wrapper** | 5 raw `fetch()` calls (`home/main.js:140,178,202,231,262`) | `pdcFetch()` (`trainee/main.js:97-162`) + GAS-era `callCloudflareAction()` (`L168+`) | `apiJson()` (`client/main.js:116-162`) — near-duplicate of `pdcFetch` | **32 raw `fetch()` calls**; no wrapper; only `loadReportData()` (`L565-605`) retries 401 | **2 wrappers** (`api()` `L503-517`, `apiBearerRequest()` `L1609-1642`) + raw `fetch()` (`L436,472`) | Inconsistent headers, error parsing, and cookie recovery |
| **`401` session redirect / auth** | `hydrateHubSession()` (`L136-161`) -> `showUnauthenticated()` | `pdcFetch()` (`L121-149`) -> cookie retry + modal + 2.5s `reload()` | `apiJson()` (`L128-152`) -> cookie retry + modal + 2.5s `reload()`; `bootClientApp()` (`L1471`) -> `/?next=...` | `checkAutoLogin()` (`L117-159`) & `loadReportData()` (`L575-589`) -> immediate `/?next=...` | `canRecoverAdminCookie()` (`L433-444`), `loadStatus()` (`L476-486`), `apiBearerRequest()` (`L1622-1628`) -> `logoutAdmin()` + `reload()` | Duplicated `/api/auth/me` calls (`portal-switcher.js:493-520` also calls it); 20+ legacy `localStorage` keys (`portal-switcher.js:269-280`) |
| **`409` conflict handling** | None (0) | None (0) | None (0) | None (0) | None (0) | Conflicts fall into generic `!res.ok` errors |
| **XSS `escapeHtml`** | Not imported (uses `textContent` / `t()`) | Imports shared `escapeHtml` (`dom.js:5-12`) | Imports shared + creates `escapeHTML` alias (`L597`) & `window.escapeHTML` (`L1503`) | Imports shared | Imports shared | Plus private duplicate in `portal-switcher.js:7-15` (classic `<script defer>`) |
| **Date / GMT+7 / Currency** | None | `parseDateString` (`L1466`) + `formatVietnamDisplayDateTime` (`L2627-2645`) | Raw `.substring(0, 10)` (`L1033-1034`) | `parseDate` (`L1234`) + 5 inline formatters (`L1295-1342,1734,2460*,3103,3667,3742`) *`L2460` missing `timeZone: "Asia/Ho_Chi_Minh"`* | 3 inline `toLocaleString("vi-VN")` calls (`L493,1648,1919`) | Timezone bug risk on non-VN browsers; **0 currency (VND) formatters** |
| **VI/EN i18n & `onLangChange`** | Subscribes (`L309`) | **Does NOT subscribe** to `onLangChange` | Subscribes (`L22`) | **Does NOT subscribe** to `onLangChange` | Subscribes (`L2664`); `admin/index.html:2` has `<html lang="en">` drift | Dynamic UI in `/trainee/` & `/report/` stays stale on language toggle |
| **Modals / drawers & DOM mount** | None | Bootstrap 5 + custom `#orgDisambiguationModal`; **3 modals mounted inside `<main>`** (`trainee/index.html:402-542`) | Bootstrap 5; **broken `</main>` inside `#viewPersonal`** (`client/index.html:978-981`) | Bootstrap 5; 10 modals at `<body>` (cleanest) + `bindStackedModalLayering()` (`L2482-2494`) | Custom div overlays (no Bootstrap JS); **`#editUserRoleModal` inside `#panelRoles` tab container** (`admin/index.html:376`); no backdrop-click close | Fixed positioning breaks if tab/ancestor gains `transform`/`contain`; backdrop hacks duplicated |
| **Toast / alert banners** | Inline `.alert` (`#hubAuthAlert`) | `showToast` (`L3098-3133`) + `showAlert` (`L3028-3050`) | Duplicate `showToast` (`L27-57`) + `showAlert` (`L170-191`) | `.empty` banner only (`showLoginMsg` `L103-107`); no toast | `.empty` banner only (`showLogin`/`showMessage` `L519-528`); no toast | No unified toast or confirm dialog |
| **Searchable dropdowns** | None | `initSearch` (`L1001-1091`) | None | 2 copies: `searchStaffOrganizations` (`L2601`), `searchBizOrganizations` (`L3452`) | 3 copies: `L1060-1101`, `L1224-1265`, `L2312-2355` | 6 ad-hoc autocompletes; 0 ARIA keyboard comboboxes |
| **Pagination / filter tables** | None | None | `filterTraineesTable` (`L846`) | `filterSections` (`L790`), `filterBusinessRoles` (`L3558`) | `filterAndRenderRecentLogs` (`L1833`) | **0 pagination components**; all rows rendered in single DOM pass |
| **`window.*` global coupling** | **0 exports** (clean `addEventListener`) | **39 exports** (`L3139-3180`) + `window.__*` flags | **30 exports** (`L1487-1518`) + `window.__*` flags | **60+ exports** (`L3886-3956`) | **50+ exports** (`L2673-2729`) + flags | Heavy global namespace coupling due to inline `onclick`/`oninput`/`onchange` |

> **Cross-portal ES imports:** None currently exist — every portal imports only from `/js/shared/*`. However, `portal-switcher.js` acts as a global side-effecting script exporting `window.clearLocalPortalAuth`, `window.initUserMenu`, `window.clearMultiPortalSession`, and `window.syncMultiPortalSession`.

---

### 1.2 Backend Duplication Matrix (`functions/_lib/` & `functions/api/`)

| Concern / Pattern | Existing Shared Helper | Duplication / Drift Found |
| :--- | :--- | :--- |
| **Session + RBAC guards** | `functions/api/_middleware.js:6-8` (DB only, **no auth middleware**); `functions/_lib/security.js:174-341` (`requireSessionScope`, `requirePermission`, `requireAdminOrDebug`) | **Admin (4 patterns):** `verifyAdminAuth` duplicated in `admin/status.js:15-25` & `admin/pending-orgs.js:7-18`; `roles.js:15-31` & `oauth-settings.js:6-24` duplicate `super_user` checks (`roles.js:23` redundantly checks `isAdminEmail`); `admin/rbac.js:14,32` uses `requireAdminOrDebug` (allows regular `admin`); `admin/roles.js:55-129` duplicates `role-assignment-service.js:26-152`.<br>**Report (4 patterns):** `requirePermission` (7 routes); `requireAdminOrDebug` + `requirePermission` (`report-data.js:13-18`); `requireAdminOrDebug` + `requireReportSession` + inline role check (`feedback-summary.js:13-31`); broken `requireAdminSession` + inline check missing `pdadmin` (`log-email-view.js:10-29`); hardcoded `["pdadmin","admin","super_user"]` (`ip-whitelist.js:15,19,41,98`).<br>**Debug:** `debug/_middleware.js:8-30` already gates all debug routes, yet 8 child routes redundantly call `requireDebugToken` / `requireAdminOrDebug` (and `sheets.js:21` adds `requireClientSession`).<br>**Token parsing:** `auth/me.js:6-23` (`extractAuthTokens`) duplicates Bearer/cookie parsing from `security.js:175-183` & `oauth/callback.js:11-20`.<br>**Trainee preview boilerplate:** 9 routes manually repeat `isPdadminPreviewOnly(auth, env)`. |
| **`NO_STORE_HEADERS` & JSON responses** | `security.js:11-28` (`jsonResponse` already spreads `NO_STORE_HEADERS` + `nosniff`); `security.js:31-41` (`jsonResponseCacheable`) | Redundant `NO_STORE_HEADERS` passed into `jsonResponse()` in `report/ip-whitelist.js:33,35,90,92,139,141` & `trainee/checkin/data.js:49,106`. Inline `new Response(JSON.stringify(...))` bypassing `jsonResponse` in `health.js:3-35`, `auth/logout.js:25-28`, and `debug/psql/table.js:5-13`. |
| **Error JSON envelope** | Dominant: `{ success: false, error: "..." }` with HTTP 4xx/5xx | `auth/verify-pin.js:51,127` & `trainee/pin/verify.js:50,63,89` return HTTP **200** `{ success: true, data: { ok: false } }`. `trainee/checkin/submit.js:38` uses `message` with no `error` field. `security.js:393-399` is the only place returning `code`. `admin/auth/send-otp.js:58` rethrows instead of returning 500 JSON. |
| **Pagination** | None (`COUNT(*) OVER()` absent across entire backend) | 6 ad-hoc limit/offset clampers: `psql-adapter.js:25-30,90-93` (max 500), `app-logs.js:77` (max 200), `client-repo.js:149` (max 1000), `organization-repo.js:21,59` (max 50 / 20), `debug/psql/table.js:74` (max 10). |
| **Optimistic locking / `409`** | None (no `updated_at` / `row_version` helper) | Only 2 routes return `409`: `client/inquiry/update.js:61-66` (terminal status guard) and `report/ip-whitelist.js:59-63` (non-transactional duplicate IP check). |
| **`pdc_app_logs` logging** | `functions/_lib/app-logs.js:26-74` (`appendAppLog`), `L76-176` (`readAppLogs`) | Most routes `await appendAppLog(...)` synchronously on the critical path; only `log/access.js:18` uses `context.waitUntil(...)`. `app-logs.js:28` duplicates IP header parsing instead of reusing `extractClientIp(request)` (`security.js:75`). |
| **Input / date / email validation** | `security.js:7-9` (`normalizeEmail`), `security.js:111-121` (`readJson`), `repos/repo-utils.js:45-199` (VN date utils), `checkin-ip-whitelist.js:60-252` (IP/CIDR) | `repo-utils.js:25-27` (`cleanEmail`) doesn't strip internal whitespace. 4+ duplicate VN date formatters (`client/inquiry/update.js:251`, `client/profile/update.js:234`, `report/report-data.js:519,550,589`, `user-roles.js:31-35` — **bug: uses runtime UTC `getHours()` instead of `Asia/Ho_Chi_Minh`**). Manual `request.json()` in `auth/verify-pin.js:12-16` & `auth/set-pin.js:11-15`. |
| **Postgres / Hyperdrive lifecycle** | `runWithRequestDb` (`postgres.js:53-75`, `AsyncLocalStorage` single `pg.Client`) | **Critical pitfall — 8 active `Promise.all` sites hitting the single shared `pg.Client`:** `report-data.js:25-33,39-42`, `feedback-summary.js:87-91,142-145`, `organizations/search.js:54`, `app-logs.js:120-123`, `feedback-repo.js:100`, `registration-repo.js:249`, `section-repo.js:40`, `system-settings-repo.js:47`. Additionally, `context.waitUntil(...)` background queries (`log/access.js:18`, `trainee/register.js:52,83`, `report/mass-register.js:301`, `report/register-on-behalf.js:55`, `webhooks/appsheet/new-registration.js:30`) can race with `runWithRequestDb`'s `finally` closing `store.client`. |

---

### 1.3 New-Portal Coupling Inventory (What Adding `/pd/` Currently Forces)

Adding a new portal currently requires manual edits across **16+ unrelated files**:

| Layer | File | Exact Lines / Symbols | Why It's Coupled |
| :--- | :--- | :--- | :--- |
| Frontend | `public/portal-switcher.js` | `L269-280`, `L330-365`, `L454-491` | Hardcoded `LOCAL_AUTH_KEYS`, path checks (`isHome`/`isTrainee`...), `navHtml`, role-to-token mapping |
| Frontend | `public/js/home/main.js` | `L44-124` (`renderAuthorizedPortals`) | Hardcoded `cards.push(...)` portal list & permission checks |
| Frontend | `public/js/shared/i18n.js` | `L58-70` (VI), `L120-132` (EN) | Hardcoded `switcher.*` labels |
| Frontend | `public/js/shared/i18n-home.js` | `L27-37` (VI), `L64-74` (EN) | Hardcoded `home.card.*` titles/descriptions |
| Frontend | `public/css/portal-home.css` | `L48-55`, `L152-160` | Portal card `--accent` & `.icon-*` classes |
| Frontend | `public/oce-theme.css` | `L247-250` | Hardcoded `html.auth-checking #hubAuthSection, #viewLogin, #loginCard` |
| Backend | `functions/_lib/auth/rbac-service.js` | `L7-105` | Hardcoded `VALID_ROLES`, `ROLE_PRIORITY`, `RBAC_PERMISSION_KEYS`, `DEFAULT_RBAC_POLICY` |
| Backend | `functions/_lib/security.js` | `L123`, `L210-218`, `L244-258` | Hardcoded `ALLOWED_TOKEN_SCOPES`, implicit role expansion, `requirePermission` scopes |
| Backend | `functions/_lib/user-roles.js` | `L222-230` (`getUserRole`) | Legacy primary-role resolver omitting `pdadmin` |
| Backend | `functions/_lib/auth/role-assignment-service.js` | `L4-5` | Hardcoded `ALLOWED_BUSINESS_ROLES` & `PRIVILEGED_ROLES` |
| Backend | `functions/api/auth/oauth/callback.js` | `L49-56`, `L165-175`, `L195-210`, `L236-296` | Hardcoded `ALLOWED_PORTALS`, role gates, `destPath`, `localStorage` hydration |
| Backend | `functions/api/auth/access-type.js` & `verify-pin.js` | `access-type.js:60-71`, `verify-pin.js:90-115` | Hardcoded `portal` enum (`hub`, `client`, `admin`, `report`) |
| Backend | `functions/api/auth/{send,verify}-otp.js` & `admin/auth/*` | `send-otp.js:7`, `verify-otp.js:7`, `admin/auth/send-otp.js:34`, `verify-otp.js:35` | Hardcoded OTP scopes & roles (misses `pdadmin`) |
| Backend | `functions/_lib/app-logs.js` | `L82-112`, `L187-227` | Hardcoded login KPI buckets |
| Config | `public/_headers` & `public/_redirects` | `_headers:24-46`, `_redirects:1-6` | Explicit per-portal `Cache-Control: no-cache` & SPA rewrites |
| Tooling | `test-script/audit-dom-ids.mjs` | `L48-70` | Hardcoded `portals` array |

---

## 2. Target 2-Layer Isolated Architecture

### 2.1 Layer Architecture Diagram

```mermaid
flowchart TD
    subgraph L1["Layer 1 — Shared Platform Core (Protected)"]
        direction LR
        FE_CSS["public/css/shared/\n(tokens.css, shell.css, components.css)"]
        FE_JS["public/js/shared/\n(portal-registry.js, api-client.js,\nauth-session.js, date-format.js,\ni18n.js, dom.js, ui/*)"]
        BE_LIB["functions/_lib/\n(auth/portal-registry.js, auth/rbac-service.js,\nhttp/response.js, http/pagination.js,\nhttp/validation.js, postgres.js, repos/*)"]
    end

    subgraph L2["Layer 2 — Isolated Portal Slices (ZERO cross-portal imports)"]
        direction LR
        P_HOME["home\npublic/index.html\npublic/js/home/*\npublic/css/portal-home.css"]
        P_TRAINEE["trainee\npublic/trainee/*\npublic/js/trainee/*\nfunctions/api/trainee/*"]
        P_CLIENT["client\npublic/client/*\npublic/js/client/*\nfunctions/api/client/*"]
        P_REPORT["report\npublic/report.html\npublic/js/report/*\nfunctions/api/report/*"]
        P_ADMIN["admin\npublic/admin/*\npublic/js/admin/*\nfunctions/api/admin/*"]
        P_PD["pd (New Native Portal)\npublic/pd/*\npublic/js/pd/*\nfunctions/api/pd/*"]
    end

    P_HOME --> L1
    P_TRAINEE --> L1
    P_CLIENT --> L1
    P_REPORT --> L1
    P_ADMIN --> L1
    P_PD --> L1
```

### 2.2 Layer 1 — Shared Platform Core (Proposed Modules)

**Frontend CSS (`public/css/shared/`):**
- `tokens.css` — Single source of truth for `:root` brand/surface/text/status/spacing/radius/shadow/motion/`z-index` tokens (zero `!important`).
- `shell.css` — Sticky 64px Deep Navy header, footer, `1400px` container, unified breakpoints (`576px`, `768px`, `1024px`).
- `components.css` — Reusable styles for modals/drawers (`#appModalRoot`), toasts (`#appToastRoot`), compact data tables, ARIA comboboxes, forms/locked fields, empty/loading/error states.

**Frontend JS (`public/js/shared/`):**
- `portal-registry.js` — Declarative single source of truth for all portals:
  ```js
  export const PORTAL_REGISTRY = [
    { id: "home",    path: "/",         icon: "fa-home",              labelKey: "switcher.home",    card: false, access: () => true },
    { id: "trainee", path: "/trainee/", icon: "fa-user-graduate",     labelKey: "switcher.trainee", card: true,  accent: "var(--color-info)", access: () => true },
    { id: "client",  path: "/client/",  icon: "fa-building",          labelKey: "switcher.client",  card: true,  accent: "var(--color-gold)", access: (me) => hasAnyRole(me, ["client","admin","super_user"]) },
    { id: "report",  path: "/report",   icon: "fa-chalkboard-teacher",labelKey: "switcher.report",  card: true,  accent: "var(--color-navy)", access: (me) => Boolean(me.permissions?.classroom_view_export) },
    { id: "admin",   path: "/admin/",   icon: "fa-user-shield",       labelKey: "switcher.admin",   card: false, access: (me) => isAdmin(me) },
    // Adding /pd/ later = 1 declarative entry here (+ backend registry entry + _headers/_redirects)
  ];
  ```
- `api-client.js` — Unified `apiRequest(path, { method, body, headers, signal, retryAuth })` with `credentials: "same-origin"`, consistent `{ ok, status, data, error, code }` envelope, automatic single 401 cookie-recovery retry, structured `409 Conflict` error detection (`isConflict: true`), and optional abort/timeout.
- `auth-session.js` — Single cached `/api/auth/me` promise per page load (eliminating duplicate calls between `portal-switcher.js` and portal boot scripts), canonical `redirectToLogin(nextPath)`, and role/permission helpers.
- `date-format.js` — GMT+7 (`Asia/Ho_Chi_Minh`) date/datetime formatters, `MM/DD/YYYY` ↔ `YYYY-MM-DD` ISO safe converter, and VND currency formatter (`Intl.NumberFormat("vi-VN", { style: "currency", currency: "VND" })`).
- `dom.js` & `i18n.js` — Existing shared utilities (keep backward-compatible exports; `portal-switcher.js` delegates `escapeHtml` once converted or via `window.PDDom`).
- `ui/` — `modal-engine.js`, `data-table.js`, `combobox.js`, `form-utils.js`, `toast.js` (detailed in `docs/UI_DESIGN_SYSTEM.md`).

**Backend (`functions/_lib/`):**
- `auth/portal-registry.js` — Declarative portal definitions (allowed `id`, `path`, `allowedRoles`, `requiredPermission`, `otpAllowed`), consumed by `oauth/callback.js`, `access-type.js`, `verify-pin.js`, and `security.js`.
- `http/response.js` — Canonical `ok(data, extra)`, `fail(error, status, code)`, `created(data)`, `conflict(error, current)`, `forbidden(error)`, `notFound(error)` always using `NO_STORE_HEADERS` + `nosniff`.
- `http/pagination.js` — Unified `parsePagination(url, { defaultLimit: 25, maxLimit: 100 })` + `withTotalCount` helper for `COUNT(*) OVER() AS _total_count`.
- `http/validation.js` — Unified `readJsonBody(request)`, `requireString`, `requireEmail` (canonical whitespace strip), `requireIsoDate`, `requireEnum`, `assertVersionMatch(expectedUpdatedAt, rowUpdatedAt)` (for optimistic locking `409`).
- `postgres.js` — Add `runSequential(tasks)` helper / document hard rule prohibiting `Promise.all` on the request-scoped `pg.Client`, and ensure `waitUntil` background queries acquire an independent client via `withPostgresClient`.

### 2.3 Layer 2 — Isolated Portal Slices (Strict Boundary Rules)
1. **Allowed imports:** A file inside `public/js/<portal>/` or `functions/api/<portal>/` may ONLY import from:
   - Its own portal folder (`./*`, `../<same-portal>/*`)
   - Layer 1 Shared Core (`/js/shared/*` on frontend, `functions/_lib/*` on backend)
2. **Forbidden imports:**
   - **ZERO cross-portal imports** (e.g., `public/js/pd/*` importing from `public/js/report/*`, or `functions/api/pd/*` importing from `functions/api/admin/*`).
   - **No new `window.*` exports** in new portals (use `addEventListener` / delegated `data-action` handlers, following `home/main.js`).
   - **No inline `onclick`/`oninput`/`onchange`** in new portal HTML.
   - **No portal-local modals inside `<main>` or tab panels** — all modals/drawers mount into `#appModalRoot` directly under `<body>`.

---

## 3. Anti-Blast-Radius Protocol & Automated Boundary Audit

### 3.1 Protected Core vs. Isolated Portal Classification

| Classification | Paths | Edit Rule & Required Verification |
| :--- | :--- | :--- |
| **Protected Core** *(high blast radius)* | `public/css/shared/*`, `public/js/shared/*`, `public/portal-switcher.js`, `public/oce-theme.css`, `public/_headers`, `public/_redirects`, `functions/_lib/*`, `functions/api/_middleware.js`, `functions/api/auth/*`, `wrangler.toml` | Requires **explicit review** + full multi-portal regression suite (`audit-esm-syntax.mjs`, `audit-dom-ids.mjs`, `audit-module-boundaries.mjs`, `test-oauth-multirole.mjs`, `test-ip-whitelist-e2e.mjs`, `uat-post-patch.mjs`). Never bundle opportunistic core edits inside a portal feature PR. |
| **Isolated Portal** *(low blast radius)* | `public/<portal>/`, `public/js/<portal>/`, `public/css/portal-<portal>.css`, `functions/api/<portal>/`, `public/js/shared/i18n-<portal>.js` | Scoped edits **cannot break other portals** once boundary rules pass. Requires syntax/boundary/DOM audit + that portal's own test suite. |

### 3.2 Specification for `test-script/audit-module-boundaries.mjs`

Consistent with `test-script/audit-dom-ids.mjs` and `test-script/audit-esm-syntax.mjs`:
- **Runtime:** Pure Node ESM (`node:fs`, `node:path`), zero npm dependencies, run from repo root (`node test-script/audit-module-boundaries.mjs`).
- **Exit code:** Prints `✅`/`❌` with exact `file:line` violations; `process.exit(violations > 0 ? 1 : 0)`.
- **Checks enforced:**
  1. **Zero Cross-Portal Imports (Hard Fail):** Scans `import ... from` and dynamic `import()` in `public/js/<portal>/**` and `functions/api/<portal>/**`; fails if target resolves to another portal directory.
  2. **Banned Raw Patterns (Hard Fail for new portals; allowlist baseline for legacy portals):**
     - Raw `fetch(` inside `public/js/<new-portal>/**` (must use `api-client.js`).
     - Duplicate `function escapeHtml(` / `function formatVietnamDate` outside `public/js/shared/` and `functions/_lib/repos/repo-utils.js`.
     - Inline `new Response(JSON.stringify(` inside `functions/api/` (must use `http/response.js` / `jsonResponse`).
     - `Promise.all(` containing `queryPostgres` inside `functions/` (shared `pg.Client` safety).
  3. **Out-of-Scale `z-index` (Hard Fail for new CSS; allowlist for legacy CSS):** Rejects numeric `z-index` literals > `10` unless using `var(--z-*)` tokens.
  4. **DOM Modal Placement Check (Hard Fail):** Parses portal HTML files to verify no `role="dialog"` / `.modal` container is nested inside `<main>` or `.panel` / `.tab-pane` (legacy allowlist only for `trainee` & `admin` until F2).
  5. **Portal Registry Parity Check (Warning/Fail):** Ensures every directory under `public/` with `index.html` (plus `report.html`) has a matching entry in `portal-registry.js` and `public/_headers`.
