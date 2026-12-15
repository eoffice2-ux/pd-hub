# Security, Authentication & Roles

This document covers authentication flows, session handling, Role-Based Access Control (RBAC), and security hardening in PD Hub.

---

## 1. Authentication Mechanisms

```mermaid
flowchart TD
    User["User enters Email or PIN"] --> Mode{"Check Login Type"}
    
    Mode -- Trainee with PIN --> PIN["Verify PIN\n(/api/auth/verify-pin)"]
    PIN --> PIN_CHECK{"PIN Matches DB?"}
    PIN_CHECK -- Yes --> ISSUE["Issue Session Token\n(Stored in localStorage)"]
    PIN_CHECK -- No --> ERR["Access Denied"]

    Mode -- Email OTP --> REQ["Request OTP\n(/api/auth/send-otp)"]
    REQ --> BREVO["Brevo / Dual-GAS\nDispatches 6-Digit Code"]
    BREVO --> VERIFY["Verify OTP\n(/api/auth/verify-otp)"]
    VERIFY --> OTP_CHECK{"Valid & Not Expired?"}
    OTP_CHECK -- Yes --> ISSUE
    OTP_CHECK -- No --> ERR
```

---

## 2. 4-Digit PIN Security
- **Target Audience:** EIU students, faculty, and recurring corporate trainees.
- **Leading Zero Text Integrity:**
  - Standard integer parsing truncates `0123` to `123`.
  - The database adapter and frontend treat PINs strictly as `VARCHAR` / `TEXT` and enforce `String(pin).padStart(4, '0')` during comparison to guarantee leading zeros are never lost.
- **PIN Change & Management:**
  - Trainees, Clients, Report Viewers, and Admins can update their 4-digit PIN via `POST /api/auth/set-pin` (and `POST /api/trainee/pin/set` for trainee self-service).
  - Dual PIN confirmation (`confirmNewPin`) prevents accidental lockouts.

---

## 2b. OAuth SSO (Google & Microsoft 365 Entra ID)
- **Unified Login & Session Hydration:**
  - `GET /api/auth/oauth/login?provider=<google|microsoft>&portal=<trainee|client|report|admin>` initiates OAuth with CSRF `state` verification.
  - `GET /api/auth/oauth/callback` issues an `HttpOnly`, `SameSite=Lax` `pd_session` cookie (HMAC-SHA256 `v:2` multi-role payload) and hydrates portal session state via `GET /api/auth/me`.
  - Canonical production origin: `https://pd-onestop.centralhub.io.vn`.

---

## 3. Real OTP Email Delivery & Hardening
- **Multi-Provider Fallback:** Dispatched primarily via Brevo REST API v3, with automatic rotation through Dual Google Apps Script (`GAS1` / `GAS2`) relays.
- **Concurrent Active OTP Sessions:**
  - `temp_otp` supports concurrent active codes for the same user across multiple browser tabs and devices, preventing race condition invalidations when users open verification on mobile and desktop simultaneously.
- **Case-Insensitive & Whitespace Trimming:**
  - Email lookups strictly apply `normalizeEmail()` (lowercased and stripped of whitespace), eliminating mobile autocorrect login failures.
- **Frontend Protection:**
  - Resend buttons are throttled by a 60-second countdown timer.
  - Verification inputs are locked to numeric input mode (`inputmode="numeric"`, `maxlength="6"`).

---

## 4. Role-Based Access Control (RBAC)

User permissions are evaluated against the `pdc_user_roles` master table:

| Role | Permitted Portals & Endpoints | Permissions |
|---|---|---|
| `super_user` | All Portals, `/admin/index.html`, `/api/admin/*` | Full system control including Role Matrix (`POST/DELETE /api/admin/roles`), OAuth Settings (`/api/admin/oauth-settings`), and Dynamic RBAC. |
| `admin` | `/admin/index.html`, `/report.html`, `/api/admin/*` | Operational control: status diagnostics, pending orgs, RBAC matrix, and audit logs. Self-demotion/self-deletion blocked (`400`). |
| `pdadmin` | `/report.html`, `/api/report/*`, Classroom Ops | Classroom management & trainee assistance (profile/register on behalf, assisted check-in, feedback reminders) governed by Dynamic RBAC; strictly blocked (`403`) from `/api/admin/*`. |
| `report_viewer` | `/report.html`, `GET /api/report/*`, `POST /api/report/log-email-view` | Read-only analytics & configurable Dynamic RBAC capabilities; redirected away from `/admin/index.html`. |
| `client` | `/client/index.html`, `/api/client/*` | Scoped to organization/department (`companyId`, `clientScope`) assigned in `pdc_user_roles`. |
| `trainee` | `/trainee/index.html`, `/api/trainee/*` | Scoped to own profile, registrations, check-ins, and feedback surveys. |

### Dynamic RBAC Policy (`/api/admin/rbac`)
- Stored in `public.pdc_system_settings` and managed via **Admin → RBAC Matrix** (`GET`, `POST /api/admin/rbac`).
- Configures operational capabilities (`classroom_view_export`, `classroom_profile_register`, `classroom_checkin_reminder`, `assign_business_roles`) for `pdadmin`, `report_viewer`, and `client` while keeping `super_user` and `admin` locked enabled.

### Emergency Recovery Access (`DEBUG_TOKEN`)
In the event that email providers or OAuth tokens are temporarily disrupted, an emergency `DEBUG_TOKEN` can be supplied directly in the Admin login shell.
- **Security:** Concealed behind `?debug=1` parameter; never stored in client storage; audit-logged on every diagnostic invocation.

---

## 5. Data Privacy & Operational Audit Trail

### Feedback Trainee Email Concealment
In `/report.html`, trainee emails attached to survey quote responses are masked by default to protect respondent privacy.
- **Audit Requirement:** Whenever an administrator or report viewer reveals emails (via the UI switch, generating an A4 print document, or exporting CSV), an audit event is dispatched to `POST /api/report/log-email-view`.
- **Logged Event:** `report_feedback_email_viewed` is written to `pdc_app_logs` with scope `admin`, recording the viewer email, section ID, mapping ID, and action (`show`, `print`, or `csv_export`).
