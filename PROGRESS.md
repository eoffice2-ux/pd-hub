# Project Progress
- **Goal:** Complete Phase 9 (`dev-pt-09a` → `09i-hotfix-3`) on `dev/foundation` and await manual UAT before Production promotion.
- **Last Updated:** 2026-12-31 15:56

## Completed
- [x] Waves 0–7 Foundation Harmonization (`dev-pt-00` → `dev-pt-07-pre-pd-release-gate`)
- [x] Phase 8 Pre-Human-UAT Hardening (`dev-pt-08a` → `dev-pt-08e`)
- [x] Phase 9a–9i Validation, Acronym Search, Policy & PD Check-in (`dev-pt-09a` → `dev-pt-09i-profile-validation-acronym-policy` @ `262beb2`)
- [x] Phase 9i Hotfix & Hotfix-2 (`dev-pt-09i-hotfix` @ `01e5f85`, `dev-pt-09i-hotfix-2` @ `602b0a3`)
- [x] Phase 9i Hotfix-3 (`dev-pt-09i-hotfix-3`, build `20261231-084714-602b0a3`, Preview `https://556b17c3.pd-onestop.pages.dev`, 1-portal auto-redirect + `getAuthorizedWorkPortals` + Option 2A `hideHome` + logo in-place + `0`-portal fallback, `portal-switcher.js` `577L`, Tier 1 `65/65` ESM / `18/18` Adapters, Tier 2 `84/84`, 3 UAT PNGs + QA `PASS`)

## In Progress / Stopped At
- [ ] Awaiting user manual UAT on `https://dev.pd-onestop.pages.dev` (`uat.student.cit2601@eiu.edu.vn` / `2468`, `hung.leminh89@gmail.com`) before promoting to Production (`main`).
- **Context/Blockers:** `main == origin/main == 9013f37` untouched; `deploy:prod` never executed; clean up UAT test row before Production promotion.

## Next Steps
1. User re-tests 1-portal auto-redirect, Option A onboarding → `/trainee/`, hidden `Trang chủ` & logo in-place nav, then cleans up UAT test row.
2. On explicit approval, merge `dev/foundation` into `main`, push `main`, and run `npm run deploy:prod`.
