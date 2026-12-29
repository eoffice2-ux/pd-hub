/**
 * public/js/report/export.js
 * CSV export & printable A4 class report helpers.
 */

import {
  reportState,
  escapeHTML,
  getTraineeDisplayName,
  formatTimestampDisplay
} from "./state.js";

export function exportModalCsv() {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const activeTabBtn = document.querySelector("#detailTabs button.active");
  const tabTarget = activeTabBtn ? activeTabBtn.getAttribute("data-bs-target") : "#tabReg";

  let headers = [];
  let rows = [];
  let filename = "";

  if (tabTarget === "#tabReg") {
    filename = `trainees_${sec.sectionId}.csv`;
    headers = ["STT", "Học viên", "Email", "Thời gian đăng ký"];
    rows = reportState.currentTrainees.map((t, idx) => [
      idx + 1,
      getTraineeDisplayName(t),
      t.email || "",
      formatTimestampDisplay(t.registeredAt)
    ]);
  } else if (tabTarget === "#tabCheckin") {
    filename = `attendance_${sec.sectionId}.csv`;
    const slotNames = reportState.currentSlots.map(
      (s, i) => `Ca ${i + 1} (${formatTimestampDisplay(s.dateStr).split(" ")[0]})`
    );
    headers = ["STT", "Học viên", "Email", ...slotNames, "Cập nhật lúc", "Tỉ lệ hoàn thành"];
    rows = reportState.currentTrainees.map((t, idx) => {
      const slotVals = t.checkinStatus.map((st) =>
        st.status === "checked" ? "Có mặt" : st.status === "absent" ? "Vắng mặt" : "Chưa diễn ra"
      );
      const rate = Math.round(t.checkinCompletionRate * 100);
      return [
        idx + 1,
        getTraineeDisplayName(t),
        t.email || "",
        ...slotVals,
        formatTimestampDisplay(t.latestCheckinStr),
        `${rate}%`
      ];
    });
  } else if (tabTarget === "#tabFeedback") {
    filename = `feedback_${sec.sectionId}.csv`;
    const formNames = reportState.currentMappings.map((m, i) => `Đợt ${i + 1} (${m.formTitle || "Khảo sát"})`);
    headers = ["STT", "Học viên", "Email", ...formNames, "Cập nhật lúc", "Tỉ lệ hoàn thành"];
    rows = reportState.currentTrainees.map((t, idx) => {
      const formVals = t.feedbackStatus.map((st) =>
        st.status === "submitted" ? "Đã nộp" : st.status === "absent" ? "Bỏ lỡ" : "Chưa mở"
      );
      const rate = Math.round(t.feedbackCompletionRate * 100);
      return [
        idx + 1,
        getTraineeDisplayName(t),
        t.email || "",
        ...formVals,
        formatTimestampDisplay(t.latestFeedbackStr),
        `${rate}%`
      ];
    });
  } else if (tabTarget === "#tabReport") {
    filename = `report_${sec.sectionId}.csv`;
    const showEmail = document.getElementById("reportShowEmail")?.checked || false;
    if (showEmail) reportState.callbacks.logEmailReveal("csv_export");
    headers = ["Đợt khảo sát", "Câu hỏi", "Loại", "Câu trả lời"];
    if (showEmail) headers.push("Email");

    const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
    const round =
      (reportState.currentFeedbackSummary?.rounds || []).find((r) => r.mappingId === selectedMappingId) ||
      (reportState.currentFeedbackSummary?.rounds || [])[0];
    if (round) {
      (round.questions || []).forEach((q) => {
        if (q.kind === "single" || q.kind === "multi" || q.kind === "scale") {
          (q.options || []).forEach((opt) => {
            const row = [round.formTitle, q.text, q.type, `${opt.label}: ${opt.count} lượt (${opt.percent}%)`];
            if (showEmail) row.push("");
            rows.push(row);
          });
        } else if (q.kind === "nps") {
          const groups = q.groups || {};
          const npsSummary = `NPS: ${q.npsScore > 0 ? "+" : ""}${q.npsScore} | Điểm TB: ${q.average}/10 (Promoters: ${groups.promoters?.percent || 0}%, Passives: ${groups.passives?.percent || 0}%, Detractors: ${groups.detractors?.percent || 0}%)`;
          const summaryRow = [round.formTitle, q.text, q.type, npsSummary];
          if (showEmail) summaryRow.push("");
          rows.push(summaryRow);
          (q.options || []).forEach((opt) => {
            const row = [round.formTitle, q.text, q.type, `Điểm ${opt.label}: ${opt.count} lượt (${opt.percent}%)`];
            if (showEmail) row.push("");
            rows.push(row);
          });
        } else {
          (q.texts || []).forEach((t) => {
            const row = [round.formTitle, q.text, q.type, t.text || ""];
            if (showEmail) row.push(t.email || "");
            rows.push(row);
          });
        }
      });
    }
  }

  const csvContent =
    "\uFEFF" +
    [
      headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
      ...rows.map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function printClassReport() {
  const sec = reportState.currentModalSection;
  if (!sec) return;
  const showEmail = document.getElementById("reportShowEmail")?.checked || false;
  if (showEmail) reportState.callbacks.logEmailReveal("print");

  const contentEl = document.getElementById("reportContent");
  if (!contentEl) return;

  const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
  const round =
    (reportState.currentFeedbackSummary?.rounds || []).find((r) => r.mappingId === selectedMappingId) ||
    (reportState.currentFeedbackSummary?.rounds || [])[0];
  const roundTitle = round ? round.formTitle : "Báo cáo lớp học";

  const tempAddedIds = [];
  if (round && Array.isArray(round.questions)) {
    round.questions.forEach((q) => {
      if ((q.texts || []).length > 10 && !reportState.reportExpandedQuotes.has(q.questionId)) {
        reportState.reportExpandedQuotes.add(q.questionId);
        tempAddedIds.push(q.questionId);
      }
    });
  }
  if (tempAddedIds.length > 0) reportState.callbacks.renderReportFeedbackDetails();
  const printableHtml = contentEl.innerHTML;
  if (tempAddedIds.length > 0) {
    tempAddedIds.forEach((id) => reportState.reportExpandedQuotes.delete(id));
    reportState.callbacks.renderReportFeedbackDetails();
  }

  const printIframe = document.createElement("iframe");
  printIframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
  document.body.appendChild(printIframe);

  const cleanupPrintIframe = () => {
    if (document.body.contains(printIframe)) document.body.removeChild(printIframe);
  };

  const printDoc = printIframe.contentWindow.document;
  printDoc.open();
  printDoc.write(`
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <title>Báo cáo ${escapeHTML(sec.sectionId)} - ${escapeHTML(roundTitle)}</title>
      <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" />
      <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4; margin: 12mm; }
        body { font-family: 'Be Vietnam Pro', system-ui, sans-serif; font-size: 12px; color: #1e293b; margin: 0; background: #fff; }
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
        .rpt-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin-bottom: 12px; background: #fff; }
        .rpt-avoid-break { break-inside: avoid; page-break-inside: avoid; }
        .rpt-no-print { display: none !important; }
        .rpt-kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; }
        .rpt-kpi-val { font-size: 1.3rem; font-weight: 700; color: #1e293b; }
        .rpt-kpi-lbl { font-size: 0.7rem; color: #64748b; text-transform: uppercase; font-weight: 600; margin-top: 2px; }
        .rpt-quote { border-left: 3px solid #003087; background: #f8fafc; padding: 8px 12px; margin-bottom: 6px; font-size: 11px; line-height: 1.4; break-inside: avoid; }
        .rpt-email { font-size: 10px; color: #64748b; font-weight: 600; margin-left: 6px; }
        .rpt-legend-item { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; margin-right: 12px; margin-bottom: 4px; }
        .rpt-legend-color { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
        .progress { background: #e2e8f0; border-radius: 4px; height: 8px; overflow: hidden; margin-top: 4px; }
        .progress-bar { height: 100%; }
        .bg-success { background-color: #10b981 !important; }
        .bg-info { background-color: #06b6d4 !important; }
        .row { display: flex; flex-wrap: wrap; margin: 0 -6px; }
        .col-12 { width: 100%; padding: 0 6px; }
        .col-6 { width: 50%; padding: 0 6px; }
        .col-md-3 { width: 25%; padding: 0 6px; }
        .col-md-4 { width: 33.333%; padding: 0 6px; }
        .col-md-5 { width: 41.6667%; padding: 0 6px; }
        .col-md-7 { width: 58.3333%; padding: 0 6px; }
        .col-lg-6 { width: 50%; padding: 0 6px; }
        .d-flex { display: flex; }
        .align-items-center { align-items: center; }
        .justify-content-between { justify-content: space-between; }
        .justify-content-center { justify-content: center; }
        .flex-wrap { flex-wrap: wrap; }
        .fw-bold { font-weight: 700; }
        .fw-semibold { font-weight: 600; }
        .text-primary { color: #003087 !important; }
        .text-secondary, .text-muted { color: #64748b !important; }
        .text-dark { color: #1e293b !important; }
        .text-success { color: #10b981 !important; }
        .text-info { color: #0284c7 !important; }
        .text-warning { color: #d97706 !important; }
        .text-danger { color: #dc2626 !important; }
        .text-end { text-align: right; }
        .badge { display: inline-block; padding: 4px 8px; border-radius: 4px; font-size: 10px; font-weight: 600; }
        .bg-light { background-color: #f1f5f9 !important; }
        .bg-warning { background-color: #fef3c7 !important; color: #92400e !important; }
        .bg-danger { background-color: #fee2e2 !important; color: #991b1b !important; }
        .bg-secondary { background-color: #f1f5f9 !important; color: #475569 !important; }
        .bg-white { background-color: #ffffff !important; }
        .p-2 { padding: 8px; }
        .rounded { border-radius: 6px; }
        .fst-italic { font-style: italic; }
        .gap-1 { gap: 4px; }
        .gap-2 { gap: 8px; }
        .gap-3 { gap: 12px; }
        .border { border: 1px solid #cbd5e1; }
        hr { border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0; }
        .rpt-footer-note { font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 16px; text-align: center; }
      </style>
    </head>
    <body>
      ${printableHtml}
      ${showEmail ? '<div class="rpt-footer-note">Báo cáo có chứa thông tin cá nhân (email học viên) - Chỉ lưu hành nội bộ / Contains trainee personal data - internal use only.</div>' : ""}
    </body>
    </html>
  `);
  printDoc.close();

  let cleaned = false;
  const safeCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cleanupPrintIframe();
  };
  if (printIframe.contentWindow) printIframe.contentWindow.onafterprint = safeCleanup;
  setTimeout(() => {
    try {
      printIframe.contentWindow?.focus();
      printIframe.contentWindow?.print();
    } finally {
      setTimeout(safeCleanup, 10000);
    }
  }, 450);
}
