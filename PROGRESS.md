# Project Progress
- **Goal:** Complete Phase 9 (`dev-pt-09a` → `09i-hotfix`) on `dev/foundation` and await manual UAT before Production promotion.
- **Last Updated:** 2026-12-31 14:35

## Completed
- [x] Waves 0–7 Foundation Harmonization (`dev-pt-00` → `dev-pt-07-pre-pd-release-gate`)
- [x] Phase 8 Pre-Human-UAT Hardening (`dev-pt-08a` → `dev-pt-08e`)
- [x] Phase 9a–9i Validation, Acronym Search, Policy & PD Check-in (`dev-pt-09a` → `dev-pt-09i-profile-validation-acronym-policy` @ `262beb2`)
- [x] Phase 9i Hotfix (`dev-pt-09i-hotfix` @ `01e5f85`, build `20261231-070739-198b423`, Preview `https://73b7a34d.pd-onestop.pages.dev`, live DB `v1.0` OCE - PD Hub, `service_account` exempt label VI/EN, Tier 1 `18/18` Adapters, Tier 2 `82/82`, 4 PNGs, QA `PASS`)

## In Progress / Stopped At
- [ ] Awaiting user manual UAT on `https://dev.pd-onestop.pages.dev` before promoting to Production (`main`).
- **Context/Blockers:** `main == origin/main == 9013f37` untouched; `hung.leminh89@gmail.com` reset (Option A, `0/0/0/0/0`, `pdc_app_logs` kept); `deploy:prod` never executed.

## Next Steps
1. User re-runs manual UAT with real accounts (`hung.leminh89@gmail.com` / `hung.le@eiu.edu.vn`, incl. PD add → Check-in link → Profile + Policy → Check-in).
2. On explicit approval, merge `dev/foundation` into `main`, push `main`, and run `npm run deploy:prod`.
