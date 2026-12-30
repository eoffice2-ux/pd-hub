# Project Progress
- **Goal:** Phase 9 sequential UI/UX Hardening & Unified Profile (`dev-pt-09a` → `09f`) on `dev/foundation` (`main == 9013f37` untouched).
- **Last Updated:** 2026-12-30 09:12

## Completed
- [x] M0–M11.4.3 (`main` == `origin/main` == `9013f37`, isolated Production baseline)
- [x] Waves 0–7 (`dev-pt-00` → `dev-pt-07` @ `7ccfc9e`): Layer 1 harmonization, 5 portals (`<=600L`), All-Zeros `0/0`, Tier 2 `32/32`
- [x] Phase 8a–8e (`6ae4382` → `1ced5e7`): Security P0s, perf/shell, portal UX, Admin 5-group IA, bilingual org search, iOS combobox polish
- [x] Phase 9a–9e (`f7a5bec` → `d19dd3c`): Combobox No-Overlap, `ScopeBadge`, KPI isolation (`307/148/9`), `portal-shell.js`, 4-portal 3-Tier Shell
- [x] Phase 9e Hotfix & Hotfix-2 (`f929c10`, `1e90bd9`): JS/CSS `max-age=0`, Profile View/Edit, Trainee `isNew`, Role Matrix cards/table, `Staff` pill & mobile modal cards
- [x] Phase 9e Hotfix-3 (`156b047`, tag `dev-pt-09e-hotfix-3`, Preview `40854de8`): `03_restore_eoffice2_student_type.sql` (`v_active_trainees=0`), 4-portal EIU dropdown parity (no raw `T0001`), `ALL_SCOPES` lookups, 3-opt Gender, digits-only phone, `/trainee/` `VI↔EN` & `fas` fix, modal `Khảo Sát` col `12%→15%`, Tier 1 `13/13`, Tier 2 `69/69`, 6 UAT PNGs + QA PASS

## In Progress / Stopped At
- [ ] Milestone `dev-pt-09f-contract-tests-governance` held pending user approval.
- **Context/Blockers:** Preview alias `https://dev.pd-onestop.pages.dev` (`40854de8`). `main == origin/main == 9013f37` untouched.

## Next Steps
1. On approval, execute `dev-pt-09f-contract-tests-governance` (Tier 2 contracts, `_headers` cache gate, static bans, `UI/UX Invariants`).
2. Final Human UAT & Production promotion decision (only after `09f` PASS).
