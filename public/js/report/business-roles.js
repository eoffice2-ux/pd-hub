/**
 * public/js/report/business-roles.js
 * Business role assignment Page-First view (#viewReportRoles, R-9/R-10) + org combobox.
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { createCombobox, renderBilingualOrgOption } from "/js/shared/ui/combobox.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import {
  notifyToast,
  showStaffModalMsg,
  reportGet,
  reportPost,
  reportDelete
} from "./state.js";

const DEFAULT_EIU_DEPARTMENTS = [
  { id: "BBS", name: "Becamex Business School" },
  { id: "SET", name: "School of Engineering & Technology" },
  { id: "SNS", name: "School of Nursing" },
  { id: "CIT", name: "Center for Innovation & Technology" },
  { id: "SHS", name: "School of Health Sciences" },
  { id: "FLC", name: "Foreign Language Center" },
  { id: "Office", name: "Phòng ban chức năng (Offices)" }
];

let bizOrgCombo = null;
let cachedBizUsers = [];
let cachedBizDepartments = [...DEFAULT_EIU_DEPARTMENTS];
let selectedBizDepartments = new Set();

export function closeBizOrgCombobox() {
  bizOrgCombo?.close();
}

async function loadBizDepartments() {
  try {
    const json = await reportGet("/api/trainee/schools");
    if (Array.isArray(json.data) && json.data.length > 0) {
      const merged = new Map();
      for (const d of DEFAULT_EIU_DEPARTMENTS) merged.set(d.name.toLowerCase(), d);
      for (const raw of json.data) {
        const name = typeof raw === "string" ? raw : raw?.name || raw?.school || raw?.department || raw?.id || "";
        const id = typeof raw === "string" ? raw : raw?.id || name;
        if (name) merged.set(String(name).toLowerCase(), { id: String(id), name: String(name) });
      }
      cachedBizDepartments = Array.from(merged.values());
    }
  } catch (_) {}
  renderBizDeptCheckboxes();
}

function renderBizDeptCheckboxes(disabled = false) {
  const container = document.getElementById("bizDeptList");
  if (!container) return;
  const q = String(document.getElementById("bizDeptSearch")?.value || "").trim().toLowerCase();
  const filtered = q
    ? cachedBizDepartments.filter(
        (d) =>
          String(d.name || "").toLowerCase().includes(q) ||
          String(d.id || "").toLowerCase().includes(q)
      )
    : cachedBizDepartments;
  if (filtered.length === 0) {
    container.innerHTML = `<span class="small text-muted">${escapeHtml(t("report.roles.empty_dept"))}</span>`;
    return;
  }
  container.innerHTML = filtered
    .map((d) => {
      const val = String(d.name || d.id || "").trim();
      const cleanVal = escapeHtml(val);
      const isChecked =
        !disabled &&
        (selectedBizDepartments.has(val.toLowerCase()) ||
          selectedBizDepartments.has(String(d.id || "").toLowerCase().trim()));
      return `
      <label class="small border rounded-pill px-2 py-1 bg-light d-inline-flex align-items-center gap-1 mb-0" style="cursor:${disabled ? "not-allowed" : "pointer"};">
        <input type="checkbox" class="form-check-input mt-0 biz-dept-chk" value="${cleanVal}" ${isChecked ? "checked" : ""} ${disabled ? "disabled" : ""} data-action-change="biz-dept-toggle" />
        <span>${cleanVal}</span>
      </label>`;
    })
    .join("");
}

export function onBizDeptToggle(val, checked) {
  const key = String(val || "").trim().toLowerCase();
  if (!key) return;
  if (checked) selectedBizDepartments.add(key);
  else selectedBizDepartments.delete(key);
}

function isEiuOrganization(companyId, companyName) {
  const cid = String(companyId || "").trim().toUpperCase();
  const cname = String(companyName || "").trim().toUpperCase();
  return (
    cid === "EIU" ||
    cid.includes("EASTERN") ||
    cid.includes("MIỀN ĐÔNG") ||
    cname === "EIU" ||
    cname.includes("EASTERN INTERNATIONAL") ||
    cname.includes("MIỀN ĐÔNG")
  );
}

export function syncBizClientScopeState() {
  const compInput = document.getElementById("bizRoleCompany");
  const isEiu = isEiuOrganization(
    compInput?.dataset?.companyId,
    compInput?.dataset?.companyName || compInput?.value
  );
  const ind = document.getElementById("bizScopeTypeIndustry");
  const stf = document.getElementById("bizScopeTypeStaff");
  const stu = document.getElementById("bizScopeTypeStudent");
  const deptBox = document.getElementById("bizDeptBox");
  const deptSearch = document.getElementById("bizDeptSearch");

  if (isEiu) {
    if (ind) { ind.checked = false; ind.disabled = true; }
    if (stf) stf.disabled = false;
    if (stu) stu.disabled = false;
    if (stf && stu && !stf.checked && !stu.checked) {
      stf.checked = true;
      stu.checked = true;
    }
    deptBox?.classList.remove("opacity-50");
    if (deptSearch) deptSearch.disabled = false;
    renderBizDeptCheckboxes(false);
  } else {
    if (ind) { ind.checked = true; ind.disabled = true; }
    if (stf) { stf.checked = false; stf.disabled = true; }
    if (stu) { stu.checked = false; stu.disabled = true; }
    selectedBizDepartments.clear();
    deptBox?.classList.add("opacity-50");
    if (deptSearch) { deptSearch.value = ""; deptSearch.disabled = true; }
    renderBizDeptCheckboxes(true);
  }
}

export function filterBizDepartments() {
  const compInput = document.getElementById("bizRoleCompany");
  const isEiu = isEiuOrganization(
    compInput?.dataset?.companyId,
    compInput?.dataset?.companyName || compInput?.value
  );
  renderBizDeptCheckboxes(!isEiu);
}

function getSelectedBizTypes() {
  const types = [];
  if (document.getElementById("bizScopeTypeIndustry")?.checked) types.push("Industry");
  if (document.getElementById("bizScopeTypeStaff")?.checked) types.push("Staff");
  if (document.getElementById("bizScopeTypeStudent")?.checked) types.push("Student");
  return types;
}

function setSelectedBizTypes(typesArray = ["Industry"]) {
  const set = new Set((typesArray || []).map((t) => String(t || "").toLowerCase().trim()));
  const isAll = set.has("all");
  const ind = document.getElementById("bizScopeTypeIndustry");
  const stf = document.getElementById("bizScopeTypeStaff");
  const stu = document.getElementById("bizScopeTypeStudent");
  if (ind) ind.checked = isAll || set.has("industry") || set.size === 0;
  if (stf) stf.checked = isAll || set.has("staff");
  if (stu) stu.checked = isAll || set.has("student");
}

export function toggleBizClientCompanyBox() {
  const box = document.getElementById("bizClientCompanyBox");
  const isClient = Boolean(document.getElementById("bizChkClient")?.checked);
  if (box) box.classList.toggle("d-none", !isClient);
  if (isClient) {
    const em = String(document.getElementById("bizRoleEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("bizRoleCompany");
    if (em.endsWith("@eiu.edu.vn") && compInput && !compInput.value.trim()) {
      compInput.value = "Eastern International University";
      compInput.dataset.companyId = "EIU";
      compInput.dataset.companyName = "Eastern International University";
    }
    syncBizClientScopeState();
  }
}

export function initBizOrgCombobox() {
  const input = document.getElementById("bizRoleCompany");
  if (!input || bizOrgCombo) return;
  input.addEventListener("input", () => {
    delete input.dataset.companyId;
    delete input.dataset.companyName;
    syncBizClientScopeState();
  });
  bizOrgCombo = createCombobox(input, {
    labelKey: "label",
    valueKey: "cid",
    allowOtherValues: true,
    minQueryLength: 2,
    debounceMs: 220,
    loadingText: "Searching organizations...",
    emptyText: "No matching organizations.",
    fetchItems: async (q) => {
      const json = await reportGet(`/api/trainee/organizations/search?q=${encodeURIComponent(q)}&verified_only=1`);
      const items = (Array.isArray(json?.data) ? json.data : []).slice(0, 10).map((org) => ({
        cid: String(org.id || org.companyId || ""),
        name_vn: org.name_vn || org.nameVn || "",
        name_gb: org.name_gb || org.nameEn || "",
        source: org.source || "official",
        label: String(org.name || org.companyName || org.name_vn || org.name_gb || "")
      }));
      return { items };
    },
    renderOption: (org, idx) =>
      renderBilingualOrgOption(org, idx, { lang: document.documentElement.lang === "en" ? "en" : "vi" }),
    onSelect: (_val, org) => {
      input.value = org.label;
      input.dataset.companyId = org.cid;
      input.dataset.companyName = org.label;
      syncBizClientScopeState();
      bizOrgCombo?.close();
    }
  });
}

function renderBusinessRolesTable(users) {
  const tbody = document.getElementById("businessRolesList");
  if (!tbody) return;
  tbody.innerHTML = users
    .map((u) => {
      const actionBtn = u.editable
        ? `<button type="button" class="btn btn-outline-danger btn-xs py-0 px-2 js-revoke-biz-role" data-email="${escapeHtml(u.email)}">${escapeHtml(t("report.roles.revoke_btn"))}</button>`
        : `<span class="text-muted">${escapeHtml(t("report.roles.protected"))}</span>`;
      const scope = u.clientScope || null;
      const scopeTypes = Array.isArray(scope?.traineeTypes)
        ? scope.traineeTypes
        : scope?.traineeType && String(scope.traineeType).toLowerCase() !== "all"
          ? [scope.traineeType]
          : [];
      const formatBizRole = (r) => {
        const keyMap = {
          super_user: "report.roles.role_super_user",
          admin: "report.roles.role_admin",
          pdadmin: "report.roles.role_pdadmin",
          report_viewer: "report.roles.role_viewer",
          client: "report.roles.role_client"
        };
        return keyMap[String(r || "").toLowerCase()] ? t(keyMap[String(r || "").toLowerCase()]) : r;
      };
      const formatScopeType = (tp) => {
        const low = String(tp || "").toLowerCase();
        if (low === "industry") return t("report.roles.type_industry");
        if (low === "staff") return t("report.roles.type_staff");
        if (low === "student") return t("report.roles.type_student");
        return tp;
      };
      const scopeLabel = scopeTypes.length
        ? ` · ${t("report.roles.scope_prefix")} ${scopeTypes.map(formatScopeType).join(", ")}`
        : "";
      const companyBadge = u.companyName || scopeLabel
        ? `<div class="text-muted" style="font-size:11px;">${escapeHtml((u.companyName || "") + scopeLabel)}</div>`
        : "";
      return `<tr class="${u.editable ? "js-edit-biz-row" : ""}" data-email="${escapeHtml(u.email)}" style="${u.editable ? "cursor:pointer;" : ""}">
        <td>${escapeHtml(u.email)}${companyBadge}</td>
        <td>${(u.roles || []).map((r) => `<span class="badge bg-light text-dark border me-1">${escapeHtml(formatBizRole(r))}</span>`).join("")}</td>
        <td>${actionBtn}</td>
      </tr>`;
    })
    .join("");

  tbody.querySelectorAll(".js-edit-biz-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target?.closest?.(".js-revoke-biz-role")) return;
      const u = cachedBizUsers.find((x) => x.email === row.dataset.email);
      if (!u) return;
      const emInput = document.getElementById("bizRoleEmail");
      if (emInput) emInput.value = u.email;
      const rList = Array.isArray(u.roles) ? u.roles : [];
      const chkClient = document.getElementById("bizChkClient");
      const chkViewer = document.getElementById("bizChkReportViewer");
      if (chkClient) chkClient.checked = rList.includes("client");
      if (chkViewer) chkViewer.checked = rList.includes("report_viewer");
      const compInput = document.getElementById("bizRoleCompany");
      if (compInput) {
        compInput.value = u.companyName || "";
        compInput.dataset.companyId = u.companyId || "";
        compInput.dataset.companyName = u.companyName || "";
      }
      const sc = u.clientScope || null;
      const types = Array.isArray(sc?.traineeTypes)
        ? sc.traineeTypes
        : sc?.traineeType
          ? [sc.traineeType]
          : ["Industry"];
      selectedBizDepartments = new Set(
        (sc?.departments || []).map((d) => String(d || "").trim().toLowerCase()).filter(Boolean)
      );
      setSelectedBizTypes(types);
      toggleBizClientCompanyBox();
      if (chkClient?.checked) syncBizClientScopeState();
    });
  });

  tbody.querySelectorAll(".js-revoke-biz-role").forEach((btn) => {
    btn.addEventListener("click", () => deleteBusinessRoleEntry(btn.dataset.email));
  });
}

export function filterBusinessRoles() {
  const q = String(document.getElementById("bizRoleSearch")?.value || "").trim().toLowerCase();
  if (!q) return renderBusinessRolesTable(cachedBizUsers);
  renderBusinessRolesTable(
    cachedBizUsers.filter(
      (u) =>
        String(u.email || "").toLowerCase().includes(q) ||
        String(u.companyName || "").toLowerCase().includes(q) ||
        (u.roles || []).some((r) => String(r).toLowerCase().includes(q))
    )
  );
}

export async function loadBusinessRoles({ clearMsg = false } = {}) {
  const tbody = document.getElementById("businessRolesList");
  if (!tbody) return;
  if (clearMsg) showStaffModalMsg("businessRolesMsg", "");
  initBizOrgCombobox();
  try {
    const json = await reportGet("/api/report/business-roles");
    cachedBizUsers = json.data?.users || [];
    await loadBizDepartments();
    filterBusinessRoles();
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  }
}

export async function saveBusinessRoles(btn) {
  const email = String(document.getElementById("bizRoleEmail")?.value || "").trim().toLowerCase();
  const roles = [];
  if (document.getElementById("bizChkClient")?.checked) roles.push("client");
  if (document.getElementById("bizChkReportViewer")?.checked) roles.push("report_viewer");
  if (!email || roles.length === 0) {
    return showStaffModalMsg("businessRolesMsg", "Email and at least one business role are required.");
  }
  const compInput = document.getElementById("bizRoleCompany");
  let companyId = roles.includes("client") ? compInput?.dataset?.companyId || "" : "";
  let companyName = roles.includes("client") ? compInput?.dataset?.companyName || compInput?.value?.trim() || "" : "";
  let clientScope = null;
  if (roles.includes("client")) {
    if (isEiuOrganization(companyId, companyName)) {
      companyId = "EIU";
      companyName = "Eastern International University";
      const eiuTypes = getSelectedBizTypes().filter((t) => t === "Staff" || t === "Student");
      const resolvedTypes = eiuTypes.length > 0 ? eiuTypes : ["Staff", "Student"];
      const depts = cachedBizDepartments
        .filter(
          (d) =>
            selectedBizDepartments.has(String(d.name || "").trim().toLowerCase()) ||
            selectedBizDepartments.has(String(d.id || "").trim().toLowerCase())
        )
        .map((d) => d.name || d.id);
      clientScope = {
        traineeTypes: resolvedTypes,
        traineeType: resolvedTypes.length === 1 ? resolvedTypes[0] : "all",
        departments: depts
      };
    } else {
      clientScope = {
        traineeTypes: ["Industry"],
        traineeType: "Industry",
        departments: []
      };
    }
  }
  if (btn) btn.disabled = true;
  try {
    await withGlobalLoading(async () => {
      await reportPost("/api/report/business-roles", { email, roles, companyId, companyName, clientScope });
      await loadBusinessRoles();
    }, { message: t("common.saving"), buttonEl: btn });
    showStaffModalMsg("businessRolesMsg", `Saved roles for ${email}.`, "success");
    notifyToast(`Saved roles for ${email}.`, "success");
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

export async function deleteBusinessRoleEntry(email) {
  try {
    await withGlobalLoading(async () => {
      await reportDelete(`/api/report/business-roles?email=${encodeURIComponent(email)}`);
      await loadBusinessRoles();
    }, { message: t("common.processing") });
    notifyToast(`Revoked roles for ${email}.`, "success");
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  }
}
