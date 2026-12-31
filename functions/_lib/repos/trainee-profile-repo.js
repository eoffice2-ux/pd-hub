import { psqlFindOne, psqlInsertRow, psqlUpdateRows, psqlUpsertByKey, eqTrimLower } from "../psql-adapter.js";
import { cleanEmail, objectPick, nowVietnamLocal } from "./repo-utils.js";
import { queryPostgres } from "../postgres.js";
import { timingSafeEqual } from "../security.js";

export async function getTraineeProfilePsql(env, email, options = {}) {
  const clean = cleanEmail(email);
  const byEmail = await psqlFindOne(env, "TRAINEE_PROFILE", { "trainee email": eqTrimLower(clean) }, options);
  if (byEmail) return byEmail;
  return psqlFindOne(env, "TRAINEE_PROFILE", { "trainee id": eqTrimLower(clean) }, options);
}

export async function getTraineeAccessTypePsql(env, email) {
  const row = await getTraineeProfilePsql(env, email);
  if (!row) return { exists: false, hasPin: false };
  return { exists: true, hasPin: String(row["trainee pin"] || "").trim() !== "" };
}

export async function verifyTraineePinPsql(env, email, pin) {
  const inputPin = String(pin ?? "").trim();
  if (!/^\d{4}$/.test(inputPin)) return { ok: false, reason: "invalid_format" };
  const row = await getTraineeProfilePsql(env, email);
  if (!row) return { ok: false, reason: "not_found" };
  const expectedVal = row["trainee pin"];
  if (expectedVal === null || expectedVal === undefined || String(expectedVal).trim() === "") {
    return { ok: false, reason: "no_pin", row };
  }
  const expected = String(expectedVal).trim().padStart(4, "0");
  return { ok: timingSafeEqual(expected, inputPin), row };
}

export async function setTraineePinPsql(env, email, pin, options = {}) {
  const clean = cleanEmail(email);
  const existing = await getTraineeProfilePsql(env, clean, { bypassCache: true });
  const keyVal = existing ? (existing["trainee id"] || clean) : clean;
  const numericPin = Number.parseInt(String(pin || "").trim(), 10);
  if (!Number.isFinite(numericPin)) throw new Error("PIN must be numeric.");
  
  const updateFields = {
    "trainee pin": numericPin,
    "trainee email": clean, // Ensure email is correctly kept
    "user updated datetime": options.updatedAt || nowVietnamLocal()
  };

  return psqlUpsertByKey(env, "TRAINEE_PROFILE", "trainee id", keyVal, updateFields, options);
}

export async function updateTraineeProfilePsql(env, email, data = {}, options = {}) {
  const clean = cleanEmail(email);
  const findOneFn = options.db?.psqlFindOne || psqlFindOne;
  const upsertFn = options.db?.psqlUpsertByKey || psqlUpsertByKey;
  const existing = (await findOneFn(env, "TRAINEE_PROFILE", { "trainee email": eqTrimLower(clean) }, { bypassCache: true }))
    || (await findOneFn(env, "TRAINEE_PROFILE", { "trainee id": eqTrimLower(clean) }, { bypassCache: true }));
  const keyVal = existing ? (existing["trainee id"] || clean) : clean;

  const allowed = [
    "trainee full name", "trainee phone", "trainee gender", "trainee organization new",
    "trainee organization id", "trainee position", "trainee type", "user updated datetime",
    "school", "department", "updated by", "updated at"
  ];
  
  const updateFields = objectPick(data, allowed);
  // Also ensure the trainee email is included in case it's a completely new row.
  updateFields["trainee email"] = clean;

  return upsertFn(env, "TRAINEE_PROFILE", "trainee id", keyVal, updateFields, options);
}

export async function updateTraineeProfileFromUiPsql(env, email, data = {}, options = {}) {
  const clean = cleanEmail(email);
  const actor = String(options.actor || "self").toLowerCase();
  const actorEmail = cleanEmail(options.actorEmail || clean);
  const ts = options.updatedAt || nowVietnamLocal();

  const payload = {
    "trainee full name": data.fullName,
    "trainee phone": data.phone,
    "trainee gender": data.gender,
    "trainee organization new": data.organization,
    "trainee organization id": data.organizationId,
    "trainee position": data.position,
    "trainee type": data.traineeType,
    "school": data.school,
    "department": data.department
  };

  if (actor === "staff") {
    // Staff pre-registration / edit: record audit actor & timestamp, leave
    // "user updated datetime" omitted (NULL on new insert; preserved on existing row).
    payload["updated by"] = actorEmail;
    payload["updated at"] = ts;
  } else {
    payload["user updated datetime"] = ts;
    payload["updated by"] = clean;
  }

  return updateTraineeProfilePsql(env, clean, payload, options);
}

export async function getSchoolsPsql(env) {
  const result = await queryPostgres(env, "SELECT id, name, school_office_type FROM public.setting_school_office ORDER BY name", []);
  return result.rows || [];
}

export async function getProgramsPsql(env, schoolId) {
  if (!schoolId) return [];
  const result = await queryPostgres(env, "SELECT id, program_function FROM public.setting_school_program WHERE school_office_id = $1 ORDER BY program_function", [schoolId]);
  return result.rows || [];
}

