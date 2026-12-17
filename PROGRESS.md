# Project Progress
- **Goal:** Ship Public IP Whitelist Check-in Code Bypass (`feat/checkin-ip-whitelist-bypass` @ `993567b`) to Cloudflare Pages Preview (`dev`).
- **Last Updated:** 2026-12-17 08:21

## Completed
- [x] M0–M10: Unified Hub, RBAC/OAuth SSO, Admin Audit Remediation, i18n & Production Stable on `main` (`f93f071`) (`public/`, `functions/`)
- [x] M11.1–M11.2: IPv4/IPv6+CIDR whitelist helper, `/api/report/ip-whitelist` RBAC CRUD, and server-side check-in bypass for `Industry`/`Community` (`functions/_lib/checkin-ip-whitelist.js`, `functions/api/report/ip-whitelist.js`, `functions/api/trainee/checkin/{data,submit}.js`, `functions/_lib/repos/checkin-repo.js`)
- [x] M11.3: `/report` IP Wi-Fi management modal + `/trainee/` 1-tap Wi-Fi check-in & 4G fallback (`public/report.html`, `public/css/portal-report.css`, `public/js/{report,trainee}/main.js`, `public/js/shared/i18n-{report,trainee}.js`)
- [x] Static/Unit QA & Commit: `audit-esm-syntax` (16/16), `audit-dom-ids` (122/122), `test-oauth-multirole` (39/39), `uat-post-patch` (9/9) passed; committed `993567b`

## In Progress / Stopped At
- [ ] M11.4: Preview deploy (`npx wrangler pages deploy public --project-name=pd-onestop --branch=dev`) & live UAT on `https://dev.pd-onestop.pages.dev`
- **Context/Blockers:** Non-interactive shell lacked `CLOUDFLARE_API_TOKEN` for Wrangler deploy; `main` untouched.

## Next Steps
1. Deploy Preview (`--branch=dev`) with Wrangler auth (`CLOUDFLARE_API_TOKEN` or interactive `wrangler login`).
2. Run `$env:UAT_BASE_URL="https://dev.pd-onestop.pages.dev"; node test-script/uat-post-patch.mjs` and browser QA on `/report` & `/trainee/`.
3. Merge `feat/checkin-ip-whitelist-bypass` to `main` and deploy `--branch=production` after approval.
