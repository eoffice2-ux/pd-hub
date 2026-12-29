/**
 * public/js/report/report-tab.js
 * Class detail Report & Survey Summary tab + email-view audit log (R-11).
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import {
  reportState,
  escapeHTML,
  formatTimestampDisplay,
  reportGet,
  reportPost
} from "./state.js";

export function onReportToggleEmail(checked) {
  if (checked) logEmailReveal("show");
  renderReportFeedbackDetails();
}

export function onReportRoundChange() {
  if (document.getElementById("reportShowEmail")?.checked) logEmailReveal("show");
  renderReportFeedbackDetails();
}

export function logEmailReveal(action = "show") {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const selectedMappingId = document.getElementById("reportRoundSelect")?.value || "";
  const revealKey = `${sec.sectionId}_${selectedMappingId}_${action}`;
  if (reportState.currentSessionLoggedReveals.has(revealKey)) return;
  reportState.currentSessionLoggedReveals.add(revealKey);
  reportPost("/api/report/log-email-view", {
    sectionId: sec.sectionId,
    mappingId: selectedMappingId,
    action
  }).catch((err) => console.warn("Failed to log email view:", err));
}

export function toggleShowAllQuotes(questionId) {
  if (reportState.reportExpandedQuotes.has(questionId)) {
    reportState.reportExpandedQuotes.delete(questionId);
  } else {
    reportState.reportExpandedQuotes.add(questionId);
  }
  renderReportFeedbackDetails();
}

export function svgPie({ slices = [], size = 160, isDonut = false, centerLabel = "", centerSub = "" }) {
  const total = slices.reduce((acc, s) => acc + (s.value || 0), 0);
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = isDonut ? r * 0.62 : 0;

  if (total === 0) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="2" />
      <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" fill="#94a3b8">0</text>
    </svg>`;
  }

  const nonZero = slices.filter((s) => (s.value || 0) > 0);
  if (nonZero.length === 1) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${nonZero[0].color}" />
      ${isDonut ? `<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#fff" />
        <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">${escapeHTML(centerLabel)}</text>
        <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHTML(centerSub)}</text>` : ""}
    </svg>`;
  }

  let startAngle = -Math.PI / 2;
  const paths = slices
    .map((s) => {
      if (!s.value) return "";
      const sliceAngle = (s.value / total) * 2 * Math.PI;
      const endAngle = startAngle + sliceAngle;
      const x1 = cx + r * Math.cos(startAngle);
      const y1 = cy + r * Math.sin(startAngle);
      const x2 = cx + r * Math.cos(endAngle);
      const y2 = cy + r * Math.sin(endAngle);
      const largeArc = sliceAngle > Math.PI ? 1 : 0;
      const d = isDonut
        ? `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${cx + innerR * Math.cos(endAngle)} ${cy + innerR * Math.sin(endAngle)} A ${innerR} ${innerR} 0 ${largeArc} 0 ${cx + innerR * Math.cos(startAngle)} ${cy + innerR * Math.sin(startAngle)} Z`
        : `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
      startAngle = endAngle;
      return `<path d="${d}" fill="${s.color}" stroke="#ffffff" stroke-width="1.5" />`;
    })
    .join("");

  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    ${paths}
    ${isDonut ? `<circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#fff" />
      <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">${escapeHTML(centerLabel)}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHTML(centerSub)}</text>` : ""}
  </svg>`;
}

export function renderReportTab() {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const regCount = sec.registeredCount || 0;
  const checkinRateStr = sec.checkinRate === null ? "—" : `${Math.round((sec.checkinRate || 0) * 100)}%`;
  const feedbackRateStr = sec.feedbackRate === null ? "—" : `${Math.round((sec.feedbackRate || 0) * 100)}%`;

  let totalChecked = 0, totalAbsent = 0, totalUpcoming = 0;
  reportState.currentTrainees.forEach((tr) => {
    (tr.checkinStatus || []).forEach((st) => {
      if (st.status === "checked") totalChecked++;
      else if (st.status === "absent") totalAbsent++;
      else totalUpcoming++;
    });
  });

  const checkinDonutSlices = [
    { label: "Có mặt / Present", value: totalChecked, color: "#10b981" },
    { label: "Vắng mặt / Absent", value: totalAbsent, color: "#ef4444" },
    { label: "Chưa diễn ra / Upcoming", value: totalUpcoming, color: "#94a3b8" }
  ];

  const slotBarsHtml =
    (reportState.currentSlots || [])
      .map((s, idx) => {
        let slotDone = 0;
        reportState.currentTrainees.forEach((tr) => {
          const st = (tr.checkinStatus || []).find((x) => x.slotId === s.slotId);
          if (st && st.status === "checked") slotDone++;
        });
        const slotRate = regCount > 0 ? Math.round((slotDone / regCount) * 100) : 0;
        const displayDate = formatTimestampDisplay(s.dateStr).split(" ")[0] || "Ca";
        return `<div class="mb-2">
          <div class="d-flex justify-content-between small mb-1"><span class="fw-semibold">Ca ${idx + 1} (${escapeHTML(displayDate)})</span><span class="text-primary fw-bold">${slotRate}% (${slotDone}/${regCount})</span></div>
          <div class="progress" style="height: 8px;"><div class="progress-bar bg-success" style="width: ${slotRate}%"></div></div>
        </div>`;
      })
      .join("") || '<div class="text-muted small">Lớp học này chưa cấu hình buổi điểm danh.</div>';

  let totalFbSubmitted = 0, totalFbAbsent = 0, totalFbUpcoming = 0;
  reportState.currentTrainees.forEach((tr) => {
    (tr.feedbackStatus || []).forEach((st) => {
      if (st.status === "submitted") totalFbSubmitted++;
      else if (st.status === "absent") totalFbAbsent++;
      else totalFbUpcoming++;
    });
  });

  const feedbackDonutSlices = [
    { label: "Đã nộp / Submitted", value: totalFbSubmitted, color: "#3b82f6" },
    { label: "Bỏ lỡ / Missed", value: totalFbAbsent, color: "#f59e0b" },
    { label: "Chưa mở / Upcoming", value: totalFbUpcoming, color: "#94a3b8" }
  ];

  const roundBarsHtml =
    (reportState.currentMappings || [])
      .map((m, idx) => {
        let roundDone = 0;
        reportState.currentTrainees.forEach((tr) => {
          const st = (tr.feedbackStatus || []).find((x) => x.mappingId === m.mappingId);
          if (st && st.status === "submitted") roundDone++;
        });
        const roundRate = regCount > 0 ? Math.round((roundDone / regCount) * 100) : 0;
        return `<div class="mb-2">
          <div class="d-flex justify-content-between small mb-1"><span class="fw-semibold">Đợt ${idx + 1}: ${escapeHTML(m.formTitle || "Khảo sát")}</span><span class="text-info fw-bold">${roundRate}% (${roundDone}/${regCount})</span></div>
          <div class="progress" style="height: 8px;"><div class="progress-bar bg-info" style="width: ${roundRate}%"></div></div>
        </div>`;
      })
      .join("") || '<div class="text-muted small">Lớp học này chưa cấu hình đợt khảo sát.</div>';

  const nowVN = formatVnDateTime(new Date());
  const reportContainer = document.getElementById("reportContent");
  if (reportContainer) {
    reportContainer.innerHTML = `
      <div class="rpt-card rpt-avoid-break mb-3">
        <div class="d-flex justify-content-between align-items-start flex-wrap gap-2">
          <div>
            <h4 class="fw-bold mb-1 text-primary">${escapeHTML(sec.courseName)}</h4>
            <div class="text-muted small d-flex flex-wrap gap-3">
              <span><b>Mã lớp / ID:</b> ${escapeHTML(sec.sectionId)}</span>
              <span><b>Ngày / Date:</b> ${escapeHTML(sec.sectionDate || "N/A")}</span>
              <span><b>Địa điểm / Venue:</b> ${escapeHTML(sec.venue || "N/A")}</span>
            </div>
          </div>
          <div class="text-end small text-secondary"><div><b>Thời gian xuất / Generated:</b> ${escapeHTML(nowVN)} (ICT)</div></div>
        </div>
        <div class="row g-2 mt-2">
          <div class="col-6 col-md-3"><div class="rpt-kpi-card"><div class="rpt-kpi-val text-primary">${regCount}</div><div class="rpt-kpi-lbl">Học viên / Registered</div></div></div>
          <div class="col-6 col-md-3"><div class="rpt-kpi-card"><div class="rpt-kpi-val text-success">${checkinRateStr}</div><div class="rpt-kpi-lbl">Điểm danh / Check-in</div></div></div>
          <div class="col-6 col-md-3"><div class="rpt-kpi-card"><div class="rpt-kpi-val text-info">${feedbackRateStr}</div><div class="rpt-kpi-lbl">Khảo sát / Feedback</div></div></div>
          <div class="col-6 col-md-3"><div class="rpt-kpi-card"><div class="rpt-kpi-val text-warning" id="reportKpiRating">--</div><div class="rpt-kpi-lbl">Đánh giá TB / Avg Rating</div></div></div>
        </div>
      </div>
      <div class="row g-3 mb-3">
        <div class="col-12 col-lg-6"><div class="rpt-card rpt-avoid-break h-100 mb-0">
          <h6 class="fw-bold text-dark mb-3"><i class="fas fa-user-check me-2 text-success"></i>1. Tỉ lệ điểm danh / Attendance Summary</h6>
          <div class="d-flex align-items-center justify-content-center mb-3">${svgPie({ slices: checkinDonutSlices, size: 160, isDonut: true, centerLabel: checkinRateStr, centerSub: "Hoàn thành" })}</div>
          <hr class="my-3 opacity-25"><div class="small fw-bold text-secondary mb-2">Chi tiết từng ca điểm danh:</div>${slotBarsHtml}
        </div></div>
        <div class="col-12 col-lg-6"><div class="rpt-card rpt-avoid-break h-100 mb-0">
          <h6 class="fw-bold text-dark mb-3"><i class="fas fa-poll me-2 text-info"></i>2. Tỉ lệ khảo sát / Feedback Participation</h6>
          <div class="d-flex align-items-center justify-content-center mb-3">${svgPie({ slices: feedbackDonutSlices, size: 160, isDonut: true, centerLabel: feedbackRateStr, centerSub: "Hoàn thành" })}</div>
          <hr class="my-3 opacity-25"><div class="small fw-bold text-secondary mb-2">Chi tiết từng đợt khảo sát:</div>${roundBarsHtml}
        </div></div>
      </div>
      <div class="rpt-card mb-0">
        <h5 class="fw-bold text-dark mb-3"><i class="fas fa-comments me-2 text-primary"></i>3. Kết quả khảo sát chi tiết / Survey Results</h5>
        <div id="reportFeedbackDetails"><div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div> Đang tải kết quả khảo sát...</div></div>
      </div>`;
  }

  if (reportState.currentFeedbackSummary?.sectionId === sec.sectionId) {
    renderReportFeedbackDetails();
  }
}

export async function loadReportFeedbackSummary(forceReload = false) {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const sectionId = sec.sectionId;
  if (!forceReload && reportState.currentFeedbackSummary?.sectionId === sectionId) {
    renderReportFeedbackDetails();
    return;
  }

  const detailsContainer = document.getElementById("reportFeedbackDetails");
  if (detailsContainer) {
    detailsContainer.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div> Đang tải kết quả khảo sát...</div>`;
  }

  try {
    const json = await reportGet(`/api/report/feedback-summary?sectionId=${encodeURIComponent(sectionId)}`);
    reportState.currentFeedbackSummary = json.data;
    const select = document.getElementById("reportRoundSelect");
    if (select) {
      const rounds = reportState.currentFeedbackSummary?.rounds || [];
      if (rounds.length === 0) {
        select.innerHTML = '<option value="">(Không có đợt khảo sát nào)</option>';
      } else {
        select.innerHTML = rounds
          .map((r, i) => `<option value="${escapeHTML(r.mappingId)}">Đợt ${i + 1}: ${escapeHTML(r.formTitle || "Khảo sát")} (${r.submittedCount} lượt)</option>`)
          .join("");
        const firstWithSubs = rounds.find((r) => r.submittedCount > 0);
        select.value = (firstWithSubs || rounds[0]).mappingId;
      }
    }
    renderReportFeedbackDetails();
  } catch (err) {
    if (detailsContainer) {
      detailsContainer.innerHTML = `
        <div class="alert alert-warning my-3 d-flex align-items-center justify-content-between">
          <span><i class="fas fa-exclamation-triangle me-2"></i> ${escapeHTML(err.message)}</span>
          <button type="button" class="btn btn-sm btn-outline-dark" data-action="reload-feedback-summary"><i class="fas fa-sync-alt me-1"></i> Thử lại</button>
        </div>`;
    }
  }
}

function getQuestionTypeBadge(q) {
  const tp = (q.type || "").toLowerCase();
  const k = q.kind || "";
  if (k === "single" || tp === "radio") return { label: "Chọn 1 / Single choice", cls: "bg-primary-subtle text-primary border-primary-subtle" };
  if (k === "multi" || tp === "checkbox") return { label: "Chọn nhiều / Multiple choice", cls: "bg-info-subtle text-info-emphasis border-info-subtle" };
  if (k === "scale" || tp === "scale" || tp === "rating") return { label: "Thang điểm / Rating scale", cls: "bg-warning-subtle text-warning-emphasis border-warning-subtle" };
  if (k === "nps" || tp === "nps") return { label: "Chỉ số NPS", cls: "bg-success-subtle text-success-emphasis border-success-subtle" };
  if (tp === "short_text") return { label: "Văn bản ngắn / Short text", cls: "bg-light text-secondary border" };
  if (tp === "long_text") return { label: "Văn bản dài / Long text", cls: "bg-light text-secondary border" };
  if (tp === "text") return { label: "Ý kiến / Text", cls: "bg-light text-secondary border" };
  return { label: `Ý kiến / ${escapeHTML(q.type || "Text")}`, cls: "bg-light text-secondary border" };
}

export function renderReportFeedbackDetails() {
  const detailsContainer = document.getElementById("reportFeedbackDetails");
  if (!detailsContainer) return;
  const rounds = reportState.currentFeedbackSummary?.rounds;
  if (!rounds) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Chưa có dữ liệu khảo sát.</div>';
    return;
  }
  if (rounds.length === 0) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Lớp học này chưa có cấu hình khảo sát.</div>';
    return;
  }

  const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
  const currentRound = rounds.find((r) => r.mappingId === selectedMappingId) || rounds[0];
  const showEmail = document.getElementById("reportShowEmail")?.checked || false;

  const scaleQuestions = (currentRound.questions || []).filter((q) => (q.kind === "scale" || q.type === "scale" || q.type === "rating") && q.average > 0);
  const ratingKpiEl = document.getElementById("reportKpiRating");
  if (ratingKpiEl) {
    if (scaleQuestions.length > 0) {
      const avg = scaleQuestions.reduce((acc, q) => acc + q.average, 0) / scaleQuestions.length;
      ratingKpiEl.innerHTML = `${Math.round(avg * 10) / 10} <span style="font-size: 0.9rem; color: #f59e0b;">⭐</span>`;
    } else {
      ratingKpiEl.innerText = "--";
    }
  }

  if (!currentRound.questions?.length) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Đợt khảo sát này chưa có câu hỏi nào.</div>';
    return;
  }

  const choiceColors = ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#ec4899", "#06b6d4", "#f97316", "#64748b"];
  const ratingColors = { 5: "#10b981", 4: "#3b82f6", 3: "#f59e0b", 2: "#f97316", 1: "#ef4444" };

  detailsContainer.innerHTML = currentRound.questions
    .map((q, qIdx) => {
      let bodyHtml = "";
      if (q.kind === "single" || q.type === "radio" || q.type === "choice") {
        const slices = (q.options || []).map((opt, i) => ({ label: opt.label, value: opt.count, color: choiceColors[i % choiceColors.length] }));
        bodyHtml = `<div class="row align-items-center g-3">
          <div class="col-12 col-md-5 d-flex justify-content-center">${svgPie({ slices, size: 150, isDonut: false })}</div>
          <div class="col-12 col-md-7"><div class="text-muted small mb-2">${q.answered || 0} lượt trả lời</div>
            <div class="d-flex flex-wrap gap-2">${(q.options || []).map((opt, i) => `<div class="rpt-legend-item"><span class="rpt-legend-color" style="background:${choiceColors[i % choiceColors.length]}"></span><span class="small"><b>${escapeHTML(opt.label)}:</b> ${opt.count} (${opt.percent}%)</span></div>`).join("")}</div>
          </div></div>`;
      } else if (q.kind === "scale" || q.type === "scale" || q.type === "rating") {
        const slices = (q.options || []).map((opt) => ({ label: opt.label, value: opt.count, color: ratingColors[String(opt.level)] || "#003087" }));
        bodyHtml = `<div class="row align-items-center g-3">
          <div class="col-12 col-md-5 d-flex justify-content-center">${svgPie({ slices, size: 150, isDonut: false })}</div>
          <div class="col-12 col-md-7">
            <div class="d-flex align-items-center gap-2 mb-2 flex-wrap"><span class="badge bg-warning text-dark px-3 py-2 fs-6 fw-bold">⭐ Điểm TB: ${q.average || 0} / ${q.max || 5}</span><span class="text-muted small">(${q.answered || 0} lượt trả lời)</span></div>
            <div class="d-flex flex-wrap gap-2">${(q.options || []).map((opt) => `<div class="rpt-legend-item"><span class="rpt-legend-color" style="background:${ratingColors[String(opt.level)] || "#003087"}"></span><span class="small"><b>${escapeHTML(opt.label)}:</b> ${opt.count} (${opt.percent}%)</span></div>`).join("")}</div>
          </div></div>`;
      } else if (q.kind === "multi" || q.type === "checkbox") {
        const opts = q.options || [];
        bodyHtml = opts.length === 0
          ? '<div class="text-muted small italic">Chưa có lựa chọn nào được ghi nhận.</div>'
          : `<div><div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1"><span class="text-muted small">${q.answered || 0} người trả lời (chọn nhiều đáp án)</span><span class="text-muted small fst-italic">% tính trên tổng số người trả lời</span></div>
              <div class="rpt-bars-container mt-1">${opts.map((opt, i) => `<div class="mb-2"><div class="d-flex justify-content-between align-items-center small mb-1"><span class="fw-semibold text-dark">${escapeHTML(opt.label)}</span><span class="text-secondary fw-bold">${opt.percent}% <span class="text-muted fw-normal">(${opt.count}/${q.answered || 0})</span></span></div><div class="progress" style="height:10px;background:#e2e8f0;border-radius:6px;"><div class="progress-bar" style="width:${opt.percent}%;background-color:${choiceColors[i % choiceColors.length]};border-radius:6px;"></div></div></div>`).join("")}</div></div>`;
      } else if (q.kind === "nps" || q.type === "nps") {
        const groups = q.groups || { promoters: { count: 0, percent: 0 }, passives: { count: 0, percent: 0 }, detractors: { count: 0, percent: 0 } };
        const npsVal = q.npsScore ?? 0;
        const npsBadgeCls = npsVal > 30 ? "bg-success" : npsVal > 0 ? "bg-info text-dark" : npsVal === 0 ? "bg-secondary" : "bg-danger";
        bodyHtml = `<div>
          <div class="d-flex align-items-center gap-3 flex-wrap mb-3">
            <span class="badge ${npsBadgeCls} px-3 py-2 fs-6 fw-bold">NPS Score: ${npsVal > 0 ? "+" : ""}${npsVal}</span>
            <span class="badge bg-light text-dark border px-3 py-2 fw-semibold">Điểm TB: ${q.average || 0} / 10</span>
            <span class="text-muted small">(${q.answered || 0} lượt đánh giá)</span>
          </div>
          <div class="row g-2 mb-3">
            <div class="col-12 col-md-4"><div class="p-2 rounded border bg-light"><div class="d-flex justify-content-between small mb-1"><span class="fw-bold text-success"><i class="fas fa-smile me-1"></i> Promoters (9-10)</span><span class="fw-bold text-success">${groups.promoters.percent}% (${groups.promoters.count})</span></div><div class="progress" style="height:6px;"><div class="progress-bar bg-success" style="width:${groups.promoters.percent}%"></div></div></div></div>
            <div class="col-12 col-md-4"><div class="p-2 rounded border bg-light"><div class="d-flex justify-content-between small mb-1"><span class="fw-bold text-warning"><i class="fas fa-meh me-1"></i> Passives (7-8)</span><span class="fw-bold text-warning">${groups.passives.percent}% (${groups.passives.count})</span></div><div class="progress" style="height:6px;"><div class="progress-bar bg-warning" style="width:${groups.passives.percent}%"></div></div></div></div>
            <div class="col-12 col-md-4"><div class="p-2 rounded border bg-light"><div class="d-flex justify-content-between small mb-1"><span class="fw-bold text-danger"><i class="fas fa-frown me-1"></i> Detractors (0-6)</span><span class="fw-bold text-danger">${groups.detractors.percent}% (${groups.detractors.count})</span></div><div class="progress" style="height:6px;"><div class="progress-bar bg-danger" style="width:${groups.detractors.percent}%"></div></div></div></div>
          </div>
          <div class="small fw-semibold text-secondary mb-1">Phân bố chi tiết thang điểm 0 - 10:</div>
          <div class="d-flex flex-wrap gap-1">${(q.options || []).map((opt) => `<span class="badge border bg-white text-dark py-1 px-2" style="font-size:11px;"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${opt.level >= 9 ? "#10b981" : opt.level >= 7 ? "#f59e0b" : "#ef4444"};margin-right:4px;"></span><b>${opt.level}:</b> ${opt.count} (${opt.percent}%)</span>`).join("")}</div>
        </div>`;
      } else {
        const texts = q.texts || [];
        if (texts.length === 0) {
          bodyHtml = '<div class="text-muted small italic">Chưa có ý kiến phản hồi nào.</div>';
        } else {
          const isExpanded = reportState.reportExpandedQuotes.has(q.questionId);
          const visible = isExpanded ? texts : texts.slice(0, 10);
          bodyHtml = `<div class="text-muted small mb-2">${texts.length} ý kiến phản hồi:</div>
            <div class="rpt-quotes-container">${visible.map((t) => `<div class="rpt-quote"><div>"${escapeHTML(t.text)}"</div>${showEmail && t.email ? `<span class="rpt-email">(${escapeHTML(t.email)})</span>` : ""}</div>`).join("")}</div>
            ${texts.length > 10 ? `<div class="rpt-no-print mt-2"><button type="button" class="btn btn-sm btn-link p-0 text-decoration-none fw-semibold" data-action="toggle-quotes" data-question-id="${escapeHTML(q.questionId)}">${isExpanded ? "Thu gọn / Show less" : `Xem thêm ${texts.length - 10} ý kiến khác / Show all (${texts.length})`}</button></div>` : ""}`;
        }
      }

      const badge = getQuestionTypeBadge(q);
      return `<div class="rpt-card rpt-avoid-break mb-3">
        <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1">
          <h6 class="fw-bold mb-0 text-dark">Câu ${qIdx + 1}: ${escapeHTML(q.text)}</h6>
          <span class="badge ${badge.cls} small">${escapeHTML(badge.label)}</span>
        </div>
        ${bodyHtml}
      </div>`;
    })
    .join("");
}
