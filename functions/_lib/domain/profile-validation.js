/**
 * functions/_lib/domain/profile-validation.js
 * Pure 1:1 backend validator mirroring public/js/shared/ui/unified-profile-validation.js.
 *
 * Rules (dev-pt-09i):
 * - Mandatory: fullName, gender (Male|Female), position (Student auto-valid if locked),
 *   organizationId (or organization fallback; locked to EIU for @eiu.edu.vn),
 *   school (EIU only), department (EIU Student only; optional for Staff/External).
 * - Optional: phone (empty or legacy "N/A" is valid). If non-empty, must be 8-15 digits.
 */

export function normalizePhoneForValidation(raw) {
  const s = String(raw ?? "").trim();
  if (!s || s.toUpperCase() === "N/A") return "";
  return s;
}

export function validateProfilePayload(payload = {}, { email = "", traineeType = "", isServiceAccount = false } = {}) {
  const cleanEmail = String(email || payload.email || "").trim().toLowerCase();
  const isEiu = cleanEmail.endsWith("@eiu.edu.vn");
  const cleanType = String(traineeType || payload.traineeType || "").trim();
  const missingFields = [];
  const invalidFields = [];

  const fullName = String(payload.fullName || "").trim();
  const gender = String(payload.gender || "").trim();
  const phone = normalizePhoneForValidation(payload.phone);
  const position = String(payload.position || "").trim();
  const orgId = String(payload.organizationId || "").trim();
  const orgName = String(payload.organization || payload.organizationName || "").trim();
  const school = String(payload.school || "").trim();
  const department = String(payload.department || "").trim();

  if (isServiceAccount) {
    if (!fullName) missingFields.push("fullName");
    if (!isEiu && !orgId && !orgName) missingFields.push("organizationId");
    return {
      ok: missingFields.length === 0 && invalidFields.length === 0,
      missingFields,
      invalidFields
    };
  }

  if (!fullName) missingFields.push("fullName");

  if (!gender) {
    missingFields.push("gender");
  } else if (gender !== "Male" && gender !== "Female") {
    invalidFields.push("gender");
  }

  if (phone && !/^\d{8,15}$/.test(phone)) {
    invalidFields.push("phone");
  }

  if (!position && cleanType !== "Student") {
    missingFields.push("position");
  }

  if (!isEiu && !orgId) {
    missingFields.push("organizationId");
  }

  if (isEiu && !school) {
    missingFields.push("school");
  }

  if (isEiu && cleanType === "Student" && !department) {
    missingFields.push("department");
  }

  return {
    ok: missingFields.length === 0 && invalidFields.length === 0,
    missingFields,
    invalidFields
  };
}
