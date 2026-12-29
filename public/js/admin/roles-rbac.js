/**
 * public/js/admin/roles-rbac.js
 * User role matrix, assignment (A-1), edit modal (A-2), 2-click revoke (A-3),
 * RBAC policy editor (A-4), and 2 Layer 1 org comboboxes.
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { createCombobox, renderBilingualOrgOption } from "/js/shared/ui/combobox.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { state, apiGet, apiPost, apiDelete, notifyToast } from "./state.js";

let roleCompanyCombo = null;
let modalRoleCompanyCombo = null;

export function renderDepartmentCheckboxes(containerId, selectedDepts = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const selSet = new Set((selectedDepts || []).map((d) => String(d || "").toLowerCase().trim()));
  container.innerHTML = (state.eiuDepartmentsList || [])
    .map((d) => {
      const cleanName = escapeHtml(d.name || d.id);
      const isChecked =
        selSet.has(String(d.id || "").toLowerCase().trim()) ||
        selSet.has(String(d.name || "").toLowerCase().trim());
      return `<label class="dept-pill-checkbox"><input type="checkbox" value="${cleanName}" data-dept-id="${escapeHtml(d.id || "")}" ${isChecked ? "checked" : ""}><span>${cleanName}</span></label>`;
    })
    .join("");
}

function resolveDeptDisplayName(val) {
  if (!val) return "";
  const clean = String(val).toLowerCase().trim();
  const found = (state.eiuDepartmentsList || []).find(
    (d) =>
      String(d.id || "").toLowerCase().trim() === clean ||
      String(d.name || "").toLowerCase().trim() === clean
  );
  return found ? found.name || found.id : val;
}

function getSelectedTypes(prefix = "roleType") {
  const types = [];
  if (document.getElementById(prefix + "Industry")?.checked) types.push("Industry");
  if (document.getElementById(prefix + "Staff")?.checked) types.push("Staff");
  if (document.getElementById(prefix + "Student")?.checked) types.push("Student");
  return types;
}

function setSelectedTypes(prefix = "roleType", typesArray = ["Industry", "Staff", "Student"]) {
  const set = new Set((typesArray || []).map((v) => String(v || "").toLowerCase().trim()));
  if (set.has("all")) {
    set.add("industry");
    set.add("staff");
    set.add("student");
  }
  const chkInd = document.getElementById(prefix + "Industry");
  const chkStaff = document.getElementById(prefix + "Staff");
  const chkStud = document.getElementById(prefix + "Student");
  if (chkInd) chkInd.checked = set.has("industry");
  if (chkStaff) chkStaff.checked = set.has("staff");
  if (chkStud) chkStud.checked = set.has("student");
}
export function toggleAllDepts(containerId, checkAll) {
  document.getElementById(containerId)?.querySelectorAll('input[type="checkbox"]').forEach((chk) => { chk.checked = Boolean(checkAll); });
}
function getSelectedDepts(containerId) {
  const checked = [];
  document.getElementById(containerId)?.querySelectorAll('input[type="checkbox"]:checked').forEach((chk) => { if (chk.value) checked.push(chk.value.trim()); });
  return checked;
}

export function checkRoleEiuDepartmentVisibility(prefix = "") {
  const compInput = document.getElementById(prefix ? "modalRoleClientCompany" : "roleClientCompany");
  const deptsBox = document.getElementById(prefix ? "modalRoleClientDeptsBox" : "roleClientDeptsBox");
  const staffWrap = document.getElementById(prefix ? "modalRoleTypeStaffWrapper" : "roleTypeStaffWrapper");
  const studWrap = document.getElementById(prefix ? "modalRoleTypeStudentWrapper" : "roleTypeStudentWrapper");
  const typePrefix = prefix ? "modalRoleType" : "roleType";

  const cid = (compInput?.dataset?.companyId || compInput?.value || "").trim().toUpperCase();
  const isEiu = cid === "EIU" || cid.includes("EASTERN") || cid.includes("MIỀN ĐÔNG");

  if (isEiu) {
    deptsBox?.classList.remove("hidden");
    if (staffWrap) staffWrap.style.display = "";
    if (studWrap) studWrap.style.display = "";
  } else {
    deptsBox?.classList.add("hidden");
    if (staffWrap) staffWrap.style.display = "none";
    if (studWrap) studWrap.style.display = "none";
    const chkInd = document.getElementById(typePrefix + "Industry");
    const chkStaff = document.getElementById(typePrefix + "Staff");
    const chkStud = document.getElementById(typePrefix + "Student");
    if (chkInd) chkInd.checked = true;
    if (chkStaff) chkStaff.checked = false;
    if (chkStud) chkStud.checked = false;
    toggleAllDepts(prefix ? "modalRoleClientDeptsContainer" : "roleClientDeptsContainer", false);
  }
}

function setCompanySelection(prefix, cid, cname) {
  const input = document.getElementById(prefix ? "modalRoleClientCompany" : "roleClientCompany");
  const prev = document.getElementById(
    prefix ? "modalRoleClientCompanyPreview" : "roleClientCompanyPreview"
  );
  if (input) {
    input.value = cname || cid || "";
    input.dataset.companyId = cid || "";
    input.dataset.companyName = cname || "";
  }
  if (prev) {
    if (cname || cid) {
      prev.innerText = `Đã chọn: ${cname || cid}`;
      prev.classList.remove("hidden");
    } else {
      prev.classList.add("hidden");
    }
  }
  checkRoleEiuDepartmentVisibility(prefix);
}

export function setRoleCompanyQuick(cid, cname) {
  setCompanySelection("", cid, cname);
  roleCompanyCombo?.close();
}

export function setModalRoleCompanyQuick(cid, cname) {
  setCompanySelection("modal", cid, cname);
  modalRoleCompanyCombo?.close();
}

function initOrgCombobox(inputId, prefix) {
  const input = document.getElementById(inputId);
  if (!input) return null;
  input.addEventListener("input", () => {
    input.dataset.companyId = "";
    input.dataset.companyName = "";
    checkRoleEiuDepartmentVisibility(prefix);
  });
  return createCombobox(input, {
    labelKey: "label",
    valueKey: "company_id",
    allowOtherValues: true,
    minQueryLength: 2,
    debounceMs: 250,
    loadingText: "Searching companies...",
    emptyText: "No matching companies.",
    fetchItems: async (q) => {
      const res = await apiGet(`/api/admin/pending-orgs?search_oce=${encodeURIComponent(q)}`);
      const items = (res.data || []).map((c) => ({
        company_id: c.company_id,
        company_name_vn: c.company_name_vn || "",
        company_name_en: c.company_name_en || "",
        company_name: c.company_name_vn || c.company_name_en || c.company_id,
        label: c.company_name_vn || c.company_name_en || c.company_id
      }));
      return { items };
    },
    renderOption: (item, idx) =>
      renderBilingualOrgOption(item, idx, { lang: document.documentElement.lang === "en" ? "en" : "vi" }),
    onSelect: (_val, item) => {
      setCompanySelection(prefix, item.company_id, item.company_name);
    }
  });
}

export function initRoleComboboxes() {
  if (!roleCompanyCombo) roleCompanyCombo = initOrgCombobox("roleClientCompany", "");
  if (!modalRoleCompanyCombo) modalRoleCompanyCombo = initOrgCombobox("modalRoleClientCompany", "modal");
}

function renderRoleBadges(roles) {
  const list = Array.isArray(roles) ? roles : [roles];
  return list.map((r) => {
    const clean = String(r || "").toLowerCase().trim();
    if (clean === "super_user") return '<span class="pill" style="background:#fee2e2;color:#991b1b;border:1px solid rgba(185,28,28,0.3);font-weight:700;">⚡ super_user</span>';
    if (clean === "admin") return '<span class="pill" style="background:#f0f4ff;color:var(--c-navy);border:1px solid rgba(0,48,135,0.2);">🛡️ admin</span>';
    if (clean === "pdadmin") return '<span class="pill" style="background:#fef3c7;color:#92400e;">📋 PDAdmin</span>';
    if (clean === "report_viewer") return '<span class="pill" style="background:#d1fae5;color:#065f46;">📊 report_viewer</span>';
    if (clean === "client") return '<span class="pill" style="background:#e0f2fe;color:#0369a1;">🏢 client</span>';
    if (clean === "trainee") return '<span class="pill" style="background:#f1f5f9;color:#475569;">🎓 trainee</span>';
    return `<span class="pill">${escapeHtml(clean)}</span>`;
  }).join(" ");
}

function renderMatrixRow(r, i) {
  const roles = r.roles || [r.role];
  const isClient = roles.includes("client");
  const cid = r.companyId || (r.email.endsWith("@eiu.edu.vn") ? "EIU" : "");
  const displayName = r.companyName || (cid.toUpperCase() === "EIU" ? "Eastern International University" : cid);

  let compHtml = '<span class="muted small">-</span>';
  if (isClient) {
    if (!cid && !r.companyName) compHtml = '<span class="badge bg-light text-muted border">Unassigned</span>';
    else if (cid.toUpperCase() === "EIU" || displayName.includes("Eastern International")) {
      compHtml = '<span class="badge bg-primary-subtle text-primary border border-primary-subtle font-monospace"><i class="fas fa-university me-1"></i>Eastern International University</span>';
    } else {
      compHtml = `<span class="badge bg-info-subtle text-dark border"><i class="fas fa-building me-1"></i>${escapeHtml(displayName)}</span>`;
    }
  }

  let deptHtml = '<span class="muted small">-</span>';
  if (isClient) {
    const depts = r.clientScope?.departments;
    if (Array.isArray(depts) && depts.length > 0) {
      deptHtml = depts.map((d) => `<span class="badge bg-secondary me-1" style="font-size:10.5px;">${escapeHtml(resolveDeptDisplayName(d))}</span>`).join("");
    } else if (cid.toUpperCase() === "EIU") {
      deptHtml = '<span class="badge bg-light text-muted border">Tất cả Khoa (All)</span>';
    } else {
      deptHtml = '<span class="badge bg-light text-muted border">Toàn tổ chức</span>';
    }
  }

  let typeHtml = '<span class="muted small">-</span>';
  if (isClient) {
    const types = Array.isArray(r.clientScope?.traineeTypes)
      ? r.clientScope.traineeTypes
      : r.clientScope?.traineeType && r.clientScope.traineeType.toLowerCase() !== "all"
        ? [r.clientScope.traineeType]
        : ["Industry", "Staff", "Student"];
    const badges = [];
    if (types.some((v) => String(v).toLowerCase() === "industry")) badges.push('<span class="badge bg-secondary-subtle text-dark border me-1"><i class="fas fa-industry me-1"></i>Industry</span>');
    if (types.some((v) => String(v).toLowerCase() === "staff")) badges.push('<span class="badge bg-success-subtle text-success border border-success-subtle me-1"><i class="fas fa-user-tie me-1"></i>Staff</span>');
    if (types.some((v) => String(v).toLowerCase() === "student")) badges.push('<span class="badge bg-info-subtle text-primary border border-primary-subtle me-1"><i class="fas fa-graduation-cap me-1"></i>Student</span>');
    typeHtml = badges.length > 0 ? badges.join("") : '<span class="badge bg-light text-muted border">All</span>';
  }

  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  const isSelfRow = String(r.email || "").trim().toLowerCase() === currentAdminEmail;
  const assignedTime = r.assignedAt ? formatVnDateTime(r.assignedAt) : "-";

  return `<tr style="border-bottom:1px solid #f1f5f9;">
    <td style="text-align:center;font-weight:600;color:#64748b;">${i + 1}</td>
    <td><b>${escapeHtml(r.email)}</b></td>
    <td>${renderRoleBadges(roles)}</td>
    <td style="border-left:1px solid #eff6ff;background:rgba(239,246,255,0.2);">${compHtml}</td>
    <td style="background:rgba(239,246,255,0.2);">${deptHtml}</td>
    <td style="border-right:1px solid #eff6ff;background:rgba(239,246,255,0.2);">${typeHtml}</td>
    <td class="muted small">${escapeHtml(r.assignedBy || "-")}</td>
    <td class="muted small">${escapeHtml(assignedTime)}</td>
    <td style="text-align:right;white-space:nowrap;">
      <button type="button" class="secondary btn-edit-user-role" data-action="edit-user-role" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:11px;margin-right:4px;"
        data-email="${escapeHtml(r.email)}" data-roles="${escapeHtml(JSON.stringify(roles))}"
        data-company-id="${escapeHtml(r.companyId || "")}" data-client-scope="${escapeHtml(JSON.stringify(r.clientScope || null))}"
        data-company-name="${escapeHtml(r.companyName || "")}"><i class="fas fa-edit"></i><span>Edit</span></button>
      <button type="button" class="danger btn-remove-user-role" data-action="remove-user-role" style="display:inline-flex;align-items:center;gap:5px;padding:4px 9px;font-size:11px;"
        data-email="${escapeHtml(r.email)}" ${isSelfRow ? 'disabled title="Cannot delete your own admin role"' : ""}><i class="fas fa-trash"></i><span>Delete</span></button>
    </td>
  </tr>`;
}

export async function loadRoles() {
  const el = document.getElementById("rolesList");
  if (!el) return;
  try {
    const json = await apiGet("/api/admin/roles");
    const list = json.data || [];
    if (Array.isArray(json.departments) && json.departments.length > 0) state.eiuDepartmentsList = json.departments;
    renderDepartmentCheckboxes("roleClientDeptsContainer", []);
    if (list.length === 0) { el.innerHTML = '<div class="empty muted">Chưa có phân quyền nào được cài đặt.</div>'; return; }
    el.innerHTML = `<div style="overflow-x:auto;"><table class="role-matrix-table"><thead>
      <tr style="background:#f8fafc;border-bottom:1px solid #e2e8f0;">
        <th rowspan="2" style="width:40px;text-align:center;">#</th><th rowspan="2">User (Email)</th><th rowspan="2">Roles</th>
        <th colspan="3" style="text-align:center;background:#eff6ff;color:#1e40af;border-left:1px solid #bfdbfe;border-right:1px solid #bfdbfe;font-weight:700;"><i class="fas fa-chart-pie me-1"></i> Client Reporting Scope <span style="font-size:10px;font-weight:normal;color:#475569;display:block;">(Dùng cấu hình dữ liệu báo cáo trang /client)</span></th>
        <th rowspan="2">Assigned by</th><th rowspan="2">Time</th><th rowspan="2" style="text-align:right;">Actions</th>
      </tr>
      <tr style="background:#f1f5f9;border-bottom:2px solid #cbd5e1;">
        <th style="font-size:11px;color:#475569;border-left:1px solid #bfdbfe;">Company</th>
        <th style="font-size:11px;color:#475569;">Department(s)</th>
        <th style="font-size:11px;color:#475569;border-right:1px solid #bfdbfe;">Type (Staff / Student)</th>
      </tr>
    </thead><tbody>${list.map((r, i) => renderMatrixRow(r, i)).join("")}</tbody></table></div>`;
  } catch (err) {
    el.innerHTML = `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

export function toggleClientOrgField(isClientChecked) {
  const box = document.getElementById("clientOrgConfigBox");
  if (!box) return;
  if (isClientChecked) {
    box.classList.remove("hidden");
    const email = (document.getElementById("roleEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("roleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setRoleCompanyQuick("EIU", "Eastern International University");
    } else {
      checkRoleEiuDepartmentVisibility("");
    }
    renderDepartmentCheckboxes("roleClientDeptsContainer", []);
  } else {
    box.classList.add("hidden");
  }
}

export function toggleModalClientOrg(isClientChecked) {
  const box = document.getElementById("modalClientOrgConfigBox");
  if (!box) return;
  if (isClientChecked) {
    box.classList.remove("hidden");
    const email = (document.getElementById("modalUserEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("modalRoleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setModalRoleCompanyQuick("EIU", "Eastern International University");
    } else {
      checkRoleEiuDepartmentVisibility("modal");
    }
    renderDepartmentCheckboxes("modalRoleClientDeptsContainer", []);
  } else {
    box.classList.add("hidden");
  }
}

export function openEditUserModal(email, roles, companyId, clientScope, companyName) {
  const modal = document.getElementById("editUserRoleModal");
  if (!modal) return;
  document.getElementById("modalUserEmail").value = email;
  document.getElementById("modalUserEmailBadge").innerHTML = `<i class="fas fa-user me-2 text-primary"></i>User: <b class="font-monospace text-primary">${escapeHtml(email)}</b>`;

  const set = new Set((roles || []).map((r) => String(r).toLowerCase().trim()));
  document.getElementById("modalChkRoleTrainee").checked = set.has("trainee");
  const isClient = set.has("client");
  document.getElementById("modalChkRoleClient").checked = isClient;
  document.getElementById("modalChkRoleReport").checked = set.has("report_viewer");
  if (document.getElementById("modalChkRolePdadmin")) document.getElementById("modalChkRolePdadmin").checked = set.has("pdadmin");
  document.getElementById("modalChkRoleAdmin").checked = set.has("admin");
  document.getElementById("modalChkRoleSuper").checked = set.has("super_user");

  if (isClient) {
    const cid = companyId || (email.endsWith("@eiu.edu.vn") ? "EIU" : "");
    const cname = companyName || (cid === "EIU" ? "Eastern International University" : cid);
    setCompanySelection("modal", cid, cname);
  } else {
    setCompanySelection("modal", "", "");
  }

  toggleModalClientOrg(isClient);
  if (isClient) {
    const types = clientScope?.traineeTypes || (clientScope?.traineeType ? [clientScope.traineeType] : ["Industry", "Staff", "Student"]);
    setSelectedTypes("modalRoleType", types);
    renderDepartmentCheckboxes("modalRoleClientDeptsContainer", clientScope?.departments || []);
    checkRoleEiuDepartmentVisibility("modal");
  }

  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  const isSelfEdit = String(email || "").trim().toLowerCase() === currentAdminEmail;
  const msg = document.getElementById("modalRoleMsg");
  if (msg) {
    if (isSelfEdit) {
      msg.className = "empty warn";
      msg.innerText = "Note: You cannot remove your own admin/super_user privileges.";
    } else {
      msg.className = "empty hidden";
      msg.innerText = "";
    }
  }

  state.editRoleModalHandle = mountExistingModal(modal, {
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => {
      modalRoleCompanyCombo?.close();
      state.editRoleModalHandle = null;
    }
  });
}

export function closeEditUserModal() {
  state.editRoleModalHandle?.close();
}

function collectRolePayload(prefix, email) {
  const chkId = (name) => (prefix ? `modalChkRole${name}` : `chkRole${name}`);
  const selectedRoles = [];
  if (document.getElementById(chkId("Trainee"))?.checked) selectedRoles.push("trainee");
  if (document.getElementById(chkId("Client"))?.checked) selectedRoles.push("client");
  if (document.getElementById(chkId("Report"))?.checked) selectedRoles.push("report_viewer");
  if (document.getElementById(chkId("Pdadmin"))?.checked) selectedRoles.push("pdadmin");
  if (document.getElementById(chkId("Admin"))?.checked) selectedRoles.push("admin");
  if (document.getElementById(chkId("Super"))?.checked) selectedRoles.push("super_user");

  let companyId = "";
  let companyName = "";
  let clientScope = null;
  if (selectedRoles.includes("client")) {
    const compInput = document.getElementById(prefix ? "modalRoleClientCompany" : "roleClientCompany");
    companyId = (compInput?.dataset?.companyId || compInput?.value || "").trim();
    companyName = (compInput?.dataset?.companyName || compInput?.value || "").trim();
    if (!companyId && email.endsWith("@eiu.edu.vn")) {
      companyId = "EIU";
      companyName = "Eastern International University";
    }
    const selectedTypes = getSelectedTypes(prefix ? "modalRoleType" : "roleType");
    const depts = getSelectedDepts(prefix ? "modalRoleClientDeptsContainer" : "roleClientDeptsContainer");
    if (companyId.toUpperCase() === "EIU" || companyName.toUpperCase().includes("EASTERN INTERNATIONAL") || companyName.toUpperCase().includes("MIỀN ĐÔNG")) {
      companyId = "EIU";
      companyName = "Eastern International University";
      clientScope = { traineeTypes: selectedTypes, traineeType: selectedTypes.length === 1 ? selectedTypes[0] : "all", departments: depts };
    } else {
      clientScope = { traineeTypes: selectedTypes.length > 0 ? selectedTypes : ["Industry"], traineeType: "Industry", departments: [] };
    }
  }
  return { email, roles: selectedRoles, companyId, companyName, clientScope };
}

export async function saveModalUserRoles(btn) {
  const email = (document.getElementById("modalUserEmail")?.value || "").trim().toLowerCase();
  const msg = document.getElementById("modalRoleMsg");
  const payload = collectRolePayload("modal", email);

  if (!email || !email.includes("@")) {
    if (msg) { msg.className = "empty warn"; msg.innerText = "Email không hợp lệ."; }
    return;
  }
  if (payload.roles.length === 0) {
    if (msg) { msg.className = "empty warn"; msg.innerText = "Chọn ít nhất 1 vai trò."; }
    return;
  }
  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  if (email === currentAdminEmail && !payload.roles.includes("admin") && !payload.roles.includes("super_user")) {
    if (msg) { msg.className = "empty bad"; msg.innerText = "Cannot remove or downgrade your own admin/super_user role."; }
    return;
  }

  const old = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "Saving..."; }
  try {
    await apiPost("/api/admin/roles", payload);
    closeEditUserModal();
    loadRoles();
    const mainMsg = document.getElementById("roleAssignMsg");
    if (mainMsg) {
      mainMsg.className = "empty ok";
      mainMsg.innerText = `✓ Đã cập nhật thành công cho ${email}: [${payload.roles.join(", ")}]`;
    }
    notifyToast(`Updated roles for ${email}.`, "ok");
  } catch (err) {
    if (msg) { msg.className = "empty bad"; msg.innerText = err.message; }
    notifyToast(err.message, "bad");
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = old; }
  }
}

export function checkRoleEmailDomain(input) {
  const email = (input?.value || "").trim().toLowerCase();
  const warnEl = document.getElementById("roleEmailWarn");
  if (warnEl) warnEl.classList.toggle("hidden", !(email.includes("@") && !email.endsWith("@eiu.edu.vn")));
  if (document.getElementById("chkRoleClient")?.checked) {
    const compInput = document.getElementById("roleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setRoleCompanyQuick("EIU", "Eastern International University");
    }
  }
}

export async function assignRoles(btn) {
  const email = (document.getElementById("roleEmail")?.value || "").trim().toLowerCase();
  const msg = document.getElementById("roleAssignMsg");
  const payload = collectRolePayload("", email);

  if (!email || !email.includes("@")) {
    if (msg) { msg.className = "empty warn"; msg.innerText = "Vui lòng nhập email hợp lệ."; }
    return;
  }
  if (payload.roles.length === 0) {
    if (msg) { msg.className = "empty warn"; msg.innerText = "Chọn ít nhất 1 vai trò."; }
    return;
  }
  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  if (email === currentAdminEmail && !payload.roles.includes("admin") && !payload.roles.includes("super_user")) {
    if (msg) { msg.className = "empty bad"; msg.innerText = "Cannot remove or downgrade your own admin/super_user role."; }
    return;
  }

  const old = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "Saving..."; }
  try {
    await apiPost("/api/admin/roles", payload);
    if (msg) {
      msg.className = "empty ok";
      msg.innerText = `✓ Phân quyền thành công: ${email} → [${payload.roles.join(", ")}]${payload.companyId ? ` (Org: ${payload.companyId})` : ""}`;
    }
    notifyToast(`Assigned roles to ${email}.`, "ok");
    loadRoles();
  } catch (err) {
    if (msg) { msg.className = "empty bad"; msg.innerText = err.message; }
    notifyToast(err.message, "bad");
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = old; }
  }
}

export function removeRole(email, btn) {
  if (!btn) return;
  if (btn.getAttribute("data-confirm") !== "true") {
    btn.setAttribute("data-confirm", "true");
    btn.innerText = "Confirm?";
    btn.style.background = "#be123c";
    setTimeout(() => {
      if (btn && btn.getAttribute("data-confirm") === "true") {
        btn.removeAttribute("data-confirm");
        btn.innerText = "Delete";
        btn.style.background = "";
      }
    }, 4000);
    return;
  }
  doRemoveRole(email, btn);
}

async function doRemoveRole(email, btn) {
  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  const mainMsg = document.getElementById("roleAssignMsg");
  if (String(email || "").trim().toLowerCase() === currentAdminEmail) {
    if (mainMsg) { mainMsg.className = "empty bad"; mainMsg.innerText = "Cannot delete your own admin role."; }
    return;
  }
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "...";
  try {
    await apiDelete("/api/admin/roles", { email });
    notifyToast(`Revoked roles for ${email}.`, "ok");
    loadRoles();
  } catch (err) {
    if (mainMsg) { mainMsg.className = "empty bad"; mainMsg.innerText = "Lỗi: " + err.message; }
    notifyToast(err.message, "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

// --- RBAC Policy Matrix ---
const RBAC_CAPABILITY_LABELS = [
  { key: "classroom_view_export", i18nKey: "admin.rbac.cap_view_export" },
  { key: "classroom_profile_register", i18nKey: "admin.rbac.cap_profile_register" },
  { key: "classroom_checkin_reminder", i18nKey: "admin.rbac.cap_checkin_reminder" },
  { key: "assign_business_roles", i18nKey: "admin.rbac.cap_assign_roles" }
];

export async function loadRbacPolicy() {
  const tbody = document.getElementById("rbacMatrixBody");
  const msg = document.getElementById("rbacStatusMsg");
  if (!tbody) return;
  msg?.classList.add("hidden");

  try {
    const json = await apiGet("/api/admin/rbac");
    const policy = json.data?.policy || {};
    tbody.innerHTML = RBAC_CAPABILITY_LABELS.map((item) => {
      const cells = ["pdadmin", "report_viewer", "client"]
        .map((role) => {
          const checked = policy[role]?.[item.key] === true ? "checked" : "";
          return `<td style="padding:10px 12px;text-align:center;"><input type="checkbox" class="rbac-toggle" data-role="${role}" data-key="${item.key}" ${checked} aria-label="${role} ${item.key}" /></td>`;
        })
        .join("");
      return `<tr style="border-bottom:1px solid #e2e8f0;"><td style="padding:10px 12px;"><div style="font-weight:600;color:#0f172a;" data-i18n="${escapeHtml(item.i18nKey)}">${escapeHtml(t(item.i18nKey))}</div><div class="small muted"><code>${escapeHtml(item.key)}</code></div></td><td style="padding:10px 12px;text-align:center;"><span class="pill" style="background:#dcfce7;color:#166534;" data-i18n="admin.rbac.always_on">${escapeHtml(t("admin.rbac.always_on"))}</span></td>${cells}</tr>`;
    }).join("");
  } catch (err) {
    if (msg) {
      msg.className = "empty bad";
      msg.innerText = err?.message || String(err);
    }
  }
}

export async function saveRbacPolicyAdmin(btn) {
  const msg = document.getElementById("rbacStatusMsg");
  const policy = { pdadmin: {}, report_viewer: {}, client: {} };
  document.querySelectorAll(".rbac-toggle").forEach((el) => {
    const { role, key } = el.dataset;
    if (role && key && policy[role]) policy[role][key] = Boolean(el.checked);
  });

  if (btn) btn.disabled = true;
  try {
    await apiPost("/api/admin/rbac", { policy });
    if (msg) {
      msg.className = "empty ok";
      msg.innerText = "RBAC policy saved successfully.";
    }
    notifyToast("RBAC policy saved.", "ok");
  } catch (err) {
    if (msg) {
      msg.className = "empty bad";
      msg.innerText = err?.message || String(err);
    }
    notifyToast(err?.message || "Failed to save RBAC policy.", "bad");
  } finally {
    if (btn) btn.disabled = false;
  }
}
