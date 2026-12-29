/**
 * public/js/shared/ui/unified-profile.js
 * Layer 1 — Single-source Unified Personal Profile View for ALL portals
 * (/trainee/, /client/, /report, /admin/).
 *
 * Key invariants:
 * - Zero document.getElementById, zero window.* globals, zero inline handlers.
 * - Uses `<div class="pd-main-card-header">` (never `<header>`) so h1 stays deep navy.
 * - Uses DOM-anchored Layer 1 combobox via unified-profile-fields.js.
 * - Automatically hides the PIN section when isServiceAccount === true or canChangePin === false.
 * - Strictly pure VI / EN i18n via shared `t()` (zero slash-concatenated labels).
 */

import { escapeHtml } from "../dom.js";
import { t, getLang, onLangChange } from "../i18n.js";
import { createApiClient } from "../api-client.js";
import { normalizeVnText } from "../text-normalize.js";
import { renderScopeBadge } from "./scope-badge.js";
import { showToast, showInlineAlert, clearInlineAlert } from "./toast.js";
import { wireEiuAcademicSlot, wireProfileOrgCombobox } from "./unified-profile-fields.js";

const ROLE_KEY_MAP = {
  super_user: "profile.role.super_user",
  admin: "profile.role.admin",
  pdadmin: "profile.role.pdadmin",
  report_viewer: "profile.role.report_viewer",
  client: "profile.role.client",
  trainee: "profile.role.trainee"
};

function isEiuText(value) {
  const up = String(value || "").trim().toUpperCase();
  return up === "EIU" || up.includes("EASTERN INTERNATIONAL") || up.includes("MIỀN ĐÔNG");
}

function formatRoleLabel(role) {
  const key = ROLE_KEY_MAP[String(role || "").trim().toLowerCase()];
  return key ? t(key) : String(role || "");
}

function buildRoleBadgesHtml(roles = []) {
  const list = Array.isArray(roles) ? roles.filter(Boolean) : [];
  if (list.length === 0) {
    return `<span class="pd-badge pd-badge-neutral">${escapeHtml(t("profile.role.trainee"))}</span>`;
  }
  return list
    .map((role) => `<span class="pd-badge pd-badge-info">${escapeHtml(formatRoleLabel(role))}</span>`)
    .join("");
}

/**
 * Pure view-model builder for UnifiedProfileView (unit-testable without DOM).
 */
export function buildUnifiedProfileModel(data = {}, { enableEiuAcademicFields = false, lang = "vi" } = {}) {
  const email = String(data?.email || "").trim();
  const isEiu = email.toLowerCase().endsWith("@eiu.edu.vn");
  const isServiceAccount = Boolean(
    data?.isServiceAccount || String(data?.accountType || "").toLowerCase() === "service_account"
  );
  const canChangePin = !isServiceAccount && data?.canChangePin !== false;
  const rbacScope = data?.rbacScope && typeof data.rbacScope === "object" ? data.rbacScope : {};
  const rbacIsEiu = isEiuText(rbacScope.companyId) || isEiuText(rbacScope.companyName);
  const scopeBadgeHtml = renderScopeBadge({
    isEiu: rbacIsEiu,
    clientScope: rbacScope.clientScope || null,
    resolvedDepartments: Array.isArray(rbacScope.resolvedDepartments)
      ? rbacScope.resolvedDepartments
      : (Array.isArray(data?.resolvedDepartments) ? data.resolvedDepartments : []),
    lang: lang === "en" ? "en" : "vi"
  });

  return {
    email,
    fullName: String(data?.fullName || "").trim(),
    phone: String(data?.phone || "").trim(),
    gender: String(data?.gender || "").trim(),
    organization: String(data?.organization || (isEiu ? "Eastern International University" : "")).trim(),
    organizationId: String(data?.organizationId || (isEiu ? "EIU" : "")).trim(),
    position: String(data?.position || "").trim(),
    school: String(data?.school || "").trim(),
    department: String(data?.department || "").trim(),
    traineeType: String(data?.traineeType || "").trim(),
    roles: Array.isArray(data?.roles) ? [...data.roles] : [],
    rbacIsEiu,
    scopeBadgeHtml,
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
    lang = "vi",
    hidePinSection = false,
    showRbacSection = true,
    noticeHtml = "",
    titleKey = "profile.title",
    formId = "",
    orgInputId = "",
    orgHiddenId = "",
    saveBtnId = "",
    cancelBtnId = ""
  } = opts;

  const m = buildUnifiedProfileModel(data, { enableEiuAcademicFields, lang });
  const genderOpt = (val, key) =>
    `<option value="${escapeHtml(val)}" data-i18n="${escapeHtml(key)}"${m.gender === val ? " selected" : ""}>${escapeHtml(t(key))}</option>`;
  const attrId = (id) => (id ? ` id="${escapeHtml(id)}"` : "");

  const academicOrDeptHtml = m.showEiuAcademicSlot
    ? `
      <div class="pd-profile-field" data-slot="eiu-academic">
        <label class="pd-profile-label" data-i18n="profile.field.eiu_school">${escapeHtml(t("profile.field.eiu_school"))}</label>
        <select class="pd-profile-input" name="school" data-profile-school>
          <option value="" data-i18n="profile.field.eiu_school_placeholder">${escapeHtml(t("profile.field.eiu_school_placeholder"))}</option>
        </select>
      </div>
      <div class="pd-profile-field" data-slot="eiu-academic-program">
        <label class="pd-profile-label" data-i18n="profile.field.eiu_program">${escapeHtml(t("profile.field.eiu_program"))}</label>
        <select class="pd-profile-input" name="department" data-profile-program>
          <option value="" data-i18n="profile.field.eiu_program_placeholder">${escapeHtml(t("profile.field.eiu_program_placeholder"))}</option>
        </select>
      </div>
    `
    : `
      <div class="pd-profile-field">
        <label class="pd-profile-label" data-i18n="profile.field.department">${escapeHtml(t("profile.field.department"))}</label>
        <input class="pd-profile-input" type="text" name="department" data-profile-department value="${escapeHtml(m.department)}" />
      </div>
    `;

  const rbacSectionHtml = showRbacSection
    ? `
      <section class="pd-profile-section">
        <h2 class="pd-profile-section-title">
          <i class="fas fa-id-badge" aria-hidden="true"></i>
          <span data-i18n="profile.section.account">${escapeHtml(t("profile.section.account"))}</span>
        </h2>
        <div class="pd-profile-grid">
          <div class="pd-profile-field">
            <label class="pd-profile-label" data-i18n="profile.field.email">${escapeHtml(t("profile.field.email"))}</label>
            <input class="pd-profile-input pd-field-locked" type="email" readonly value="${escapeHtml(m.email)}" data-profile-email />
          </div>
          <div class="pd-profile-field">
            <label class="pd-profile-label" data-i18n="profile.field.roles">${escapeHtml(t("profile.field.roles"))}</label>
            <div class="pd-profile-roles" data-profile-roles>${buildRoleBadgesHtml(m.roles)}</div>
            ${m.scopeBadgeHtml ? `<div data-profile-scope>${m.scopeBadgeHtml}</div>` : ""}
          </div>
        </div>
        <p class="pd-profile-note" data-i18n="profile.rbac_readonly_note">${escapeHtml(t("profile.rbac_readonly_note"))}</p>
      </section>
    `
    : `
      <div class="pd-profile-field" style="margin-bottom:4px;">
        <label class="pd-profile-label" data-i18n="profile.field.email">${escapeHtml(t("profile.field.email"))}</label>
        <input class="pd-profile-input pd-field-locked" type="email" readonly value="${escapeHtml(m.email)}" data-profile-email />
      </div>
    `;

  let pinSectionHtml = "";
  if (!hidePinSection) {
    pinSectionHtml = m.showPinSection
      ? `
        <section class="pd-profile-section" data-profile-pin-section>
          <h2 class="pd-profile-section-title">
            <i class="fas fa-key" aria-hidden="true"></i>
            <span data-i18n="profile.section.security">${escapeHtml(t("profile.section.security"))}</span>
          </h2>
          <div data-profile-pin-alert hidden></div>
          <form data-profile-pin-form novalidate>
            <div class="pd-profile-pin-row">
              <div class="pd-profile-field">
                <label class="pd-profile-label" data-i18n="profile.field.new_pin">${escapeHtml(t("profile.field.new_pin"))}</label>
                <input
                  class="pd-profile-input"
                  type="password"
                  name="pin"
                  inputmode="numeric"
                  maxlength="4"
                  pattern="[0-9]{4}"
                  autocomplete="new-password"
                  data-profile-pin-input
                  data-i18n-placeholder="profile.field.new_pin_placeholder"
                  placeholder="${escapeHtml(t("profile.field.new_pin_placeholder"))}"
                />
              </div>
              <button type="submit" class="pd-btn pd-btn-secondary" data-profile-pin-submit>
                <i class="fas fa-shield-alt" aria-hidden="true"></i>
                <span data-i18n="profile.btn.change_pin">${escapeHtml(t("profile.btn.change_pin"))}</span>
              </button>
            </div>
          </form>
        </section>
      `
      : `
        <section class="pd-profile-section" data-profile-pin-disabled>
          <h2 class="pd-profile-section-title">
            <i class="fas fa-shield-alt" aria-hidden="true"></i>
            <span data-i18n="profile.section.security">${escapeHtml(t("profile.section.security"))}</span>
          </h2>
          <div class="pd-inline-alert pd-inline-alert--info" role="status" style="margin-bottom:0;" data-i18n="profile.service_account_notice">${escapeHtml(t("profile.service_account_notice"))}</div>
        </section>
      `;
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
        ${showRbacSection ? rbacSectionHtml : ""}

        <section class="pd-profile-section">
          <h2 class="pd-profile-section-title">
            <i class="fas fa-user" aria-hidden="true"></i>
            <span data-i18n="profile.section.personal">${escapeHtml(t("profile.section.personal"))}</span>
          </h2>
          <div data-profile-form-alert hidden></div>
          <form${attrId(formId)} data-profile-form novalidate>
            ${showRbacSection ? "" : rbacSectionHtml}
            <div class="pd-profile-grid">
              <div class="pd-profile-field">
                <label class="pd-profile-label" data-i18n="profile.field.full_name">${escapeHtml(t("profile.field.full_name"))}</label>
                <input class="pd-profile-input" type="text" name="fullName" data-profile-full-name value="${escapeHtml(m.fullName)}" />
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label" data-i18n="profile.field.gender">${escapeHtml(t("profile.field.gender"))}</label>
                <select class="pd-profile-input" name="gender" data-profile-gender>
                  <option value="" data-i18n="profile.field.gender_placeholder">${escapeHtml(t("profile.field.gender_placeholder"))}</option>
                  ${genderOpt("Male", "profile.field.gender_male")}
                  ${genderOpt("Female", "profile.field.gender_female")}
                  ${genderOpt("Other", "profile.field.gender_other")}
                </select>
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label" data-i18n="profile.field.phone">${escapeHtml(t("profile.field.phone"))}</label>
                <input class="pd-profile-input" type="tel" name="phone" data-profile-phone value="${escapeHtml(m.phone)}" />
              </div>
              <div class="pd-profile-field">
                <label class="pd-profile-label" data-i18n="profile.field.position">${escapeHtml(t("profile.field.position"))}</label>
                <input class="pd-profile-input" type="text" name="position" data-profile-position value="${escapeHtml(m.position)}" />
              </div>
              <div class="pd-profile-field pd-profile-field--full">
                <label class="pd-profile-label" data-i18n="profile.field.organization">${escapeHtml(t("profile.field.organization"))}</label>
                <input${attrId(orgInputId)}
                  class="pd-profile-input${m.isEiu ? " pd-field-locked" : ""}"
                  type="text"
                  name="organization"
                  data-profile-org
                  value="${escapeHtml(m.organization)}"
                  ${m.isEiu ? "disabled" : ""}
                  autocomplete="off"
                  data-i18n-placeholder="profile.field.org_placeholder"
                  placeholder="${escapeHtml(t("profile.field.org_placeholder"))}"
                />
                <input${attrId(orgHiddenId)} type="hidden" name="organizationId" data-profile-org-id value="${escapeHtml(m.organizationId)}" />
              </div>
              ${academicOrDeptHtml}
            </div>
            <div class="pd-profile-actions">
              <button${attrId(cancelBtnId)} type="button" class="pd-btn pd-btn-outline" data-profile-cancel>
                <span data-i18n="profile.btn.cancel">${escapeHtml(t("profile.btn.cancel"))}</span>
              </button>
              <button${attrId(saveBtnId)} type="submit" class="pd-btn pd-btn-secondary" data-profile-save>
                <span data-i18n="profile.btn.save_changes">${escapeHtml(t("profile.btn.save_changes"))}</span>
              </button>
            </div>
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
    hidePinSection = false,
    showRbacSection = true,
    noticeHtml = "",
    titleKey = "profile.title",
    useThisNameBtnId = "",
    formId = "",
    orgInputId = "",
    orgHiddenId = "",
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
    const lang = getLang();
    const model = buildUnifiedProfileModel(currentData, { enableEiuAcademicFields, lang });
    containerEl.innerHTML = renderUnifiedProfileMarkup(currentData, {
      enableEiuAcademicFields,
      lang,
      hidePinSection,
      showRbacSection,
      noticeHtml,
      titleKey,
      formId,
      orgInputId,
      orgHiddenId,
      saveBtnId,
      cancelBtnId
    });

    orgHandle = wireProfileOrgCombobox(containerEl, {
      apiClient,
      model,
      orgSearchEndpoint,
      orgRegisterEndpoint,
      useThisNameBtnId,
      onOrgDisambiguation,
      onOrgError
    });

    if (model.showEiuAcademicSlot) {
      wireEiuAcademicSlot(containerEl, {
        apiClient,
        schoolsEndpoint,
        programsEndpoint,
        traineeType: model.traineeType,
        selectedSchool: model.school,
        selectedDept: model.department
      });
    }

    const formEl = containerEl.querySelector("[data-profile-form]");
    const formAlertEl = containerEl.querySelector("[data-profile-form-alert]");
    const saveBtn = containerEl.querySelector("[data-profile-save]");
    const cancelBtn = containerEl.querySelector("[data-profile-cancel]");

    cancelBtn?.addEventListener("click", () => renderView());

    formEl?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSaving) return;

      const rawOrg = containerEl.querySelector("[data-profile-org]")?.value?.trim() || "";
      let orgId = containerEl.querySelector("[data-profile-org-id]")?.value?.trim() || "";

      if (requireOrgSelection && !model.isEiu && rawOrg && !orgId) {
        const lastItems = orgHandle?.getLastResults?.() || [];
        const exact = lastItems.find((it) => {
          const rn = normalizeVnText(rawOrg);
          return [it?.name, it?.name_vn, it?.name_gb].some((v) => v && normalizeVnText(v) === rn);
        });
        if (exact) {
          orgHandle.selectOrg(exact.name, exact.id);
          orgId = String(exact.id || "");
        } else if (typeof onOrgDisambiguation === "function") {
          await orgHandle.triggerDisambiguation(rawOrg);
          return;
        }
      }

      const payload = {
        fullName: containerEl.querySelector("[data-profile-full-name]")?.value?.trim() || "",
        gender: containerEl.querySelector("[data-profile-gender]")?.value || "",
        phone: containerEl.querySelector("[data-profile-phone]")?.value?.trim() || "",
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
        const res = typeof customSaveProfile === "function"
          ? await customSaveProfile(payload, { model, currentData })
          : await apiClient.post(profileEndpoint, payload);
        currentData = { ...currentData, ...payload, isNew: false };
        if (typeof customSaveProfile !== "function") {
          showToast(t("profile.msg.saved"), { type: "success" });
        }
        if (typeof onProfileUpdated === "function") onProfileUpdated(currentData, res);
      } catch (err) {
        if (typeof customSaveProfile !== "function") {
          if (formAlertEl) formAlertEl.hidden = false;
          showInlineAlert(formAlertEl, err?.message || t("common.error_generic"), "danger");
        }
        if (typeof onError === "function") onError(err);
      } finally {
        isSaving = false;
        if (saveBtn) {
          saveBtn.disabled = false;
          const lbl = saveBtn.querySelector("span");
          if (lbl) lbl.textContent = t("profile.btn.save_changes");
        }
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
        const res = typeof customSavePin === "function"
          ? await customSavePin(pin)
          : await apiClient.post(profileEndpoint, { pin });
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
    const m = buildUnifiedProfileModel(currentData, { enableEiuAcademicFields, lang: getLang() });
    const rolesEl = containerEl.querySelector("[data-profile-roles]");
    if (rolesEl) rolesEl.innerHTML = buildRoleBadgesHtml(m.roles);
    const scopeEl = containerEl.querySelector("[data-profile-scope]");
    if (scopeEl) scopeEl.innerHTML = m.scopeBadgeHtml || "";
  });

  if (currentData && skipAutoLoad) renderView();
  else reload();

  return {
    reload,
    getData: () => (currentData ? { ...currentData } : null),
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
