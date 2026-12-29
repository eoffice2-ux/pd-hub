# Project Progress
- **Goal:** Phase 9 sequential UI/UX Hardening & Unified Profile (`dev-pt-09a` → `09f`) on `dev/foundation` (`main == 9013f37` untouched).
- **Last Updated:** 2026-12-29 21:31

## Completed
- [x] M0–M11.4.3 (`main` == `origin/main` == `9013f37`, isolated Production baseline)
- [x] Waves 0–7 (`dev-pt-00` → `dev-pt-07` @ `7ccfc9e`): Full Layer 1 harmonization, 5 portals modularized (`<=600` lines), All-Zeros `0/0`, Tier 2 `32/32`
- [x] Phase 8a–8e (`6ae4382` → `1ced5e7`): Security P0s, perf/shell, portal UX, Admin 5-group IA, bilingual org search, iOS combobox polish
- [x] Phase 9a & Hotfix (`f7a5bec`, `530dbe3`): DOM-anchored `position: absolute` combobox, `ScopeBadge`, `Quản Trị PD Hub`, `Wi-Fi Whitelist`, iPhone PASS
- [x] Phase 9b (`81a4b72`, Preview `8196454b`): Live migration (`307/148/9`, `appsheet` owner), `pin-service.js`, `/api/profile`, `!isEiu` guard, UAT PASS
- [x] Phase 9c (`8f6fe6c`, Preview `ed77c318`): `ui/portal-shell.js`, `ui/unified-profile.js`, 3-Tier Shell CSS, pure VI/EN (46 keys), `sql_migrations/*.sql`, `55/55` Tier 2
- [x] Phase 9d (`dev-pt-09d-report-shell-page-first`, Preview `9853a358`): `/report` 3-Tier Shell + Page-First (`Roles`, `Wi-Fi Whitelist`, `Profile`), RBAC `?view=` guard, `57/57` Tier 2 + Auditor PASS

## In Progress / Stopped At
- [ ] User iPhone `375px` UAT (`VI` & `EN`) on `/report` at `https://dev.pd-onestop.pages.dev` (Preview: `https://9853a358.pd-onestop.pages.dev`, ID `9853a358`).
- **Context/Blockers:** Awaiting UAT confirmation + `proceed` for `dev-pt-09e-admin-client-trainee-shell`. `main == 9013f37` untouched.

## Next Steps
1. UAT `/report` on iPhone `375px` (`VI` & `EN`): nav order, scroll fade, Page-First `Phân quyền`/`Wi-Fi Whitelist`/`Hồ sơ`, F5/Back, and `service_account` PIN hide.
2. On `proceed`, start `dev-pt-09e` (migrate `/admin/`, `/client/`, `/trainee/` to 3-Tier Shell + `UnifiedProfileView`).
