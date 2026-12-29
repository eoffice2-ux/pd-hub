/**
 * public/js/report/sections-table.js
 * Report section cards, filters, #classDetailModal, tab tables, sorting & #checkinQrModal.
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { generateQrSvg } from "/js/shared/qr.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal, closeModalByElement } from "/js/shared/ui/modal-engine.js";
import { showTab } from "/js/shared/ui/tabs.js";
import {
  reportState,
  escapeHTML,
  canManageIpWhitelist,
  showLoader,
  getTraineeDisplayName,
  getSortIcon,
  parseDate,
  formatTimestampDisplay,
  reportGet
} from "./state.js";

export async function loadReportData(retriedCookie = false, loadingText = "Đang tải danh sách lớp học...") {
  showLoader(true, loadingText || "Đang tải danh sách lớp học...");
  try {
    const json = await reportGet("/api/report/report-data", {
      headers: retriedCookie ? {} : undefined
    });
    reportState.allSectionsData = json.data || [];
    if (json.permissions) reportState.livePermissions = json.permissions;
    const bizBtn = document.getElementById("btnOpenBusinessRoles");
    if (bizBtn) bizBtn.classList.toggle("hidden", !reportState.livePermissions.assign_business_roles);
    const ipwlBtn = document.getElementById("btnOpenIpWhitelist");
    if (ipwlBtn) ipwlBtn.classList.toggle("hidden", !canManageIpWhitelist());
    renderCards();
  } catch (err) {
    const grid = document.getElementById("cardsGrid");
    if (grid) {
      grid.innerHTML = `<div class="col-12"><div class="alert alert-danger">${escapeHtml(err.message || "Không thể tải dữ liệu báo cáo.")}</div></div>`;
    }
  } finally {
    showLoader(false);
  }
}

export function renderCards() {
  const container = document.getElementById("cardsGrid");
  const label = document.getElementById("totalClassesLabel");
  if (!container || !label) return;

  let filtered = [...reportState.allSectionsData];
  if (reportState.currentFilter === "open") {
    filtered = filtered.filter((s) => {
      const st = String(s.status).toLowerCase();
      return (st.includes("open") || st.includes("đang mở") || st.includes("in progress")) && st !== "registration closed";
    });
  } else if (reportState.currentFilter === "closed") {
    filtered = filtered.filter((s) => {
      const st = String(s.status).toLowerCase();
      return st.includes("completed") || st.includes("hoan thanh") || st === "closed" || st === "registration closed";
    });
  }

  const searchName = (document.getElementById("filterCourseName")?.value || "").toLowerCase().trim();
  const fromDate = document.getElementById("filterDateFrom")?.value;
  const toDate = document.getElementById("filterDateTo")?.value;
  const fromMs = fromDate ? new Date(fromDate).getTime() : 0;
  const toMs = toDate ? new Date(toDate).getTime() + 86399999 : Infinity;
  let hasUnparseableDates = false;

  if (searchName || fromDate || toDate) {
    filtered = filtered.filter((s) => {
      if (searchName) {
        const hay = `${s.courseName || ""} ${s.sectionId || ""} ${s.sectionDate || ""} ${s.venue || ""}`.toLowerCase();
        if (!hay.includes(searchName)) return false;
      }
      if (fromMs > 0 || toMs < Infinity) {
        const sMs = parseDate(s.dateStart || s.sectionDate || "");
        if (sMs > 0) {
          if (sMs < fromMs || sMs > toMs) return false;
        } else {
          hasUnparseableDates = true;
          if (fromMs > 0) return false;
        }
      }
      return true;
    });
  }

  document.getElementById("dateFilterWarn")?.classList.toggle("hidden", !(hasUnparseableDates && (fromMs > 0 || toMs < Infinity)));

  const sortMode = document.getElementById("sortSections")?.value || "newest";
  filtered.sort((a, b) => {
    if (sortMode === "name_asc") return String(a.courseName || "").localeCompare(String(b.courseName || ""));
    if (sortMode === "reg_desc") return (b.registeredCount || 0) - (a.registeredCount || 0);
    if (sortMode === "checkin_desc") return (b.checkinRate || 0) - (a.checkinRate || 0);
    const dateA = parseDate(a.dateStart || a.sectionDate || "") || Number(a.checkinEndTimestamp) || 0;
    const dateB = parseDate(b.dateStart || b.sectionDate || "") || Number(b.checkinEndTimestamp) || 0;
    if (dateA <= 0 && dateB <= 0) return String(a.sectionId || "").localeCompare(String(b.sectionId || ""));
    if (dateA <= 0) return 1;
    if (dateB <= 0) return -1;
    return sortMode === "oldest" ? dateA - dateB : dateB - dateA;
  });

  label.innerText = `Tìm thấy ${filtered.length} lớp học`;
  if (filtered.length === 0) {
    container.innerHTML = `<div class="col-12"><div class="empty">Không tìm thấy lớp học nào phù hợp.</div></div>`;
    return;
  }

  container.innerHTML = filtered
    .map((sec) => {
      const regCount = sec.registeredCount || 0;
      const checkinPercent = regCount > 0 ? Math.round(((sec.checkinCount || 0) / regCount) * 100) : 0;
      const feedbackPercent = regCount > 0 ? Math.round(((sec.feedbackCount || 0) / regCount) * 100) : 0;
      const checkinRateLabel = sec.checkinRate === null ? `— (${sec.checkinCount || 0}/0)` : `${checkinPercent}% (${sec.checkinCount || 0}/${regCount})`;
      const feedbackRateLabel = sec.feedbackRate === null ? `— (${sec.feedbackCount || 0}/0)` : `${feedbackPercent}% (${sec.feedbackCount || 0}/${regCount})`;
      const stBadge = String(sec.status).toLowerCase();
      const isOpen = (stBadge.includes("open") || stBadge.includes("đang mở") || stBadge.includes("in progress")) && stBadge !== "registration closed";
      return `
    <div class="col-lg-4 col-md-6 col-sm-12">
      <div class="card class-card" data-action="open-class-detail" data-section-id="${escapeHTML(sec.sectionId)}">
        <div class="d-flex justify-content-between align-items-start mb-2">
          <span class="badge ${isOpen ? "badge-open" : "badge-closed"}">${escapeHTML(sec.status)}</span>
          <small class="text-muted fw-bold">${escapeHTML(sec.sectionId)}</small>
        </div>
        <h5 class="class-title">${escapeHTML(sec.courseName)}</h5>
        <div class="class-info-item"><i class="far fa-clock"></i><span>${escapeHTML(sec.sectionDate || "Chưa xếp lịch")}</span></div>
        <div class="class-info-item"><i class="fas fa-map-marker-alt"></i><span>${escapeHTML(sec.venue || "N/A")}</span></div>
        <div class="rate-section">
          <div class="rate-label"><span>Học viên đăng ký:</span><span class="text-dark fw-bold">${regCount}</span></div>
          <div class="rate-label"><span>Tỉ lệ điểm danh:</span><span class="text-primary fw-bold">${checkinRateLabel}</span></div>
          <div class="progress"><div class="progress-bar progress-bar-checkin" style="width: ${checkinPercent}%"></div></div>
          <div class="rate-label"><span>Tỉ lệ feedback:</span><span class="text-info fw-bold">${feedbackRateLabel}</span></div>
          <div class="progress mb-0"><div class="progress-bar progress-bar-feedback" style="width: ${feedbackPercent}%"></div></div>
        </div>
      </div>
    </div>`;
    })
    .join("");
}

export function filterSections(mode) {
  reportState.currentFilter = mode;
  document.getElementById("btnFilterAll")?.classList.toggle("active", mode === "all");
  document.getElementById("btnFilterOpen")?.classList.toggle("active", mode === "open");
  document.getElementById("btnFilterClosed")?.classList.toggle("active", mode === "closed");
  renderCards();
}

export function clearReportFilters() {
  const courseInput = document.getElementById("filterCourseName");
  const dateFrom = document.getElementById("filterDateFrom");
  const dateTo = document.getElementById("filterDateTo");
  const sortSel = document.getElementById("sortSections");
  if (courseInput) courseInput.value = "";
  if (dateFrom) dateFrom.value = "";
  if (dateTo) dateTo.value = "";
  if (sortSel) sortSel.value = "newest";
  filterSections("all");
}

export function applyStaffToolbarPermissions(sec) {
  const toolbar = document.getElementById("staffOpsToolbar");
  const btnProfileReg = document.getElementById("btnStaffProfileReg");
  const btnCheckin = document.getElementById("btnStaffAssistedCheckin");
  const btnReminder = document.getElementById("btnStaffFeedbackReminder");
  const badge = document.getElementById("modalLastRemindedBadge");
  const canProfile = Boolean(reportState.livePermissions.classroom_profile_register);
  const canCheckin = Boolean(reportState.livePermissions.classroom_checkin_reminder);

  if (btnProfileReg) btnProfileReg.classList.toggle("hidden", !canProfile);
  if (btnCheckin) btnCheckin.classList.toggle("hidden", !canCheckin);
  if (btnReminder) btnReminder.classList.toggle("hidden", !canCheckin);
  if (toolbar) toolbar.classList.toggle("hidden", !canProfile && !canCheckin);

  if (badge) {
    if (sec?.lastRemindedAt) {
      const formatted = formatVnDateTime(sec.lastRemindedAt) || String(sec.lastRemindedAt);
      badge.textContent = `Đã nhắc lúc ${formatted}`;
      badge.classList.remove("hidden");
    } else {
      badge.textContent = "";
      badge.classList.add("hidden");
    }
  }
}

export function openClassDetail(sectionId) {
  const sec = reportState.allSectionsData.find((s) => s.sectionId === sectionId);
  if (!sec) return;
  reportState.currentModalSection = sec;

  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };
  setText("modalClassTitle", sec.courseName);
  setText("modalClassObjectives", sec.courseObjectives || "Nội dung/Mục tiêu chưa được cập nhật.");
  setText("modalClassId", sec.sectionId);
  setText("modalClassDate", sec.sectionDate || "N/A");
  setText("modalClassVenue", sec.venue || "N/A");
  setText("modalClassRegCount", sec.registeredCount);
  setText("modalClassFbCount", sec.feedbackCount);

  applyStaffToolbarPermissions(sec);

  const reportEmailSwitch = document.getElementById("reportShowEmail");
  if (reportEmailSwitch) reportEmailSwitch.checked = false;
  reportState.currentSessionLoggedReveals.clear();

  renderModalTrainees(sec);

  const firstTab = document.querySelector("#detailTabs button:first-child");
  if (firstTab) showTab(firstTab);

  mountExistingModal(document.getElementById("classDetailModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export function sortRegTab(column) {
  const st = reportState.regSort;
  if (st.column === column) st.asc = !st.asc;
  else {
    st.column = column;
    st.asc = column === "name" || column === "index";
  }
  renderRegTab();
}

export function sortCheckinTab(column) {
  const st = reportState.checkinSort;
  if (st.column === column) st.asc = !st.asc;
  else {
    st.column = column;
    st.asc = column === "name" || column === "index";
  }
  renderCheckinTab();
}

export function sortFeedbackTab(column) {
  const st = reportState.feedbackSort;
  if (st.column === column) st.asc = !st.asc;
  else {
    st.column = column;
    st.asc = column === "name" || column === "index";
  }
  renderFeedbackTab();
}

export function renderRegTab() {
  const trainees = [...reportState.currentTrainees].filter(
    (tr) => String(tr.registrationStatus || "").trim().toLowerCase() !== "withdrawn"
  );
  const canRemove = Boolean(reportState.livePermissions.classroom_profile_register);
  const st = reportState.regSort;

  trainees.sort((a, b) => {
    let valA, valB;
    if (st.column === "index") { valA = a.originalIndex; valB = b.originalIndex; }
    else if (st.column === "name") { valA = String(a.name || "").trim().toLowerCase(); valB = String(b.name || "").trim().toLowerCase(); }
    else { valA = parseDate(a.registeredAt || ""); valB = parseDate(b.registeredAt || ""); }
    return valA < valB ? (st.asc ? -1 : 1) : valA > valB ? (st.asc ? 1 : -1) : 0;
  });

  const headerEl = document.getElementById("tableRegHeader");
  if (headerEl) {
    headerEl.innerHTML = `
      <th style="width: 70px; cursor: pointer; user-select: none;" data-action="sort-reg" data-column="index">STT ${getSortIcon("index", st)}</th>
      <th style="cursor: pointer; user-select: none;" data-action="sort-reg" data-column="name">${t("report.tbl.trainee")} ${getSortIcon("name", st)}</th>
      <th style="cursor: pointer; user-select: none;" data-action="sort-reg" data-column="registeredAt">${t("report.tbl.registered_at")} ${getSortIcon("registeredAt", st)}</th>
      ${canRemove ? `<th style="width: 96px;" class="text-end">${t("report.reg.actions")}</th>` : ""}
    `;
  }

  const body = document.getElementById("tableRegBody");
  if (!body) return;
  if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${canRemove ? 4 : 3}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
    return;
  }
  body.innerHTML = trainees
    .map(
      (tr, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>
        <div><b>${escapeHTML(getTraineeDisplayName(tr))}</b></div>
        <small class="text-secondary" style="font-size: 11px;">${escapeHTML(tr.email)}</small>
      </td>
      <td class="text-secondary">${escapeHTML(formatTimestampDisplay(tr.registeredAt))}</td>
      ${canRemove ? `<td class="text-end"><button type="button" class="btn btn-outline-danger btn-sm btn-remove-reg" data-action="open-remove-reg" data-remove-email="${escapeHTML(tr.email)}" data-remove-name="${escapeHTML(getTraineeDisplayName(tr))}" title="${escapeHTML(t("report.reg.remove_btn"))}"><i class="fas fa-trash-alt"></i></button></td>` : ""}
    </tr>`
    )
    .join("");
}

export function renderCheckinTab() {
  const trainees = [...reportState.currentTrainees];
  const slots = reportState.currentSlots;
  const st = reportState.checkinSort;

  trainees.sort((a, b) => {
    let valA, valB;
    if (st.column === "index") { valA = a.originalIndex; valB = b.originalIndex; }
    else if (st.column === "name") { valA = String(a.name || "").trim().toLowerCase(); valB = String(b.name || "").trim().toLowerCase(); }
    else if (st.column === "rate") { valA = a.checkinCompletionRate; valB = b.checkinCompletionRate; }
    else { valA = a.latestCheckinMs; valB = b.latestCheckinMs; }
    return valA < valB ? (st.asc ? -1 : 1) : valA > valB ? (st.asc ? 1 : -1) : 0;
  });

  const headerEl = document.getElementById("tableCheckinHeader");
  const body = document.getElementById("tableCheckinBody");
  if (!headerEl || !body) return;

  if (slots.length === 0) {
    headerEl.innerHTML = `<tr><th>STT</th><th>Học viên</th><th class="text-center">Trạng thái</th></tr>`;
    body.innerHTML = `<tr><td colspan="3" class="text-center text-muted">Lớp học này chưa cấu hình buổi điểm danh.</td></tr>`;
    return;
  }

  const slotHeaders = slots
    .map((s, idx) => {
      const displayDate = formatTimestampDisplay(s.dateStr).split(" ")[0] || "Ca";
      return `<th class="text-center" style="font-size: 11px; white-space: nowrap;">Ca ${idx + 1}<br><span class="fw-normal text-muted" style="font-size: 10px;">${escapeHTML(displayDate)}</span></th>`;
    })
    .join("");
  headerEl.innerHTML = `
    <th style="width: 70px; cursor: pointer; user-select: none;" data-action="sort-checkin" data-column="index">STT ${getSortIcon("index", st)}</th>
    <th style="cursor: pointer; user-select: none;" data-action="sort-checkin" data-column="name">Họ tên / Email ${getSortIcon("name", st)}</th>
    ${slotHeaders}
    <th class="text-center" style="cursor: pointer; user-select: none;" data-action="sort-checkin" data-column="latestTime">Cập nhật lúc ${getSortIcon("latestTime", st)}</th>
    <th class="text-center" style="cursor: pointer; user-select: none;" data-action="sort-checkin" data-column="rate">Tỉ lệ hoàn thành ${getSortIcon("rate", st)}</th>
  `;

  if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${slots.length + 4}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
    return;
  }
  body.innerHTML = trainees
    .map((tr, idx) => {
      const starCells = tr.checkinStatus
        .map((c) => {
          const icon =
            c.status === "checked"
              ? `<i class="fas fa-check-circle text-success" title="Có mặt lúc: ${escapeHTML(formatTimestampDisplay(c.timestamp))}"></i>`
              : c.status === "absent"
                ? `<i class="fas fa-times-circle text-danger" title="Vắng mặt"></i>`
                : `<i class="fas fa-minus-circle text-muted" title="Chưa diễn ra"></i>`;
          return `<td class="text-center"><div class="star-indicator">${icon}</div></td>`;
        })
        .join("");
      const rate = Math.round(tr.checkinCompletionRate * 100);
      const rateClass = rate === 100 ? "text-success" : rate > 0 ? "text-primary" : "text-danger";
      const doneSlots = tr.checkinStatus.filter((s) => s.status === "checked").length;
      return `
      <tr>
        <td>${idx + 1}</td>
        <td><div><b>${escapeHTML(getTraineeDisplayName(tr))}</b></div><small class="text-secondary" style="font-size: 11px;">${escapeHTML(tr.email)}</small></td>
        ${starCells}
        <td class="text-center text-secondary small" style="font-size: 11px;">${escapeHTML(formatTimestampDisplay(tr.latestCheckinStr))}</td>
        <td class="text-center fw-bold ${rateClass}">${rate}% (${doneSlots}/${slots.length})</td>
      </tr>`;
    })
    .join("");
}

export function renderFeedbackTab() {
  const trainees = [...reportState.currentTrainees];
  const mappings = reportState.currentMappings;
  const st = reportState.feedbackSort;

  trainees.sort((a, b) => {
    let valA, valB;
    if (st.column === "index") { valA = a.originalIndex; valB = b.originalIndex; }
    else if (st.column === "name") { valA = String(a.name || "").trim().toLowerCase(); valB = String(b.name || "").trim().toLowerCase(); }
    else if (st.column === "rate") { valA = a.feedbackCompletionRate; valB = b.feedbackCompletionRate; }
    else { valA = a.latestFeedbackMs; valB = b.latestFeedbackMs; }
    return valA < valB ? (st.asc ? -1 : 1) : valA > valB ? (st.asc ? 1 : -1) : 0;
  });

  const headerEl = document.getElementById("tableFeedbackHeader");
  const body = document.getElementById("tableFeedbackBody");
  if (!headerEl || !body) return;

  if (mappings.length === 0) {
    headerEl.innerHTML = `<tr><th>STT</th><th>Học viên</th><th class="text-center">Trạng thái</th></tr>`;
    body.innerHTML = `<tr><td colspan="3" class="text-center text-muted">Lớp học này chưa cấu hình đợt khảo sát.</td></tr>`;
    return;
  }

  const mappingHeaders = mappings
    .map((m, idx) => {
      const rawTitle = m.formTitle || "Khảo sát";
      const shortTitle = rawTitle.length > 15 ? rawTitle.slice(0, 15) + "..." : rawTitle;
      return `<th class="text-center" style="font-size: 11px; white-space: nowrap;">Đợt ${idx + 1}<br><span class="fw-normal text-muted" style="font-size: 10px;" title="${escapeHTML(rawTitle)}">${escapeHTML(shortTitle)}</span></th>`;
    })
    .join("");
  headerEl.innerHTML = `
    <th style="width: 70px; cursor: pointer; user-select: none;" data-action="sort-feedback" data-column="index">STT ${getSortIcon("index", st)}</th>
    <th style="cursor: pointer; user-select: none;" data-action="sort-feedback" data-column="name">Họ tên / Email ${getSortIcon("name", st)}</th>
    ${mappingHeaders}
    <th class="text-center" style="cursor: pointer; user-select: none;" data-action="sort-feedback" data-column="latestTime">Cập nhật lúc ${getSortIcon("latestTime", st)}</th>
    <th class="text-center" style="cursor: pointer; user-select: none;" data-action="sort-feedback" data-column="rate">Tỉ lệ hoàn thành ${getSortIcon("rate", st)}</th>
  `;

  if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${mappings.length + 4}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
    return;
  }
  body.innerHTML = trainees
    .map((tr, idx) => {
      const starCells = tr.feedbackStatus
        .map((f) => {
          const icon =
            f.status === "submitted"
              ? `<i class="fas fa-check-circle text-success" title="Đã nộp lúc: ${escapeHTML(formatTimestampDisplay(f.timestamp))}"></i>`
              : f.status === "absent"
                ? `<i class="fas fa-times-circle text-danger" title="Bỏ lỡ"></i>`
                : `<i class="fas fa-minus-circle text-muted" title="Chưa mở"></i>`;
          return `<td class="text-center"><div class="star-indicator">${icon}</div></td>`;
        })
        .join("");
      const rate = Math.round(tr.feedbackCompletionRate * 100);
      const rateClass = rate === 100 ? "text-success" : rate > 0 ? "text-primary" : "text-danger";
      const doneFeedbacks = tr.feedbackStatus.filter((s) => s.status === "submitted").length;
      return `
      <tr>
        <td>${idx + 1}</td>
        <td><div><b>${escapeHTML(getTraineeDisplayName(tr))}</b></div><small class="text-secondary" style="font-size: 11px;">${escapeHTML(tr.email)}</small></td>
        ${starCells}
        <td class="text-center text-secondary small" style="font-size: 11px;">${escapeHTML(formatTimestampDisplay(tr.latestFeedbackStr))}</td>
        <td class="text-center fw-bold ${rateClass}">${rate}% (${doneFeedbacks}/${mappings.length})</td>
      </tr>`;
    })
    .join("");
}

export function renderModalTrainees(sec) {
  reportState.currentTrainees = (sec.trainees || []).map((tr, idx) => {
    let latestCheckinMs = -1;
    let latestCheckinStr = "";
    (tr.checkinStatus || []).forEach((st) => {
      if (st.status === "checked") {
        const raw = st.timestamp || "";
        const ms = parseDate(raw);
        if (ms > latestCheckinMs) { latestCheckinMs = ms; latestCheckinStr = raw; }
        else if (latestCheckinMs === -1) latestCheckinStr = raw;
      }
    });
    let latestFeedbackMs = -1;
    let latestFeedbackStr = "";
    (tr.feedbackStatus || []).forEach((st) => {
      if (st.status === "submitted") {
        const raw = st.timestamp || "";
        const ms = parseDate(raw);
        if (ms > latestFeedbackMs) { latestFeedbackMs = ms; latestFeedbackStr = raw; }
        else if (latestFeedbackMs === -1) latestFeedbackStr = raw;
      }
    });
    return {
      ...tr,
      originalIndex: idx,
      latestCheckinMs: latestCheckinMs < 0 ? 0 : latestCheckinMs,
      latestCheckinStr: latestCheckinStr || "N/A",
      latestFeedbackMs: latestFeedbackMs < 0 ? 0 : latestFeedbackMs,
      latestFeedbackStr: latestFeedbackStr || "N/A"
    };
  });
  reportState.currentSlots = sec.slots || [];
  reportState.currentMappings = sec.mappings || [];
  reportState.regSort = { column: "registeredAt", asc: false };
  reportState.checkinSort = { column: "latestTime", asc: false };
  reportState.feedbackSort = { column: "latestTime", asc: false };
  renderRegTab();
  renderCheckinTab();
  renderFeedbackTab();
  reportState.callbacks.renderReportTab();
}

export async function refreshClassDetail(btnEl) {
  const cur = reportState.currentModalSection;
  if (!cur) return;
  const sectionId = cur.sectionId;
  const originalText = btnEl ? btnEl.innerHTML : "";
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i>Refreshing...`;
  }
  try {
    const json = await reportGet("/api/report/report-data");
    reportState.allSectionsData = json.data || [];
    if (json.permissions) reportState.livePermissions = json.permissions;
    renderCards();
    const updatedSec = reportState.allSectionsData.find((s) => s.sectionId === sectionId);
    if (updatedSec) {
      reportState.currentModalSection = updatedSec;
      const setText = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
      setText("modalClassTitle", updatedSec.courseName);
      setText("modalClassObjectives", updatedSec.courseObjectives || "Objectives not yet updated.");
      setText("modalClassId", updatedSec.sectionId);
      setText("modalClassDate", updatedSec.sectionDate || "N/A");
      setText("modalClassVenue", updatedSec.venue || "N/A");
      setText("modalClassRegCount", updatedSec.registeredCount);
      setText("modalClassFbCount", updatedSec.feedbackCount);
      reportState.currentFeedbackSummary = null;
      renderModalTrainees(updatedSec);
      if (document.getElementById("tabReport")?.classList.contains("active")) {
        reportState.callbacks.loadReportFeedbackSummary(true);
      }
    } else {
      closeModalByElement(document.getElementById("classDetailModal"));
    }
  } catch (e) {
    const titleEl = document.getElementById("modalClassTitle");
    if (titleEl) titleEl.innerText = "Error: " + escapeHTML(e.message);
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.innerHTML = originalText;
    }
  }
}

export function openCheckinQrModal() {
  const url = "https://pd-onestop.centralhub.io.vn/trainee/?action=checkin";
  const svgBox = document.getElementById("checkinQrSvgBox");
  const urlInput = document.getElementById("checkinQrUrlInput");
  const copyMsg = document.getElementById("checkinQrCopyMsg");
  if (svgBox) svgBox.innerHTML = generateQrSvg(url, { size: 220 });
  if (urlInput) urlInput.value = url;
  if (copyMsg) copyMsg.classList.add("hidden");
  mountExistingModal(document.getElementById("checkinQrModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export async function copyCheckinQrLink() {
  const urlInput = document.getElementById("checkinQrUrlInput");
  const copyMsg = document.getElementById("checkinQrCopyMsg");
  if (!urlInput) return;
  try {
    await navigator.clipboard.writeText(urlInput.value);
    copyMsg?.classList.remove("hidden");
  } catch (_) {
    urlInput.select();
    document.execCommand("copy");
    copyMsg?.classList.remove("hidden");
  }
}
