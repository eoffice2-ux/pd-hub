/**
 * public/js/trainee/courses.js
 * Course catalog, optimistic registration & rollback (T-3), and learning history.
 */

import { escapeHtml, safeHttpUrl } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { observeFadeUps } from "/js/shared/scroll-reveal.js";
import {
  state,
  callAction,
  ovGet,
  ovSet,
  ovClear,
  parseDateString,
  showAlert,
  notifyToast
} from "./state.js";

let switchViewRef = null;
const inFlightRegistrations = new Set();

export function setCoursesViewSwitcher(fn) {
  switchViewRef = fn;
}

function goView(viewId, navEl, opts) {
  if (typeof switchViewRef === "function") switchViewRef(viewId, navEl, opts);
}

export function renderCatalog(data) {
  const listEl = document.getElementById("catalogList");
  if (!listEl) return;

  if (Array.isArray(data)) {
    data.sort((a, b) => parseDateString(b.date) - parseDateString(a.date));
  }

  let h = "";
  (Array.isArray(data) ? data : []).forEach((s) => {
    let badgeClass = "bg-secondary";
    let cardOpacity = "1";
    let cursorStyle = "cursor: pointer;";
    let actionAttr = "";

    const ovReg = ovGet(`pdc_ov_reg_${s.id}`);
    if (ovReg) {
      if (!s.isRegistered && Number(s.maxParticipants) > 0) {
        s.currentCount = Number(s.currentCount || 0) + 1;
      }
      s.status = "Registered";
      s.isRegistered = true;
    }

    if (s.status === "Open for registration") {
      badgeClass = "bg-success";
      actionAttr = `data-action="open-registration" data-section-id="${escapeHtml(s.id)}"`;
    } else if (s.status === "Registered") {
      badgeClass = "bg-primary";
      cardOpacity = "0.8";
      cursorStyle = "cursor: default;";
    } else if (s.status === "Missed") {
      badgeClass = "bg-danger";
      cardOpacity = "0.7";
      cursorStyle = "cursor: default;";
    } else if (s.status === "Section Full") {
      badgeClass = "bg-warning text-dark";
      cardOpacity = "0.75";
      cursorStyle = "cursor: default;";
    } else if (
      s.status.startsWith("Upcoming") ||
      s.status.startsWith("Not Available") ||
      s.status.startsWith("Not Open") ||
      s.status.includes("available for registration")
    ) {
      badgeClass = "bg-info text-dark";
      cardOpacity = "0.75";
      cursorStyle = "cursor: default;";
    }

    let capacityHtml = "";
    if (s.maxParticipants > 0) {
      const pct = Math.min(100, Math.round((s.currentCount / s.maxParticipants) * 100));
      const barColor = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-success";
      capacityHtml = `
    <hr class="my-2" style="opacity: 0.15;">
    <div class="d-flex align-items-center gap-2 small text-muted mt-1">
      <i class="fas fa-users text-secondary"></i>
      <span>Seats:</span>
      <div class="progress flex-grow-1 bg-light" style="height:6px; border-radius:3px;">
        <div id="catalog-progress-${escapeHtml(s.id)}" class="progress-bar ${barColor}" style="width:${pct}%; border-radius:3px;" data-max="${s.maxParticipants}" data-current="${s.currentCount}"></div>
      </div>
      <span id="catalog-capacity-text-${escapeHtml(s.id)}" class="fw-semibold text-dark" style="min-width: 45px; text-align: right;">${s.currentCount} / ${s.maxParticipants}</span>
    </div>`;
    }

    const statusBadge = `<span id="catalog-badge-${escapeHtml(s.id)}" class="badge ${badgeClass} float-end shadow-sm" style="white-space: normal; line-height: 1.3;">${escapeHtml(s.status)}</span>`;

    h += `<div class="col-md-6">
  <div id="catalog-card-${escapeHtml(s.id)}" class="card p-3 bg-white shadow-sm section-card"
       style="${cursorStyle} opacity: ${cardOpacity}; transition: 0.2s;"
       ${actionAttr}>
    ${statusBadge}
    <div class="fw-bold text-dark pe-5">${escapeHtml(s.name)}</div>
    <div class="mt-3">
      <div class="text-muted small mb-2" style="white-space: pre-line;">
        <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(s.date)}
      </div>
      <div class="text-muted small">
        <i class="fas fa-map-marker-alt me-2 text-danger"></i>${escapeHtml(s.venue)}
      </div>
      ${capacityHtml}
    </div>
  </div>
</div>`;
  });

  listEl.innerHTML =
    h || `<div class="col-12 text-center text-muted py-4" data-i18n="trainee.empty.no_courses">${escapeHtml(t("trainee.empty.no_courses"))}</div>`;

  if (state.autoOpenSectionId !== "") {
    const targetSection = (Array.isArray(data) ? data : []).find(
      (s) => s.id === state.autoOpenSectionId
    );
    if (targetSection) {
      if (targetSection.status === "Open for registration") {
        openRegistrationConfirm(state.autoOpenSectionId);
      } else {
        showAlert(
          t("trainee.err.section_cannot_open", { status: targetSection.status }),
          t("common.notice")
        );
      }
    } else {
      showAlert(t("trainee.err.section_not_found"), t("common.notice"));
    }
    state.autoOpenSectionId = "";
  }
}

export function loadCatalog() {
  const listEl = document.getElementById("catalogList");
  if (listEl && !listEl.children.length) {
    listEl.innerHTML =
      '<div class="col-12 text-center text-muted py-5"><div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>Loading courses...</div>';
  }
  callAction("getSections", [state.userEmail], {
    onSuccess: (data) => {
      renderCatalog(data);
      observeFadeUps(listEl || document);
    },
    onFailure: (err) => {
      if (listEl) {
        listEl.innerHTML = `<div class="col-12"><div class="alert alert-danger d-flex justify-content-between align-items-center"><span>Failed to load courses: ${escapeHtml(err?.message || "Please try again.")}</span><button type="button" class="btn btn-sm btn-outline-danger" data-action="reload-catalog">Retry</button></div></div>`;
      }
    }
  });
}

export function openRegistrationConfirm(sectionId) {
  if (state.cachedProfile && state.cachedProfile.isNew) {
    notifyToast(t("trainee.err.complete_profile_first"), "error");
    goView("viewProfile", document.getElementById("navProfile"), { forceEdit: true });
    return;
  }

  document.getElementById("viewCatalog")?.classList.remove("active");
  document.getElementById("viewReg")?.classList.add("active");

  const container = document.getElementById("confirmDetailsContainer");
  if (!container) return;
  container.innerHTML = `
<div class="text-center my-5">
  <i class="fas fa-spinner fa-spin fa-2x text-primary mb-3"></i>
  <p class="text-muted">Loading section details...</p>
</div>`;

  callAction("getSectionDetails", [sectionId], {
    onSuccess: (data) => {
      if (data.error) {
        container.innerHTML = `<div class="alert alert-danger">${escapeHtml(data.error)}</div>
          <button class="btn btn-outline-secondary w-100 mt-2" data-action="back-catalog">Back to Catalog</button>`;
        return;
      }

      container.innerHTML = `
  <div class="card shadow-sm border-0 mb-4">
    <div class="card-header bg-primary text-white">
      <h5 class="mb-0">Registration Summary</h5>
    </div>
    <div class="card-body">
      <h5 class="text-dark mb-1">${escapeHtml(data.nameEn)}</h5>
      <h6 class="text-muted mb-3">${escapeHtml(data.nameVn)}</h6>
      <ul class="list-group list-group-flush">
        <li class="list-group-item px-0"><strong>Section Number:</strong> <span class="float-end">${escapeHtml(data.sectionNumber)}</span></li>
        <li class="list-group-item px-0"><strong>Course:</strong> <span class="float-end text-end" style="max-width: 60%;">${escapeHtml(data.courseName)}</span></li>
        <li class="list-group-item px-0"><strong>Date:</strong> <span class="float-end text-end">${escapeHtml(String(data.date || "")).replace(/,/g, "<br>").replace(/\n/g, "<br>")}</span></li>
        <li class="list-group-item px-0"><strong>Venue:</strong> <span class="float-end">${escapeHtml(data.venue)}</span></li>
        <li class="list-group-item px-0"><strong>Room:</strong> <span class="float-end">${escapeHtml(data.roomTitle)}</span></li>
        <li class="list-group-item px-0"><strong>Trainee Type:</strong> <span class="float-end">${escapeHtml(data.traineeType)}</span></li>
        <li class="list-group-item px-0"><strong>Section Type:</strong> <span class="float-end">${escapeHtml(data.sectionType)}</span></li>
        <li class="list-group-item px-0"><strong>Status:</strong> <span class="float-end badge bg-info text-dark">${escapeHtml(data.status)}</span></li>
        <li class="list-group-item px-0"><strong>BD In-charge:</strong> <span class="float-end">${escapeHtml(data.bdIncharge)}</span></li>
      </ul>
    </div>
  </div>
  <button class="btn btn-success w-100 py-2 mb-2" data-action="finalize-registration" data-section-id="${escapeHtml(data.sectionId)}">
    <i class="fas fa-check-circle me-2"></i> Confirm Registration
  </button>
  <button class="btn btn-light border w-100 py-2 text-muted" data-action="back-catalog">
    Cancel
  </button>`;
    }
  });
}

export function rollbackRegistration(sectionId, errorMsg) {
  ovClear(`pdc_ov_reg_${sectionId}`);

  const card = document.getElementById(`catalog-card-${sectionId}`);
  const badge = document.getElementById(`catalog-badge-${sectionId}`);
  if (card && badge) {
    if (card.dataset.oldAction) {
      card.setAttribute("data-action", card.dataset.oldAction);
      card.setAttribute("data-section-id", sectionId);
    }
    card.style.cursor = "pointer";
    card.style.opacity = "1";
    if (badge.dataset.oldClass) badge.className = badge.dataset.oldClass;
    if (badge.dataset.oldText) badge.innerText = badge.dataset.oldText;
  }
  const capacityText = document.getElementById(`catalog-capacity-text-${sectionId}`);
  const progressBar = document.getElementById(`catalog-progress-${sectionId}`);
  const hadLocalSnapshot = Boolean(card?.dataset.oldAction || progressBar?.dataset.optimisticIncremented === "1");
  if (capacityText && progressBar && progressBar.dataset.optimisticIncremented === "1") {
    delete progressBar.dataset.optimisticIncremented;
    const max = parseInt(progressBar.dataset.max, 10) || 0;
    const current = Math.max(0, (parseInt(progressBar.dataset.current, 10) || 1) - 1);
    capacityText.innerText = `${current} / ${max}`;
    progressBar.dataset.current = String(current);
    const pct = max > 0 ? Math.min(100, Math.round((current / max) * 100)) : 0;
    progressBar.style.width = `${pct}%`;
    const barColor = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-success";
    progressBar.className = `progress-bar ${barColor}`;
  }
  if (!hadLocalSnapshot) {
    loadCatalog();
  }

  notifyToast(errorMsg, "error");
}

export function finalizeRegistration(sectionId) {
  if (inFlightRegistrations.has(sectionId)) return;
  inFlightRegistrations.add(sectionId);
  const confirmBtn = document.querySelector('[data-action="finalize-registration"]');
  if (confirmBtn) confirmBtn.disabled = true;
  const release = () => {
    inFlightRegistrations.delete(sectionId);
    if (confirmBtn) confirmBtn.disabled = false;
  };

  ovSet(`pdc_ov_reg_${sectionId}`);

  const card = document.getElementById(`catalog-card-${sectionId}`);
  const badge = document.getElementById(`catalog-badge-${sectionId}`);
  if (card && badge) {
    card.dataset.oldAction = card.getAttribute("data-action") || "";
    card.removeAttribute("data-action");
    card.style.cursor = "default";
    card.style.opacity = "0.8";
    badge.dataset.oldClass = badge.className;
    badge.dataset.oldText = badge.innerText;
    badge.className = "badge bg-primary float-end shadow-sm";
    badge.innerText = "Registered";
  }

  const capacityText = document.getElementById(`catalog-capacity-text-${sectionId}`);
  const progressBar = document.getElementById(`catalog-progress-${sectionId}`);
  if (capacityText && progressBar) {
    const max = parseInt(progressBar.dataset.max, 10) || 0;
    const current = (parseInt(progressBar.dataset.current, 10) || 0) + 1;
    capacityText.innerText = `${current} / ${max}`;
    progressBar.dataset.current = String(current);
    progressBar.dataset.optimisticIncremented = "1";
    const pct = max > 0 ? Math.min(100, Math.round((current / max) * 100)) : 0;
    progressBar.style.width = `${pct}%`;
    const barColor = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-success";
    progressBar.className = `progress-bar ${barColor}`;
  }

  notifyToast(t("trainee.msg.reg_requested"), "info");
  goView("viewCatalog", document.getElementById("navCatalog"), { skipLoad: true });

  callAction("handleRegistration", [{ email: state.userEmail, sectionId }], {
    onSuccess: (res) => {
      release();
      const status = typeof res === "object" && res !== null ? res.status : res;
      const message = typeof res === "object" && res !== null ? res.message : null;

      if (status === "Success" || status === "Already Registered") {
        notifyToast(
          status === "Success"
            ? t("trainee.msg.reg_confirmed")
            : t("trainee.msg.already_registered"),
          "success"
        );
      } else if (status === "Forbidden") {
        rollbackRegistration(sectionId, message || t("trainee.err.complete_profile_first"));
        goView("viewProfile", document.getElementById("navProfile"), { forceEdit: true });
      } else if (status === "Section Full") {
        rollbackRegistration(sectionId, message || t("trainee.err.reg_full"));
      } else {
        rollbackRegistration(sectionId, message || t("trainee.err.reg_failed"));
      }
    },
    onFailure: (err) => {
      release();
      rollbackRegistration(sectionId, err.message || t("trainee.err.reg_network_failed"));
    }
  });
}

export function goBackToCatalog() {
  goView("viewCatalog", document.getElementById("navCatalog"));
}

export function renderHistoryList(data) {
  const historyEl = document.getElementById("historyList");
  if (!historyEl) return;
  if (Array.isArray(data)) {
    data.sort((a, b) => {
      const aVal =
        Number(a.checkinEndTimestamp) ||
        parseDateString(a.dateStart || a.sectionDate || a.registeredAt);
      const bVal =
        Number(b.checkinEndTimestamp) ||
        parseDateString(b.dateStart || b.sectionDate || b.registeredAt);
      return bVal - aVal;
    });
  }
  state.cachedHistory = Array.isArray(data) ? data : [];
  let h = "";
  state.cachedHistory.forEach((i) => {
    const sectionId = i.sectionId || i.id || "";
    const certBadge =
      i.certIssued && i.certIssued.toString().trim() !== ""
        ? `<span class="badge bg-warning text-dark float-end"><i class="fas fa-certificate"></i> Certified</span>`
        : "";
    h += `<div class="card p-3 mb-3 shadow-sm border-0 section-card" style="border-left: 5px solid #0056b3; cursor: pointer;" data-action="open-history" data-section-id="${escapeHtml(sectionId)}">
      ${certBadge}
      <div class="fw-bold text-dark mb-2 pe-5">${escapeHtml(i.sectionNameEn)}</div>
      <div class="text-muted small mb-2" style="white-space: pre-line;">
        <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(i.sectionDate)}
      </div>
      <div class="text-muted small">
        <i class="fas fa-user-check me-2 text-success"></i>Check-in: <span class="fw-bold">${escapeHtml(i.checkin)}</span>
      </div>
    </div>`;
  });
  historyEl.innerHTML = h || '<div class="text-center text-muted py-4">No records.</div>';
  observeFadeUps(historyEl);
}

export function loadHistory() {
  const historyEl = document.getElementById("historyList");
  if (Array.isArray(state.cachedHistory) && state.cachedHistory.length > 0) {
    renderHistoryList(state.cachedHistory);
  } else if (historyEl && !historyEl.children.length) {
    historyEl.innerHTML =
      '<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>Loading history...</div>';
  }
  callAction("getLearningHistory", [state.userEmail], {
    onSuccess: (data) => renderHistoryList(data),
    onFailure: (err) => {
      if (historyEl && (!Array.isArray(state.cachedHistory) || state.cachedHistory.length === 0)) {
        historyEl.innerHTML = `<div class="alert alert-danger d-flex justify-content-between align-items-center"><span>Failed to load history: ${escapeHtml(err?.message || "Please try again.")}</span><button type="button" class="btn btn-sm btn-outline-danger" data-action="reload-history">Retry</button></div>`;
      }
    }
  });
}

export function openHistoryDetail(sectionId) {
  if (!sectionId) return showAlert(t("trainee.err.missing_section_id"), t("common.error"));

  const userProgress = state.cachedHistory.find((h) => h.sectionId === sectionId) || {};
  document.getElementById("viewHistory")?.classList.remove("active");
  document.getElementById("viewHistoryDetail")?.classList.add("active");

  const container = document.getElementById("historyDetailsContainer");
  if (!container) return;
  container.innerHTML = `
<div class="text-center my-5">
  <i class="fas fa-spinner fa-spin fa-2x text-primary mb-3"></i>
  <p class="text-muted">Loading complete details...</p>
</div>`;

  callAction("getSectionDetails", [sectionId], {
    onSuccess: (data) => {
      if (data.error) {
        container.innerHTML = `<div class="alert alert-danger">${escapeHtml(data.error)}</div>
          <button class="btn btn-outline-secondary w-100 mt-2" data-action="back-history">Back</button>`;
        return;
      }

      let certDisplay = '<span class="text-muted">Pending</span>';
      if (userProgress.certIssued && userProgress.certIssued.toString().trim() !== "") {
        const safeCertUrl = safeHttpUrl(userProgress.certIssued);
        certDisplay = safeCertUrl
          ? `<a href="${escapeHtml(safeCertUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-warning"><i class="fas fa-download"></i> View Certificate</a>`
          : `<span class="badge bg-success">${escapeHtml(userProgress.certIssued)}</span>`;
      }

      container.innerHTML = `
  <h6 class="mb-2 text-primary fw-bold">Course Details</h6>
  <div class="card shadow-sm border-0 mb-3">
    <div class="card-body py-2">
      <h5 class="text-dark mb-1 mt-2">${escapeHtml(data.nameEn)}</h5>
      <h6 class="text-muted mb-3">${escapeHtml(data.nameVn)}</h6>
      <ul class="list-group list-group-flush">
        <li class="list-group-item px-0 py-1 border-0"><small><strong>Date:</strong> <span class="float-end text-end" style="white-space: pre-line;">${escapeHtml(data.date)}</span></small></li>
        <li class="list-group-item px-0 py-1 border-0"><small><strong>Venue:</strong> <span class="float-end">${escapeHtml(data.venue)}</span></small></li>
        <li class="list-group-item px-0 py-1 border-0"><small><strong>Room:</strong> <span class="float-end">${escapeHtml(data.roomTitle)}</span></small></li>
        <li class="list-group-item px-0 py-1 border-0"><small><strong>Status:</strong> <span class="float-end badge bg-info text-dark">${escapeHtml(data.status)}</span></small></li>
      </ul>
    </div>
  </div>
  <h6 class="mb-2 mt-4 text-success fw-bold">My Learning Progress</h6>
  <div class="card shadow-sm border-0 mb-4" style="border-left: 4px solid #198754 !important;">
    <ul class="list-group list-group-flush">
      <li class="list-group-item px-3 py-2 text-muted"><small><strong>Registered:</strong> <span class="float-end">${escapeHtml(userProgress.registeredAt || "N/A")}</span></small></li>
      <li class="list-group-item px-3 py-2"><strong>Check-in Completion:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.checkin || "0%")}</span></li>
      <li class="list-group-item px-3 py-2"><strong>Assessment Score:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.assessment || "0%")}</span></li>
      <li class="list-group-item px-3 py-2"><strong>Feedback Given:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.feedback || "0%")}</span></li>
      <li class="list-group-item px-3 py-3 bg-light"><strong>Certificate:</strong> <span class="float-end">${certDisplay}</span></li>
    </ul>
  </div>
  <button class="btn btn-light border shadow-sm w-100 py-2 text-dark fw-bold" data-action="back-history">
    <i class="fas fa-arrow-left me-2"></i> Back to History
  </button>`;
    }
  });
}

export function goBackToHistory() {
  document.getElementById("viewHistoryDetail")?.classList.remove("active");
  document.getElementById("viewHistory")?.classList.add("active");
}
