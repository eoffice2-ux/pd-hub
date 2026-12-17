# Project Progress
- **Goal:** Production Stable — M10.5a (`ADM-01`–`ADM-27`), M11 (Public IP Whitelist Bypass), Home Auth/Header Sync, and Check-in IP Bypass & VI/EN UI Sync live on `main` & `origin/main`.
- **Last Updated:** 2026-12-17 10:01

## Completed
- [x] M0–M10.5b: Unified Hub, RBAC/OAuth SSO, M10.5a (`ADM-01`–`ADM-27` incl. `ADM-26` `DEBUG_TOKEN` fix), i18n & `/docs/*.md` (`functions/`, `public/`)
- [x] M11.1–M11.4.2: IPv4/IPv6+CIDR whitelist CRUD, server-side `Industry`/`Community` bypass, `/report` & `/trainee/` Refresh IP UI, `NO_STORE_HEADERS`, `/js/*` revalidation (`7b33198`)
- [x] Hotfix (`fix/home-auth-header-desync` -> `main` @ `a4bd801`): Enforced `/api/auth/me` single source of truth across `portal-switcher.js` & `home/main.js`, added `pd_session` cookie fallback in `functions/api/auth/me.js`
- [x] Hotfix (`fix/checkin-ip-bypass-detection` -> `main`, M11.4.3): Sequentialized `getSectionPsql` + `getCheckinIpWhitelist` on request `pg.Client`, broadened `Industry`/`Community` matching, synced Desktop/Mobile `/trainee/` UI with `Whitelist` badge + full VI/EN i18n, deployed `--branch=production` (`https://f20cc3a4.pd-onestop.pages.dev` / `https://pd-onestop.pages.dev`); live `/api/health` (`200`), `test-ip-whitelist-e2e.mjs` (`9/9`), & `uat-post-patch.mjs` (`14/14`) passed.

## In Progress / Stopped At
- [x] All milestones and hotfixes merged, deployed to Production, verified, and pushed to `origin/main`.

## Next Steps
1. Monitor Production (`https://pd-onestop.pages.dev` / `https://pd-onestop.centralhub.io.vn`) for any follow-up requests.
