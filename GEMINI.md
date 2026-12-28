# Mandatory PD One-Stop Hub Engineering & UI Standards

This repository enforces permanent architectural, UI/UX, and database-safety rules (SSOT: `docs/PROJECT_STANDARDS.md`).

## Mandatory Pre-Code Rule
Before creating or modifying **any** portal HTML, CSS, JS, or `functions/` API route:
1. Read `docs/PROJECT_STANDARDS.md`.
2. Reuse Layer 1 primitives (`public/css/shared/*`, `public/js/shared/*`, `functions/_lib/http/*`, `functions/_lib/auth/portal-registry.js`) instead of writing new ad-hoc helpers.

## Non-Negotiable MUST / NEVER Rules
- **Horizontal Boundaries:** Layer 2 portals (`public/<portal>/`, `public/js/<portal>/`, `functions/api/<portal>/`) may ONLY import from themselves and Layer 1. **NEVER** add cross-portal imports. Keep `public/js/shared/portal-registry.js` and `functions/_lib/auth/portal-registry.js` in 1:1 `id`/`path` parity.
- **Vertical Modularization:** Inside `public/js/<portal>/`, enforce one-way imports: `main.js` → feature sub-modules → `state.js` + Layer 1. **NEVER** introduce circular imports or exceed **`600` lines** per portal JS file (target `<= 500`).
- **Theme & Z-Index:** Use OCE tokens only (`#001A4E`, `#003087`, `#C9A84C`, `--surface-canvas: #f6f7f9`, `Be Vietnam Pro`). **NEVER** use legacy Indigo (`#4f46e5`/`#3730a3`), `!important` on `:root` tokens, or hardcoded `z-index > 10` (use `--z-*` scale `1020..1100`, `--z-toast: 1100`, stacked combobox `activeDialogZ + 2 < 1090`).
- **Responsive & Layout:** Use 3 breakpoints only (`1024px`, `768px`, `576px`), enforce `scrollWidth <= innerWidth` (`1440×900` & `375×812`) and `>= 44px` mobile touch targets. **NEVER** stretch header controls on mobile.
- **Modals, Tables & Events:** Always mount modals/drawers under `#appModalRoot` (never inside `<main>` or `.panel`). Use `ui/modal-engine.js`, `ui/combobox.js`, `ui/data-table.js`, `ui/toast.js`, and `ui/tabs.js`. **NEVER** add inline `on*=` attributes or new `window.*` exports — use delegated `data-action` handlers.
- **i18n & Timezone:** Subscribe to `onLangChange` without wiping unsaved form inputs. Use `date-format.js` (`Asia/Ho_Chi_Minh` GMT+7, `MM/DD/YYYY ↔ YYYY-MM-DD`, VND) — never raw `Date#getHours()` or timezone-less `toLocaleString`.
- **Backend & Hyperdrive Safety:** **NEVER** wrap `queryPostgres()` in `Promise.all([...])` on the request-scoped `pg.Client` (run sequentially). **ALWAYS** wrap background DB/mailer work in `context.waitUntil(...)` with `runWithIndependentDb(env, ...)`. Use `functions/_lib/http/{response,pagination,validation}.js` (`NO_STORE_HEADERS`, `409` optimistic lock).
- **Zero Real DB Writes in QA:** Use Tier 2 network-intercept mocking (`playwright-core`) for all `POST`/`PATCH`/`PUT`/`DELETE` verification. Keep `main` / `--branch=production` isolated from `dev/foundation` Preview work.

## Mandatory Pre-Done Gate
**NEVER** mark a coding task complete or deploy unless all applicable checks pass with **exit `0`** and **ZERO new `LEGACY_ALLOWLIST` entries**:
- `node test-script/audit-esm-syntax.mjs`
- `node test-script/audit-dom-ids.mjs`
- `node test-script/audit-module-boundaries.mjs`
- `node test-script/test-shared-core-f1.mjs`
- `node test-script/test-f2-2-fixes.mjs`
- `node test-script/test-oauth-multirole.mjs`
- *(From Wave 1 onward)* `node test-script/test-foundation-tier2.mjs`
