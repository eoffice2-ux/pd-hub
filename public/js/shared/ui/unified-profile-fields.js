/**
 * public/js/shared/ui/unified-profile-fields.js
 * Layer 1 helper — EIU cascading academic dropdowns & DOM-anchored org combobox
 * extracted from unified-profile.js so both files stay safely <= 600 lines.
 * Zero document.getElementById, zero window.* globals, zero inline handlers.
 */

import { escapeHtml } from "../dom.js";
import { t, getLang } from "../i18n.js";
import { normalizeVnText, stripOrgNoiseWordsNormalized } from "../text-normalize.js";
import { createCombobox, renderBilingualOrgOption } from "./combobox.js";
import { showToast } from "./toast.js";

const schoolsCache = new Map();
const programsCache = new Map();

/**
 * Loads EIU Schools/Offices and cascading Major/Program options into
 * `[data-profile-school]` and `[data-profile-program]` inside `containerEl`.
 * Uses module-level cache so post-save re-render has zero empty-select flicker.
 */
export async function wireEiuAcademicSlot(
  containerEl,
  {
    apiClient,
    schoolsEndpoint = "/api/trainee/schools",
    programsEndpoint = "/api/trainee/programs",
    traineeType = "",
    selectedSchool = "",
    selectedDept = "",
    disabled = false
  } = {}
) {
  const schoolSel = containerEl?.querySelector("[data-profile-school]");
  const progSel = containerEl?.querySelector("[data-profile-program]");
  const progSlot = containerEl?.querySelector('[data-slot="eiu-academic-program"]');
  if (!schoolSel || !apiClient) return;

  schoolSel.disabled = Boolean(disabled);
  if (progSel) progSel.disabled = Boolean(disabled);

  let cachedSchools = [];

  function applyPrograms(rows, chosenDept = "") {
    if (!progSel) return;
    progSel.innerHTML = `<option value="" data-i18n="profile.field.eiu_program_placeholder">${escapeHtml(t("profile.field.eiu_program_placeholder"))}</option>`;
    rows.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = String(item.id || "");
      opt.textContent = String(item.program_function || item.name || item.id || "");
      progSel.appendChild(opt);
    });
    if (chosenDept) progSel.value = chosenDept;
  }

  async function loadPrograms(schoolId, chosenDept = "") {
    if (!progSel) return;
    if (!schoolId) {
      applyPrograms([], "");
      return;
    }
    const cacheKey = `${programsEndpoint}?schoolId=${schoolId}`;
    if (programsCache.has(cacheKey)) {
      applyPrograms(programsCache.get(cacheKey), chosenDept);
      return;
    }
    applyPrograms([], "");
    try {
      const res = await apiClient.get(`${programsEndpoint}?schoolId=${encodeURIComponent(schoolId)}`);
      const rows = Array.isArray(res?.data) ? res.data : [];
      programsCache.set(cacheKey, rows);
      applyPrograms(rows, chosenDept);
    } catch (_) {}
  }

  function syncProgramVisibility(schoolId, chosenDept = "") {
    if (!progSlot) {
      if (schoolId) loadPrograms(schoolId, chosenDept);
      return;
    }
    const isStudent = String(traineeType || "").trim() === "Student";
    const found = cachedSchools.find((s) => String(s.id || "") === String(schoolId || ""));
    const isSchoolType = Boolean(found && found.school_office_type === "School");
    const showProg = isStudent || isSchoolType;
    progSlot.style.display = showProg ? "" : "none";
    if (showProg) {
      loadPrograms(schoolId, chosenDept);
    } else if (progSel) {
      progSel.value = "";
    }
  }

  function applySchools(allSchools) {
    const isStudent = String(traineeType || "").trim() === "Student";
    cachedSchools = isStudent
      ? allSchools.filter((s) => s.school_office_type === "School")
      : allSchools;

    schoolSel.innerHTML = `<option value="" data-i18n="profile.field.eiu_school_placeholder">${escapeHtml(t("profile.field.eiu_school_placeholder"))}</option>`;
    cachedSchools.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = String(item.id || "");
      opt.textContent = String(item.name || item.id || "");
      schoolSel.appendChild(opt);
    });
    if (selectedSchool) schoolSel.value = selectedSchool;
    syncProgramVisibility(selectedSchool || schoolSel.value, selectedDept);
  }

  try {
    if (schoolsCache.has(schoolsEndpoint)) {
      applySchools(schoolsCache.get(schoolsEndpoint));
    } else {
      const res = await apiClient.get(schoolsEndpoint);
      const allSchools = Array.isArray(res?.data) ? res.data : [];
      schoolsCache.set(schoolsEndpoint, allSchools);
      applySchools(allSchools);
    }
    schoolSel.addEventListener("change", () => {
      syncProgramVisibility(schoolSel.value, "");
    });
  } catch (_) {}
}

/**
 * Wires DOM-anchored Layer 1 `createCombobox` onto `[data-profile-org]`
 * with bilingual rendering, hidden ID sync, and custom pending-org action.
 */
export function wireProfileOrgCombobox(
  containerEl,
  {
    apiClient,
    model,
    orgSearchEndpoint = "/api/trainee/organizations/search",
    orgRegisterEndpoint = "/api/trainee/organizations/register-pending",
    useThisNameBtnId = "",
    onOrgDisambiguation = null,
    onOrgError = null
  } = {}
) {
  const orgInput = containerEl?.querySelector("[data-profile-org]");
  const orgIdInput = containerEl?.querySelector("[data-profile-org-id]");
  if (!orgInput || !orgIdInput || model?.isEiu || !apiClient) {
    return {
      combo: null,
      getLastResults: () => [],
      selectOrg: () => {},
      destroy: () => {}
    };
  }

  let lastResults = [];
  let combo = null;

  function selectOrg(name, id) {
    orgInput.value = String(name || "");
    orgIdInput.value = String(id || "");
    combo?.setValue?.(String(id || ""), String(name || ""));
    combo?.close?.();
  }

  async function registerPendingOrg(typedName) {
    const clean = String(typedName || "").trim();
    if (!clean) return;
    try {
      const res = await apiClient.post(orgRegisterEndpoint, { name: clean });
      if (res?.pd_id) {
        selectOrg(res.name || clean, res.pd_id);
        return;
      }
      const errMsg = res?.error || t("common.error_generic");
      if (typeof onOrgError === "function") onOrgError(new Error(errMsg));
      else showToast(errMsg, { type: "danger" });
    } catch (err) {
      if (typeof onOrgError === "function") onOrgError(err);
      else showToast(err?.message || t("common.error_generic"), { type: "danger" });
    }
  }

  const onInput = () => {
    orgIdInput.value = "";
  };
  orgInput.addEventListener("input", onInput);

  combo = createCombobox(orgInput, {
    labelKey: "name",
    valueKey: "id",
    allowOtherValues: true,
    minQueryLength: 2,
    debounceMs: 250,
    loadingText: t("profile.msg.org_searching"),
    emptyText: t("profile.msg.org_empty"),
    fetchItems: async (q) => {
      const res = await apiClient.get(`${orgSearchEndpoint}?q=${encodeURIComponent(q)}`);
      const items = Array.isArray(res?.data) ? res.data : [];
      lastResults = items;
      return { items, warning: res?.warning || "" };
    },
    renderOption: (item, idx) => renderBilingualOrgOption(item, idx, { lang: getLang() }),
    footerAction: (q, items) => {
      const qNorm = normalizeVnText(q);
      const qCore = stripOrgNoiseWordsNormalized(q);
      const hasExact = items.some((it) => {
        if (it?.exactAcronymMatch === true) return true;
        const vals = [it?.name, it?.name_vn, it?.nameVn, it?.name_gb, it?.nameEn, it?.id].filter(Boolean);
        return vals.some(
          (v) => normalizeVnText(v) === qNorm || (qCore.length >= 2 && stripOrgNoiseWordsNormalized(v) === qCore)
        );
      });
      if (hasExact || q.length < 2) return "";
      const idAttr = useThisNameBtnId ? ` id="${escapeHtml(useThisNameBtnId)}"` : "";
      return `<li class="pd-combobox-option pd-combobox-option--action" role="option"${idAttr} data-footer-action="1"><i class="fas fa-plus-circle" aria-hidden="true"></i><span>${escapeHtml(t("profile.msg.use_custom_org"))} "<b>${escapeHtml(q)}</b>"</span></li>`;
    },
    onNoExactMatch: async (typedName) => {
      if (!typedName) return;
      await registerPendingOrg(typedName);
    },
    onSelect: (_val, item) => {
      selectOrg(item?.name || "", item?.id || "");
    }
  });

  // Expose helper on return handle for disambiguation modal flow
  return {
    combo,
    getLastResults: () => [...lastResults],
    selectOrg,
    registerPendingOrg,
    triggerDisambiguation: async (rawName) => {
      if (typeof onOrgDisambiguation === "function") {
        await onOrgDisambiguation(rawName, [...lastResults], { selectOrg, registerPendingOrg });
      }
    },
    destroy: () => {
      orgInput.removeEventListener("input", onInput);
      combo?.destroy?.();
      combo = null;
    }
  };
}
