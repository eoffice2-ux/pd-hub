/**
 * public/js/report/enrollment.js
 * Trainee profile lookup/save + register-on-behalf (R-1/R-2), mass register (R-3),
 * and remove registration confirm modal (R-4).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { createCombobox, renderBilingualOrgOption } from "/js/shared/ui/combobox.js";
import { mountExistingModal, closeModalByElement } from "/js/shared/ui/modal-engine.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import {
  reportState,
  escapeHTML,
  notifyToast,
  showStaffModalMsg,
  reportGet,
  reportPost
} from "./state.js";

let staffOrgCombo = null;
let staffRegLookedUpEmail = "";
let massRegPreviewData = null;
let pendingRemoveRegEmail = "";

function setStaffRegUnlocked(unlocked) {
  const fs = document.getElementById("staffRegFields");
  const btn = document.getElementById("btnStaffSaveAndRegister");
  if (fs) fs.disabled = !unlocked;
  if (btn) btn.disabled = !unlocked;
}

export function onStaffRegEmailInput() {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  if (email !== staffRegLookedUpEmail) {
    staffRegLookedUpEmail = "";
    setStaffRegUnlocked(false);
  }
}

export function openStaffRegisterModal() {
  showStaffModalMsg("staffRegMsg", "");
  showStaffModalMsg("massRegMsg", "");
  staffRegLookedUpEmail = "";
  massRegPreviewData = null;
  const emailEl = document.getElementById("staffRegEmail");
  if (emailEl) emailEl.value = "";
  ["staffRegName", "staffRegPhone", "staffRegOrg", "staffRegOrgId", "staffRegPosition"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const genderEl = document.getElementById("staffRegGender");
  if (genderEl) genderEl.value = "Male";
  document.getElementById("staffRegOrgResults")?.classList.add("d-none");
  document.getElementById("massRegPreviewBox")?.classList.add("d-none");
  const fileEl = document.getElementById("massRegFileInput");
  if (fileEl) fileEl.value = "";
  setStaffRegUnlocked(false);
  initStaffOrgCombobox();

  mountExistingModal(document.getElementById("staffRegisterModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => staffOrgCombo?.close()
  });
}

export async function lookupStaffTraineeProfile() {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng nhập email hợp lệ / Enter a valid email.");
  }
  showStaffModalMsg("staffRegMsg", "");
  const lookupBtn = document.getElementById("btnStaffLookup");
  if (lookupBtn) lookupBtn.disabled = true;
  try {
    const json = await reportGet(`/api/report/trainee-profile?email=${encodeURIComponent(email)}`);
    const p = json.data?.profile;
    staffRegLookedUpEmail = email;
    setStaffRegUnlocked(true);

    if (!p) {
      ["staffRegName", "staffRegPhone", "staffRegOrg", "staffRegOrgId", "staffRegPosition"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      if (email.endsWith("@eiu.edu.vn")) {
        const orgEl = document.getElementById("staffRegOrg");
        const orgIdEl = document.getElementById("staffRegOrgId");
        if (orgEl) orgEl.value = "Trường Đại học Quốc tế Miền Đông";
        if (orgIdEl) orgIdEl.value = "EIU";
      }
      showStaffModalMsg(
        "staffRegMsg",
        "Chưa có hồ sơ. Vui lòng điền Họ tên, Giới tính, Tổ chức, Chức vụ (SĐT tùy chọn) rồi bấm Lưu & Đăng ký.",
        "warning"
      );
      return;
    }

    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = v;
    };
    setVal("staffRegName", p["trainee full name"] || p.full_name || "");
    setVal("staffRegPhone", p["trainee phone"] || p["phone number"] || p.phone || "");
    setVal("staffRegGender", p["trainee gender"] || p["gender"] || "Male");
    setVal("staffRegOrg", p["trainee organization new"] || p["organization name"] || p["trainee organization id"] || "");
    setVal("staffRegOrgId", p["trainee organization id"] || p["organization id"] || "");
    setVal("staffRegPosition", p["trainee position"] || p["position"] || "");
    showStaffModalMsg("staffRegMsg", "Đã tải hồ sơ học viên. Kiểm tra thông tin và bấm Lưu & Đăng ký.", "success");
  } catch (err) {
    staffRegLookedUpEmail = "";
    setStaffRegUnlocked(false);
    showStaffModalMsg("staffRegMsg", err?.message || String(err));
  } finally {
    if (lookupBtn) lookupBtn.disabled = false;
  }
}

export function initStaffOrgCombobox() {
  const input = document.getElementById("staffRegOrg");
  if (!input || staffOrgCombo) return;
  input.addEventListener("input", () => {
    const orgIdEl = document.getElementById("staffRegOrgId");
    if (orgIdEl) orgIdEl.value = "";
  });
  staffOrgCombo = createCombobox(input, {
    labelKey: "label",
    valueKey: "id",
    allowOtherValues: true,
    minQueryLength: 2,
    debounceMs: 220,
    loadingText: "Searching organizations...",
    emptyText: "No matching organizations.",
    fetchItems: async (q) => {
      const json = await reportGet(`/api/trainee/organizations/search?q=${encodeURIComponent(q)}&verified_only=1`);
      const items = (Array.isArray(json?.data) ? json.data : []).slice(0, 12).map((o) => ({
        id: String(o.id || "").trim(),
        name_vn: o.name_vn || o.nameVn || "",
        name_gb: o.name_gb || o.nameEn || "",
        source: o.source || "official",
        label: String(o.nameVn || o.name_vn || o.name || o.nameEn || o.name_gb || o.id || "").trim()
      }));
      return { items };
    },
    renderOption: (o, idx) =>
      renderBilingualOrgOption(o, idx, { lang: document.documentElement.lang === "en" ? "en" : "vi" }),
    onSelect: (_val, item) => selectStaffOrg(item.label, item.id)
  });
}

function selectStaffOrg(name, id) {
  const orgEl = document.getElementById("staffRegOrg");
  const orgIdEl = document.getElementById("staffRegOrgId");
  if (orgEl) orgEl.value = name;
  if (orgIdEl) orgIdEl.value = id;
  document.getElementById("staffRegOrgResults")?.classList.add("d-none");
  staffOrgCombo?.close();
}

export async function submitSaveAndRegisterOnBehalf(btn) {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  const sectionId = reportState.currentModalSection?.sectionId || "";
  if (!email || !sectionId) {
    return showStaffModalMsg("staffRegMsg", "Thiếu email học viên hoặc mã lớp.");
  }
  if (email !== staffRegLookedUpEmail) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng bấm Kiểm tra (Lookup) cho email này trước.");
  }

  const fullName = String(document.getElementById("staffRegName")?.value || "").trim();
  const phone = String(document.getElementById("staffRegPhone")?.value || "").trim();
  const gender = String(document.getElementById("staffRegGender")?.value || "").trim();
  const organization = String(document.getElementById("staffRegOrg")?.value || "").trim();
  const organizationId = String(document.getElementById("staffRegOrgId")?.value || "").trim();
  const position = String(document.getElementById("staffRegPosition")?.value || "").trim();

  if (!fullName || !gender || !organization || !position) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng điền đủ Họ tên, Giới tính, Tổ chức và Chức vụ (SĐT tùy chọn).");
  }

  if (btn) btn.disabled = true;
  try {
    const regJson = await withGlobalLoading(async () => {
      await reportPost("/api/report/trainee-profile", {
        email,
        fullName,
        phone: phone || "N/A",
        gender,
        organization,
        organizationId,
        position
      });
      const out = await reportPost("/api/report/register-on-behalf", {
        email,
        sectionId,
        overrideCapacity: true,
        overrideWindow: true
      });
      await reportState.callbacks.loadReportData(false, t("common.updating_data"));
      return out;
    }, { message: t("common.saving"), buttonEl: btn });
    const emailNote =
      regJson.data?.emailSkippedReason === "section_ended"
        ? " (Không gửi email vì lớp đã kết thúc)"
        : regJson.data?.emailSent
          ? " (Đã gửi email xác nhận)"
          : "";
    const okMsg = `Đã lưu & đăng ký ${email} (${regJson.data?.status || "Success"})${emailNote}.`;
    showStaffModalMsg("staffRegMsg", okMsg, "success");
    notifyToast(okMsg, "success");
    const refreshed = reportState.allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) reportState.callbacks.openClassDetail(refreshed.sectionId);
  } catch (err) {
    showStaffModalMsg("staffRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

let xlsxLoadPromise = null;

function ensureXlsxLoaded() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (xlsxLoadPromise) return xlsxLoadPromise;
  xlsxLoadPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
    s.async = true;
    s.onload = () => {
      if (window.XLSX) resolve(window.XLSX);
      else {
        xlsxLoadPromise = null;
        reject(new Error("Không thể khởi tạo thư viện Excel."));
      }
    };
    s.onerror = () => {
      xlsxLoadPromise = null;
      reject(new Error("Không thể tải thư viện Excel. Vui lòng kiểm tra kết nối và thử lại."));
    };
    document.head.appendChild(s);
  });
  return xlsxLoadPromise;
}

export async function downloadMassRegisterTemplate() {
  try {
    const XLSX = await ensureXlsxLoaded();
    const rows = [
      ["email", "full_name", "gender", "phone", "organization", "position"],
      ["nguyenvana@eiu.edu.vn", "Nguyen Van A", "Male", "0901234567", "Trường Đại học Quốc tế Miền Đông", "Lecturer"]
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "MassRegister");
    XLSX.writeFile(wb, "PDHub_Mass_Register_Template.xlsx");
  } catch (err) {
    showStaffModalMsg("massRegMsg", err?.message || "Thư viện Excel chưa sẵn sàng, vui lòng thử lại.");
  }
}

export async function handleMassRegisterFile(input) {
  showStaffModalMsg("massRegMsg", "");
  const file = input?.files?.[0];
  if (!file) return;
  const sectionId = reportState.currentModalSection?.sectionId || "";
  if (!sectionId) return showStaffModalMsg("massRegMsg", "Không xác định được lớp học.");

  try {
    const XLSX = await ensureXlsxLoaded();
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) throw new Error("File Excel trống.");
    const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: "" });
    if (rawRows.length === 0) throw new Error("Không có dòng dữ liệu nào trong file.");
    if (rawRows.length > 100) throw new Error("Tối đa 100 dòng mỗi lần tải lên.");

    const normalized = rawRows.map((r) => {
      const lower = {};
      Object.keys(r).forEach((k) => {
        lower[String(k || "").trim().toLowerCase().replace(/\s+/g, "_")] = String(r[k] ?? "").trim();
      });
      return {
        email: lower.email || lower.trainee_email || "",
        fullName: lower.full_name || lower.fullname || lower.name || "",
        gender: lower.gender || "",
        phone: lower.phone || "",
        organization: lower.organization || lower.org || "",
        position: lower.position || ""
      };
    });

    const json = await reportPost("/api/report/mass-register", {
      mode: "preview",
      sectionId,
      rows: normalized
    });
    massRegPreviewData = json.data;
    renderMassRegPreviewTable();
  } catch (err) {
    document.getElementById("massRegPreviewBox")?.classList.add("d-none");
    showStaffModalMsg("massRegMsg", err?.message || String(err));
  }
}

function renderMassRegPreviewTable() {
  if (!massRegPreviewData) return;
  const { rows = [], orgOptions = [] } = massRegPreviewData;
  const box = document.getElementById("massRegPreviewBox");
  const badgesEl = document.getElementById("massRegSummaryBadges");
  const tbody = document.getElementById("massRegPreviewBody");
  if (!box || !tbody) return;

  const counts = { existing_ready: 0, new_ready: 0, needs_org: 0, already_registered: 0, invalid: 0 };
  rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });
  if (badgesEl) {
    badgesEl.innerHTML = `
      <span class="badge bg-info">Existing: ${counts.existing_ready}</span>
      <span class="badge bg-success">New Ready: ${counts.new_ready}</span>
      <span class="badge bg-warning">Needs Org: ${counts.needs_org}</span>
      <span class="badge bg-secondary">Already Reg: ${counts.already_registered}</span>
      <span class="badge bg-danger">Invalid: ${counts.invalid}</span>`;
  }

  tbody.innerHTML = rows
    .map((r, idx) => {
      const statusMap = {
        existing_ready: '<span class="badge bg-info">Existing (Ready)</span>',
        new_ready: '<span class="badge bg-success">New (Ready)</span>',
        needs_org: '<span class="badge bg-warning">Select Org</span>',
        already_registered: '<span class="badge bg-secondary">Already Registered</span>',
        invalid: `<span class="badge bg-danger">${escapeHtml(r.error || "Invalid")}</span>`
      };
      const isEditableOrg = r.status === "new_ready" || r.status === "needs_org";
      const orgCell = isEditableOrg
        ? `<select class="form-select form-select-sm" data-action-change="mass-reg-org" data-idx="${idx}">
             <option value="">-- Select Organization --</option>
             ${orgOptions.map((o) => `<option value="${escapeHtml(o.id)}" ${o.id === r.organizationId ? "selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}
           </select>`
        : `<span class="small text-muted">${escapeHtml(r.organization || "-")}</span>`;
      return `<tr>
        <td>${r.index}</td>
        <td>${escapeHtml(r.email)}</td>
        <td>${escapeHtml(r.fullName || "-")}</td>
        <td>${escapeHtml(r.gender || "-")}</td>
        <td>${escapeHtml(r.position || "-")}</td>
        <td>${statusMap[r.status] || escapeHtml(r.status)}</td>
        <td>${orgCell}</td>
      </tr>`;
    })
    .join("");

  const readyCount = counts.existing_ready + counts.new_ready;
  const commitBtn = document.getElementById("btnMassRegCommit");
  if (commitBtn) commitBtn.disabled = readyCount === 0;
  box.classList.remove("d-none");
}

export function onMassRegOrgChange(idx, orgId) {
  const row = massRegPreviewData?.rows?.[idx];
  if (!row) return;
  const opt = (massRegPreviewData.orgOptions || []).find((o) => o.id === orgId);
  row.organizationId = orgId;
  row.organization = opt ? opt.name : "";
  if (row.status === "needs_org" && orgId) {
    row.status = "new_ready";
    row.error = null;
  } else if (row.status === "new_ready" && !orgId) {
    row.status = "needs_org";
    row.error = "Select Organization";
  }
  renderMassRegPreviewTable();
}

export async function submitMassRegister(btn) {
  if (!massRegPreviewData) return;
  const sectionId = massRegPreviewData.sectionId || reportState.currentModalSection?.sectionId || "";
  const actionable = (massRegPreviewData.rows || []).filter(
    (r) => r.status === "existing_ready" || r.status === "new_ready"
  );
  if (actionable.length === 0) {
    return showStaffModalMsg("massRegMsg", "Không có dòng hợp lệ để đăng ký.");
  }
  if (btn) btn.disabled = true;
  try {
    const json = await reportPost("/api/report/mass-register", {
      mode: "commit",
      sectionId,
      rows: actionable
    });
    const s = json.data?.summary || {};
    const emailNote = s.sectionEnded
      ? " (Không gửi email vì lớp đã kết thúc)"
      : ` (Đã gửi ${s.emailSentCount || 0} email)`;
    const msgText = `Hoàn tất: Tạo mới & ĐK ${s.createdAndRegistered || 0}, ĐK hồ sơ có sẵn ${s.registeredExisting || 0}, Đã ĐK trước đó ${s.alreadyRegistered || 0}, Lỗi ${s.failed || 0}.${emailNote}`;
    showStaffModalMsg("massRegMsg", msgText, (s.failed || 0) > 0 ? "warning" : "success");
    notifyToast(msgText, (s.failed || 0) > 0 ? "warning" : "success");
    await reportState.callbacks.loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = reportState.allSectionsData.find((sec) => sec.sectionId === sectionId);
    if (refreshed) reportState.callbacks.openClassDetail(refreshed.sectionId);
  } catch (err) {
    showStaffModalMsg("massRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function openRemoveRegModal(email, name) {
  pendingRemoveRegEmail = String(email || "").trim().toLowerCase();
  showStaffModalMsg("removeRegMsg", "");
  const promptEl = document.getElementById("removeRegPrompt");
  if (promptEl) {
    const secName = reportState.currentModalSection?.courseName || reportState.currentModalSection?.sectionId || "";
    promptEl.innerHTML = `Bạn có chắc muốn xóa học viên <b>${escapeHTML(name || pendingRemoveRegEmail)}</b> (<span class="text-muted">${escapeHTML(pendingRemoveRegEmail)}</span>) khỏi lớp <b>${escapeHTML(secName)}</b>?`;
  }
  const btn = document.getElementById("btnConfirmRemoveReg");
  if (btn) btn.disabled = !pendingRemoveRegEmail;
  mountExistingModal(document.getElementById("removeRegConfirmModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export async function confirmRemoveReg(btn) {
  const email = pendingRemoveRegEmail;
  const sectionId = reportState.currentModalSection?.sectionId || "";
  if (!email || !sectionId) return showStaffModalMsg("removeRegMsg", "Missing trainee email or sectionId.");
  if (btn) btn.disabled = true;
  try {
    await reportPost("/api/report/remove-registration", { email, sectionId });
    closeModalByElement(document.getElementById("removeRegConfirmModal"));
    notifyToast(`Đã xóa ${email} khỏi lớp.`, "success");
    await reportState.callbacks.loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = reportState.allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) {
      reportState.currentModalSection = refreshed;
      reportState.callbacks.openClassDetail(refreshed.sectionId);
    }
  } catch (err) {
    showStaffModalMsg("removeRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}
