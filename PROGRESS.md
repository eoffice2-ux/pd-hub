# Project Progress
- **Goal:** Phase 9 sequential UI/UX Hardening & Unified Profile (`dev-pt-09a` → `09f`) on `dev/foundation` (`main == 9013f37` untouched).
- **Last Updated:** 2026-12-29 20:13

## Completed
- [x] M0–M11.4.3 (`main` == `origin/main` == `9013f37`, isolated Production baseline)
- [x] Waves 0–7 (`dev-pt-00` → `dev-pt-07` @ `7ccfc9e`): Full Layer 1 harmonization, 5 portals modularized (`<=600` lines), All-Zeros `0/0`, Tier 2 `32/32`
- [x] Phase 8a (`dev-pt-08a` @ `6ae4382`, Preview `007cb90d`): Security P0s (XSS/CSP, RBAC escalation), `set-pin`/`log-email-view`, preview-readonly, `_headers`
- [x] Phase 8b (`dev-pt-08b` @ `ec86168`, Preview `0710e68e`): Single `/api/auth/me`, combobox race/Esc/Enter, mobile header `0px` clip, self-hosted logo, lazy SheetJS
- [x] Phase 8c (`dev-pt-08c` @ `00ac99e`, Preview `c4506b67`): Client cookie PIN/`?inquiry=`/double-submit, Trainee optimistic/readonly, Admin RBAC/CTAs, Report `#profileBtn`
- [x] Phase 8d (`dev-pt-08d` @ `60d7907`, Preview `9f3d4189`): Admin 5-group IA/badge/sub-tabs, Report toolbar/iOS dates, modal `flex-start`/navy, bilingual org search
- [x] Phase 8e (`dev-pt-08e` @ `1ced5e7`, Preview `08e9159c`): Hide hex `company_id`, `visualViewport` clamp, inline `#profileBtn`, subtab `gap: 6px`, `QR Điểm danh`, `:focus-visible`
- [x] Phase 9a (`dev-pt-09a-combobox-badge-i18n-fixes`, Preview `05f059eb`): Combobox No-Overlap (`computeMenuPosition`), `ScopeBadge` + `setting_school_office` lookup, `Quản Trị PD Hub`, `Wi-Fi Whitelist`, `client/trainees.js` `t()`, Tier 2 `52/52` + Auditor PASS

## In Progress / Stopped At
- [ ] iPhone 375px VI/EN UAT on `https://dev.pd-onestop.pages.dev` (Immutable Preview: `https://05f059eb.pd-onestop.pages.dev`, ID `05f059eb`).
- **Context/Blockers:** Awaiting `proceed` + `DIRECT_DB_URL` for Pre-Flight Step 0 (`\d+` + `v_active_trainees` delta count) of `dev-pt-09b`. `main == 9013f37` untouched.

## Next Steps
1. Spot-check `09a` on iPhone (`375px`, `VI`/`EN`): combobox under iOS keyboard, Client `ScopeBadge`, Admin VI title, Report `Wi-Fi Whitelist`.
2. Run `dev-pt-09b` Pre-Flight (`\d+` + delta count) once `DIRECT_DB_URL` and `proceed` are provided; continue `09b` → `09f` sequentially before promoting `main`.
