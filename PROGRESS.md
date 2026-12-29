# Project Progress
- **Goal:** Waves 0–7 & Phase 8 (`08a`–`08e`) ALL COMPLETE & tagged on `dev/foundation` — Ready for final iPhone spot-check, Production promotion & Phase F3 (`/pd/`).
- **Last Updated:** 2026-12-29 18:41

## Completed
- [x] M0–M11.4.3 (Production `main` == `origin/main` == `9013f37`, untouched): Hub, RBAC/OAuth SSO, Admin/Client/Trainee/Report, IP Whitelist bypass (`functions/`, `public/`)
- [x] Wave 0 (`dev-pt-00-f2.2-baseline` @ `5c1c0ff`): F1 Layer 1 core, F2.1 Portal Registry, F2.2 PG/DOM/TZ fixes (`allowlist=19`)
- [x] Wave 1 (`dev-pt-01-layer1-adapters` @ `a04924f`): Layer 1 adapters, `oce-theme.css`, recursive `audit-dom-ids.mjs`, `.githooks/pre-commit`, Tier 2 runner (`allowlist=16`)
- [x] Wave 2 (`dev-pt-02-home-and-backend-core` @ `16c4b04`): Backend dedup + `roles.js` reuse, Home `api-client.js` & Indigo cleanup (`allowlist=9`)
- [x] Wave 3 (`dev-pt-03-client-harmonization` @ `0284aa6`): `/client/` 6 modules, 3 modals, removed `bootstrap.bundle.min.js` (`allowlist=8`)
- [x] Wave 4 (`dev-pt-04-trainee-harmonization` @ `9c2c6f4`): `/trainee/` 7 modules, modals out of `<main>`, removed `bootstrap.bundle.min.js` (`allowlist=5`)
- [x] Wave 5 (`dev-pt-05-admin-harmonization` @ `7d649ec`): `/admin/` 7 modules, 4 modals, 3 comboboxes, `data-action`, Indigo cleanup (`allowlist=2`)
- [x] Wave 6a (`dev-pt-06a-report-core` @ `abee73e`): `/report` core, `state.js`, 5 dates, 2 comboboxes + `_focustrap` fix, Indigo `0/0` (`allowlist=0`)
- [x] Wave 6b (`dev-pt-06b-report-modals-tabs` @ `fc6293b`): `/report` 10 modules (`<=554` lines), 10 modals, 6 tabs, final `bootstrap.bundle.min.js` removed, All-Zeros `0/0`
- [x] Wave 7 (`dev-pt-07-pre-pd-release-gate` @ `7ccfc9e`): Docs synced (`PROJECT_STANDARDS.md`, `GEMINI.md`, `DEV_CHECKPOINTS.md`, `MODULARIZATION_ROADMAP.md`, `dev2612`), `/client/` mobile nav `44px` fix, Tier 2 `32/32`, 5-portal Auditor PASS
- [x] Phase 8a (`dev-pt-08a-security-backend-headers` @ `6ae4382`, Preview `007cb90d`): OAuth `next` XSS + nonce CSP, `admin`→`super_user` escalation fix, `set-pin`/`log-email-view`, trainee preview-readonly 6/6, `public/_headers` static cache, `rbac`/`ip-whitelist`/`health` hardening, unit + CSP + Tier 2 `32/32` + Auditor PASS
- [x] Phase 8b (`dev-pt-08b-layer1-perf-shell` @ `ec86168`, Preview `0710e68e`): Single `/api/auth/me` + `isAdminUser`, `combobox.js` `Esc`/`Enter`/race/debounce, `modal-engine.js` `insertBefore`, mobile `375px` header fit, self-hosted logo (`-45%` Load), lazy SheetJS (`-307 KB`), Tier 2 `36/36` + Auditor PASS
- [x] Phase 8c (`dev-pt-08c-portal-ux-hardening` @ `00ac99e`, Preview `c4506b67`): Client cookie PIN / `?inquiry=` escape / double-submit, Trainee optimistic capacity / readonly `.code` & banner, Admin `VI↔EN` RBAC/`#message` & 3 primary CTAs `>=44px`, Report `#profileBtn`, Tier 2 `42/42` + Auditor PASS
- [x] Phase 8d (`dev-pt-08d-uat-ux-ia-org-search` @ `60d7907`, Preview `9f3d4189`): Admin 5-group IA/badge/sub-tabs/VI status, Report toolbar/iOS date labels/Switcher PIN, modal `flex-start` & `--bs-primary: #003087`, NFC bilingual org search + `mass-register`/`register-pending` fixes, Tier 2 `46/46` + Auditor PASS
- [x] Phase 8e (`dev-pt-08e-ios-combobox-ui-polish`, Preview `08e9159c`): Hide hex `company_id`, `visualViewport` combobox clamp, inline `#profileBtn`, subtab `gap: 6px`, `QR Điểm danh`, `:focus-visible` close ring (0 backend/DB edits), Tier 2 `49/49` + Auditor PASS

## In Progress / Stopped At
- [ ] Final 1-min iPhone spot-check on `https://dev.pd-onestop.pages.dev` (Immutable Preview: `https://08e9159c.pd-onestop.pages.dev`, ID `08e9159c`).
- **Context/Blockers:** None. `main == origin/main == 9013f37` remains isolated; **do NOT move any `dev-pt-*` tag**.

## Next Steps
1. Spot-check `08e` fixes on iPhone (`https://dev.pd-onestop.pages.dev`: org dropdown labels, iOS keyboard combobox, inline `#profileBtn`, `QR Điểm danh`, close `X` touch focus).
2. Promote `dev/foundation` -> `main` (`--branch=production`) once spot-check passes; tackle Post-UAT P2 backlog & `/pd/` (Phase F3).
