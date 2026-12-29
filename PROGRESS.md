# Project Progress
- **Goal:** Phase 9 sequential UI/UX Hardening & Unified Profile (`dev-pt-09a` → `09f`) on `dev/foundation` (`main == 9013f37` untouched).
- **Last Updated:** 2026-12-29 21:05

## Completed
- [x] M0–M11.4.3 (`main` == `origin/main` == `9013f37`, isolated Production baseline)
- [x] Waves 0–7 (`dev-pt-00` → `dev-pt-07` @ `7ccfc9e`): Full Layer 1 harmonization, 5 portals modularized (`<=600` lines), All-Zeros `0/0`, Tier 2 `32/32`
- [x] Phase 8a–8e (`6ae4382` → `1ced5e7`): Security P0s, perf/shell, portal UX, Admin 5-group IA, bilingual org search, iOS combobox polish
- [x] Phase 9a (`f7a5bec`, Preview `05f059eb`): `computeMenuPosition`, `ScopeBadge` + `setting_school_office` lookup, `Quản Trị PD Hub`, `Wi-Fi Whitelist`, Tier 2 `52/52`
- [x] Phase 9a Hotfix (`530dbe3`, Preview `f40ebaac`): DOM-anchored `position: absolute` combobox, 1-row `#useThisNameBtn`, `offsetTop: 180` test, iPhone PASS
- [x] Phase 9b (`dev-pt-09b-db-unified-profile-kpi`, Preview `8196454b`): Live migration (`307/148/9`, `appsheet` owner), `pin-service.js` (5 routes), `/api/profile`, `!isEiu` guard, `55/55` Tier 2 + Auditor PASS

## In Progress / Stopped At
- [ ] User UAT spot-check on `https://dev.pd-onestop.pages.dev` (Immutable Preview: `https://8196454b.pd-onestop.pages.dev`, ID `8196454b`).
- **Context/Blockers:** Awaiting UAT confirmation + `proceed` for `dev-pt-09c-shared-shell-primitives`. `main == 9013f37` untouched.

## Next Steps
1. UAT `/client/` for `eoffice2@eiu.edu.vn` (`148` active trainees) and Jakob Saigon (`9` trainees, no `Office of Community Engagement` badge).
2. On `proceed`, start `dev-pt-09c` (`ui/portal-shell.js`, `ui/unified-profile.js`, `.pd-shell-nav-wrap` scroll fade).
