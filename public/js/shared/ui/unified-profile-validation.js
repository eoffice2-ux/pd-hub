/**
 * public/js/shared/ui/unified-profile-validation.js
 * Layer 1 — Frontend 1:1 mirror of functions/_lib/domain/profile-validation.js.
 * Renders red `*` markers, per-field inline VI/EN errors, and scrolls/focuses the first invalid field.
 */

import { t } from "../i18n.js";

const FIELD_SELECTOR_MAP = {
  fullName: "[data-profile-full-name]",
  gender: "[data-profile-gender]",
  phone: "[data-profile-phone]",
  position: "[data-profile-position]",
  organizationId: "[data-profile-org]",
  school: "[data-profile-school]",
  department: "[data-profile-program], [data-profile-department]",
  policyConsent: "[data-profile-policy-check]"
};

export function normalizeDisplayPhone(raw) {
  const s = String(raw ?? "").trim();
  return !s || s.toUpperCase() === "N/A" ? "" : s;
}

export function getRequiredProfileFields(model = {}) {
  const req = new Set(["fullName", "gender"]);
  if (model.traineeType !== "Student") req.add("position");
  if (!model.isEiu) {
    req.add("organizationId");
  } else {
    req.add("school");
    if (model.traineeType === "Student") req.add("department");
  }
  return req;
}

export function validateProfileFields(
  payload = {},
  model = {},
  { requirePolicyConsent = false, policyChecked = false } = {}
) {
  const errors = {};
  const missingFields = [];
  const invalidFields = [];

  const fullName = String(payload.fullName || "").trim();
  const gender = String(payload.gender || "").trim();
  const phone = normalizeDisplayPhone(payload.phone);
  const position = String(payload.position || "").trim();
  const orgId = String(payload.organizationId || "").trim();
  const school = String(payload.school || "").trim();
  const department = String(payload.department || "").trim();

  if (!fullName) {
    missingFields.push("fullName");
    errors.fullName = t("profile.err.full_name_required");
  }
  if (!gender) {
    missingFields.push("gender");
    errors.gender = t("profile.err.gender_required");
  } else if (gender !== "Male" && gender !== "Female") {
    invalidFields.push("gender");
    errors.gender = t("profile.err.gender_required");
  }
  if (phone && !/^\d{8,15}$/.test(phone)) {
    invalidFields.push("phone");
    errors.phone = t("profile.err.phone_invalid");
  }
  if (!position && model.traineeType !== "Student") {
    missingFields.push("position");
    errors.position = t("profile.err.position_required");
  }
  if (!model.isEiu && !orgId) {
    missingFields.push("organizationId");
    errors.organizationId = t("profile.err.org_required");
  }
  if (model.isEiu && !school) {
    missingFields.push("school");
    errors.school = t("profile.err.school_required");
  }
  if (model.isEiu && model.traineeType === "Student" && !department) {
    missingFields.push("department");
    errors.department = t("profile.err.department_required");
  }
  if (requirePolicyConsent && !policyChecked) {
    missingFields.push("policyConsent");
    errors.policyConsent = t("policy.err.consent_required");
  }

  return {
    ok: missingFields.length === 0 && invalidFields.length === 0,
    missingFields,
    invalidFields,
    errors
  };
}

export function clearProfileFieldError(containerEl, fieldName) {
  if (!containerEl || !fieldName) return;
  const sel = FIELD_SELECTOR_MAP[fieldName];
  if (sel) {
    containerEl.querySelectorAll(sel).forEach((el) => {
      el.classList.remove("is-invalid");
      el.removeAttribute("aria-invalid");
    });
  }
  const errEl = containerEl.querySelector(`[data-field-error="${fieldName}"]`);
  if (errEl) {
    errEl.textContent = "";
    errEl.hidden = true;
  }
}

export function clearAllProfileFieldErrors(containerEl) {
  if (!containerEl) return;
  Object.keys(FIELD_SELECTOR_MAP).forEach((f) => clearProfileFieldError(containerEl, f));
}

export function applyProfileFieldErrors(containerEl, result) {
  if (!containerEl || !result) return;
  clearAllProfileFieldErrors(containerEl);
  const errorKeys = Object.keys(result.errors || {});
  let firstEl = null;

  for (const field of errorKeys) {
    const msg = result.errors[field];
    const sel = FIELD_SELECTOR_MAP[field];
    const inputEl = sel ? containerEl.querySelector(sel) : null;
    if (inputEl) {
      inputEl.classList.add("is-invalid");
      inputEl.setAttribute("aria-invalid", "true");
      if (!firstEl) firstEl = inputEl;
    }
    const errEl = containerEl.querySelector(`[data-field-error="${field}"]`);
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
  }

  if (firstEl) {
    try {
      firstEl.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_) {}
    try {
      firstEl.focus({ preventScroll: true });
    } catch (_) {}
  }
}

export function syncRequiredStars(containerEl, model = {}) {
  if (!containerEl) return;
  const req = getRequiredProfileFields(model);
  containerEl.querySelectorAll("[data-req-star]").forEach((starEl) => {
    const field = starEl.getAttribute("data-req-star") || "";
    starEl.hidden = !req.has(field);
  });
}

export function bindProfileErrorClearers(containerEl) {
  if (!containerEl) return;
  Object.entries(FIELD_SELECTOR_MAP).forEach(([field, sel]) => {
    const el = containerEl.querySelector(sel);
    if (!el) return;
    el.addEventListener("input", () => clearProfileFieldError(containerEl, field));
    el.addEventListener("change", () => clearProfileFieldError(containerEl, field));
  });
}

export function buildProfilePolicyMarkup({ data, isServiceAccount = false, requirePolicyConsent, editing, policyVer, escapeHtml }) {
  const isService = Boolean(isServiceAccount || data?.isServiceAccount || data?.accountType === "service_account");
  const errSlot = `<div class="pd-field-error" data-field-error="policyConsent" hidden></div>`;
  const checkHtml = requirePolicyConsent && editing && !isService
    ? `<label class="pd-policy-check-box"><input type="checkbox" data-profile-policy-check /><span>${escapeHtml(t("policy.checkbox_label", { version: policyVer }))} <button type="button" class="pd-policy-inline-link" data-profile-view-policy>${escapeHtml(t("policy.view_link"))}</button></span></label>${errSlot}`
    : "";
  const statusHtml = isService
    ? `<span data-profile-policy-status data-i18n="policy.profile_service_exempt">${escapeHtml(t("policy.profile_service_exempt"))}</span>`
    : `<span data-profile-policy-status>${escapeHtml(data?.policyConsent?.acceptedVersion || policyVer)}${data?.policyConsent?.acceptedAt ? "" : ` (<span data-i18n="policy.profile_pending">${escapeHtml(t("policy.profile_pending"))}</span>)`}</span>`;
  const footerHtml = !editing
    ? `<div class="pd-profile-policy-bar"><span><i class="fas fa-file-contract me-1" aria-hidden="true"></i><strong data-i18n="policy.profile_label">${escapeHtml(t("policy.profile_label"))}</strong>: ${statusHtml}</span><button type="button" class="pd-policy-inline-link" data-profile-view-policy data-i18n="policy.view_link">${escapeHtml(t("policy.view_link"))}</button></div>`
    : "";
  return { checkHtml, footerHtml };
}
