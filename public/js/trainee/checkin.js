/**
 * public/js/trainee/checkin.js
 * Active sections, check-in slots, #checkinModal & Wi-Fi IP bypass fallback (T-4).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import {
  state,
  callAction,
  ovGet,
  ovSet,
  parseDateString,
  showLoader,
  notifyToast
} from "./state.js";

let switchViewRef = null;
let revealShellRef = null;

export function configureCheckinCallbacks({ switchView, revealShell }) {
  switchViewRef = switchView;
  revealShellRef = revealShell;
}

function goView(viewId, navEl) {
  if (typeof switchViewRef === "function") switchViewRef(viewId, navEl);
}

export function renderCheckinWifiStatus() {
  const badge = document.getElementById("checkinWhitelistBadge");
  if (badge) badge.classList.toggle("d-none", !state.currentSectionCanBypassCode);
}

export function handleUniversalCheckinAction({ deferReveal = false, sectionId = "" } = {}) {
  const container = document.getElementById("activeList");
  const targetSectionId = String(sectionId || "").trim();
  if (!deferReveal) {
    goView("viewActive", document.getElementById("navActive"));
    if (container) {
      container.innerHTML = `<div class="col-12 text-center text-muted py-4"><i class="fas fa-spinner fa-spin me-2"></i>${escapeHtml(t("trainee.checkin.checking"))}</div>`;
    }
  }
  callAction("getActiveSections", [state.userEmail], {
    onSuccess: (sections) => {
      state.cachedActiveSections = Array.isArray(sections) ? sections : [];
      const explicit = targetSectionId ? state.cachedActiveSections.find((s) => String(s.sectionId) === targetSectionId) : null;
      if (explicit || state.cachedActiveSections.length === 1) {
        const only = explicit || state.cachedActiveSections[0];
        showActiveSectionDetails(only.sectionId, only.courseName);
        if (deferReveal) {
          showLoader(false);
          if (typeof revealShellRef === "function") revealShellRef();
        }
        return;
      }
      if (deferReveal) {
        showLoader(false);
        if (typeof revealShellRef === "function") revealShellRef();
        goView("viewActive", document.getElementById("navActive"));
      }
      if (state.cachedActiveSections.length > 1) {
        loadActiveSections();
        if (container) {
          const banner = document.createElement("div");
          banner.className = "col-12";
          banner.innerHTML = `<div class="alert alert-info mb-2">
            <strong>${escapeHtml(t("trainee.checkin.select_class"))}</strong>
            Bạn đang có ${state.cachedActiveSections.length} lớp học đang hoạt động bên dưới.
          </div>`;
          container.prepend(banner);
        }
        return;
      }
      if (container) {
        container.innerHTML = `<div class="col-12">
          <div class="card p-4 text-center border-0 shadow-sm">
            <h5 class="fw-bold mb-2">${escapeHtml(t("trainee.checkin.no_active"))}</h5>
            <p class="small text-muted mb-3">
              Bạn chưa có lớp học nào đang mở điểm danh.<br />
              <span class="en">You currently have no active registered classes for check-in.</span>
            </p>
            <div class="d-flex justify-content-center gap-2 flex-wrap">
              <button type="button" class="btn btn-primary btn-sm" data-action="switch-view" data-view="viewCatalog" data-nav="navCatalog">
                <i class="fas fa-book-open me-1"></i>${escapeHtml(t("trainee.checkin.go_catalog"))}
              </button>
              <button type="button" class="btn btn-outline-secondary btn-sm" data-action="switch-view" data-view="viewHistory" data-nav="navHistory">
                <i class="fas fa-history me-1"></i>${escapeHtml(t("trainee.checkin.go_history"))}
              </button>
            </div>
          </div>
        </div>`;
      }
    },
    onFailure: (err) => {
      if (deferReveal) {
        showLoader(false);
        if (typeof revealShellRef === "function") revealShellRef();
        goView("viewActive", document.getElementById("navActive"));
      }
      if (container) {
        container.innerHTML = `<div class="col-12"><div class="alert alert-danger">${escapeHtml(err?.message || "Failed to load active classes.")}</div></div>`;
      }
    }
  });
}

export function loadActiveSections() {
  const container = document.getElementById("activeList");
  if (!container) return;

  const render = (sections) => {
    const list = Array.isArray(sections) ? [...sections] : [];
    list.sort((a, b) => parseDateString(b.date) - parseDateString(a.date));
    let html = "";
    list.forEach((s) => {
      html += `
    <div class="col-md-6">
      <div class="card p-3 shadow-sm border-0 section-card" style="border-left: 5px solid #198754; cursor: pointer;" data-action="open-active-section" data-section-id="${escapeHtml(s.sectionId)}">
        <div class="fw-bold text-dark mb-2">${escapeHtml(s.courseName)}</div>
        <div class="text-muted small mb-2" style="white-space: pre-line;">
          <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(s.date)}
        </div>
        <div class="text-muted small mb-3">
          <i class="fas fa-info-circle me-2 text-info"></i>Status: <span class="badge bg-light text-dark shadow-sm">${escapeHtml(s.status)}</span>
        </div>
        <div class="text-primary small fw-bold mt-2 border-top pt-2">
          View Section Details <i class="fas fa-arrow-right float-end mt-1"></i>
        </div>
      </div>
    </div>`;
    });
    container.innerHTML =
      html || '<div class="col-12 text-center py-5">No active courses found.</div>';
  };

  if (state.cachedActiveSections) {
    render(state.cachedActiveSections);
    callAction("getActiveSections", [state.userEmail], {
      onSuccess: (sections) => {
        state.cachedActiveSections = sections;
        render(sections);
      }
    });
  } else {
    container.innerHTML =
      '<div class="col-12 text-center text-muted"><i class="fas fa-spinner fa-spin"></i> Checking your courses...</div>';
    callAction("getActiveSections", [state.userEmail], {
      onSuccess: (sections) => {
        state.cachedActiveSections = sections;
        render(sections);
      }
    });
  }
}

export function showActiveSectionDetails(sectionId, courseName) {
  state.currentActiveSectionId = sectionId;
  const resolvedCourseName =
    courseName ||
    (Array.isArray(state.cachedActiveSections)
      ? state.cachedActiveSections.find((item) => item.sectionId === sectionId)?.courseName
      : "") ||
    "Course";

  document.querySelectorAll(".view-pane").forEach((v) => v.classList.remove("active"));
  document.getElementById("viewActiveDetail")?.classList.add("active");

  const container = document.getElementById("activeDetailsContainer");
  if (!container) return;

  container.innerHTML = `
<h5 class="fw-bold mb-3 text-dark">${escapeHtml(resolvedCourseName)}</h5>
<div class="card mt-2 mb-3 border-0 shadow-sm" style="border-radius: 16px;">
  <div class="card-header bg-white fw-bold d-flex align-items-center justify-content-between gap-2" style="border-radius: 16px 16px 0 0; border-bottom: 2px solid #f8f9fa;">
    <span><i class="fas fa-calendar-check text-primary me-2"></i><span data-i18n="trainee.checkin.card_title">${escapeHtml(t("trainee.checkin.card_title"))}</span></span>
    <span id="checkinWhitelistBadge" class="badge bg-success text-nowrap d-none"><i class="fas fa-wifi me-1"></i>Whitelist</span>
  </div>
  <div class="card-body p-0">
    <div id="checkinSlotsContainer" class="p-4 text-center text-muted">
      <div class="spinner-border spinner-border-sm text-primary" role="status"></div>
      <span class="ms-2" data-i18n="trainee.checkin.loading_slots">${escapeHtml(t("trainee.checkin.loading_slots"))}</span>
    </div>
  </div>
</div>
<button class="btn btn-info text-white border-0 shadow-sm w-100 py-2 fw-bold mb-3" style="border-radius: 10px;" data-action="view-active-forms" data-section-id="${escapeHtml(sectionId)}">
  <i class="fas fa-clipboard-list me-2"></i><span data-i18n="trainee.checkin.view_active_forms">${escapeHtml(t("trainee.checkin.view_active_forms"))}</span>
</button>
<button class="btn btn-light border shadow-sm w-100 py-2 text-dark fw-bold" style="border-radius: 10px;" data-action="switch-view" data-view="viewActive" data-nav="navActive">
  <i class="fas fa-arrow-left me-2"></i><span data-i18n="trainee.checkin.back_active">${escapeHtml(t("trainee.checkin.back_active"))}</span>
</button>`;

  loadCheckinSlots(sectionId);
}

export function loadCheckinSlots(sectionId, bypassCache = false, onDone = null) {
  state.currentActiveSectionId = sectionId;
  const activeSecEl = document.getElementById("activeSectionId");
  if (activeSecEl) activeSecEl.value = sectionId;
  const container = document.getElementById("checkinSlotsContainer");

  if (container) {
    container.innerHTML = `<div class="p-4 text-center text-muted"><div class="spinner-border spinner-border-sm text-primary"></div><span class="ms-2" data-i18n="trainee.checkin.loading_slots">${escapeHtml(t("trainee.checkin.loading_slots"))}</span></div>`;
  }

  callAction("fetchCheckinDataForSection", [sectionId, bypassCache], {
    onSuccess: (rawStringData) => {
      try {
        processDataAppSide(rawStringData, sectionId);
        if (typeof onDone === "function") onDone(true);
      } catch (err) {
        if (typeof onDone === "function") onDone(false);
        throw err;
      }
    },
    onFailure: (err) => {
      if (container) {
        container.innerHTML = `<div class="p-4 text-danger"><i class="fas fa-exclamation-triangle"></i> ${escapeHtml(err.message)}</div>`;
      }
      if (typeof onDone === "function") onDone(false);
    }
  });
}

function extractTime(raw) {
  if (!raw) return null;
  const str = String(raw).trim();
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
    return str.length === 5 ? `${str}:00` : str;
  }
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d.toTimeString().split(" ")[0];
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(str)) return str.split(" ")[1];
  if (str.includes(":")) {
    return str.includes("T") ? str.split("T")[1].split(".")[0].split("Z")[0] : str;
  }
  return null;
}

export function processDataAppSide(rawStringData, sectionId) {
  if (!rawStringData) {
    state.currentSectionCanBypassCode = false;
    state.currentSectionBypassReason = null;
    state.currentSectionBypassEligible = false;
    state.currentSectionDetectedIp = "";
    renderCheckinWifiStatus();
    renderSlotsUI([]);
    return;
  }

  const parsed = JSON.parse(rawStringData);
  state.currentSectionCanBypassCode = Boolean(parsed.canBypassCode);
  state.currentSectionBypassReason = parsed.bypassReason || null;
  state.currentSectionBypassEligible = Boolean(
    parsed.sectionBypassEligible || parsed.canBypassCode
  );
  state.currentSectionDetectedIp = String(parsed.clientIp || "").trim();
  renderCheckinWifiStatus();

  const plansArray = Array.isArray(parsed.plans) ? parsed.plans : [];
  const logsArray = Array.isArray(parsed.logs) ? parsed.logs : [];
  if (plansArray.length === 0) {
    renderSlotsUI([]);
    return;
  }

  const targetEmail = state.userEmail.toLowerCase().trim();
  const checkedInSlotIds = new Set();
  logsArray.forEach((row) => {
    if (String(row["trainee id"] || "").toLowerCase().trim() === targetEmail) {
      checkedInSlotIds.add(String(row["checkin slot id"]).trim());
    }
  });
  plansArray.forEach((p) => {
    const sid = String(p["checkin slot id"]).trim();
    if (ovGet(`pdc_ov_ci_${sectionId}_${sid}`)) checkedInSlotIds.add(sid);
  });

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const currentTimeStr = now.toTimeString().split(" ")[0];

  const uiSlots = plansArray.map((row) => {
    const slotId = String(row["checkin slot id"]).trim();
    const type = String(row["checkin type"] || "Flexible Check-In").trim();
    const rawDate = row["checkin date"];
    let slotDateStr = "";
    let displayDate = "";

    if (rawDate && String(rawDate).trim() !== "") {
      const strVal = String(rawDate).trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(strVal)) {
        const [y, m, d] = strVal.substring(0, 10).split("-");
        slotDateStr = `${y}-${m}-${d}`;
        displayDate = `${d}/${m}/${y}`;
      } else if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(strVal)) {
        const [dRaw, mRaw, y] = strVal.split(" ")[0].split("/");
        const d = dRaw.padStart(2, "0");
        const m = mRaw.padStart(2, "0");
        slotDateStr = `${y}-${m}-${d}`;
        displayDate = `${d}/${m}/${y}`;
      } else {
        const d = new Date(strVal);
        if (!isNaN(d.getTime())) {
          const day = String(d.getDate()).padStart(2, "0");
          const month = String(d.getMonth() + 1).padStart(2, "0");
          const year = d.getFullYear();
          slotDateStr = `${year}-${month}-${day}`;
          displayDate = `${day}/${month}/${year}`;
        }
      }
    }

    const fromTime = extractTime(row["checkin valid from"]) || "00:00:00";
    const toTime = extractTime(row["checkin valid to"]) || "23:59:59";
    let status = "Pending";
    if (checkedInSlotIds.has(slotId)) {
      status = "Checked";
    } else if (slotDateStr && slotDateStr < todayStr) {
      status = "Missed";
    } else if (slotDateStr === todayStr && type === "Scheduled Check-In" && currentTimeStr > toTime) {
      status = "Missed";
    }

    return {
      slotId,
      date: displayDate || "No Date",
      sortDate: slotDateStr || "9999-12-31",
      sortTime: fromTime,
      type,
      timeWindow:
        type === "Scheduled Check-In"
          ? `${fromTime.slice(0, 5)} - ${toTime.slice(0, 5)}`
          : "All Day",
      status,
      isClickable:
        status === "Pending" &&
        slotDateStr === todayStr &&
        (type === "Flexible Check-In" || (currentTimeStr >= fromTime && currentTimeStr <= toTime))
    };
  });

  uiSlots.sort((a, b) =>
    a.sortDate !== b.sortDate
      ? a.sortDate < b.sortDate
        ? -1
        : 1
      : a.sortTime < b.sortTime
        ? -1
        : a.sortTime > b.sortTime
          ? 1
          : 0
  );

  renderSlotsUI(uiSlots);
}

export function renderSlotsUI(slots) {
  const container = document.getElementById("checkinSlotsContainer");
  if (!container) return;

  if (!slots || slots.length === 0) {
    container.innerHTML = `<div class="p-3 text-center text-muted" data-i18n="trainee.checkin.no_slots">${escapeHtml(t("trainee.checkin.no_slots"))}</div>`;
    return;
  }

  let html = '<ul class="list-group list-group-flush">';
  slots.forEach((slot) => {
    const badgeHtml =
      slot.status === "Checked"
        ? `<span class="badge bg-success"><i class="fas fa-check me-1"></i><span data-i18n="trainee.checkin.status_checked">${escapeHtml(t("trainee.checkin.status_checked"))}</span></span>`
        : slot.status === "Missed"
          ? `<span class="badge bg-danger"><i class="fas fa-times me-1"></i><span data-i18n="trainee.checkin.status_missed">${escapeHtml(t("trainee.checkin.status_missed"))}</span></span>`
          : slot.status === "Upcoming"
            ? `<span class="badge bg-info text-dark"><i class="far fa-clock me-1"></i><span data-i18n="trainee.checkin.status_upcoming">${escapeHtml(t("trainee.checkin.status_upcoming"))}</span></span>`
            : `<span class="badge bg-warning text-dark"><i class="fas fa-hourglass-half me-1"></i><span data-i18n="trainee.checkin.status_pending">${escapeHtml(t("trainee.checkin.status_pending"))}</span></span>`;

    let btnHtml = "";
    if (slot.status === "Pending") {
      if (slot.isClickable) {
        btnHtml = state.currentSectionCanBypassCode
          ? `<button type="button" class="btn btn-sm btn-success mt-2 w-100 fw-semibold" data-action="bypass-checkin" data-slot-id="${escapeHtml(slot.slotId)}"><i class="fas fa-wifi me-1"></i><span data-i18n="trainee.checkin.wifi_btn">${escapeHtml(t("trainee.checkin.wifi_btn"))}</span></button>`
          : `<button type="button" class="btn btn-sm btn-outline-primary mt-2 w-100" data-action="open-checkin-modal" data-slot-id="${escapeHtml(slot.slotId)}"><span data-i18n="trainee.checkin.btn_now">${escapeHtml(t("trainee.checkin.btn_now"))}</span></button>`;
      } else {
        btnHtml = `<button class="btn btn-sm btn-light text-muted mt-2 w-100" disabled><span data-i18n="trainee.checkin.not_active_yet">${escapeHtml(t("trainee.checkin.not_active_yet"))}</span></button>`;
      }
    }

    const typeLower = String(slot.type || "").toLowerCase().trim();
    const typeHtml =
      typeLower === "scheduled check-in"
        ? `<span data-i18n="trainee.checkin.type_scheduled">${escapeHtml(t("trainee.checkin.type_scheduled"))}</span>`
        : typeLower === "flexible check-in"
          ? `<span data-i18n="trainee.checkin.type_flexible">${escapeHtml(t("trainee.checkin.type_flexible"))}</span>`
          : escapeHtml(slot.type);
    const timeWindowHtml =
      slot.timeWindow === "All Day"
        ? `<span data-i18n="trainee.checkin.all_day">${escapeHtml(t("trainee.checkin.all_day"))}</span>`
        : escapeHtml(slot.timeWindow);

    html += `
  <li class="list-group-item px-3 py-3" data-slot-id="${escapeHtml(slot.slotId)}">
    <div class="d-flex justify-content-between align-items-start mb-1">
      <div>
        <h6 class="mb-0 fw-bold">${escapeHtml(slot.date)}</h6>
        <small class="text-muted"><i class="far fa-clock me-1"></i>${timeWindowHtml} (${typeHtml})</small>
      </div>
      <div>${badgeHtml}</div>
    </div>
    ${btnHtml}
  </li>`;
  });
  html += "</ul>";
  container.innerHTML = html;
  container.classList.remove("p-3", "text-center");
}

export function markSlotAsChecked(slotId) {
  const sectionId = document.getElementById("activeSectionId")?.value || "";
  if (sectionId) ovSet(`pdc_ov_ci_${sectionId}_${slotId}`);

  const li = document.querySelector(`[data-slot-id="${slotId}"]`);
  if (!li) return;
  const badgeEl = li.querySelector(".badge");
  if (badgeEl) {
    badgeEl.className = "badge bg-success";
    badgeEl.innerHTML = `<i class="fas fa-check me-1"></i><span data-i18n="trainee.checkin.status_checked">${escapeHtml(t("trainee.checkin.status_checked"))}</span>`;
  }
  li.querySelector("button")?.remove();
}

export function openCheckinModal(slotId) {
  state.pendingCheckinSlotId = slotId;
  const pendingEl = document.getElementById("pendingSlotId");
  if (pendingEl) pendingEl.value = slotId;
  const inputEl = document.getElementById("inputCheckinCode");
  if (inputEl) inputEl.value = "";
  const errorMsg = document.getElementById("checkinErrorMsg");
  if (errorMsg) {
    errorMsg.style.display = "none";
    errorMsg.innerText = "";
  }
  const successBanner = document.getElementById("checkinSuccessBanner");
  if (successBanner) {
    successBanner.style.display = "none";
    successBanner.innerText = "";
  }

  if (inputEl && !inputEl.dataset.listenerAdded) {
    inputEl.addEventListener("input", function () {
      this.value = this.value.replace(/\D/g, "").slice(0, 6);
      const err = document.getElementById("checkinErrorMsg");
      if (err) err.style.display = "none";
    });
    inputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCheckin();
      }
    });
    inputEl.dataset.listenerAdded = "true";
  }

  const modalEl = document.getElementById("checkinModal");
  if (modalEl) {
    state.checkinModalHandle = mountExistingModal(modalEl, {
      closeOnBackdrop: true,
      closeOnEsc: true,
      onClose: () => {
        state.checkinModalHandle = null;
      }
    });
  }
}

export function submitCheckin() {
  const codeInput = (document.getElementById("inputCheckinCode")?.value || "").trim();
  const sectionId = document.getElementById("activeSectionId")?.value || "";
  const slotId = document.getElementById("pendingSlotId")?.value || "";
  const errorMsg = document.getElementById("checkinErrorMsg");
  const btn = document.getElementById("btnSubmitCheckin");

  if (!codeInput) {
    if (errorMsg) {
      errorMsg.innerText = t("trainee.err.enter_checkin_code");
      errorMsg.style.display = "block";
    }
    return;
  }
  if (!/^\d{6}$/.test(codeInput)) {
    if (errorMsg) {
      errorMsg.innerText = t("trainee.err.checkin_6_digits");
      errorMsg.style.display = "block";
    }
    return;
  }

  if (errorMsg) errorMsg.style.display = "none";
  if (btn) {
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Verifying...';
    btn.disabled = true;
  }

  callAction("processCheckIn", [state.userEmail, sectionId, codeInput, slotId], {
    onSuccess: () => {
      if (btn) {
        btn.innerHTML = "Confirm Check-in";
        btn.disabled = false;
      }
      markSlotAsChecked(slotId);
      state.checkinModalHandle?.close();
      notifyToast(t("trainee.msg.checkin_success"), "success");
      setTimeout(() => loadCheckinSlots(sectionId, true), 1500);
    },
    onFailure: (err) => {
      if (errorMsg) {
        errorMsg.innerText = err.message || t("trainee.err.checkin_failed");
        errorMsg.style.display = "block";
      }
      if (btn) {
        btn.innerHTML = "Confirm Check-in";
        btn.disabled = false;
      }
    }
  });
}

export function submitDirectBypassCheckin(slotId, btn) {
  const sectionId =
    document.getElementById("activeSectionId")?.value || state.currentActiveSectionId || "";
  if (!sectionId || !slotId) return;

  const originalHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>${escapeHtml(t("common.please_wait"))}`;
    btn.disabled = true;
  }

  callAction("processCheckIn", [state.userEmail, sectionId, "", slotId], {
    onSuccess: () => {
      markSlotAsChecked(slotId);
      notifyToast(t("trainee.msg.checkin_success"), "success");
      setTimeout(() => loadCheckinSlots(sectionId, true), 1500);
    },
    onFailure: (err) => {
      if (btn) {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
      }
      const errMsg = String(err?.message || "");
      const payloadStatus = String(err?.payload?.status || "");
      const needsCodeFallback =
        payloadStatus === "Incorrect Code" ||
        errMsg.toLowerCase().includes("check-in code");

      if (needsCodeFallback) {
        state.currentSectionCanBypassCode = false;
        state.currentSectionBypassReason = "ip_not_whitelisted";
        renderCheckinWifiStatus();
        if (btn) {
          btn.className = "btn btn-sm btn-outline-primary mt-2 w-100";
          btn.innerHTML = `<span data-i18n="trainee.checkin.btn_now">${escapeHtml(t("trainee.checkin.btn_now"))}</span>`;
          btn.setAttribute("data-action", "open-checkin-modal");
          btn.setAttribute("data-slot-id", slotId);
        }
        notifyToast(t("trainee.checkin.wifi_fallback"), "info");
        openCheckinModal(slotId);
        return;
      }

      notifyToast(errMsg || t("trainee.err.checkin_failed"), "error");
    }
  });
}
