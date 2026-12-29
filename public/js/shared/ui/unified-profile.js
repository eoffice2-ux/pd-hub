/**
 * public/js/shared/ui/unified-profile.js
 * Layer 1 — Single-source Unified Personal Profile View for ALL portals
 * (/trainee/, /client/, /report, /admin/).
 *
 * Key invariants:
 * - Zero document.getElementById, zero window.* globals, zero inline handlers.
 * - Uses DOM-anchored Layer 1 createCombobox (iOS WebKit visualViewport-safe).
 * - Automatically hides the PIN change section when isServiceAccount === true
 *   or canChangePin === false.
 * - Provides `enableEiuAcademicFields` slot for EIU School/Program dropdowns so
 *   /trainee/ can share this single component in dev-pt-09e.
 * - Strictly pure VI / EN i18n via shared `t()` (zero slash-concatenated labels).
 */

import { escapeHtml } from "../dom.js";
import { t, getLang, onLangChange } from "../i18n.js";
import { createApiClient } from "../api-client.js";
import { normalizeVnText, stripOrgNoiseWordsNormalized } from "../text-normalize.js";
import { createCombobox, renderBilingualOrgOption } from "./combobox.js";
import { renderScopeBadge } from "./scope-badge.js";
import { showToast, showInlineAlert, clearInlineAlert } from "./toast.js";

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
  return (
    up === "EIU" ||
    up.includes("EASTERN INTERNATIONAL") ||
    up.includes("MIỀN ĐÔNG")
  );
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
export function renderUnifiedProfileMarkup(data = {}, { enableEiuAcademicFields = false, lang = "vi" } = {}) {
  const m = buildUnifiedProfileModel(data, { enableEiuAcademicFields, lang });
  const genderOpt = (val, key) =>
    `<option value="${escapeHtml(val)}" data-i18n="${escapeHtml(key)}"${m.gender === val ? " selected" : ""}>${escapeHtml(t(key))}</option>`;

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

  const pinSectionHtml = m.showPinSection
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

  return `
    <article class="pd-main-card pd-profile-card" data-unified-profile-root>
      <div class="pd-main-card-header">
        <div class="pd-main-card-heading">
          <h1 class="pd-main-card-title" data-i18n="profile.title">${escapeHtml(t("profile.title"))}</h1>
          <p class="pd-main-card-subtitle" data-i18n="profile.subtitle">${escapeHtml(t("profile.subtitle"))}</p>
        </div>
        <div class="pd-main-card-actions">
          <span class="pd-badge pd-badge-neutral pd-profile-email-badge" data-profile-email-badge>
            <span><span data-i18n="profile.logged_in_as">${escapeHtml(t("profile.logged_in_as"))}</span>:</span>
            <strong>${escapeHtml(m.email)}</strong>
          </span>
        </div>
      </div>

      <div class="pd-profile-sections">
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

        <section class="pd-profile-section">
          <h2 class="pd-profile-section-title">
            <i class="fas fa-user" aria-hidden="true"></i>
            <span data-i18n="profile.section.personal">${escapeHtml(t("profile.section.personal"))}</span>
          </h2>
          <div data-profile-form-alert hidden></div>
          <form data-profile-form novalidate>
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
                <input
                  class="pd-profile-input${m.isEiu ? " pd-field-locked" : ""}"
                  type="text"
                  name="organization"
                  data-profile-org
                  value="${escapeHtml(m.organization)}"
                  ${m.isEiu ? "disabled" : ""}
                  data-i18n-placeholder="profile.field.org_placeholder"
                  placeholder="${escapeHtml(t("profile.field.org_placeholder"))}"
                />
                <input type="hidden" name="organizationId" data-profile-org-id value="${escapeHtml(m.organizationId)}" />
              </div>
              ${academicOrDeptHtml}
            </div>
            <div class="pd-profile-actions">
              <button type="button" class="pd-btn pd-btn-outline" data-profile-cancel>
                <span data-i18n="profile.btn.cancel">${escapeHtml(t("profile.btn.cancel"))}</span>
              </button>
              <button type="submit" class="pd-btn pd-btn-secondary" data-profile-save>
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
    initialData = null,
    skipAutoLoad = false,
    onProfileUpdated = null,
    onPinUpdated = null,
    onOrgDisambiguation = null,
    onError = null
  } = options;

  let currentData = initialData ? { ...initialData } : null;
  let orgCombo = null;
  let isSaving = false;
  let isSavingPin = false;
  let destroyed = false;
  let cachedSchools = [];

  function teardownCombo() {
    orgCombo?.destroy?.();
    orgCombo = null;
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
    containerEl.querySelector("[data-profile-retry]")?.addEventListener("click", () => {
      reload();
    });
  }

  async function loadPrograms(schoolId, selectedDeptId = "") {
    const progSel = containerEl.querySelector("[data-profile-program]");
    if (!progSel) return;
    progSel.innerHTML = `<option value="" data-i18n="profile.field.eiu_program_placeholder">${escapeHtml(t("profile.field.eiu_program_placeholder"))}</option>`;
    if (!schoolId) return;
    try {
      const res = await apiClient.get(`${programsEndpoint}?schoolId=${encodeURIComponent(schoolId)}`);
      const rows = Array.isArray(res?.data) ? res.data : [];
      rows.forEach((item) => {
        const opt = document.createElement("option");
        opt.value = String(item.id || "");
        opt.textContent = String(item.program_function || item.name || item.id || "");
        progSel.appendChild(opt);
      });
      if (selectedDeptId) progSel.value = selectedDeptId;
    } catch (_) {}
  }

  async function loadSchools(selectedSchoolId = "", selectedDeptId = "") {
    const schoolSel = containerEl.querySelector("[data-profile-school]");
    if (!schoolSel) return;
    try {
      const res = await apiClient.get(schoolsEndpoint);
      cachedSchools = Array.isArray(res?.data) ? res.data : [];
      schoolSel.innerHTML = `<option value="" data-i18n="profile.field.eiu_school_placeholder">${escapeHtml(t("profile.field.eiu_school_placeholder"))}</option>`;
      cachedSchools.forEach((item) => {
        const opt = document.createElement("option");
        opt.value = String(item.id || "");
        opt.textContent = String(item.name || item.id || "");
        schoolSel.appendChild(opt);
      });
      if (selectedSchoolId) {
        schoolSel.value = selectedSchoolId;
        await loadPrograms(selectedSchoolId, selectedDeptId);
      }
      schoolSel.addEventListener("change", () => {
        loadPrograms(schoolSel.value, "");
      });
    } catch (_) {}
  }

  function wireOrgCombobox(model) {
    const orgInput = containerEl.querySelector("[data-profile-org]");
    const orgIdInput = containerEl.querySelector("[data-profile-org-id]");
    if (!orgInput || !orgIdInput || model.isEiu) return;

    orgCombo = createCombobox(orgInput, {
      labelKey: "name",
      valueKey: "id",
      allowOtherValues: true,
      minQueryLength: 2,
      debounceMs: 250,
      loadingText: t("profile.msg.org_searching"),
      emptyText: t("profile.msg.org_empty"),
      fetchItems: async (q) => {
        const res = await apiClient.get(`${orgSearchEndpoint}?q=${encodeURIComponent(q)}`);
        return {
          items: Array.isArray(res?.data) ? res.data : [],
          warning: res?.warning || ""
        };
      },
      renderOption: (item, idx) => renderBilingualOrgOption(item, idx, { lang: getLang() }),
      footerAction: (q, items) => {
        const qNorm = normalizeVnText(q);
        const qCore = stripOrgNoiseWordsNormalized(q);
        const hasExact = items.some((it) => {
          const vals = [it?.name, it?.name_vn, it?.nameVn, it?.name_gb, it?.nameEn, it?.id].filter(Boolean);
          return vals.some((v) => normalizeVnText(v) === qNorm || (qCore.length >= 2 && stripOrgNoiseWordsNormalized(v) === qCore));
        });
        if (hasExact || q.length < 2) return "";
        return `<li class="pd-combobox-option pd-combobox-option--action" role="option" data-footer-action="1"><i class="fas fa-plus-circle" aria-hidden="true"></i><span>${escapeHtml(t("profile.msg.use_custom_org"))} "<b>${escapeHtml(q)}</b>"</span></li>`;
      },
      onNoExactMatch: async (typedName) => {
        if (!typedName) return;
        if (typeof onOrgDisambiguation === "function") {
          onOrgDisambiguation(typedName, orgCombo?.getLastResults?.() || []);
          return;
        }
        try {
          const res = await apiClient.post(orgRegisterEndpoint, { name: typedName });
          if (res?.pd_id) {
            orgIdInput.value = res.pd_id;
            orgInput.value = res.name || typedName;
          }
        } catch (err) {
          showToast(err?.message || t("common.error_generic"), { type: "danger" });
        }
      },
      onSelect: (_val, item) => {
        orgIdInput.value = String(item?.id || "");
        orgInput.value = String(item?.name || "");
      }
    });

    orgInput.addEventListener("input", () => {
      orgIdInput.value = "";
    });
  }

  function renderView() {
    if (destroyed || !currentData) return;
    teardownCombo();
    const lang = getLang();
    const model = buildUnifiedProfileModel(currentData, { enableEiuAcademicFields, lang });
    containerEl.innerHTML = renderUnifiedProfileMarkup(currentData, { enableEiuAcademicFields, lang });

    wireOrgCombobox(model);
    if (model.showEiuAcademicSlot) {
      loadSchools(model.school, model.department);
    }

    const formEl = containerEl.querySelector("[data-profile-form]");
    const formAlertEl = containerEl.querySelector("[data-profile-form-alert]");
    const saveBtn = containerEl.querySelector("[data-profile-save]");
    const cancelBtn = containerEl.querySelector("[data-profile-cancel]");

    cancelBtn?.addEventListener("click", () => renderView());

    formEl?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (isSaving) return;
      isSaving = true;
      clearInlineAlert(formAlertEl);
      if (saveBtn) {
        saveBtn.disabled = true;
        const lbl = saveBtn.querySelector("span");
        if (lbl) lbl.textContent = t("profile.btn.saving");
      }

      const payload = {
        fullName: containerEl.querySelector("[data-profile-full-name]")?.value?.trim() || "",
        gender: containerEl.querySelector("[data-profile-gender]")?.value || "",
        phone: containerEl.querySelector("[data-profile-phone]")?.value?.trim() || "",
        position: containerEl.querySelector("[data-profile-position]")?.value?.trim() || "",
        organization: containerEl.querySelector("[data-profile-org]")?.value?.trim() || "",
        organizationId: containerEl.querySelector("[data-profile-org-id]")?.value?.trim() || "",
        department: model.showEiuAcademicSlot
          ? (containerEl.querySelector("[data-profile-program]")?.value || "")
          : (containerEl.querySelector("[data-profile-department]")?.value?.trim() || "")
      };
      if (model.showEiuAcademicSlot) {
        payload.school = containerEl.querySelector("[data-profile-school]")?.value || "";
      }

      try {
        const res = await apiClient.post(profileEndpoint, payload);
        currentData = { ...currentData, ...payload, isNew: false };
        showToast(t("profile.msg.saved"), { type: "success" });
        if (typeof onProfileUpdated === "function") onProfileUpdated(currentData, res);
      } catch (err) {
        if (formAlertEl) formAlertEl.hidden = false;
        showInlineAlert(formAlertEl, err?.message || t("common.error_generic"), "danger");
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
        const res = await apiClient.post(profileEndpoint, { pin });
        if (pinInputEl) pinInputEl.value = "";
        showToast(t("profile.msg.pin_saved"), { type: "success" });
        if (typeof onPinUpdated === "function") onPinUpdated(res);
      } catch (err) {
        const msg = err?.code === "SERVICE_ACCOUNT_PIN_DISABLED"
          ? t("profile.service_account_notice")
          : (err?.message || t("common.error_generic"));
        if (pinAlertEl) pinAlertEl.hidden = false;
        showInlineAlert(pinAlertEl, msg, "danger");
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

  // Translate static labels in-place on VI/EN toggle without discarding unsaved inputs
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

  if (currentData && skipAutoLoad) {
    renderView();
  } else {
    reload();
  }

  return {
    reload,
    getData: () => (currentData ? { ...currentData } : null),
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
