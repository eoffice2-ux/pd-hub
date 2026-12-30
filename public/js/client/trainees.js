/**
 * public/js/client/trainees.js
 * Client trainees dashboard, EIU grouping, filters, profile modal & CSV export.
 * Uses date-format.js (GMT+7) and ui/modal-engine.js (mountExistingModal).
 */

import { escapeHtml, safeHttpUrl } from "/js/shared/dom.js";
import { formatVnDate } from "/js/shared/date-format.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { renderScopeBadge } from "/js/shared/ui/scope-badge.js";
import { t, getLang } from "/js/shared/i18n.js";
import {
  state,
  clientApi,
  showAlert,
  updateClientPortalTitle
} from "./state.js";

export async function loadTraineesData() {
  const container = document.getElementById("traineesTableContainer");
  if (state.cachedTraineesPayload) {
    renderTraineesView();
  } else if (container) {
    container.innerHTML = `
      <div class="text-center p-4">
        <div class="spinner-border text-primary" role="status"></div>
        <p class="mt-2 text-muted">${escapeHtml(t("client.trainees.loading"))}</p>
      </div>
    `;
  }

  try {
    const res = await clientApi.get("/api/client/trainees");
    state.cachedTraineesPayload = res.data || {};
    renderTraineesView();
  } catch (err) {
    if (container && !state.cachedTraineesPayload) {
      container.innerHTML = `<div class="alert alert-danger">${escapeHtml(t("client.trainees.load_error"))}${escapeHtml(err.message)}</div>`;
    }
    if (!state.cachedTraineesPayload) showAlert(err.message, t("common.load_error"));
  }
}

export function setEiuTypeFilter(type) {
  state.currentEiuTypeFilter = type;
  const btnAll = document.getElementById("btnTypeAll");
  const btnStaff = document.getElementById("btnTypeStaff");
  const btnStudent = document.getElementById("btnTypeStudent");

  if (btnAll) btnAll.className = type === "all" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";
  if (btnStaff) btnStaff.className = type === "Staff" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";
  if (btnStudent) btnStudent.className = type === "Student" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";

  filterTraineesTable();
}

export function renderTraineesView() {
  if (!state.cachedTraineesPayload) return;
  const d = state.cachedTraineesPayload;
  const summary = d.summary || {};
  const clientInfo = d.clientInfo || {};
  const isEiu = Boolean(clientInfo.isEiu);

  const subtitle = document.getElementById("traineesSubtitle");
  if (subtitle) {
    const orgLabel =
      getLang() === "en"
        ? (clientInfo.clientNameEn || clientInfo.clientNameVn || clientInfo.clientId || t("client.trainees.default_org"))
        : (clientInfo.clientNameVn || clientInfo.clientNameEn || clientInfo.clientId || t("client.trainees.default_org"));
    const scopeHtml = renderScopeBadge({
      isEiu,
      clientScope: clientInfo.clientScope,
      resolvedDepartments: clientInfo.resolvedDepartments || [],
      lang: getLang()
    });
    subtitle.innerHTML = `<span>${escapeHtml(orgLabel)} | ${escapeHtml(t("client.trainees.subtitle_desc"))}</span>${scopeHtml}`;
  }

  state.clientIsEiu = isEiu;
  updateClientPortalTitle(isEiu);
  try {
    localStorage.setItem("pd_client_ctx", JSON.stringify({ isEiu, userType: isEiu ? "staff" : "industry" }));
  } catch (_) {}

  document.getElementById("kpiTotalTrainees").innerText = summary.totalTrainees ?? 0;
  document.getElementById("kpiTotalEnrollments").innerText = summary.totalEnrollments ?? 0;
  document.getElementById("kpiAvgAttendance").innerText = (summary.overallAttendancePct ?? 0) + "%";
  document.getElementById("kpiAvgSurvey").innerText = (summary.overallSurveyPct ?? 0) + "%";

  const eiuSwitcher = document.getElementById("eiuTypeSwitcher");
  const eiuGrid = document.getElementById("eiuSchoolGrid");
  const schoolFilterCol = document.getElementById("schoolFilterCol");
  const schoolSelect = document.getElementById("schoolFilterSelect");

  if (isEiu) {
    eiuSwitcher?.classList.remove("d-none");
    eiuGrid?.classList.remove("d-none");
    schoolFilterCol?.classList.remove("d-none");

    const byType = d.groups?.byType || {};
    document.getElementById("countTypeAll").innerText = summary.totalTrainees || 0;
    document.getElementById("countTypeStaff").innerText = byType.Staff?.count || 0;
    document.getElementById("countTypeStudent").innerText = byType.Student?.count || 0;

    const bySchool = d.groups?.bySchool || {};
    const schoolKeys = Object.keys(bySchool).sort();

    if (schoolSelect) {
      schoolSelect.innerHTML = `<option value="">${escapeHtml(t("client.trainees.all_schools"))}</option>`;
      schoolKeys.forEach((name) => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = `${name} (${bySchool[name].count})`;
        schoolSelect.appendChild(opt);
      });
    }

    const cardsContainer = document.getElementById("eiuSchoolCardsContainer");
    if (cardsContainer) {
      cardsContainer.innerHTML = schoolKeys
        .map((key) => {
          const s = bySchool[key];
          const attPct = s.totalSlots > 0 ? Math.round((s.checkedSlots / s.totalSlots) * 100) : 0;
          return `
          <div class="col-md-4 col-sm-6">
            <div class="p-2 border rounded bg-white shadow-sm h-100 school-filter-card" data-action="select-school" data-school="${escapeHtml(key)}" style="cursor:pointer; transition: all 0.2s ease;">
              <div class="fw-bold small text-primary text-truncate">${escapeHtml(s.name)}</div>
              <div class="d-flex justify-content-between align-items-center mt-1 text-muted" style="font-size:11px;">
                <span>👥 <b>${s.count}</b> HV (${s.staffCount} Staff, ${s.studentCount} SV)</span>
                <span class="badge bg-light text-dark border">${attPct}% Check-in</span>
              </div>
            </div>
          </div>
        `;
        })
        .join("");
    }
  } else {
    eiuSwitcher?.classList.add("d-none");
    eiuGrid?.classList.add("d-none");
    schoolFilterCol?.classList.add("d-none");
  }

  filterTraineesTable();
}

export function selectSchoolCard(schoolName) {
  const sel = document.getElementById("schoolFilterSelect");
  if (sel) {
    sel.value = sel.value === schoolName ? "" : schoolName;
    filterTraineesTable();
  }
}

export function filterTraineesTable() {
  if (!state.cachedTraineesPayload) return;
  const trainees = state.cachedTraineesPayload.trainees || [];
  const isEiu = Boolean(state.cachedTraineesPayload.clientInfo?.isEiu);

  const search = (document.getElementById("traineeSearchInput")?.value || "").toLowerCase().trim();
  const schoolFilter = (document.getElementById("schoolFilterSelect")?.value || "").trim();
  const attendanceFilter = (document.getElementById("attendanceFilterSelect")?.value || "").trim();

  document.querySelectorAll(".school-filter-card").forEach((card) => {
    const isMatch = Boolean(schoolFilter && card.getAttribute("data-school") === schoolFilter);
    card.classList.toggle("border-primary", isMatch);
    card.classList.toggle("bg-primary-subtle", isMatch);
    card.classList.toggle("shadow", isMatch);
  });

  const filtered = trainees.filter((item) => {
    if (isEiu && state.currentEiuTypeFilter !== "all" && item.type !== state.currentEiuTypeFilter) return false;
    if (schoolFilter && item.schoolName !== schoolFilter) return false;
    if (attendanceFilter === "enrolled" && item.totalCourses === 0) return false;
    if (attendanceFilter === "perfect" && (item.attendance.pct === null || item.attendance.pct < 100)) return false;
    if (attendanceFilter === "incomplete" && (item.totalCourses === 0 || item.attendance.pct === 100)) return false;
    if (search) {
      const fields = [item.fullName, item.email, item.phone, item.position, item.schoolName, item.departmentName];
      return fields.some((f) => String(f || "").toLowerCase().includes(search));
    }
    return true;
  });

  let filtEnrollments = 0;
  let filtCheckedSlots = 0;
  let filtTotalSlots = 0;
  let filtSurveysSub = 0;
  let filtSurveysReq = 0;
  filtered.forEach((item) => {
    filtEnrollments += Number(item.totalCourses || 0);
    filtCheckedSlots += Number(item.attendance?.checkedSlots || 0);
    filtTotalSlots += Number(item.attendance?.totalSlots || 0);
    filtSurveysSub += Number(item.surveys?.submitted || 0);
    filtSurveysReq += Number(item.surveys?.required || 0);
  });

  document.getElementById("kpiTotalTrainees").innerText = filtered.length;
  document.getElementById("kpiTotalEnrollments").innerText = filtEnrollments;
  document.getElementById("kpiAvgAttendance").innerText = filtTotalSlots > 0 ? `${Math.round((filtCheckedSlots / filtTotalSlots) * 100)}%` : "—";
  document.getElementById("kpiAvgSurvey").innerText = filtSurveysReq > 0 ? `${Math.round((filtSurveysSub / filtSurveysReq) * 100)}%` : "—";
  document.getElementById("traineeCountLabel").innerText = t("client.trainees.showing_count", { shown: filtered.length, total: trainees.length });

  renderTraineesTable(filtered);
}

export function renderTraineesTable(list) {
  const container = document.getElementById("traineesTableContainer");
  if (!container) return;
  if (!list || list.length === 0) {
    container.innerHTML = `<div class="alert alert-warning text-center py-4">${escapeHtml(t("client.trainees.empty_filtered"))}</div>`;
    return;
  }

  const isEiu = Boolean(state.cachedTraineesPayload?.clientInfo?.isEiu);
  const rowsHtml = list
    .map((tr) => {
      const att = tr.attendance || {};
      const attPct = att.pct !== null ? `${att.pct}%` : "---";
      const attBarClass = att.pct >= 80 ? "bg-success" : att.pct >= 50 ? "bg-warning" : "bg-danger";
      const surv = tr.surveys || {};
      const survBadge = surv.required > 0
        ? (surv.submitted >= surv.required
            ? `<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>${surv.submitted}/${surv.required}</span>`
            : `<span class="badge bg-warning-subtle text-warning border border-warning-subtle"><i class="fas fa-clock me-1"></i>${surv.submitted}/${surv.required}</span>`)
        : `<span class="badge bg-light text-muted border">-</span>`;
      const cleanType = String(tr.type || "").trim();
      const typeBadge = cleanType === "Staff"
        ? '<span class="badge pd-trainee-type-badge bg-primary-subtle text-primary border border-primary-subtle"><i class="fas fa-user-tie" aria-hidden="true"></i><span>Staff</span></span>'
        : cleanType === "Student"
          ? '<span class="badge pd-trainee-type-badge bg-info-subtle text-info border border-info-subtle"><i class="fas fa-graduation-cap" aria-hidden="true"></i><span>Student</span></span>'
          : `<span class="badge pd-trainee-type-badge bg-secondary-subtle text-secondary border"><i class="fas fa-building" aria-hidden="true"></i><span>${escapeHtml(cleanType || "Industry")}</span></span>`;

      return `
      <tr>
        <td>
          <div class="fw-bold text-dark">${escapeHtml(tr.fullName)}</div>
          <div class="text-muted small">${escapeHtml(tr.email)}</div>
          ${tr.phone ? `<div class="text-muted" style="font-size:11px;"><i class="fas fa-phone-alt me-1"></i>${escapeHtml(tr.phone)}</div>` : ""}
        </td>
        ${isEiu ? `
          <td>${typeBadge}</td>
          <td>
            <div class="fw-semibold text-truncate" style="max-width:200px;">${escapeHtml(tr.schoolName)}</div>
            <div class="text-muted small text-truncate" style="max-width:200px;">${escapeHtml(tr.departmentName || tr.position || "")}</div>
          </td>
        ` : `
          <td>
            <div class="fw-semibold">${escapeHtml(tr.position || "---")}</div>
            <div class="text-muted small">${escapeHtml(tr.departmentName || "")}</div>
          </td>
        `}
        <td class="text-center fw-bold text-primary">${tr.totalCourses}</td>
        <td style="min-width: 140px;">
          <div class="d-flex justify-content-between small mb-1">
            <span>${att.checkedSlots || 0}/${att.totalSlots || 0} slots</span>
            <b>${attPct}</b>
          </div>
          <div class="progress" style="height: 6px;">
            <div class="progress-bar ${attBarClass}" role="progressbar" style="width: ${att.pct || 0}%;"></div>
          </div>
        </td>
        <td>${survBadge}</td>
        <td class="text-end">
          <button type="button" class="btn btn-sm btn-outline-primary fw-bold" data-action="view-trainee" data-email="${escapeHtml(tr.email)}">
            <i class="fas fa-eye me-1"></i> ${escapeHtml(t("client.trainees.btn_detail"))}
          </button>
        </td>
      </tr>
    `;
    })
    .join("");

  container.innerHTML = `
    <table class="table table-hover align-middle mb-0" style="font-size: 13px;">
      <thead class="table-light">
        <tr>
          <th>${escapeHtml(t("client.lbl.trainee_email"))}</th>
          ${isEiu ? `<th>${escapeHtml(t("client.trainees.col_type"))}</th><th>${escapeHtml(t("client.trainees.col_dept"))}</th>` : `<th>${escapeHtml(t("client.trainees.col_position"))}</th>`}
          <th class="text-center">${escapeHtml(t("client.trainees.col_classes"))}</th>
          <th>${escapeHtml(t("client.trainees.col_attendance"))}</th>
          <th>${escapeHtml(t("client.trainees.col_survey"))}</th>
          <th class="text-end">${escapeHtml(t("client.trainees.col_action"))}</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  `;
}

export function viewTraineeProfileDetails(email) {
  if (!state.cachedTraineesPayload) return;
  const trainee = (state.cachedTraineesPayload.trainees || []).find(
    (item) => item.email.toLowerCase() === String(email || "").toLowerCase()
  );
  if (!trainee) {
    showAlert(t("client.err.trainee_not_found"), t("common.notice"));
    return;
  }

  document.getElementById("traineeModalTitle").innerHTML = `<i class="fas fa-id-card me-2"></i> ${escapeHtml(t("client.trainees.modal_title"))}${escapeHtml(trainee.fullName)}`;
  const body = document.getElementById("traineeModalBody");
  const courses = trainee.courses || [];

  const buildCourseParts = (c) => {
    const startText = c.learningStart ? escapeHtml(formatVnDate(c.learningStart, c.learningStart)) : "TBD";
    const endText = c.learningEnd
      ? `${escapeHtml(t("client.trainees.modal_to"))} ${escapeHtml(formatVnDate(c.learningEnd, c.learningEnd))}`
      : "";
    const attCls = c.attendancePct >= 80 ? "bg-success" : "bg-warning text-dark";
    const attText = `${c.checkedSlots}/${c.totalSlots} (${c.attendancePct !== null ? c.attendancePct + "%" : "---"})`;
    const surveyHtml = c.totalSurveys > 0
      ? (c.submittedSurveys >= c.totalSurveys
          ? `<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle" aria-hidden="true"></i> ${escapeHtml(t("client.trainees.survey_done"))}</span>`
          : `<span class="badge bg-warning-subtle text-warning border border-warning-subtle"><i class="fas fa-clock" aria-hidden="true"></i> ${escapeHtml(t("client.trainees.survey_pending"))}</span>`)
      : '<span class="text-muted small">-</span>';
    const certUrl = safeHttpUrl(c.certificateLink);
    const certHtml = certUrl
      ? `<a href="${escapeHtml(certUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm py-0 px-2 btn-outline-success"><i class="fas fa-award me-1" aria-hidden="true"></i>${escapeHtml(t("client.trainees.cert_view"))}</a>`
      : `<span class="text-muted small">${escapeHtml(t("client.trainees.cert_none"))}</span>`;
    return { startText, endText, attCls, attText, surveyHtml, certHtml };
  };

  const coursesHtml = courses.length === 0
    ? `<div class="alert alert-secondary text-center small my-3">${escapeHtml(t("client.trainees.modal_no_courses"))}</div>`
    : `
      <div class="table-responsive mt-3 pd-courses-table-wrap">
        <table class="table table-bordered table-sm bg-white pd-courses-table mb-0">
          <colgroup>
            <col style="width: 31%;" />
            <col style="width: 27%;" />
            <col style="width: 15%;" />
            <col style="width: 15%;" />
            <col style="width: 12%;" />
          </colgroup>
          <thead class="table-light">
            <tr>
              <th>${escapeHtml(t("client.lbl.course_class"))}</th>
              <th>${escapeHtml(t("client.trainees.modal_time"))}</th>
              <th class="text-center">${escapeHtml(t("client.trainees.modal_attendance"))}</th>
              <th class="text-center">${escapeHtml(t("client.trainees.modal_survey"))}</th>
              <th class="text-center">${escapeHtml(t("client.trainees.modal_cert"))}</th>
            </tr>
          </thead>
          <tbody>
            ${courses
              .map((c) => {
                const p = buildCourseParts(c);
                return `
              <tr>
                <td class="pd-course-col-title">
                  <div class="fw-bold text-dark">${escapeHtml(c.courseName || c.courseId)}</div>
                  <div class="text-muted small">${escapeHtml(c.sectionName || c.sectionId)}</div>
                </td>
                <td class="text-muted pd-course-col-time">
                  ${p.startText}${p.endText ? `<br>${p.endText}` : ""}
                </td>
                <td class="text-center align-middle">
                  <span class="badge ${p.attCls}">${p.attText}</span>
                </td>
                <td class="text-center align-middle">${p.surveyHtml}</td>
                <td class="text-center align-middle">${p.certHtml}</td>
              </tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>
      <div class="pd-courses-card-list mt-3">
        ${courses
          .map((c) => {
            const p = buildCourseParts(c);
            return `
          <article class="pd-course-enroll-card">
            <div class="pd-course-enroll-title">${escapeHtml(c.courseName || c.courseId)}</div>
            <div class="pd-course-enroll-section">${escapeHtml(c.sectionName || c.sectionId)}</div>
            <div class="pd-course-enroll-schedule">
              <i class="far fa-calendar-alt" aria-hidden="true"></i>
              <span>${p.startText}${p.endText ? ` ${p.endText}` : ""}</span>
            </div>
            <div class="pd-course-enroll-meta">
              <span class="badge ${p.attCls}">${p.attText}</span>
              ${p.surveyHtml}
              <span class="pd-course-enroll-cert">${p.certHtml}</span>
            </div>
          </article>`;
          })
          .join("")}
      </div>
    `;

  body.innerHTML = `
    <div class="card p-3 mb-3 border-0 shadow-sm bg-white rounded-3">
      <div class="row g-2">
        <div class="col-sm-6"><div class="text-muted small">${escapeHtml(t("client.trainees.lbl_name"))}</div><div class="fw-bold text-dark fs-6">${escapeHtml(trainee.fullName)}</div></div>
        <div class="col-sm-6"><div class="text-muted small">Email:</div><div class="fw-semibold text-dark">${escapeHtml(trainee.email)}</div></div>
        <div class="col-sm-6"><div class="text-muted small">${escapeHtml(t("client.trainees.lbl_phone"))}</div><div class="text-dark">${escapeHtml(trainee.phone || "---")}</div></div>
        <div class="col-sm-6"><div class="text-muted small">${escapeHtml(t("client.lbl.dept_school"))}</div><div class="text-dark fw-semibold">${escapeHtml(trainee.schoolName || trainee.organizationName || "---")}</div></div>
        <div class="col-sm-6"><div class="text-muted small">${escapeHtml(t("client.lbl.pos_major"))}</div><div class="text-dark">${escapeHtml(trainee.departmentName || trainee.position || "---")}</div></div>
        <div class="col-sm-6"><div class="text-muted small">${escapeHtml(t("client.trainees.lbl_type"))}</div><div class="text-dark">${escapeHtml(trainee.type)}</div></div>
      </div>
    </div>
    <h6 class="fw-bold text-primary mb-2 pd-modal-section-heading"><i class="fas fa-graduation-cap" aria-hidden="true"></i><span>${escapeHtml(t("client.trainees.modal_courses_heading"))}&nbsp;<span class="pd-count-pill">(${courses.length})</span></span></h6>
    ${coursesHtml}
  `;

  mountExistingModal(document.getElementById("traineeProfileModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export function exportTraineesCsv() {
  if (!state.cachedTraineesPayload?.trainees) {
    showAlert(t("client.err.no_export_data"), t("common.notice"));
    return;
  }

  const trainees = state.cachedTraineesPayload.trainees;
  const isEiu = Boolean(state.cachedTraineesPayload.clientInfo?.isEiu);
  const headers = ["Full Name", "Email", "Phone", isEiu ? "Type" : "Position", "School / Organization", "Department", "Enrolled Courses", "Checked-in Slots", "Total Slots", "Attendance %", "Surveys Done"];
  const rows = trainees.map((tr) => [
    `"${(tr.fullName || "").replace(/"/g, '""')}"`,
    `"${(tr.email || "").replace(/"/g, '""')}"`,
    `"${(tr.phone || "").replace(/"/g, '""')}"`,
    `"${(isEiu ? tr.type : tr.position || "").replace(/"/g, '""')}"`,
    `"${(tr.schoolName || tr.organizationName || "").replace(/"/g, '""')}"`,
    `"${(tr.departmentName || "").replace(/"/g, '""')}"`,
    tr.totalCourses || 0,
    tr.attendance?.checkedSlots || 0,
    tr.attendance?.totalSlots || 0,
    tr.attendance?.pct !== null ? tr.attendance.pct + "%" : "0%",
    `${tr.surveys?.submitted || 0}/${tr.surveys?.required || 0}`
  ]);

  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Trainees_${state.cachedTraineesPayload.clientInfo?.clientId || "List"}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
