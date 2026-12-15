# Environment Variables & Wrangler Configuration

Configuration reference for Cloudflare Pages, Functions, bindings, and environment variables.

> [!WARNING]
> **Cloudflare Workers Free Tier Limit:**
> Cloudflare Workers strictly enforces a maximum limit of **64 total environment variables** (this combines both plaintext variables in `wrangler.toml` and encrypted secrets in the Cloudflare dashboard). Exceeding this limit causes `wrangler pages deploy` to fail with HTTP 400.

---

## 1. Minimalist Variable Architecture

To stay comfortably under the 64-variable limit, `functions/_lib/data-source.js` includes built-in defaults for all PostgreSQL and Google Sheets table names. 

**Rule for developers:** Do NOT define redundant `TAB_<KEY>_GSHEET` or `TAB_<KEY>_PSQL` in `wrangler.toml` unless you are explicitly overriding the default table name!

---

## 2. Plaintext Variables (`wrangler.toml [vars]`)

| Variable Name | Example / Default | Description |
|---|---|---|
| `DB_MODE` | `"psql"` | Master data source (`"psql"` for primary PostgreSQL, `"gsheet"` for Google Sheets). |
| `NODE_ENV` | `"production"` | Runtime environment. |
| `SHEET_EDGE_CACHE_TTL_MS`| `3000` | Edge cache duration (milliseconds) for Google Sheets API reads. |
| `STATIC_EDGE_CACHE_TTL_MS`| `30000` | Edge cache duration for master lists (courses, venues). |
| `GOOGLE_SHEET_ID_CORE` | `1eQ...` | Spreadsheet ID for Core business tabs (trainees, sections, registrations). |
| `GOOGLE_SHEET_ID_FEEDBACK`| `1fG...` | Spreadsheet ID for Feedback and survey responses. |
| `ADMIN_EMAILS` | `"eoffice2@eiu.edu.vn"` | Semicolon/comma-separated list of fallback `super_user` / `admin` emails. |
| `OTP_MODE` | `"email"` | `"email"` for live delivery or `"mock"` for local testing. |
| `OTP_EMAIL_PROVIDER` | `"brevo"` | Primary email provider (`"brevo"` with Dual-GAS rotation). |
| `OTP_FROM_EMAIL` | `"eoffice2@eiu.edu.vn"` | Authorized sender email address. |
| `OTP_TTL_SECONDS` | `"600"` | OTP expiration window in seconds. |
| `SESSION_TTL_SECONDS` | `"28800"` | Signed session token TTL in seconds (8 hours). |
| `MOCK_OTP` | `"998855"` | Mock OTP code used only when `OTP_MODE="mock"`. |
| `EMAIL_CENTER_URL_2` | `https://script.google.com/...` | Google Apps Script (GAS 2) primary Web App URL for load balancing. |
| `EMAIL_CENTER_SECRET_2` | `abcd#1234...` | Secret token for GAS 2 authentication. |
| `KEEPALIVE_TOKEN` | `cron_secret_...` | Token used by GitHub Actions to authenticate the quarterly keep-alive ping. |
| `KEEPALIVE_TO` | `eoffice2@eiu.edu.vn` | Destination email address for the quarterly keep-alive ping. |

### Per-Table Source Overrides (Optional)
If a specific table needs to run on Google Sheets while `DB_MODE="psql"`, specify:
```toml
TAB_CLIENT_PROFILE_SOURCE = "gsheet"
TAB_COURSE_MASTER_SOURCE = "gsheet"
```

---

## 3. Encrypted Secrets (Set via Cloudflare Dashboard / CLI)

Never commit secrets to Git. Configure these in **Cloudflare Pages &rarr; Settings &rarr; Environment variables**:

| Secret Name | Type | Description |
|---|---|---|
| `DATABASE_URL` | Database URI | `postgres://user:password@host:5432/dbname?sslmode=require` (or `POSTGRES_URL` fallback) |
| `API_SESSION_SECRET` | Secret String | HMAC-SHA256 signing secret for `pd_session` cookies and bearer tokens. |
| `GOOGLE_PRIVATE_KEY` | PEM Private Key | Google Cloud Service Account private key (paired with `GOOGLE_CLIENT_EMAIL` in `[vars]`). |
| `BREVO_API_KEY` | API Key | Brevo v3 xkeysib API key for sending transactional OTP emails. |
| `EMAIL_CENTER_URL` | Web App URL | Primary Google Apps Script (GAS 1) Web App URL. |
| `EMAIL_CENTER_SECRET` | Token | Secret token for GAS 1 authentication. |
| `APPSHEET_WEBHOOK_SECRET` | Token | Shared secret header validated on AppSheet webhooks. |
| `DEBUG_TOKEN` | Token | Emergency operational bypass token. |

---

## 4. Hyperdrive Binding

Hyperdrive accelerates database queries from Cloudflare Pages Functions to your PostgreSQL instance via connection pooling.

Configured in `wrangler.toml`:
```toml
[[hyperdrive]]
binding = "HYPERDRIVE"
id = "<your-hyperdrive-config-id>"
```
In your code, access it via `context.env.HYPERDRIVE.connectionString`.
