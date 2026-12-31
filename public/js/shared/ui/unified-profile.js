/**
 * public/js/shared/ui/unified-profile.js
 * Layer 1 — Single-source Unified Personal Profile View for ALL portals
 * (/trainee/, /client/, /report, /admin/).
 *
 * Key invariants:
 * - Zero document.getElementById, zero window.* globals, zero inline handlers.
 * - Uses `<div class="pd-main-card-header">` (never `<header>`) so h1 stays deep navy.
 * - No "Account and Access Scope" / RBAC card on Profile pages.
 * - Default View Mode locks all personal fields (`disabled`); user clicks Edit to unlock.
 * - `Cancel` restores `currentData` (including EIU dropdowns) and re-locks to View Mode.
 * - Successful `Save` updates `currentData`, clears `forceEditMode`, and re-locks.
 * - `traineeType === "Student"` keeps `position` locked even in Edit Mode.
 * - Change PIN section stays independently enabled whenever `!isServiceAccount && !hidePinSection`.
 */

import { escapeHtml } from "../dom.js";
import { t, onLangChange } from "../i18n.js";
import { createApiClient } from "../api-client.js";
import { normalizeVnText } from "../text-normalize.js";
import { showToast, showInlineAlert, clearInlineAlert } from "./toast.js";
import { withGlobalLoading } from "./loading-overlay.js";
import { wireEiuAcademicSlot, wireProfileOrgCombobox } from "./unified-profile-fields.js";
import {
  normalizeDisplayPhone,
  getRequiredProfileFields,
  validateProfileFields,
  applyProfileFieldErrors,
  bindProfileErrorClearers,
  buildProfilePolicyMarkup
} from "./unified-profile-validation.js";
import { BUNDLED_POLICY_VERSION } from "../policy-content.js";
import { openPolicyViewerModal } from "./policy-consent.js";

/**
 * Pure view-model builder for UnifiedProfileView (unit-testable without DOM).
 */
export function buildUnifiedProfileModel(data = {}, { enableEiuAcademicFields = false } = {}) {
  const email = String(data?.email || "").trim();
  const isEiu = email.toLowerCase().endsWith("@eiu.edu.vn");
  const isServiceAccount = Boolean(
    data?.isServiceAccount || String(data?.accountType || "").toLowerCase() === "service_account"
  );
  const canChangePin = !isServiceAccount && data?.canChangePin !== false;

  return {
    email,
    fullName: String(data?.fullName || "").trim(),
    phone: normalizeDisplayPhone(data?.phone),
    gender: String(data?.gender || "").trim(),
    organization: String(data?.organization || data?.organizationName || (isEiu ? "Eastern International University" : "")).trim(),
    organizationId: String(data?.organizationId || (isEiu ? "EIU" : "")).trim(),
    position: String(data?.position || "").trim(),
    school: String(data?.school || "").trim(),
    department: String(data?.department || "").trim(),
    traineeType: String(data?.traineeType || "").trim(),
    isEiu,
    isServiceAccount,
    canChangePin,
    showPinSection: canChangePin,
    showEiuAcademicSlot: Boolean(enableEiuAcademicFields && isEiu)
  };
}

/**
 * Pure HTML renderer for UnifiedProfileView inside canonical `.pd-main-card`.
 */
export function renderUnifiedProfileMarkup(data = {}, opts = {}) {
  const {
    enableEiuAcademicFields = false,
    hidePinSection = false,
    requirePolicyConsent = false,
    isEditing = false,
    forceEditMode = false,
    noticeHtml = "",
    titleKey = "profile.title",
    formId = "",
    orgInputId = "",
    orgHiddenId = "",
    editBtnId = "",
    saveBtnId = "",
    cancelBtnId = ""
  } = opts;

  const m = buildUnifiedProfileModel(data, { enableEiuAcademicFields });
  const editing = Boolean(isEditing || forceEditMode);
  const fieldsLocked = !editing;
  const positionLocked = fieldsLocked || m.traineeType === "Student";
  const orgLocked = fieldsLocked || m.isEiu;
  const lockedCls = (locked) => (locked ? " pd-field-locked" : "");
  const disAttr = (locked) => (locked ? " disabled" : "");
  const attrId = (id) => (id ? ` id="${escapeHtml(id)}"` : "");
  const reqSet = getRequiredProfileFields(m);
  const star = (f) => `<span class="pd-required-star" data-req-star="${f}"${reqSet.has(f) ? "" : " hidden"} aria-hidden="true">*</span>`;
  const errSlot = (f) => `<div class="pd-field-error" data-field-error="${f}" hidden></div>`;
  const policyVer = data?.policyConsent?.currentVersion || BUNDLED_POLICY_VERSION;
  const { checkHtml: policyCheckHtml, footerHtml: policyFooterHtml } = buildProfilePolicyMarkup({
    data, isServiceAccount: m.isServiceAccount, requirePolicyConsent, editing, policyVer, escapeHtml
  });
  const genderOpt = (val, key) =>
    `<option value="${escapeHtml(val)}" data-i18n="${escapeHtml(key)}"${m.gender === val ? " selected" : ""}>${escapeHtml(t(key))}</option>`;

  const academicOrDeptHtml = m.showEiuAcademicSlot
    ? `
      <div class="pd-profile-field" data-slot="eiu-academic">
        <label class="pd-profile-label"><span data-i18n="profile.field.eiu_school">${escapeHtml(t("profile.field.eiu_school"))}</span>${star("school")}</label>
        <select class="pd-profile-input${lockedCls(fieldsLocked)}" name="school" data-profile-school${disAttr(fieldsLocked)}>
          <option value="" data-i18n="profile.field.eiu_school_placeholder">${escapeHtml(t("profile.field.eiu_school_placeholder"))}</option>
        </select>${errSlot("school")}
      </div>
      <div class="pd-profile-field" data-slot="eiu-academic-program">
        <label class="pd-profile-label"><span data-i18n="profile.field.eiu_program">${escapeHtml(t("profile.field.eiu_program"))}</span>${star("department")}</label>
        <select class="pd-profile-input${lockedCls(fieldsLocked)}" name="department" data-profile-program${disAttr(fieldsLocked)}>
          <option value="" data-i18n="profile.field.eiu_program_placeholder">${escapeHtml(t("profile.field.eiu_program_placeholder"))}</option>
        </select>${errSlot("department")}
      </div>
    `
    : `
      <div class="pd-profile-field">
        <label class="pd-profile-label" data-i18n="profile.field.department">${escapeHtml(t("profile.field.department"))}</label>
        <input class="pd-profile-input${lockedCls(fieldsLocked)}" type="text" name="department" data-profile-department value="${escapeHtml(m.department)}"${disAttr(fieldsLocked)} />${errSlot("department")}
      </div>
    `;

  const actionsHtml = editing
    ? `
      <div class="pd-profile-actions">
        ${forceEditMode ? "" : `<button${attrId(cancelBtnId)} type="button" class="pd-btn pd-btn-outline" data-profile-cancel><span data-i18n="profile.btn.cancel">${escapeHtml(t("profile.btn.cancel"))}</span></button>`}
        <button${attrId(saveBtnId)} type="submit" class="pd-btn pd-btn-secondary" data-profile-save>
          <span data-i18n="profile.btn.save_changes">${escapeHtml(t("profile.btn.save_changes"))}</span>
        </button>
      </div>
    `
    : `
      <div class="pd-profile-actions">
        <button${attrId(editBtnId)} type="button" class="pd-btn pd-btn-outline" data-profile-edit>
          <i class="fas fa-edit" aria-hidden="true"></i>
          <span data-i18n="profile.btn.edit">${escapeHtml(t("profile.btn.edit"))}</span>
        </button>
      </div>
    `;

  let pinSectionHtml = "";
  if (!hidePinSection) {
    pinSectionHtml = m.showPinSection
      ? `<section class="pd-profile-section" data-profile-pin-section><h2 class="pd-profile-section-title"><i class="fas fa-key" aria-hidden="true"></i><span data-i18n="profile.section.security">${escapeHtml(t("profile.section.security"))}</span></h2><div data-profile-pin-alert hidden></div><form data-profile-pin-form novalidate><div class="pd-profile-pin-row"><div class="pd-profile-field"><label class="pd-profile-label" data-i18n="profile.field.new_pin">${escapeHtml(t("profile.field.new_pin"))}</label><input class="pd-profile-input" type="password" name="pin" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" autocomplete="new-password" data-profile-pin-input data-i18n-placeholder="profile.field.new_pin_placeholder" placeholder="${escapeHtml(t("profile.field.new_pin_placeholder"))}" /></div><button type="submit" class="pd-btn pd-btn-secondary" data-profile-pin-submit><i class="fas fa-shield-alt" aria-hidden="true"></i><span data-i18n="profile.btn.change_pin">${escapeHtml(t("profile.btn.change_pin"))}</span></button></div></form></section>`
      : `<section class="pd-profile-section" data-profile-pin-disabled><h2 class="pd-profile-section-title"><i class="fas fa-shield-alt" aria-hidden="true"></i><span data-i18n="profile.section.security">${escapeHtml(t("profile.section.security"))}</span></h2><div class="pd-inline-alert pd-inline-alert--info" role="status" style="margin-bottom:0;" data-i18n="profile.service_account_notice">${escapeHtml(t("profile.service_account_notice"))}</div></section>`;
  }

  return `
    <article class="pd-main-card pd-profile-card" data-unified-profile-root>
      <div class="pd-main-card-header">
        <div class="pd-main-card-heading">
          <h1 class="pd-main-card-title" data-i18n="${escapeHtml(titleKey)}">${escapeHtml(t(titleKey))}</h1>
          <p class="pd-main-card-subtitle" data-i18n="profile.subtitle">${escapeHtml(t("profile.subtitle"))}</p>
        </div>
        <div class="pd-main-card-actions">
          <span class="pd-badge pd-badge-neutral pd-profile-email-badge" data-profile-email-badge>
            <span><span data-i18n="profile.logged_in_as">${escapeHtml(t("profile.logged_in_as"))}</span>:</span>
            <strong>${escapeHtml(m.email)}</strong>
          </span>
        </div>
      </div>

      ${noticeHtml || ""}

      <div class="pd-profile-sections">
        <section class="pd-profile-section">
          <h2 class="pd-profile-section-title">
            <i class="fas fa-user" aria-hidden="true"></i>
            <span data-i18n="profile.section.personal">${escapeHtml(t("profile.section.personal"))}</span>
          </h2>
          <div data-profile-form-alert hidden></div>
          <form${attrId(formId)} data-profile-form novalidate>
            <div class="pd-profile-field" style="margin-bottom:12px;">
              <label class="pd-profile-label" data-i18n="profile.field.email">${escapeHtml(t("profile.field.email"))}</label>
              <input class="pd-profile-input pd-field-locked" type="email" readonly value="${escapeHtml(m.email)}" data-profile-email />
            </div>
            <div class="pd-profile-grid">
              <div class="pd-profile-field">
                <label class="pd-profile-label"><span data-i18n="profile.field.full_name">${escapeHtml(t("profile.field.full_name"))}</span>${star("fullName")}</label>
                <input class="pd-profile-input${lockedCls(fieldsLocked)}" type="text" name="fullName" data-profile-full-name value="${escapeHtml(m.fullName)}"${disAttr(fieldsLocked)} />${errSlot("fullName")}
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label"><span data-i18n="profile.field.gender">${escapeHtml(t("profile.field.gender"))}</span>${star("gender")}</label>
                <select class="pd-profile-input${lockedCls(fieldsLocked)}" name="gender" data-profile-gender${disAttr(fieldsLocked)}>
                  <option value="" data-i18n="profile.field.gender_placeholder">${escapeHtml(t("profile.field.gender_placeholder"))}</option>
                  ${genderOpt("Male", "profile.field.gender_male")}
                  ${genderOpt("Female", "profile.field.gender_female")}
                </select>${errSlot("gender")}
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label"><span data-i18n="profile.field.phone">${escapeHtml(t("profile.field.phone"))}</span> <span class="muted small" data-i18n="profile.field.phone_optional">(${escapeHtml(t("profile.field.phone_optional"))})</span></label>
                <input class="pd-profile-input${lockedCls(fieldsLocked)}" type="tel" name="phone" inputmode="numeric" pattern="[0-9]*" data-digits-only data-profile-phone value="${escapeHtml(m.phone)}"${disAttr(fieldsLocked)} />${errSlot("phone")}
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label"><span data-i18n="profile.field.position">${escapeHtml(t("profile.field.position"))}</span>${star("position")}</label>
                <input class="pd-profile-input${lockedCls(positionLocked)}" type="text" name="position" data-profile-position value="${escapeHtml(m.position)}"${disAttr(positionLocked)} />${errSlot("position")}
              </div>
              <div class="pd-profile-field pd-profile-field--full">
                <label class="pd-profile-label"><span data-i18n="profile.field.organization">${escapeHtml(t("profile.field.organization"))}</span>${star("organizationId")}</label>
                <input${attrId(orgInputId)}
                  class="pd-profile-input${lockedCls(orgLocked)}"
                  type="text"
                  name="organization"
                  data-profile-org
                  value="${escapeHtml(m.organization)}"${disAttr(orgLocked)}
                  autocomplete="off"
                  data-i18n-placeholder="profile.field.org_placeholder"
                  placeholder="${escapeHtml(t("profile.field.org_placeholder"))}"
                />
                <input${attrId(orgHiddenId)} type="hidden" name="organizationId" data-profile-org-id value="${escapeHtml(m.organizationId)}" />${errSlot("organizationId")}
              </div>
              ${academicOrDeptHtml}
            </div>
            ${policyCheckHtml}
            ${actionsHtml}
            ${policyFooterHtml}
          </form>
        </section>

        ${pinSectionHtml}
      </div>
    </article>
  `;
}

/**
 * Mounts the live UnifiedProfileView inside `containerEl`.
 */
export function mountUnifiedProfileView(containerEl, options = {}) {
  if (!containerEl) return null;

  const {
    apiClient = createApiClient(),
    profileEndpoint = "/api/profile",
    orgSearchEndpoint = "/api/trainee/organizations/search",
    orgRegisterEndpoint = "/api/trainee/organizations/register-pending",
    schoolsEndpoint = "/api/trainee/schools",
    programsEndpoint = "/api/trainee/programs",
    enableEiuAcademicFields = false,
    requireOrgSelection = false,
    requirePolicyConsent = false,
    portalName = "profile",
    hidePinSection = false,
    startInEditMode = false,
    forceEditMode = false,
    noticeHtml = "",
    titleKey = "profile.title",
    useThisNameBtnId = "",
    formId = "",
    orgInputId = "",
    orgHiddenId = "",
    editBtnId = "",
    saveBtnId = "",
    cancelBtnId = "",
    initialData = null,
    skipAutoLoad = false,
    validateProfile = null,
    customSaveProfile = null,
    customSavePin = null,
    onProfileUpdated = null,
    onPinUpdated = null,
    onOrgDisambiguation = null,
    onOrgError = null,
    onError = null
  } = options;

  let currentData = initialData ? { ...initialData } : null;
  let isForcedEdit = Boolean(forceEditMode);
  let isEditing = Boolean(startInEditMode || forceEditMode);
  let orgHandle = null;
  let isSaving = false;
  let isSavingPin = false;
  let destroyed = false;

  function teardownCombo() {
    orgHandle?.destroy?.();
    orgHandle = null;
  }

  function renderLoading() {
    containerEl.innerHTML = `
      <article class="pd-main-card">
        <div class="pd-profile-skeleton" role="status" aria-label="${escapeHtml(t("common.loading"))}"></div>
      </article>
    `;
  }

  function renderError(msg) {
    containerEl.innerHTML = `
      <article class="pd-main-card">
        <div class="pd-inline-alert pd-inline-alert--danger" role="alert">${escapeHtml(msg || t("profile.msg.load_failed"))}</div>
        <button type="button" class="pd-btn pd-btn-outline" data-profile-retry>${escapeHtml(t("profile.btn.retry"))}</button>
      </article>
    `;
    containerEl.querySelector("[data-profile-retry]")?.addEventListener("click", () => reload());
  }

  function renderView() {
    if (destroyed || !currentData) return;
    teardownCombo();
    const model = buildUnifiedProfileModel(currentData, { enableEiuAcademicFields });
    containerEl.innerHTML = renderUnifiedProfileMarkup(currentData, {
      enableEiuAcademicFields,
      hidePinSection,
      requirePolicyConsent,
      isEditing,
      forceEditMode: isForcedEdit,
      noticeHtml,
      titleKey,
      formId,
      orgInputId,
      orgHiddenId,
      editBtnId,
      saveBtnId,
      cancelBtnId
    });

    if (isEditing && !model.isEiu) {
      orgHandle = wireProfileOrgCombobox(containerEl, {
        apiClient,
        model,
        orgSearchEndpoint,
        orgRegisterEndpoint,
        useThisNameBtnId,
        onOrgDisambiguation,
        onOrgError
      });
    }

    if (model.showEiuAcademicSlot) {
      wireEiuAcademicSlot(containerEl, {
        apiClient,
        schoolsEndpoint,
        programsEndpoint,
        traineeType: model.traineeType,
        selectedSchool: model.school,
        selectedDept: model.department,
        disabled: !isEditing
      });
    }

    const editBtn = containerEl.querySelector("[data-profile-edit]");
    editBtn?.addEventListener("click", () => {
      isEditing = true;
      renderView();
      containerEl.querySelector("[data-profile-full-name]")?.focus?.();
    });

    const cancelBtn = containerEl.querySelector("[data-profile-cancel]");
    cancelBtn?.addEventListener("click", () => {
      isEditing = isForcedEdit;
      renderView();
    });

    const formEl = containerEl.querySelector("[data-profile-form]");
    const formAlertEl = containerEl.querySelector("[data-profile-form-alert]");
    const saveBtn = containerEl.querySelector("[data-profile-save]");
    containerEl.querySelector("[data-profile-view-policy]")?.addEventListener("click", (e) => {
      e.preventDefault();
      openPolicyViewerModal({ policyConsent: currentData?.policyConsent || null, apiClient });
    });
    bindProfileErrorClearers(containerEl);

    formEl?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSaving || !isEditing) return;

      const rawOrg = containerEl.querySelector("[data-profile-org]")?.value?.trim() || "";
      let orgId = containerEl.querySelector("[data-profile-org-id]")?.value?.trim() || "";

      if (!model.isEiu && rawOrg && !orgId) {
        const lastItems = orgHandle?.getLastResults?.() || [];
        const exact = lastItems.find((it) => {
          const rn = normalizeVnText(rawOrg);
          return it?.exactAcronymMatch === true || [it?.name, it?.name_vn, it?.name_gb].some((v) => v && normalizeVnText(v) === rn);
        });
        if (exact) {
          orgHandle.selectOrg(exact.name, exact.id);
          orgId = String(exact.id || "");
        } else if (requireOrgSelection && typeof onOrgDisambiguation === "function") {
          await orgHandle.triggerDisambiguation(rawOrg);
          return;
        }
      }

      const policyChk = containerEl.querySelector("[data-profile-policy-check]");
      const policyChecked = Boolean(policyChk?.checked);
      const payload = {
        fullName: containerEl.querySelector("[data-profile-full-name]")?.value?.trim() || "",
        gender: containerEl.querySelector("[data-profile-gender]")?.value || "",
        phone: normalizeDisplayPhone(containerEl.querySelector("[data-profile-phone]")?.value || ""),
        position: containerEl.querySelector("[data-profile-position]")?.value?.trim() || "",
        organization: rawOrg,
        organizationId: orgId,
        department: model.showEiuAcademicSlot
          ? (containerEl.querySelector("[data-profile-program]")?.value || "")
          : (containerEl.querySelector("[data-profile-department]")?.value?.trim() || "")
      };
      if (model.showEiuAcademicSlot) {
        payload.school = containerEl.querySelector("[data-profile-school]")?.value || "";
      }
      if (requirePolicyConsent) {
        payload.requirePolicyConsent = true;
        payload.policyAccepted = policyChecked;
        payload.policyVersion = currentData?.policyConsent?.currentVersion || BUNDLED_POLICY_VERSION;
        payload.portal = portalName;
      }

      const valRes = validateProfileFields(payload, model, { requirePolicyConsent, policyChecked });
      if (!valRes.ok) {
        applyProfileFieldErrors(containerEl, valRes);
        return;
      }
      if (typeof validateProfile === "function") {
        const errs = validateProfile(payload, model);
        if (Array.isArray(errs) && errs.length > 0) {
          if (formAlertEl) formAlertEl.hidden = false;
          showInlineAlert(formAlertEl, errs.join(" "), "danger");
          return;
        }
      }

      isSaving = true;
      clearInlineAlert(formAlertEl);
      if (saveBtn) {
        saveBtn.disabled = true;
        const lbl = saveBtn.querySelector("span");
        if (lbl) lbl.textContent = t("profile.btn.saving");
      }

      try {
        const res = await withGlobalLoading(async () => {
          return typeof customSaveProfile === "function"
            ? await customSaveProfile(payload, { model, currentData })
            : await apiClient.post(profileEndpoint, payload);
        }, { message: t("common.saving"), buttonEl: saveBtn });
        currentData = { ...currentData, ...payload, isNew: false };
        isForcedEdit = false;
        isEditing = false;
        if (typeof customSaveProfile !== "function") {
          showToast(t("profile.msg.saved"), { type: "success" });
        }
        renderView();
        if (typeof onProfileUpdated === "function") onProfileUpdated(currentData, res);
      } catch (err) {
        if (typeof customSaveProfile !== "function") {
          if (formAlertEl) formAlertEl.hidden = false;
          showInlineAlert(formAlertEl, err?.message || t("common.error_generic"), "danger");
        }
        if (typeof onError === "function") onError(err);
        if (saveBtn) {
          saveBtn.disabled = false;
          const lbl = saveBtn.querySelector("span");
          if (lbl) lbl.textContent = t("profile.btn.save_changes");
        }
      } finally {
        isSaving = false;
      }
    });

    const pinFormEl = containerEl.querySelector("[data-profile-pin-form]");
    const pinAlertEl = containerEl.querySelector("[data-profile-pin-alert]");
    const pinInputEl = containerEl.querySelector("[data-profile-pin-input]");
    const pinBtn = containerEl.querySelector("[data-profile-pin-submit]");

    pinFormEl?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSavingPin) return;
      clearInlineAlert(pinAlertEl);
      const pin = String(pinInputEl?.value || "").trim();
      if (!/^\d{4}$/.test(pin)) {
        if (pinAlertEl) pinAlertEl.hidden = false;
        showInlineAlert(pinAlertEl, t("common.pin_4_digits"), "warning");
        return;
      }

      isSavingPin = true;
      if (pinBtn) pinBtn.disabled = true;
      try {
        const res = await withGlobalLoading(async () => {
          return typeof customSavePin === "function"
            ? await customSavePin(pin)
            : await apiClient.post(profileEndpoint, { pin });
        }, { message: t("common.saving"), buttonEl: pinBtn });
        if (pinInputEl) pinInputEl.value = "";
        if (typeof customSavePin !== "function") {
          showToast(t("profile.msg.pin_saved"), { type: "success" });
        }
        if (typeof onPinUpdated === "function") onPinUpdated(res);
      } catch (err) {
        const msg = err?.code === "SERVICE_ACCOUNT_PIN_DISABLED"
          ? t("profile.service_account_notice")
          : (err?.message || t("common.error_generic"));
        if (typeof customSavePin !== "function") {
          if (pinAlertEl) pinAlertEl.hidden = false;
          showInlineAlert(pinAlertEl, msg, "danger");
        }
        if (typeof onError === "function") onError(err);
      } finally {
        isSavingPin = false;
        if (pinBtn) pinBtn.disabled = false;
      }
    });
  }

  async function reload() {
    renderLoading();
    try {
      const res = await apiClient.get(profileEndpoint);
      currentData = res?.data || res || {};
      if (!destroyed) renderView();
      return currentData;
    } catch (err) {
      if (!destroyed) renderError(err?.message || t("profile.msg.load_failed"));
      if (typeof onError === "function") onError(err);
      return null;
    }
  }

  const offLang = onLangChange(() => {
    if (destroyed || !currentData) return;
    containerEl.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    });
    containerEl.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (key) el.setAttribute("placeholder", t(key));
    });
  });

  if (currentData && skipAutoLoad) renderView();
  else reload();

  return {
    reload,
    getData: () => (currentData ? { ...currentData } : null),
    enterEditMode: () => {
      isEditing = true;
      renderView();
    },
    setOrg: (name, id) => orgHandle?.selectOrg?.(name, id),
    getLastOrgResults: () => orgHandle?.getLastResults?.() || [],
    submitForm: () => {
      const formEl = containerEl.querySelector("[data-profile-form]");
      if (formEl && typeof formEl.requestSubmit === "function") formEl.requestSubmit();
      else formEl?.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
    },
    focusPin: () => {
      const el = containerEl.querySelector("[data-profile-pin-input]");
      if (el) {
        try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (_) {}
        el.focus();
      }
    },
    destroy: () => {
      destroyed = true;
      teardownCombo();
      offLang();
    }
  };
}
