/**
 * public/js/trainee/profile-org.js
 * Trainee Profile powered by single-source Layer 1 UnifiedProfileView
 * (+ EIU academic slot & stacked org disambiguation modal).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { mountUnifiedProfileView } from "/js/shared/ui/unified-profile.js";
import {
  state,
  INTERNAL_DOMAIN,
  INTERNAL_ORG,
  traineeApi,
  pdcFetch,
  callCloudflareAction,
  ovSet,
  ovClear,
  showAlert,
  notifyToast
} from "./state.js";

let profileViewHandle = null;
let disambigSelectedChoice = null;
let switchViewRef = null;

export function setProfileViewSwitcher(fn) {
  switchViewRef = fn;
}

export function destroyTraineeProfileView() {
  profileViewHandle?.destroy?.();
  profileViewHandle = null;
}

export function focusTraineeProfilePin() {
  profileViewHandle?.focusPin?.();
}

export function buildTraineeProfileNoticeHtml(isNew) {
  if (!isNew) return "";
  return `
    <div id="profileNotice" class="pd-inline-alert pd-inline-alert--info" role="status" style="margin-bottom:16px;">
      <div class="d-flex gap-3 align-items-start">
        <i class="fas fa-graduation-cap fa-lg flex-shrink-0 mt-1" aria-hidden="true"></i>
        <div>
          <strong class="d-block mb-1" data-i18n="trainee.profile.welcome_title">${escapeHtml(t("trainee.profile.welcome_title"))}</strong>
          <span data-i18n="trainee.profile.welcome_desc">${escapeHtml(t("trainee.profile.welcome_desc"))}</span>
        </div>
      </div>
    </div>
  `;
}

export async function submitCustomOrg(name, btnEl) {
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
      profileViewHandle?.setOrg?.(res.name || name, res.pd_id);
      return { success: true, pd_id: res.pd_id, name: res.name || name };
    }
    const err = res?.error || t("trainee.disambig.err");
    notifyToast(err, "error");
    return { success: false, error: err };
  } catch (err) {
    const msg = err.message || String(err);
    showAlert(msg, t("common.error"));
    return { success: false, error: msg };
  }
}

export async function openOrgDisambiguationModal(rawName, itemsOverride = null) {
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

  let items = Array.isArray(itemsOverride)
    ? itemsOverride
    : (profileViewHandle?.getLastOrgResults?.() || state.lastOrgSearchResults || []);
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
    const result = await submitCustomOrg(name);
    if (!result?.success) {
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${escapeHtml(t("trainee.disambig.confirm"))}`;
      }
      return;
    }
  } else {
    profileViewHandle?.setOrg?.(name, id);
  }

  closeOrgDisambiguationModal();
  profileViewHandle?.submitForm?.();
}

export function mountTraineeProfileView(containerEl, profileData = null, { forceEdit = false, onOnboardingComplete = null } = {}) {
  if (!containerEl) return null;
  destroyTraineeProfileView();

  const p = profileData || state.cachedProfile || {};
  const isEiu = String(state.userEmail || "").toLowerCase().endsWith(INTERNAL_DOMAIN);
  const isNew = Boolean(p.isNew);
  const initialData = {
    ...p,
    email: state.userEmail || p.email || "",
    organization: isEiu ? INTERNAL_ORG : (p.organization || ""),
    organizationId: isEiu ? "EIU" : (p.organizationId || "")
  };

  profileViewHandle = mountUnifiedProfileView(containerEl, {
    apiClient: traineeApi,
    initialData,
    skipAutoLoad: Boolean(profileData || state.cachedProfile),
    enableEiuAcademicFields: true,
    requireOrgSelection: true,
    hidePinSection: isNew,
    startInEditMode: isNew || Boolean(forceEdit),
    forceEditMode: isNew,
    titleKey: "trainee.profile.title",
    formId: "profileForm",
    orgInputId: "profOrg",
    orgHiddenId: "profOrgId",
    useThisNameBtnId: "useThisNameBtn",
    editBtnId: "editBtn",
    saveBtnId: "saveBtn",
    cancelBtnId: "cancelBtn",
    noticeHtml: buildTraineeProfileNoticeHtml(isNew),
    validateProfile: (payload, model) => {
      const missing = [];
      if (!payload.fullName) missing.push(t("trainee.profile.field.full_name"));
      if (!payload.gender) missing.push(t("trainee.profile.field.gender"));
      if (!payload.phone) missing.push(t("trainee.profile.field.phone"));
      if (!payload.position) missing.push(t("trainee.profile.field.position"));
      if (!model.isEiu) {
        if (!payload.organizationId) missing.push(t("trainee.err.org_select_hint"));
      } else {
        if (!payload.school) missing.push(t("trainee.profile.eiu_dept"));
        const progSlot = containerEl.querySelector('[data-slot="eiu-academic-program"]');
        const majorVisible = progSlot && progSlot.style.display !== "none";
        if (majorVisible && model.traineeType !== "Staff" && !payload.department) {
          missing.push(t("trainee.profile.eiu_major"));
        }
      }
      return missing.length > 0
        ? [t("trainee.err.fill_required_profile", { fields: missing.join(", ") })]
        : [];
    },
    onOrgDisambiguation: async (rawName, items) => {
      await openOrgDisambiguationModal(rawName, items);
    },
    onOrgError: (err) => {
      if (err?.code === "PDADMIN_PREVIEW_READONLY") {
        showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
      } else {
        showAlert(err?.message || t("trainee.disambig.err"), t("common.error"));
      }
    },
    customSaveProfile: async (payload) => {
      const wasNewUser = Boolean(state.cachedProfile?.isNew);
      ovSet("pdc_ov_profile", payload);
      try {
        const res = await callCloudflareAction("updateTraineeProfile", [state.userEmail, payload]);
        state.cachedProfile = { ...state.cachedProfile, ...payload, isNew: false };
        notifyToast(t("trainee.msg.profile_saved"), "success");
        if (wasNewUser) {
          document.getElementById("traineeShellNav")?.classList.remove("hidden");
          if (typeof onOnboardingComplete === "function") onOnboardingComplete();
          mountTraineeProfileView(containerEl, state.cachedProfile);
          if (typeof switchViewRef === "function") {
            const target = state.targetView === "active" ? "viewActive" : "viewCatalog";
            state.targetView = "";
            switchViewRef(target);
          }
        }
        return res;
      } catch (err) {
        ovClear("pdc_ov_profile");
        if (err?.code === "PDADMIN_PREVIEW_READONLY") {
          showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
        } else {
          showAlert(t("trainee.err.save_profile_failed") + (err.message || String(err)), t("common.error"));
        }
        throw err;
      }
    },
    customSavePin: async (pin) => {
      try {
        const res = await callCloudflareAction("setTraineePin", [state.userEmail, pin]);
        notifyToast(t("common.pin_updated"), "success");
        return res;
      } catch (err) {
        if (err?.code === "PDADMIN_PREVIEW_READONLY") {
          showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
        } else {
          showAlert(t("trainee.err.save_pin_failed") + (err.message || String(err)), t("common.error"));
        }
        throw err;
      }
    }
  });

  return profileViewHandle;
}
