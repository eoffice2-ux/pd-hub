# Project Progress
- **Goal:** Complete Phase 9 (`dev-pt-09a` → `09i-hotfix-2`) on `dev/foundation` and await manual UAT before Production promotion.
- **Last Updated:** 2026-12-31 15:30

## Completed
- [x] Waves 0–7 Foundation Harmonization (`dev-pt-00` → `dev-pt-07-pre-pd-release-gate`)
- [x] Phase 8 Pre-Human-UAT Hardening (`dev-pt-08a` → `dev-pt-08e`)
- [x] Phase 9a–9i Validation, Acronym Search, Policy & PD Check-in (`dev-pt-09a` → `dev-pt-09i-profile-validation-acronym-policy` @ `262beb2`)
- [x] Phase 9i Hotfix (`dev-pt-09i-hotfix` @ `01e5f85`, OCE - PD Hub unit name & `service_account` exempt label)
- [x] Phase 9i Hotfix-2 (`dev-pt-09i-hotfix-2`, build `20261231-081541-a882184`, Preview `https://56b024f8.pd-onestop.pages.dev`, no login flash + in-place `portal-switcher.js` `566L` + Home `/` centered 1-col onboarding hiding `#hubLandingRow` + `policy` `prevDisplay` restore, Tier 1 `65/65` ESM / `18/18` Adapters, Tier 2 `83/83`, 2 UAT PNGs + QA `PASS`)

## In Progress / Stopped At
- [ ] Awaiting user manual UAT on `https://dev.pd-onestop.pages.dev` (incl. `uat.student.cit2601@eiu.edu.vn` / PIN `2468`) before promoting to Production (`main`).
- **Context/Blockers:** `main == origin/main == 9013f37` untouched; `deploy:prod` never executed; clean up `uat.student.cit2601@eiu.edu.vn` after UAT.

## Next Steps
1. User completes manual UAT (Student onboarding centered on `/` + switcher nav with zero login flash) and cleans up UAT test row.
2. On explicit approval, merge `dev/foundation` into `main`, push `main`, and run `npm run deploy:prod`.
