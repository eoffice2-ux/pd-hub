# PD One-Stop Hub — Unified UI/UX Design System

> **Status:** Read-Only Audit & Standard Proposal (Pending Approval)  
> **Codebase:** `3. Cloudflare PDHub/step 44 - Production Stable`  
> **Brand Source:** Inherits `OCE_DESIGN_SYSTEM.md` (Deep Navy `#001A4E`, Navy `#003087`, Gold `#C9A84C`, `Be Vietnam Pro`)  
> **Constraint:** Consolidates existing visual language without inventing a clashing theme or modifying runtime code in this turn.

---

## 1. Visual Audit & Brand Inheritance Summary

Comparing `OCE_DESIGN_SYSTEM.md` against the live stylesheets (`public/oce-theme.css`, `public/dev-theme.css`, `public/css/portal-*.css`) shows a strong shared header/footer shell, with **5 specific drift areas** to consolidate:

1. **Legacy Indigo/Purple remnants (14 occurrences):** `#4f46e5` / `#3730a3` still appear in `portal-home.css:67,150`, `portal-trainee.css:77`, `portal-report.css:163,196,204,205,209,248,332`, `portal-admin.css:352,359,360,363`, and `admin/index.html:252`.
2. **Surface & Gold drift:** `oce-theme.css:12` uses cool `--c-surface: #f4f6f9` vs. OCE Master warm `#F8F7F5`; modal bodies drift to `#f4f7f9` (`trainee/index.html:485,515`) and `#fbfbfc` (`portal-report.css:159`); `trainee/index.html:798,800` hardcodes `#c59b27` instead of `#C9A84C`.
3. **Aggressive `!important` on `:root` and base elements:** `oce-theme.css:20-59` puts `!important` on `:root` custom properties and `L100-108` forces `font-family` on every `div/span/p`, blocking scoped overrides and monospace fields.
4. **Bootstrap vs. Non-Bootstrap split:** `home`, `trainee`, `client`, and `report` load Bootstrap 5.3.0; `admin/index.html` does **not**, forcing `portal-admin.css:401-418,561-572` to hand-roll partial Bootstrap utility classes.
5. **Fragmented breakpoints (6 different widths):** `991.98px`, `991px`, `900px`, `768px`, `576px`, and `560px` scattered across 7 CSS files and `portal-switcher.js` (e.g., `portal-admin.css` alone mixes 5 breakpoints; `portal-report.css` only has `576px`).

**Design Direction:** Keep the authoritative OCE/PDHub identity — **Deep Navy `#001A4E`** (structural headers/footers), **Navy `#003087`** (active states, secondary actions, links), **Gold `#C9A84C`** (primary CTA accents, eyebrow text — never large backgrounds), **`Be Vietnam Pro`** exclusively (full Vietnamese diacritic fidelity), and **neutral `#F8F7F5` / `#F4F6F9` light surfaces** (proposed `--surface-canvas: #f6f7f9` as a balanced bridge with crisp `#FFFFFF` elevated cards).

---

## 2. Design Tokens (`public/css/shared/tokens.css` Proposal)

Zero `!important` flags on tokens. Legacy `--c-*` and `--pd-*` names are kept as thin aliases for backward compatibility during gradual migration.

```css
/* public/css/shared/tokens.css — Proposed Layer 1 Token Sheet */
:root {
  /* === Brand Colors (OCE/PDHub Identity) === */
  --color-deep-navy: #001a4e;
  --color-navy: #003087;
  --color-navy-hover: #00256b;
  --color-gold: #c9a84c;
  --color-gold-hover: #d8b85e;
  --color-cyan-accent: #16a3c7;

  /* === Surfaces === */
  --surface-canvas: #f6f7f9;
  --surface-card: #ffffff;
  --surface-subtle: #f8fafc;
  --surface-muted: #f1f5f9;
  --surface-header: var(--color-deep-navy);
  --surface-backdrop: rgba(0, 26, 78, 0.52);

  /* === Text === */
  --text-primary: #0f172a;
  --text-secondary: #334155;
  --text-muted: #64748b;
  --text-inverse: #ffffff;
  --text-inverse-muted: rgba(255, 255, 255, 0.78);

  /* === Borders === */
  --border-subtle: #edf2f7;
  --border-default: #e2e8f0;
  --border-strong: #cbd5e1;
  --border-focus: var(--color-navy);

  /* === Semantic Status (Neutral / Info / Success / Warning / Danger) === */
  --status-neutral-bg: #f1f5f9;  --status-neutral-fg: #475569;  --status-neutral-bd: #e2e8f0;
  --status-info-bg: #eff6ff;     --status-info-fg: #1d4ed8;     --status-info-bd: #bfdbfe;
  --status-success-bg: #ecfdf5;  --status-success-fg: #047857;  --status-success-bd: #a7f3d0;
  --status-warning-bg: #fffbeb;  --status-warning-fg: #b45309;  --status-warning-bd: #fde68a;
  --status-danger-bg: #fef2f2;   --status-danger-fg: #b91c1c;   --status-danger-bd: #fecaca;

  /* === Typography (Be Vietnam Pro Only) === */
  --font-sans: "Be Vietnam Pro", system-ui, -apple-system, sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --text-xs: 0.75rem;      /* 12px - eyebrows, badges, meta */
  --text-sm: 0.875rem;     /* 14px - table cells, secondary labels */
  --text-base: 0.9375rem;  /* 15px - primary body copy */
  --text-lg: 1.125rem;     /* 18px - lead, card subtitles */
  --text-xl: 1.25rem;      /* 20px - modal/section headers */
  --text-2xl: 1.5rem;      /* 24px - page titles */
  --text-3xl: 2rem;        /* 32px - KPI figures / major headings */
  --leading-tight: 1.2;
  --leading-base: 1.55;
  --tracking-tight: -0.02em;

  /* === Spacing Scale (4px base) === */
  --space-1: 0.25rem;   /* 4px */
  --space-2: 0.5rem;    /* 8px */
  --space-3: 0.75rem;   /* 12px */
  --space-4: 1rem;      /* 16px */
  --space-5: 1.25rem;   /* 20px */
  --space-6: 1.5rem;    /* 24px */
  --space-8: 2rem;      /* 32px */
  --space-12: 3rem;     /* 48px */

  /* === Radii === */
  --radius-sm: 6px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-xl: 16px;
  --radius-pill: 9999px;

  /* === Shadows === */
  --shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.05);
  --shadow-sm: 0 4px 12px rgba(15, 23, 42, 0.06);
  --shadow-md: 0 10px 24px -6px rgba(0, 26, 78, 0.12);
  --shadow-lg: 0 18px 40px -8px rgba(0, 26, 78, 0.20);

  /* === Motion === */
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --duration-fast: 150ms;
  --duration-base: 220ms;

  /* === Layout === */
  --container-max: 1400px;
  --header-height: 64px;
  --touch-target-min: 44px;

  /* === Strict z-index Layer Scale (Bootstrap-5-safe, non-colliding) === */
  --z-base: 0;
  --z-raised: 10;
  --z-sticky-subnav: 1020;
  --z-header: 1030;
  --z-dropdown: 1040;
  --z-drawer-backdrop: 1050;
  --z-drawer: 1055;
  --z-modal-backdrop: 1060;
  --z-modal: 1065;
  --z-modal-stacked: 1080;
  --z-loading: 1090;
  --z-toast: 1100;

  /* === Backward-Compatible Legacy Aliases === */
  --c-deep-navy: var(--color-deep-navy);
  --c-navy: var(--color-navy);
  --c-gold: var(--color-gold);
  --c-surface: var(--surface-canvas);
  --c-white: var(--surface-card);
  --pd-bg: var(--surface-canvas);
  --pd-primary: var(--color-navy);
  --pd-navy: var(--color-deep-navy);
  --pd-gold: var(--color-gold);
  --pd-border: var(--border-default);
  --pd-muted: var(--text-muted);
}
```

### 2.1 `z-index` Collision Resolution Table

| Current Selector & File | Current `z-index` | Problem Found | New Token |
| :--- | ---: | :--- | :--- |
| `.pd-toast-container` (`oce-theme.css:527`) | `1055` | Equal to Bootstrap `.modal` (`1055`) & below stacked modals (`1065`/`1070`) — toasts hidden behind open modals | `var(--z-toast)` (`1100`) |
| `.loading-overlay` (`portal-report.css:275`) | `1090` | Below `#portalSwitcherDropdown` (`10050`) — header dropdown stays clickable while loading | `var(--z-loading)` (`1090`) |
| `.pd-loading-overlay` (`oce-theme.css:644`) | `10000` | Below `#portalSwitcherDropdown` (`10050`) | `var(--z-loading)` (`1090`) |
| `.search-results` (`portal-trainee.css:117`) | `9999` | Higher than Bootstrap modals (`1055`) and `.pd-oce-header` (`1030`) | `var(--z-dropdown)` (`1040`) — or `var(--z-modal-stacked)` when inside a modal |
| `#portalSwitcherDropdown` (`portal-switcher.js:45`) | `10050` | **Collides** with `#orgDisambiguationModal` (`10050`) and covers modals/loading overlays | `var(--z-header)` (`1030`) |
| `#portalSwitcherMenu` (`portal-switcher.js:115`) | `10060` | Sits above `#orgDisambiguationModal` (`10050`) | `var(--z-dropdown)` (`1040`) |
| `#orgDisambiguationModal` (`trainee/index.html:795`) | `10050` | **Collides** with `#portalSwitcherDropdown` (`10050`) | `var(--z-modal-stacked)` (`1080`) |
| `#batchReassignOrgModal`, `#editPendingOrgModal`, `#setupPinModal` (`admin/index.html:894,991,1064`) | `10075` | Arbitrary inflation | `var(--z-modal)` (`1065`) / `var(--z-modal-stacked)` (`1080`) |
| `.role-modal-overlay` (`portal-admin.css:300`) | `10080` | Arbitrary inflation | `var(--z-modal)` (`1065`) |
| `#customAlertModal` (`trainee/index.html:49`, `client/index.html:49`) | `1070` | Manual backdrop hack `1068` | `var(--z-modal-stacked)` (`1080`) |

---

## 3. Standard Page Shell, Layout Anatomy & Responsive Rules

### 3.1 Unified Page Shell (All Portals)
```
<body>
  <header class="pd-oce-header">            <!-- 64px sticky, --z-header (1030), Deep Navy + 2px Gold bottom border -->
    logo (left, 36px height) | dept label (hidden <=768px) | VI/EN toggle | user/role pill + Portal Switcher
  </header>

  <nav class="pd-subnav">                   <!-- Optional sticky tab bar, --z-sticky-subnav (1020), top: 64px -->
    Portal view tabs (overflow-x: auto on mobile, underline active state in --color-navy)
  </nav>

  <main class="pd-main-container">          <!-- max-width: 1400px, margin: 0 auto, padding: 24px 32px (16px on mobile) -->
    1. Page Header Row: Title + optional subtitle (left) | Primary CTA (Gold) & secondary actions (right)
    2. KPI Strip: CSS grid repeat(auto-fit, minmax(180px, 1fr)), gap: 16px
    3. Filter / Search Toolbar: Wrapping flex row (search input + status/date selects + clear/export)
    4. Content Surface: Card grid or Compact Data Table (with built-in loading / empty / error states)
  </main>

  <footer class="pd-oce-footer">            <!-- Deep Navy, 2-col desktop / 1-col mobile, margin-top: auto -->
  </footer>

  <!-- Global Singletons — ALWAYS direct children of <body>, NEVER inside <main> or tab panels -->
  <div id="appModalRoot"></div>             <!-- Managed exclusively by ui/modal-engine.js -->
  <div id="appToastRoot"></div>             <!-- Managed exclusively by ui/toast.js (--z-toast: 1100) -->
</body>
```

### 3.2 Unified Breakpoints & Responsive Contract
Standardize on **3 breakpoints only** across all CSS files (retiring `900px`, `560px`, and `991.98px`):
- **Mobile:** `<= 576px` (target viewport `375×812`)
- **Tablet:** `<= 768px`
- **Compact Desktop:** `<= 1024px` (full target viewport `1440×900`)

| Rule | Desktop (`1440×900`) | Mobile (`375×812`) |
| :--- | :--- | :--- |
| **Zero horizontal page overflow** | `document.documentElement.scrollWidth <= window.innerWidth` | Same hard invariant; `.pd-main-container` padding drops from `32px` to `16px`; `.pd-oce-header-inner` padding drops from `32px` to `12px` (currently `2rem` = 64px lost on 375px!). |
| **Filter / Search toolbars** | Single horizontal flex row with flexible search input (`min-width: 240px`) | Stack vertically (`flex-direction: column; width: 100%`) — remove fixed inline widths like `report.html:415-439` (`220px`/`165px`). |
| **Tables** | Scannable compact table inside `.pd-table-wrap` | Either horizontal scroll scoped to `.pd-table-wrap` (not `table { display: block }`) OR stacked summary card layout for dense ops lists. |
| **Touch targets** | Min `36px` comfortable desktop height | **All interactive controls `>= 44×44px`** (fixes `.pd-lang-btn` ~24px, `#portalSwitcherBtn` ~36px, `.btn-sm` 34px, `.copy-btn` ~26px). Scope mobile `width: 100%` button rules to `.pd-main-container` so header buttons never stretch (fixes `portal-admin.css:540-544`). |
| **Modals & Drawers** | Centered modal (`max-width: 560px/720px`) or right slide-over drawer (`width: min(640px, 92vw)`) | Full-width sheet with `max-height: 90dvh`, sticky header/footer, scrollable body (`overflow-y: auto; -webkit-overflow-scrolling: touch`). |

---

## 4. Standard Reusable UI Primitives (`public/js/shared/ui/` Proposal)

| Module | Public API | Contract & Behavior |
| :--- | :--- | :--- |
| **`ui/modal-engine.js`** | `openModal(opts)`, `openDrawer(opts)`, `confirmDialog(opts)`, `closeTopModal()`, `closeAll()` | Always mounts into `#appModalRoot` (auto-created directly under `<body>` if missing — never inside tab containers). Supports `size: "sm" \| "md" \| "lg" \| "xl"`, `variant: "modal" \| "drawer"`, `closeOnBackdrop`, `closeOnEsc`, built-in `X` button, automatic `z-index` stacking (`--z-modal` -> `--z-modal-stacked`), body scroll-lock ref-counting, focus trap, and focus restore to opener on close. |
| **`ui/data-table.js`** | `renderDataTable(container, { columns, rows, total, page, pageSize, onPageChange, expandableRow, loading, emptyText, errorText })` | Keeps primary row **compact and scannable** (5–7 key columns max). Secondary metadata lives in inline hover badges/tooltips or an expandable detail row (`expandableRow(row)`). Renders unified skeleton loading, empty state, error retry state, and pagination bar (`Prev / Page X of Y / Next`). |
| **`ui/combobox.js`** | `createCombobox(inputEl, { items, fetchItems, isLabelKey, valueKey, secondaryKey, allowOtherValues, initialValue, onSelect })` | Accessible ARIA combobox (`role="combobox"`, `aria-expanded`, `ArrowUp`/`ArrowDown`/`Enter`/`Escape`). Displays human-readable label (`IsLabel`), stores ID as value with ID shown as muted secondary hint, supports `allowOtherValues` free text, and **preserves legacy DB values** even if missing from the current master list. |
| **`ui/form-utils.js`** | `markRequiredFields(form)`, `setFieldError(name, msg)`, `clearFormErrors(form)`, `applyReadonlyState(el, reason)`, `serializeForm(form)` | Standardized red `*` markers next to required labels, field-level inline error messages (`aria-invalid="true"`), muted read-only locked-field styling with tooltip/lock icon for permission-gated fields (e.g., `pd_pricing_write`), and unified destructive `confirmDialog({ tone: "danger" })`. |
| **`ui/toast.js`** | `showToast(message, { type: "info" \| "success" \| "warning" \| "danger", durationMs })`, `showInlineAlert(container, message, type)` | Always mounts into `#appToastRoot` (`--z-toast: 1100`) so toasts remain visible even above open modals. Auto-dismisses with close button and `role="status"` / `role="alert"`. |
| **`date-format.js`** | `formatVnDate(val)`, `formatVnDateTime(val)`, `formatVnd(amount)`, `usToIsoDate(mmddyyyy)`, `isoToUsDate(yyyymmdd)` | Always pins `timeZone: "Asia/Ho_Chi_Minh"` (GMT+7) regardless of user OS timezone. Formats currency cleanly via `Intl.NumberFormat("vi-VN")`. Safely converts `MM/DD/YYYY` ↔ `YYYY-MM-DD` without off-by-one UTC shift. |
