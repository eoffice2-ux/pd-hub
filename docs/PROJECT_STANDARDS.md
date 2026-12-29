# PD One-Stop Hub — Project Engineering & UI Standards (SSOT)

> **Status:** Active Permanent Standard (Auto-referenced by `GEMINI.md`)  
> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Deep References:** [`docs/ARCHITECTURE_BOUNDARIES.md`](./ARCHITECTURE_BOUNDARIES.md) | [`docs/UI_DESIGN_SYSTEM.md`](./UI_DESIGN_SYSTEM.md) | [`docs/PORTAL_FEATURE_TEST_SPEC.md`](./PORTAL_FEATURE_TEST_SPEC.md) | [`docs/DEV_CHECKPOINTS.md`](./DEV_CHECKPOINTS.md)

---

## 1. Horizontal Layering (Boundary Isolation)

| Layer | Paths | Rule |
| :--- | :--- | :--- |
| **Layer 1 — Shared Platform Core** *(Protected)* | `public/css/shared/*`, `public/js/shared/*`, `public/portal-switcher.js`, `functions/_lib/*`, `functions/api/_middleware.js` | Reusable primitives only (API, auth, date, i18n, UI, HTTP response/pagination/validation, Portal Registry). Edits require **full multi-portal regression testing**. |
| **Layer 2 — Isolated Portal Slices** | `public/<portal>/`, `public/js/<portal>/`, `public/css/portal-<portal>.css`, `functions/api/<portal>/` | May import **ONLY** from its own portal directory and Layer 1. **ZERO cross-portal imports.** |

- **Declarative Portal Registration:** Every portal must be registered with **1:1 `id` and `path` parity** in both `public/js/shared/portal-registry.js` and `functions/_lib/auth/portal-registry.js` (enforced by `audit-module-boundaries.mjs`).

---

## 2. Vertical Portal Modularization (Zero Circular Imports)

Inside every harmonized portal (`public/js/<portal>/`):
```text
main.js  (thin bootstrap, tab wiring, onLangChange, data-action router)
   └──►  <feature>.js  (focused feature modules: profile, inquiry, checkin, etc.)
             └──►  state.js  (portal store + portal api-client instance) + Layer 1 (/js/shared/*)
```
- **Strict one-way dependencies:** Zero circular imports. Feature modules must **NOT** mutate each other directly — communicate via `state.js` or explicit callbacks.
- **File size ceiling:** Target **`<= 500` lines** per portal JS file; hard cap **`<= 600` lines** enforced by `audit-module-boundaries.mjs`.

---

## 3. Unified Theme, Layout & UX Standards

### 3.1 OCE Brand Palette, Tokens & CSS Load Order (`public/css/shared/tokens.css`)
- **Mandatory CSS Load Order:** `/css/shared/tokens.css` → `/oce-theme.css` → `/css/shared/components.css` → portal CSS (`portal-<portal>.css`). Loading `components.css` after `oce-theme.css` ensures Layer 1 modal/toast rules win.
- **Primary Colors:** Deep Navy `#001A4E` (`--color-deep-navy`), Navy `#003087` (`--color-navy`), Gold `#C9A84C` (`--color-gold`), Canvas `#f6f7f9` (`--surface-canvas`), Card `#ffffff` (`--surface-card`).
- **Typography:** `Be Vietnam Pro` exclusively (Vietnamese diacritic fidelity).
- **Banned Legacy Values:** **Zero** Indigo hex (`#4f46e5`, `#3730a3`), **zero** off-brand gold (`#c59b27`), and **zero `!important`** on `:root` custom properties.

### 3.2 Strict `z-index` Layer Scale (Bootstrap-5-safe)
| Token | Value | Use |
| :--- | ---: | :--- |
| `--z-base` / `--z-raised` | `0` / `10` | Base & local raised elements |
| `--z-sticky-subnav` | `1020` | Sticky portal tab bars |
| `--z-header` | `1030` | Sticky 64px `.pd-oce-header` & switcher button |
| `--z-dropdown` | `1040` | Header menus & non-modal comboboxes |
| `--z-drawer-backdrop` / `--z-drawer` | `1050` / `1055` | Slide-over drawers |
| `--z-modal-backdrop` / `--z-modal` | `1060` / `1065` | Primary modals |
| `--z-modal-stacked` | `1080` | Stacked modals (`depth` math capped `< 1090`; combobox inside modal uses `activeDialogZ + 2`) |
| `--z-loading` | `1090` | Full-screen loading overlays |
| `--z-toast` | `1100` | `#appToastRoot` — always above open modals |

### 3.3 Responsive, Modals, Tables, Events & i18n
- **3 Breakpoints Only:** `1024px`, `768px`, `576px` (retire `991.98px`, `900px`, `560px`).
- **Mobile (`375×812`) & Desktop (`1440×900`):** `scrollWidth <= innerWidth`; interactive touch targets **`>= 44px`** on mobile; mobile header padding `12px`; scope mobile full-width button rules inside `main` / `.pd-main-container` only.
- **Modals & Drawers:** Always mount into `#appModalRoot` directly under `<body>` (never inside `<main>` or `.panel` tab containers). Use `ui/modal-engine.js` (`mountExistingModal` hides static forms instead of `.remove()`). Must support `X`, `Escape`, backdrop click, scroll lock, and focus restore.
- **Tables & Comboboxes:** Keep primary rows compact (5–7 key columns); surface secondary metadata via hover badges or expandable rows (`ui/data-table.js`). Use viewport-anchored `ui/combobox.js` with `IsLabel` display, ID hint, `allowOtherValues`, and legacy value preservation.
- **Event Handling & Globals:** Use delegated **`data-action`** handlers (`ui/form-utils.js`). **Zero** inline `on*=` attributes and **zero** new `window.*` exports.
- **i18n & Formatting:** Subscribe to `onLangChange` in every portal and **preserve unsaved form inputs/state** on `VI ↔ EN` toggle. Always use `public/js/shared/date-format.js` (`Asia/Ho_Chi_Minh` GMT+7, `MM/DD/YYYY ↔ YYYY-MM-DD`, VND).

---

## 4. Backend, Hyperdrive & QA Safety Standards

- **Sequential Queries Only:** Never pass `queryPostgres(...)` calls inside `Promise.all([...])` on the request-scoped `pg.Client` (use sequential `await` or `runSequential()` from `functions/_lib/postgres.js`).
- **Background `waitUntil` Isolation:** Always wrap DB/mailer work inside `context.waitUntil(...)` with `runWithIndependentDb(env, () => ...)` so it cannot race with `runWithRequestDb`'s `finally` close.
- **Canonical HTTP Helpers:** Always use `functions/_lib/http/{response,pagination,validation}.js` (`NO_STORE_HEADERS`, `nosniff`, `COUNT(*) OVER()`, `assertVersionMatch` for HTTP `409`). Never write inline `new Response(JSON.stringify(...))` or duplicate `escapeHtml()` in `functions/api/`.
- **Timezone Safety:** Pin all backend date/time formatting to `Asia/Ho_Chi_Minh` (e.g., `formatVNDateTime` in `user-roles.js` / `repos/repo-utils.js`) — never rely on runtime `Date#getHours()`.
- **Zero Real DB Writes in QA:** Tier 2 automated tests (`test-script/test-foundation-tier2.mjs` via `playwright-core`) intercept **both** reads (`GET /api/auth/me` + data APIs) and writes (`POST`/`PATCH`/`PUT`/`DELETE`). Tier 3 live Preview checks are read-only.
- **Release & Rollback Safety:** Execute foundation work on `dev/foundation` (`--branch=dev` Preview only). Never touch `main` / `--branch=production` or Postgres without explicit approval.

---

## 5. Layer 1 Shared API Inventory (Locked Baseline — Waves 1–6b)

| Module | Key Exports & Verified Signatures | Notes |
| :--- | :--- | :--- |
| `public/js/shared/api-client.js` | `createApiClient({ getToken, clearToken, onUnauthorized, onConflict, mapError, checkSuccess })`, `apiRequest`, `apiGet`, `apiPost`, `apiPut`, `apiPatch`, `apiDelete` | Preserves HTTP `200 { success: true, data: { ok: false } }` for PIN verify; skips stale Bearer on 401 cookie retry |
| `public/js/shared/auth-session.js` | `getSessionMe({ forceRefresh })`, `clearSessionCache`, `sanitizeNextPath`, `redirectToLogin`, `hasRole`, `hasAnyRole`, `hasPermission`, `isAdminUser` | Single cached `/api/auth/me` per page load |
| `public/js/shared/date-format.js` | `VN_TIMEZONE`, `parseSafeDate`, `formatVnDate`, `formatVnDateTime`, `usToIsoDate`, `isoToUsDate`, `formatVnd` | GMT+7 (`Asia/Ho_Chi_Minh`) pinned; pure JS (Node-testable) |
| `public/js/shared/portal-registry.js` + `functions/_lib/auth/portal-registry.js` | `PORTAL_REGISTRY`, `getPortalById`, `getPortalByPath`, `canAccessPortal`, `getAuthorizedNavPortals`, `getAuthorizedHomeCards` | Enforced 1:1 `id`/`path` parity across frontend & backend |
| `public/js/shared/ui/modal-engine.js` | `openModal`, `openDrawer`, `mountExistingModal(el, opts)`, `closeModalByElement(el)`, `closeTopModal`, `closeAllModals`, `confirmDialog`, `getTopModalZIndex`, `getOpenModalCount` | Mounts into `#appModalRoot`; depth-based `z-index` `< 1090`; hides static modals instead of `.remove()` |
| `public/js/shared/ui/combobox.js` | `createCombobox(inputEl, { ..., minQueryLength, loadingText, renderOption, footerAction, onNoExactMatch, onSelect(value, item) })` → `{ getValue, getLabel, getLastResults, getLastWarning, close, setValue, destroy }` | Viewport-anchored portal on `<body>`; stacked modal `z-index = activeDialogZ + 2` (`< 1090`); handles Bootstrap `.modal.show` & `.pd-modal--open` |
| `public/js/shared/ui/tabs.js` | `initTabs(root, { onShow })`, `showTab(btnOrSelector, { onShow })` | Lightweight `bootstrap.Tab` replacement; dispatches `pd:tab:shown` |
| `public/js/shared/ui/data-table.js` | `renderDataTable(container, options)` | Compact scannable table with metadata badges/expandable details |
| `public/js/shared/ui/toast.js` | `showToast(message, { type, durationMs })`, `showInlineAlert(container, message, type)`, `clearInlineAlert(container)` | Renders into `#appToastRoot` (`z-index: 1100`) above stacked modals |
| `public/js/shared/ui/form-utils.js` | `bindDataActions(root, handlers)` *(calls `fn(el, e)` for `data-action`, `data-action-change`, `data-action-input`, `data-action-keydown`)*, `bindDigitsOnly(root)`, `markRequiredFields`, `setFieldError`, `clearFormErrors`, `applyReadonlyState`, `serializeForm` | Replaces all inline `on*=` attributes & `window.*` globals |
| `functions/_lib/http/{response,pagination,validation}.js` | Canonical JSON responses (`NO_STORE_HEADERS`, `nosniff`, `409` conflict), `COUNT(*) OVER()` pagination, input/date/enum/optimistic-lock validators | Zero inline `new Response(JSON.stringify(...))` in `functions/api/` |
| `functions/_lib/html-escape.js` | `escapeHtml` | Single shared backend HTML escaper |

**Locked All-Zeros Gate (`npm run verify:foundation` & `.githooks/pre-commit`):** `allowlist=0`, `indigo=0/0`, `bs.js=0/0`, `window.*=0/0`, `on*==0/0`, `<= 600` raw lines/file, `0` cross-portal imports, `0` circular imports.
