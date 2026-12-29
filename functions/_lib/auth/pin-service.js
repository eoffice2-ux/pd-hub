/**
 * functions/_lib/auth/pin-service.js
 * Shared Unified PIN Service (dual-write canonical "trainee pin" + pdc_user_roles."pin number",
 * dual-read fallback safe for pin_mismatch_both_set, and service_account PIN lockout).
 */

import { normalizeEmail, timingSafeEqual } from "../security.js";
import { queryPostgres } from "../postgres.js";
import { getTableSource } from "../data-source.js";
import { getUserInfo } from "../user-roles.js";
import { getTraineeProfilePsql, setTraineePinPsql } from "../repos/trainee-profile-repo.js";

const DEFAULT_SERVICE_ACCOUNTS = new Set(["eoffice2@eiu.edu.vn"]);

export function normalizePin4(raw) {
  if (raw === null || raw === undefined) return "";
  const cleaned = String(raw).trim();
  if (!cleaned) return "";
  if (!/^\d{1,4}$/.test(cleaned)) return "";
  return cleaned.padStart(4, "0");
}

export function isServiceAccount(email, profileRow = null, env = {}) {
  const clean = normalizeEmail(email || "");
  if (profileRow && String(profileRow.account_type || "").toLowerCase().trim() === "service_account") {
    return true;
  }
  if (DEFAULT_SERVICE_ACCOUNTS.has(clean)) {
    return true;
  }
  const extraRaw = String(env?.SERVICE_ACCOUNT_EMAILS || "");
  if (extraRaw) {
    const extras = extraRaw
      .split(/[;,]/)
      .map((e) => normalizeEmail(e))
      .filter(Boolean);
    if (extras.includes(clean)) return true;
  }
  return false;
}

/**
 * Dual-read PIN verification:
 * Accepts a match against EITHER pdc_trainee general profile."trainee pin"
 * OR pdc_user_roles."pin number" so zero users with pin_mismatch_both_set
 * are locked out during the transition to canonical PIN storage.
 */
export async function verifyUserPinUnified(env, email, pin) {
  const clean = normalizeEmail(email || "");
  const inputPin = String(pin ?? "").trim();
  if (!clean || !/^\d{4}$/.test(inputPin)) {
    return { ok: false, reason: "invalid_format" };
  }

  const dbMode = String(env?.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock") {
    const ok = timingSafeEqual(inputPin, String(env?.MOCK_PIN || "1234"));
    return { ok, matchedSource: ok ? "mock" : null };
  }

  // Strictly sequential on shared request-scoped pg.Client (never Promise.all)
  let profilePin = "";
  let rolePin = "";
  let profileRow = null;

  if (getTableSource(env, "TRAINEE_PROFILE") === "psql") {
    try {
      profileRow = await getTraineeProfilePsql(env, clean);
      profilePin = normalizePin4(profileRow?.["trainee pin"]);
    } catch (_) {}
  }

  try {
    const userInfo = await getUserInfo(env, clean);
    rolePin = normalizePin4(userInfo?.pin);
  } catch (_) {}

  if (!profilePin && !rolePin) {
    return { ok: false, reason: "no_pin", profileRow };
  }
  if (profilePin && timingSafeEqual(profilePin, inputPin)) {
    return { ok: true, matchedSource: "profile", profileRow };
  }
  if (rolePin && timingSafeEqual(rolePin, inputPin)) {
    return { ok: true, matchedSource: "roles", profileRow };
  }
  return { ok: false, reason: "mismatch", profileRow };
}

/**
 * Canonical dual-write PIN setter:
 * 1. Blocks shared service accounts with 403 SERVICE_ACCOUNT_PIN_DISABLED.
 * 2. Writes canonical integer "trainee pin" to pdc_trainee general profile
 *    (upserting safely with "trainee id" = existing || email when row is missing).
 * 3. If the email already has a row in pdc_user_roles, syncs 4-char zero-padded
 *    "pin number" without touching roles, company_id, or client_scope.
 */
export async function setUserPinUnified(env, email, pin) {
  const clean = normalizeEmail(email || "");
  const cleanPin = String(pin ?? "").trim();
  if (!clean || !clean.includes("@")) {
    return { ok: false, status: 400, code: "INVALID_EMAIL", error: "Missing or invalid email." };
  }
  if (!/^\d{4}$/.test(cleanPin)) {
    return { ok: false, status: 400, code: "INVALID_PIN", error: "PIN must be 4 digits." };
  }

  const dbMode = String(env?.DB_MODE || "gsheet").toLowerCase();
  if (dbMode === "mock") {
    if (isServiceAccount(clean, null, env)) {
      return {
        ok: false,
        status: 403,
        code: "SERVICE_ACCOUNT_PIN_DISABLED",
        error: "Shared service accounts cannot set or change a personal PIN."
      };
    }
    return { ok: true, status: 200, source: "mock", syncedRoles: false };
  }

  let existingProfile = null;
  if (getTableSource(env, "TRAINEE_PROFILE") === "psql") {
    existingProfile = await getTraineeProfilePsql(env, clean, { bypassCache: true });
  }
  if (isServiceAccount(clean, existingProfile, env)) {
    return {
      ok: false,
      status: 403,
      code: "SERVICE_ACCOUNT_PIN_DISABLED",
      error: "Shared service accounts cannot set or change a personal PIN."
    };
  }

  let profileResult = null;
  if (getTableSource(env, "TRAINEE_PROFILE") === "psql") {
    profileResult = await setTraineePinPsql(env, clean, cleanPin);
  }

  let syncedRoles = false;
  if (getTableSource(env, "USER_ROLES") === "psql") {
    const roleCheck = await queryPostgres(
      env,
      `SELECT "email" FROM public.pdc_user_roles WHERE LOWER(TRIM("email")) = $1 LIMIT 1`,
      [clean]
    );
    if (roleCheck.rows && roleCheck.rows.length > 0) {
      await queryPostgres(
        env,
        `UPDATE public.pdc_user_roles SET "pin number" = $2 WHERE LOWER(TRIM("email")) = $1`,
        [clean, cleanPin]
      );
      syncedRoles = true;
    }
  }

  return {
    ok: true,
    status: 200,
    source: getTableSource(env, "TRAINEE_PROFILE"),
    syncedRoles,
    profileResult
  };
}
