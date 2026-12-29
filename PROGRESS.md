# Project Progress
- **Goal:** Foundation Harmonization (Waves 0–7) complete & tagged on `dev/foundation` — All-Zeros gate PASS; ready for Manual UAT, Production promotion, and Phase F3 (`/pd/`).
- **Last Updated:** 2026-12-29 10:12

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

## In Progress / Stopped At
- [ ] Manual UAT with real OAuth on `https://dev.pd-onestop.pages.dev` (Immutable Preview: `https://d9859238.pd-onestop.pages.dev`, ID `d9859238`).
- **Context/Blockers:** None. `main == origin/main == 9013f37` remains isolated; **do NOT move any `dev-pt-*` tag**. Key refs: `docs/PROJECT_STANDARDS.md`, `docs/DEV_CHECKPOINTS.md`, `GEMINI.md`.

## Next Steps
1. Spot-check `https://dev.pd-onestop.pages.dev` with real Google/Microsoft OAuth across `/`, `/trainee/`, `/client/`, `/admin/`, `/report` (Desktop + `375px` mobile).
2. Promote `dev/foundation` -> `main` (`--branch=production`) once UAT passes.
3. Build Phase F3 (`/pd/`) native on Layer 1 (`portal-registry.js`, `tokens.css`->`oce-theme.css`->`components.css`, `#appModalRoot`, `data-action`, `<=600` lines/file, All-Zeros gate).
