/**
 * public/js/trainee/profile-org.js
 * Trainee profile CRUD (T-1), Layer 1 org combobox (T-2) & stacked disambiguation modal.
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { normalizeVnText, stripOrgNoiseWordsNormalized } from "/js/shared/text-normalize.js";
import { createCombobox, renderBilingualOrgOption } from "/js/shared/ui/combobox.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import {
  state,
  INTERNAL_DOMAIN,
  INTERNAL_ORG,
  pdcFetch,
  callAction,
  callCloudflareAction,
  ovSet,
  ovClear,
  showLoader,
  showAlert,
  notifyToast
} from "./state.js";

let orgCombo = null;
let disambigSelectedChoice = null;
let isProfileSubmitting = false;
let switchViewRef = null;

export function setProfileViewSwitcher(fn) {
  switchViewRef = fn;
}

export async function loadSchoolsDropdown(selectedSchoolId, selectedDeptId) {
  try {
    const data = await callCloudflareAction("getSchools", []);
    state.cachedSchools = data;
    const traineeType = state.cachedProfile?.traineeType || "Industry";
    const filtered =
      traineeType === "Student"
        ? state.cachedSchools.filter((s) => s.school_office_type === "School")
        : state.cachedSchools;

    const sel = document.getElementById("profSchool");
    if (!sel) return;
    sel.innerHTML = '<option value="">Select School / Department...</option>';
    filtered.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.name;
      sel.appendChild(opt);
    });

    if (selectedSchoolId) sel.value = selectedSchoolId;

    const field2 = document.getElementById("field2Eiu");
    if (traineeType === "Student") {
      if (field2) field2.style.display = "block";
      if (selectedSchoolId) await loadProgramsDropdown(selectedSchoolId, selectedDeptId);
    } else {
      const selected = state.cachedSchools.find((s) => s.id === (selectedSchoolId || sel.value));
      const isSchoolType = selected && selected.school_office_type === "School";
      if (field2) field2.style.display = isSchoolType ? "block" : "none";
      if (isSchoolType && selectedSchoolId) {
        await loadProgramsDropdown(selectedSchoolId, selectedDeptId);
      }
    }
  } catch (e) {
    console.error("Error loading schools", e);
  }
}

export async function loadProgramsDropdown(schoolId, selectedDeptId) {
  const sel = document.getElementById("profDepartment");
  if (!sel) return;
  sel.innerHTML = '<option value="">Select Concentration / Major...</option>';
  if (!schoolId) return;
  try {
    const data = await callCloudflareAction("getPrograms", [schoolId]);
    data.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.program_function;
      sel.appendChild(opt);
    });
    if (selectedDeptId) sel.value = selectedDeptId;
  } catch (e) {
    console.error("Error loading programs", e);
  }
}

export function bindProfSchoolHandler() {
  const profSchool = document.getElementById("profSchool");
  if (!profSchool || profSchool.dataset.schoolBound) return;
  profSchool.dataset.schoolBound = "1";
  profSchool.addEventListener("change", function () {
    const traineeType = state.cachedProfile?.traineeType || "Industry";
    const selected = state.cachedSchools.find((s) => s.id === this.value);
    const field2 = document.getElementById("field2Eiu");
    const deptSel = document.getElementById("profDepartment");
    if (traineeType === "Student") {
      if (field2) field2.style.display = "block";
      loadProgramsDropdown(this.value, "");
    } else {
      const isSchoolType = selected && selected.school_office_type === "School";
      if (field2) field2.style.display = isSchoolType ? "block" : "none";
      if (deptSel) deptSel.value = "";
      if (isSchoolType) loadProgramsDropdown(this.value, "");
    }
  });
}

export function updateOrgStatusPill(isSet, name, isPending) {
  const pill = document.getElementById("profOrgStatusPill");
  const hint = document.getElementById("profOrgHint");
  if (!pill) return;
  if (isSet && name) {
    pill.className = isPending
      ? "badge bg-warning-subtle text-dark border border-warning-subtle"
      : "badge bg-success-subtle text-success border border-success-subtle";
    pill.innerHTML = isPending
      ? `<i class="fas fa-clock me-1"></i> ${escapeHtml(name.length > 20 ? name.substring(0, 18) + "..." : name)} (Pending PD)`
      : `<i class="fas fa-check-circle me-1"></i> Đã chọn`;
    pill.classList.remove("d-none");
    if (hint) hint.classList.add("d-none");
  } else {
    pill.classList.add("d-none");
    if (hint) {
      const orgVal = document.getElementById("profOrg")?.value?.trim();
      hint.classList.toggle("d-none", !orgVal);
    }
  }
}

export function fillProfile() {
  const f = document.getElementById("profileForm");
  if (!f || !state.cachedProfile) return;
  const emailInput = document.getElementById("profEmail");
  if (emailInput) emailInput.value = state.userEmail || "";
  f.fullName.value = state.cachedProfile.fullName || "";
  f.phone.value = state.cachedProfile.phone || "";
  f.gender.value = state.cachedProfile.gender || "";

  const isEIU = state.userEmail && state.userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
  if (isEIU) {
    document.getElementById("profOrg").value = INTERNAL_ORG;
    document.getElementById("profOrgId").value = "EIU";
    updateOrgStatusPill(true, INTERNAL_ORG, false);
  } else {
    const orgVal = state.cachedProfile.organization || "";
    let orgIdVal = state.cachedProfile.organizationId || "";
    if (orgVal && !orgIdVal) {
      const legacySlug = orgVal
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      orgIdVal = legacySlug ? `pd_${legacySlug}` : `pd_legacy_${Date.now()}`;
      state.cachedProfile.organizationId = orgIdVal;
    }
    document.getElementById("profOrg").value = orgVal;
    document.getElementById("profOrgId").value = orgIdVal;
    if (orgVal && orgIdVal) {
      updateOrgStatusPill(true, orgVal, String(orgIdVal).startsWith("pd_"));
    } else {
      updateOrgStatusPill(false);
    }
  }

  f.position.value = state.cachedProfile.position || "";
  const asterisk = document.getElementById("deptAsterisk");
  if (asterisk) {
    asterisk.style.display = state.cachedProfile.traineeType === "Staff" ? "none" : "inline";
  }

  document.getElementById("field1Group").style.display = "block";
  if (isEIU) {
    document.getElementById("field1Eiu").style.display = "block";
    document.getElementById("field1NonEiu").style.display = "none";
    loadSchoolsDropdown(state.cachedProfile.school, state.cachedProfile.department);
  } else {
    document.getElementById("field1Eiu").style.display = "none";
    document.getElementById("field1NonEiu").style.display = "block";
    document.getElementById("field2Eiu").style.display = "none";
    document.getElementById("profDeptText").value = state.cachedProfile.department || "";
  }
}

export function selectOrg(inpID, val, orgId) {
  const inp = document.getElementById(inpID);
  const hid = document.getElementById("profOrgId");
  if (inp) inp.value = val;
  if (hid) hid.value = orgId || "";
  updateOrgStatusPill(true, val, String(orgId || "").startsWith("pd_"));
  orgCombo?.close();
}

export async function submitCustomOrg(inpID, name, btnEl) {
  const btn = btnEl || document.getElementById("useThisNameBtn");
  if (btn) {
    btn.style.pointerEvents = "none";
    btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> ${escapeHtml(t("trainee.disambig.registering"))}`;
  }

  try {
    const res = await pdcFetch("/api/trainee/organizations/register-pending", {
      method: "POST",
      body: { name }
    });
    if (res && res.success && res.pd_id) {
      selectOrg(inpID, res.name || name, res.pd_id);
      return { success: true, pd_id: res.pd_id, name: res.name || name };
    }
    const err = res?.error || t("trainee.disambig.err");
    if (btn) {
      btn.style.pointerEvents = "auto";
      btn.innerHTML = `<span class="text-danger small"><i class="fas fa-exclamation-circle me-1"></i>${escapeHtml(err)}</span>`;
    }
    notifyToast(err, "error");
    return { success: false, error: err };
  } catch (err) {
    const msg = err.message || String(err);
    if (btn) {
      btn.style.pointerEvents = "auto";
      btn.innerHTML = `<span class="text-danger small"><i class="fas fa-exclamation-circle me-1"></i>${escapeHtml(msg)}</span>`;
    }
    showAlert(msg, t("common.error"));
    return { success: false, error: msg };
  }
}

export function initOrgSearch(inputID = "profOrg") {
  const inp = document.getElementById(inputID);
  if (!inp || orgCombo) return;

  inp.addEventListener("input", () => {
    const hid = document.getElementById("profOrgId");
    if (hid) hid.value = "";
    updateOrgStatusPill(false);
    const hint = document.getElementById("profOrgHint");
    if (hint) hint.classList.toggle("d-none", !inp.value.trim());
  });

  orgCombo = createCombobox(inp, {
    labelKey: "name",
    valueKey: "id",
    allowOtherValues: true,
    minQueryLength: 2,
    debounceMs: 300,
    loadingText: "Connecting to DB...",
    emptyText: "No matches found.",
    fetchItems: async (q) => {
      const data = await callCloudflareAction("searchIndustry", [q]);
      if (data && data.error) {
        state.lastOrgSearchResults = [];
        return { items: [], warning: data.error };
      }
      const items = Array.isArray(data) ? data : [];
      state.lastOrgSearchResults = items;
      return { items, warning: state.lastOrgSearchWarning || "" };
    },
    renderOption: (item, idx) => {
      if (!item?.name && !item?.name_vn && !item?.name_gb) return "";
      let badgeHtml = "";
      if (item.source === "pending") {
        if (item.resolved_status === "Verified") badgeHtml = `<span class="badge bg-success ms-2" style="font-size:10px; font-weight:600;">PD</span>`;
        else if (item.resolved_status !== "OCE List Updated") badgeHtml = `<span class="badge bg-warning text-dark ms-2" style="font-size:10px; font-weight:600;">PD</span>`;
      }
      return renderBilingualOrgOption(item, idx, { lang: document.documentElement.lang === "en" ? "en" : "vi", badgeHtml });
    },
    footerAction: (q, items) => {
      const qNorm = normalizeVnText(q);
      const qCore = stripOrgNoiseWordsNormalized(q);
      const hasExact = items.some((it) => {
        const vals = [it?.name, it?.name_vn, it?.nameVn, it?.name_gb, it?.nameEn, it?.id].filter(Boolean);
        return vals.some((v) => normalizeVnText(v) === qNorm || (qCore.length >= 2 && stripOrgNoiseWordsNormalized(v) === qCore));
      });
      if (hasExact || q.length < 2) return "";
      return `<li class="pd-combobox-option text-primary fw-semibold" role="option" id="useThisNameBtn" data-action="register-custom-org" data-org-name="${escapeHtml(q)}" style="border-top:1px solid #eee; margin-top:4px; padding-top:8px;">
        <i class="fas fa-plus-circle me-1"></i> ${escapeHtml(t("trainee.disambig.use_name"))} "<b>${escapeHtml(q)}</b>"
      </li>`;
    },
    onSelect: (_val, item) => {
      selectOrg(inputID, item.name, item.id);
    }
  });

  // Wire custom org footer button clicks inside portal menu on document
  document.addEventListener("mousedown", (e) => {
    const customBtn = e.target.closest("#useThisNameBtn");
    if (!customBtn) return;
    e.preventDefault();
    const orgName = customBtn.dataset.orgName || inp.value.trim();
    if (orgName) submitCustomOrg(inputID, orgName, customBtn);
  });
}

export async function openOrgDisambiguationModal(rawName) {
  const typedEl = document.getElementById("disambigTypedText");
  if (typedEl) typedEl.textContent = rawName;
  const container = document.getElementById("disambigCandidatesContainer");
  if (container) {
    container.innerHTML = `<div class="text-center py-3 text-muted"><i class="fas fa-spinner fa-spin me-2"></i>Đang tìm các tổ chức tương tự...</div>`;
  }

  disambigSelectedChoice = null;
  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${escapeHtml(t("trainee.disambig.confirm"))}`;
  }

  const modalEl = document.getElementById("orgDisambiguationModal");
  if (modalEl) {
    state.disambigModalHandle = mountExistingModal(modalEl, {
      closeOnBackdrop: true,
      closeOnEsc: true,
      onClose: () => {
        state.disambigModalHandle = null;
      }
    });
  }

  let items = orgCombo?.getLastResults?.() || state.lastOrgSearchResults || [];
  if (!items || items.length === 0) {
    try {
      const fetched = await callCloudflareAction("searchIndustry", [rawName]);
      if (Array.isArray(fetched)) items = fetched;
      state.lastOrgSearchResults = items;
    } catch (e) {
      console.warn("Disambiguation candidate search error:", e);
    }
  }

  const candidates = (items || []).filter((it) => it && it.name).slice(0, 3);
  let html = "";
  candidates.forEach((cand, idx) => {
    const optId = `cand_opt_${idx}`;
    const isOfficial = cand.source === "official" || !String(cand.id).startsWith("pd_");
    const badge = isOfficial
      ? `<span class="badge bg-primary-subtle text-primary border border-primary-subtle" style="font-size:10px;font-weight:700;">HỆ THỐNG CÓ SẴN</span>`
      : `<span class="badge bg-success-subtle text-success border border-success-subtle" style="font-size:10px;font-weight:700;">PENDING PD</span>`;
    html += `<div class="option-card" id="${optId}" data-action="select-disambig" data-card-id="${optId}" data-org-id="${escapeHtml(cand.id)}" data-org-name="${escapeHtml(cand.name)}" data-is-new="false" style="border:2px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:10px;cursor:pointer;display:flex;align-items:flex-start;gap:12px;transition:all 0.2s;background:#fff;"><div class="option-radio" style="width:18px;height:18px;border:2px solid #94a3b8;border-radius:50%;margin-top:2px;flex-shrink:0;"></div><div class="flex-grow-1 min-w-0"><div class="d-flex justify-content-between align-items-start gap-1"><strong class="text-dark d-block text-truncate" style="font-size:13px;">${escapeHtml(cand.name)}</strong>${badge}</div><div class="text-muted small mt-1" style="font-size:11px;"><i class="fas fa-check-double me-1 text-primary"></i> Trùng khớp với tên trong hệ thống</div></div></div>`;
  });

  html += `<div class="option-card new-org" id="cand_opt_new" data-action="select-disambig" data-card-id="cand_opt_new" data-org-id="NEW" data-org-name="${escapeHtml(rawName)}" data-is-new="true" style="border:2px dashed #cbd5e1;background:#fafaf9;border-radius:14px;padding:12px 14px;margin-bottom:10px;cursor:pointer;display:flex;align-items:flex-start;gap:12px;transition:all 0.2s;"><div class="option-radio" style="width:18px;height:18px;border:2px solid #94a3b8;border-radius:50%;margin-top:2px;flex-shrink:0;"></div><div class="flex-grow-1 min-w-0"><div class="d-flex justify-content-between align-items-start gap-1"><strong class="text-dark d-block" style="font-size:13px;"><i class="fas fa-plus-circle text-warning me-1"></i> Không thuộc các đơn vị trên</strong><span class="badge bg-warning-subtle text-dark border border-warning-subtle" style="font-size:10px;font-weight:700;">ĐĂNG KÝ TÊN MỚI</span></div><div class="text-muted small mt-1" style="font-size:11px;">Dùng chính xác tên: <b class="text-dark">"${escapeHtml(rawName)}"</b> và gửi xét duyệt.</div></div></div>`;

  if (container) container.innerHTML = html;
}

export function selectDisambigCard(cardId, id, name, isNew) {
  disambigSelectedChoice = { id, name, isNew };
  document.querySelectorAll("#disambigCandidatesContainer .option-card").forEach((el) => {
    el.style.borderColor = el.classList.contains("new-org") ? "#cbd5e1" : "#e2e8f0";
    el.style.background = el.classList.contains("new-org") ? "#fafaf9" : "#ffffff";
    const radio = el.querySelector(".option-radio");
    if (radio) {
      radio.style.borderColor = "#94a3b8";
      radio.style.background = "transparent";
      radio.innerHTML = "";
    }
  });

  const activeCard = document.getElementById(cardId);
  if (activeCard) {
    const isGold = activeCard.classList.contains("new-org");
    const accent = isGold ? "var(--color-gold, #c9a84c)" : "var(--color-navy, #003087)";
    activeCard.style.borderColor = accent;
    activeCard.style.background = isGold ? "#fffdf0" : "#f0f4ff";
    const radio = activeCard.querySelector(".option-radio");
    if (radio) {
      radio.style.borderColor = accent;
      radio.style.background = accent;
      radio.innerHTML =
        '<div style="width:6px; height:6px; background:white; border-radius:50%; margin:auto;"></div>';
    }
  }

  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = false;
    const displayLabel = name.length > 24 ? `${name.substring(0, 22)}...` : name;
    confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> Chọn "${escapeHtml(displayLabel)}" & Tiếp tục`;
  }
}

export function closeOrgDisambiguationModal() {
  state.disambigModalHandle?.close();
  document.getElementById("profOrg")?.focus();
}

export async function confirmDisambigChoice() {
  if (!disambigSelectedChoice) return;
  const { id, name, isNew } = disambigSelectedChoice;
  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Đang xử lý...`;
  }

  if (isNew) {
    const result = await submitCustomOrg("profOrg", name);
    if (!result?.success) {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${escapeHtml(t("trainee.disambig.confirm"))}`;
      }
      return;
    }
  } else {
    selectOrg("profOrg", name, id);
  }

  closeOrgDisambiguationModal();
  const form = document.getElementById("profileForm");
  if (form && typeof form.requestSubmit === "function") {
    form.requestSubmit();
  } else if (form) {
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }
}

export function validateProfileForm() {
  const isEIU = state.userEmail && state.userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
  const f = document.getElementById("profileForm");
  if (!f) return false;
  const errors = [];

  document.querySelectorAll("#profileForm .is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  document.getElementById("profileFormError")?.remove();

  function check(value, elementId, label, focusElementId) {
    if (!value || !String(value).trim()) {
      const el = document.getElementById(focusElementId || elementId) || f[elementId];
      if (el) el.classList.add("is-invalid");
      errors.push(label);
    }
  }

  check(f.fullName.value, "fullName", t("trainee.profile.field.full_name"));
  check(f.gender.value, "gender", t("trainee.profile.field.gender"));
  check(f.phone.value, "phone", t("trainee.profile.field.phone"));
  check(f.position.value, "position", t("trainee.profile.field.position"));

  if (!isEIU) {
    check(document.getElementById("profOrgId")?.value, "profOrgId", t("trainee.err.org_select_hint"), "profOrg");
  } else {
    check(document.getElementById("profSchool")?.value, "profSchool", t("trainee.profile.eiu_dept"));
    const majorVisible = document.getElementById("field2Eiu")?.style.display !== "none";
    if (majorVisible && (!state.cachedProfile || state.cachedProfile.traineeType !== "Staff")) {
      check(document.getElementById("profDepartment")?.value, "profDepartment", t("trainee.profile.eiu_major"));
    }
  }

  if (errors.length > 0) {
    const div = document.createElement("div");
    div.id = "profileFormError";
    div.className = "alert alert-danger py-2 small mt-2";
    div.textContent = t("trainee.err.fill_required_profile", { fields: errors.join(", ") });
    document.getElementById("saveActions")?.prepend(div);
    return false;
  }
  return true;
}

export function toggleProfile(on) {
  const f = document.getElementById("profileForm");
  if (!f) return;
  f.querySelectorAll("input:not(#profEmail), select").forEach((el) => {
    el.disabled = !on;
  });

  const orgInput = document.getElementById("profOrg");
  if (orgInput) {
    orgInput.disabled =
      state.userEmail && state.userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN) ? true : !on;
  }
  if (on && state.cachedProfile && state.cachedProfile.traineeType === "Student") {
    f.position.disabled = true;
  }
  document.getElementById("editBtn")?.classList.toggle("d-none", on);
  document.getElementById("saveActions")?.classList.toggle("d-none", !on);

  const pinEl = document.getElementById("changePinInput");
  if (pinEl) pinEl.disabled = false;
}

export function cancelProfileEdit() {
  document.querySelectorAll("#profileForm .is-invalid").forEach((el) => el.classList.remove("is-invalid"));
  document.getElementById("profileFormError")?.remove();
  fillProfile();
  toggleProfile(Boolean(state.cachedProfile && state.cachedProfile.isNew));
}

export function bindProfileFormSubmit() {
  const form = document.getElementById("profileForm");
  if (!form || form.dataset.submitBound) return;
  form.dataset.submitBound = "1";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isProfileSubmitting) return;

    const isEIU = state.userEmail && state.userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
    if (!isEIU) {
      const rawOrg = (document.getElementById("profOrg")?.value || "").trim();
      const orgId = (document.getElementById("profOrgId")?.value || "").trim();
      if (rawOrg && !orgId) {
        const lastItems = orgCombo?.getLastResults?.() || state.lastOrgSearchResults || [];
        const exact = lastItems.find(
          (it) =>
            String(it.name || "").trim().toLowerCase() === rawOrg.toLowerCase() ||
            String(it.name_gb || "").trim().toLowerCase() === rawOrg.toLowerCase() ||
            String(it.name_vn || "").trim().toLowerCase() === rawOrg.toLowerCase()
        );
        if (exact) {
          selectOrg("profOrg", exact.name, exact.id);
        } else {
          await openOrgDisambiguationModal(rawOrg);
          return;
        }
      }
    }

    if (!validateProfileForm()) return;

    isProfileSubmitting = true;
    const f = e.target;
    const btn = document.getElementById("saveBtn");
    if (btn) {
      btn.disabled = true;
      btn.innerText = "Saving...";
    }
    showLoader(true);

    const wasNewUser = Boolean(state.cachedProfile?.isNew);
    const schoolVal = isEIU ? document.getElementById("profSchool")?.value || null : null;
    const deptVal = isEIU
      ? document.getElementById("profDepartment")?.value || null
      : document.getElementById("profDeptText")?.value.trim() || null;

    const formData = {
      fullName: f.fullName.value, phone: f.phone.value, gender: f.gender.value,
      organization: document.getElementById("profOrg")?.value || "",
      organizationId: document.getElementById("profOrgId")?.value || "",
      position: f.position.value, school: schoolVal, department: deptVal
    };

    ovSet("pdc_ov_profile", formData);

    callAction("updateTraineeProfile", [state.userEmail, formData], {
      onSuccess: () => {
        isProfileSubmitting = false;
        showLoader(false);
        state.cachedProfile = { ...state.cachedProfile, ...formData, isNew: false };
        notifyToast(t("trainee.msg.profile_saved"), "success");
        if (btn) {
          btn.disabled = false;
          btn.innerText = "Save Changes";
        }
        toggleProfile(false);
        if (wasNewUser && typeof switchViewRef === "function") {
          if (state.targetView === "active") {
            state.targetView = "";
            switchViewRef("viewActive", document.getElementById("navActive"));
          } else {
            switchViewRef("viewCatalog", document.getElementById("navCatalog"));
          }
        }
      },
      onFailure: (err) => {
        ovClear("pdc_ov_profile");
        isProfileSubmitting = false;
        showLoader(false);
        if (err?.code === "PDADMIN_PREVIEW_READONLY") {
          showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
        } else {
          showAlert(t("trainee.err.save_profile_failed") + (err.message || String(err)), t("common.error"));
        }
        if (btn) {
          btn.disabled = false;
          btn.innerText = "Save Changes";
        }
      }
    });
  });
}
