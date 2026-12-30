/**
 * public/js/report/checkin-feedback.js
 * Assisted check-in modal (#assistedCheckinModal, R-5) and
 * feedback reminder modal (#feedbackReminderModal, R-6).
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import {
  reportState,
  notifyToast,
  showStaffModalMsg,
  reportPost
} from "./state.js";

export function updateAssistedCheckinSelectedCount() {
  const boxes = Array.from(document.querySelectorAll(".assisted-checkin-cb"));
  const editable = boxes.filter((b) => !b.disabled);
  const checked = boxes.filter((b) => b.checked);
  const editableChecked = editable.filter((b) => b.checked);
  const badge = document.getElementById("assistedCheckinSelectedCount");
  if (badge) badge.textContent = `${checked.length} / ${boxes.length}`;
  const selectAll = document.getElementById("assistedCheckinSelectAll");
  if (selectAll) {
    selectAll.disabled = editable.length === 0;
    selectAll.checked = editable.length > 0 && editableChecked.length === editable.length;
    selectAll.indeterminate = editableChecked.length > 0 && editableChecked.length < editable.length;
  }
  const hasChanges = editable.some((cb) => {
    const initial = cb.getAttribute("data-initial") || "unchecked";
    return cb.checked !== (initial === "assisted");
  });
  const submitBtn = document.getElementById("btnAssistedCheckinSubmit");
  if (submitBtn) submitBtn.disabled = !hasChanges;
}

export function toggleAllAssistedCheckinRows(checked) {
  document.querySelectorAll(".assisted-checkin-cb:not(:disabled)").forEach((cb) => {
    cb.checked = Boolean(checked);
  });
  updateAssistedCheckinSelectedCount();
}

export function populateAssistedCheckinTrainees() {
  const listEl = document.getElementById("assistedCheckinList");
  const slotSel = document.getElementById("assistedCheckinSlot");
  const selectAll = document.getElementById("assistedCheckinSelectAll");
  const submitBtn = document.getElementById("btnAssistedCheckinSubmit");
  if (!listEl) return;

  const slotId = String(slotSel?.value || "").trim();
  const trainees = (reportState.currentModalSection?.trainees || []).filter(
    (tr) => String(tr.registrationStatus || "").trim().toLowerCase() !== "withdrawn"
  );
  if (trainees.length === 0) {
    listEl.innerHTML = `<div class="text-center text-muted small py-3">${escapeHtml(t("report.checkin.all_done"))}</div>`;
    if (selectAll) {
      selectAll.checked = false;
      selectAll.indeterminate = false;
      selectAll.disabled = true;
    }
    if (submitBtn) submitBtn.disabled = true;
    const badge = document.getElementById("assistedCheckinSelectedCount");
    if (badge) badge.textContent = "0 / 0";
    return;
  }

  listEl.innerHTML = trainees
    .map((tr, idx) => {
      const st = slotId
        ? (tr.checkinStatus || []).find((c) => String(c.slotId || "") === slotId)
        : null;
      const isChecked = st?.status === "checked";
      const isAssisted = isChecked && st?.source === "assisted";
      const isSelf = isChecked && !isAssisted;
      const initial = isSelf ? "self" : isAssisted ? "assisted" : "unchecked";
      const badgeHtml = isSelf
        ? `<span class="badge bg-success ms-auto">${escapeHtml(t("report.checkin.badge_self"))}</span>`
        : isAssisted
          ? `<span class="badge bg-info ms-auto">${escapeHtml(t("report.checkin.badge_assisted"))}</span>`
          : "";
      return `
      <label class="d-flex align-items-center justify-content-between gap-2 p-2 border-bottom mb-0" style="cursor: ${isSelf ? "not-allowed" : "pointer"};" for="acCb_${idx}">
        <span class="d-flex align-items-center gap-2 min-w-0">
          <input class="form-check-input assisted-checkin-cb mt-0" type="checkbox" id="acCb_${idx}" value="${escapeHtml(tr.email)}" data-initial="${initial}" ${isChecked ? "checked" : ""} ${isSelf ? "disabled" : ""} data-action-change="assisted-checkin-change" />
          <span class="small ${isSelf ? "text-muted" : ""}"><b>${escapeHtml(tr.name || tr.email)}</b> <span class="text-muted">(${escapeHtml(tr.email)})</span></span>
        </span>
        ${badgeHtml}
      </label>`;
    })
    .join("");
  updateAssistedCheckinSelectedCount();
}

export function openAssistedCheckinModal() {
  showStaffModalMsg("assistedCheckinMsg", "");
  const sel = document.getElementById("assistedCheckinSlot");
  const slots = reportState.currentModalSection?.checkinSlots || reportState.currentModalSection?.slots || [];
  if (sel) {
    sel.innerHTML = slots.length
      ? slots
          .map(
            (s) =>
              `<option value="${escapeHtml(s.slotId || s.id)}">${escapeHtml(s.dateStr || s.date || s.slotId || s.id)} (${escapeHtml(s.validFrom ? `${s.validFrom} - ${s.validTo || ""}` : s.type || "Slot")})</option>`
          )
          .join("")
      : '<option value="">No check-in slots</option>';
  }
  populateAssistedCheckinTrainees();
  mountExistingModal(document.getElementById("assistedCheckinModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export async function submitAssistedCheckin(btn) {
  const boxes = Array.from(document.querySelectorAll(".assisted-checkin-cb:not(:disabled)"));
  const checkEmails = [];
  const uncheckEmails = [];
  for (const cb of boxes) {
    const em = String(cb.value || "").trim().toLowerCase();
    if (!em) continue;
    const initial = cb.getAttribute("data-initial") || "unchecked";
    if (cb.checked && initial === "unchecked") checkEmails.push(em);
    else if (!cb.checked && initial === "assisted") uncheckEmails.push(em);
  }
  const slotId = String(document.getElementById("assistedCheckinSlot")?.value || "").trim();
  const sectionId = reportState.currentModalSection?.sectionId || "";
  if ((checkEmails.length === 0 && uncheckEmails.length === 0) || !slotId || !sectionId) {
    return showStaffModalMsg("assistedCheckinMsg", "No check-in changes to save.");
  }
  if (btn) btn.disabled = true;
  try {
    const json = await withGlobalLoading(async () => {
      const out = await reportPost("/api/report/assisted-checkin", {
        sectionId,
        slotId,
        checkEmails,
        uncheckEmails
      });
      await reportState.callbacks.loadReportData(false, t("common.updating_data"));
      return out;
    }, { message: t("common.saving"), buttonEl: btn });
    const d = json.data || {};
    const failCount = d.failedCount || 0;
    const msgText = `Đã cập nhật điểm danh: +${d.checkedCount || 0} có mặt, -${d.uncheckedCount || 0} bỏ chọn${failCount > 0 ? ` (${failCount} lỗi)` : ""}.`;
    showStaffModalMsg("assistedCheckinMsg", msgText, failCount > 0 ? "warning" : "success");
    notifyToast(msgText, failCount > 0 ? "warning" : "success");
    const refreshed = reportState.allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) {
      reportState.currentModalSection = refreshed;
      reportState.callbacks.openClassDetail(refreshed.sectionId);
    }
    populateAssistedCheckinTrainees();
  } catch (err) {
    showStaffModalMsg("assistedCheckinMsg", err?.message || String(err));
  } finally {
    updateAssistedCheckinSelectedCount();
  }
}

function formatReminderTimeShort(isoStr) {
  if (!isoStr) return "";
  return formatVnDateTime(isoStr) || String(isoStr);
}

export function openFeedbackReminderModal() {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  showStaffModalMsg("fbRemMsg", "");
  document.getElementById("fbRemConfirmBox")?.classList.add("d-none");

  const trainees = sec.trainees || [];
  const mappings = sec.mappings || [];
  const incomplete = trainees.filter((tr) => {
    if (!tr.email) return false;
    if (mappings.length === 0) return true;
    const fbList = tr.feedbackStatus || [];
    if (fbList.length > 0) return fbList.some((f) => f.status !== "submitted");
    return Number(tr.feedbackCompletionRate || 0) < 1;
  });

  const listEl = document.getElementById("fbRemList");
  const selectAllEl = document.getElementById("fbRemSelectAll");
  const sendBtn = document.getElementById("btnFbRemOpenConfirm");

  if (incomplete.length === 0) {
    if (listEl) {
      listEl.innerHTML = `<div class="text-center text-muted small py-4"><i class="fas fa-check-circle text-success me-1"></i>${escapeHtml(t("report.fbrem.all_done"))}</div>`;
    }
    if (selectAllEl) {
      selectAllEl.checked = false;
      selectAllEl.disabled = true;
    }
    if (sendBtn) sendBtn.disabled = true;
    updateFeedbackReminderSelectionCount();
  } else {
    const COOLDOWN_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    let eligibleCount = 0;
    if (listEl) {
      listEl.innerHTML = incomplete
        .map((tr) => {
          const remindedTime = formatReminderTimeShort(tr.lastRemindedAt);
          const remindedMs = tr.lastRemindedAt ? Date.parse(tr.lastRemindedAt) : NaN;
          const inCooldown = Number.isFinite(remindedMs) && nowMs - remindedMs < COOLDOWN_MS;
          if (!inCooldown) eligibleCount++;
          const hoursLeft = inCooldown ? Math.max(1, Math.ceil((COOLDOWN_MS - (nowMs - remindedMs)) / 3600000)) : 0;
          const badgeHtml = inCooldown
            ? `<span class="badge bg-warning text-dark ms-auto">${escapeHtml(t("report.fbrem.reminded_at"))} ${escapeHtml(remindedTime)} · ${escapeHtml(t("report.fbrem.cooldown_left", { hours: hoursLeft }))}</span>`
            : remindedTime
              ? `<span class="badge bg-info ms-auto">${escapeHtml(t("report.fbrem.reminded_at"))} ${escapeHtml(remindedTime)}</span>`
              : `<span class="badge bg-secondary ms-auto">${escapeHtml(t("report.fbrem.not_reminded"))}</span>`;
          return `
          <label class="d-flex align-items-center gap-2 p-2 border-bottom small mb-0" style="cursor: ${inCooldown ? "not-allowed" : "pointer"};">
            <input type="checkbox" class="form-check-input fb-rem-chk mt-0" value="${escapeHtml(tr.email)}" ${inCooldown ? "disabled" : "checked"} data-action-change="fb-rem-change" />
            <div class="flex-grow-1 min-w-0">
              <div class="fw-semibold text-truncate ${inCooldown ? "text-muted" : ""}">${escapeHtml(tr.name || tr.email)}</div>
              <div class="text-muted text-truncate" style="font-size: 11.5px;">${escapeHtml(tr.email)}</div>
            </div>
            ${badgeHtml}
          </label>`;
        })
        .join("");
    }
    if (selectAllEl) {
      selectAllEl.checked = eligibleCount > 0;
      selectAllEl.disabled = eligibleCount === 0;
    }
    updateFeedbackReminderSelectionCount();
  }

  mountExistingModal(document.getElementById("feedbackReminderModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export function toggleAllFeedbackReminderRows(checked) {
  document.querySelectorAll(".fb-rem-chk:not(:disabled)").forEach((chk) => {
    chk.checked = Boolean(checked);
  });
  cancelFeedbackReminderConfirm();
  updateFeedbackReminderSelectionCount();
}

function getSelectedFeedbackReminderEmails() {
  return Array.from(document.querySelectorAll(".fb-rem-chk:not(:disabled):checked"))
    .map((chk) => String(chk.value || "").trim().toLowerCase())
    .filter(Boolean);
}

export function updateFeedbackReminderSelectionCount() {
  const selectable = document.querySelectorAll(".fb-rem-chk:not(:disabled)").length;
  const selected = getSelectedFeedbackReminderEmails().length;
  const countBadge = document.getElementById("fbRemSelectedCount");
  const selectAllEl = document.getElementById("fbRemSelectAll");
  const sendBtn = document.getElementById("btnFbRemOpenConfirm");
  if (countBadge) countBadge.textContent = `${selected} / ${selectable}`;
  if (selectAllEl) {
    selectAllEl.disabled = selectable === 0;
    selectAllEl.checked = selectable > 0 && selected === selectable;
  }
  if (sendBtn) sendBtn.disabled = selected === 0;
}

export function requestFeedbackReminderConfirm() {
  const selected = getSelectedFeedbackReminderEmails();
  if (selected.length === 0) {
    return showStaffModalMsg("fbRemMsg", "Vui lòng chọn ít nhất 1 học viên.");
  }
  showStaffModalMsg("fbRemMsg", "");
  const confirmBox = document.getElementById("fbRemConfirmBox");
  const confirmText = document.getElementById("fbRemConfirmText");
  if (confirmText) {
    confirmText.textContent = `Xác nhận gửi email nhắc nhở khảo sát tới ${selected.length} học viên đã chọn?`;
  }
  confirmBox?.classList.remove("d-none");
}

export function cancelFeedbackReminderConfirm() {
  document.getElementById("fbRemConfirmBox")?.classList.add("d-none");
}

export async function confirmSendFeedbackReminder(btn) {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const emails = getSelectedFeedbackReminderEmails();
  if (emails.length === 0) {
    return showStaffModalMsg("fbRemMsg", "Vui lòng chọn ít nhất 1 học viên.");
  }
  if (btn) btn.disabled = true;
  try {
    const json = await reportPost("/api/report/feedback-reminder", {
      sectionId: sec.sectionId,
      sectionName: sec.courseName,
      emails
    });
    const remindedAt = json.data?.remindedAt || new Date().toISOString();
    const sentSet = new Set((json.data?.recipients || emails).map((e) => String(e).toLowerCase()));
    sec.lastRemindedAt = remindedAt;
    (sec.trainees || []).forEach((tr) => {
      if (sentSet.has(String(tr.email || "").toLowerCase())) {
        tr.lastRemindedAt = remindedAt;
      }
    });
    cancelFeedbackReminderConfirm();
    reportState.callbacks.applyStaffToolbarPermissions(sec);
    openFeedbackReminderModal();
    const msgText = `Đã gửi email nhắc nhở tới ${json.data?.sentCount || sentSet.size} học viên.`;
    showStaffModalMsg("fbRemMsg", msgText, "success");
    notifyToast(msgText, "success");
  } catch (err) {
    showStaffModalMsg("fbRemMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}
