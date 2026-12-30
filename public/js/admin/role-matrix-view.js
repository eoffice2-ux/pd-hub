/**
 * public/js/admin/role-matrix-view.js
 * Responsive renderer for /admin/ Role Matrix:
 *   - Desktop (> 768px): compact balanced table (.role-matrix-table-wrap)
 *   - Mobile (<= 768px): stacked readable cards (.role-matrix-cards)
 * DOM order keeps desktop table first so existing desktop selectors stay unambiguous.
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";

function renderRoleBadge(role) {
  const clean = String(role || "").toLowerCase().trim();
  const map = {
    super_user: { cls: "role-pill role-pill--super", icon: "fa-bolt", label: "super_user" },
    admin: { cls: "role-pill role-pill--admin", icon: "fa-shield-alt", label: "admin" },
    pdadmin: { cls: "role-pill role-pill--pdadmin", icon: "fa-clipboard-list", label: "PDAdmin" },
    report_viewer: { cls: "role-pill role-pill--report", icon: "fa-chart-bar", label: "report_viewer" },
    client: { cls: "role-pill role-pill--client", icon: "fa-building", label: "client" },
    trainee: { cls: "role-pill role-pill--trainee", icon: "fa-graduation-cap", label: "trainee" }
  };
  const cfg = map[clean];
  if (!cfg) {
    return `<span class="pill role-pill"><span>${escapeHtml(clean)}</span></span>`;
  }
  return `<span class="pill ${cfg.cls}"><i class="fas ${cfg.icon}" aria-hidden="true"></i><span>${escapeHtml(cfg.label)}</span></span>`;
}

export function renderRoleBadges(roles) {
  const list = Array.isArray(roles) ? roles : [roles];
  return `<div class="role-badges-wrap">${list.map(renderRoleBadge).join("")}</div>`;
}

function buildScopeBadges(r, resolveDeptDisplayName) {
  const roles = Array.isArray(r.roles) ? r.roles : [r.role];
  const isClient = roles.includes("client");
  if (!isClient) {
    return {
      isClient: false,
      compHtml: '<span class="muted small">-</span>',
      deptHtml: '<span class="muted small">-</span>',
      typeHtml: '<span class="muted small">-</span>'
    };
  }

  const cid = r.companyId || (String(r.email || "").endsWith("@eiu.edu.vn") ? "EIU" : "");
  const displayName =
    r.companyName || (cid.toUpperCase() === "EIU" ? "Eastern International University" : cid);

  let compHtml = `<span class="badge bg-light text-muted border">${escapeHtml(t("admin.roles.unassigned"))}</span>`;
  if (cid || r.companyName) {
    if (cid.toUpperCase() === "EIU" || displayName.includes("Eastern International")) {
      compHtml = `<span class="badge role-scope-badge bg-primary-subtle text-primary border border-primary-subtle"><i class="fas fa-university" aria-hidden="true"></i><span>Eastern International University</span></span>`;
    } else {
      compHtml = `<span class="badge role-scope-badge bg-info-subtle text-dark border"><i class="fas fa-building" aria-hidden="true"></i><span>${escapeHtml(displayName)}</span></span>`;
    }
  }

  const depts = r.clientScope?.departments;
  let deptHtml = "";
  if (Array.isArray(depts) && depts.length > 0) {
    deptHtml = `<div class="role-scope-wrap">${depts
      .map((d) => `<span class="badge role-scope-badge bg-secondary">${escapeHtml(resolveDeptDisplayName(d))}</span>`)
      .join("")}</div>`;
  } else if (cid.toUpperCase() === "EIU") {
    deptHtml = `<span class="badge role-scope-badge bg-light text-muted border">${escapeHtml(t("admin.roles.all_depts"))}</span>`;
  } else {
    deptHtml = `<span class="badge role-scope-badge bg-light text-muted border">${escapeHtml(t("admin.roles.whole_org"))}</span>`;
  }

  const types = Array.isArray(r.clientScope?.traineeTypes)
    ? r.clientScope.traineeTypes
    : r.clientScope?.traineeType && r.clientScope.traineeType.toLowerCase() !== "all"
      ? [r.clientScope.traineeType]
      : ["Industry", "Staff", "Student"];
  const badges = [];
  if (types.some((v) => String(v).toLowerCase() === "industry")) {
    badges.push('<span class="badge role-scope-badge bg-secondary-subtle text-dark border"><i class="fas fa-industry" aria-hidden="true"></i><span>Industry</span></span>');
  }
  if (types.some((v) => String(v).toLowerCase() === "staff")) {
    badges.push('<span class="badge role-scope-badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-user-tie" aria-hidden="true"></i><span>Staff</span></span>');
  }
  if (types.some((v) => String(v).toLowerCase() === "student")) {
    badges.push('<span class="badge role-scope-badge bg-info-subtle text-primary border border-primary-subtle"><i class="fas fa-graduation-cap" aria-hidden="true"></i><span>Student</span></span>');
  }
  const typeHtml =
    badges.length > 0
      ? `<div class="role-scope-wrap">${badges.join("")}</div>`
      : `<span class="badge role-scope-badge bg-light text-muted border">${escapeHtml(t("admin.roles.all_types"))}</span>`;

  return { isClient: true, compHtml, deptHtml, typeHtml };
}

function buildActionAttrs(r, roles) {
  return `data-email="${escapeHtml(r.email)}" data-roles="${escapeHtml(JSON.stringify(roles))}" data-company-id="${escapeHtml(r.companyId || "")}" data-client-scope="${escapeHtml(JSON.stringify(r.clientScope || null))}" data-company-name="${escapeHtml(r.companyName || "")}"`;
}

function renderDesktopRow(r, i, { resolveDeptDisplayName, currentAdminEmail }) {
  const roles = Array.isArray(r.roles) ? r.roles : [r.role];
  const scope = buildScopeBadges(r, resolveDeptDisplayName);
  const isSelfRow = String(r.email || "").trim().toLowerCase() === currentAdminEmail;
  const assignedTime = r.assignedAt ? formatVnDateTime(r.assignedAt) : "-";
  const editLabel = escapeHtml(t("admin.roles.btn_edit"));
  const delLabel = escapeHtml(t("admin.roles.btn_delete"));
  const attrs = buildActionAttrs(r, roles);

  return `<tr>
    <td class="role-col-num">${i + 1}</td>
    <td class="role-col-email"><b>${escapeHtml(r.email)}</b></td>
    <td class="role-col-roles">${renderRoleBadges(roles)}</td>
    <td class="role-col-scope role-col-scope-start">${scope.compHtml}</td>
    <td class="role-col-scope">${scope.deptHtml}</td>
    <td class="role-col-scope role-col-scope-end">${scope.typeHtml}</td>
    <td class="muted small role-col-by">${escapeHtml(r.assignedBy || "-")}</td>
    <td class="muted small role-col-time">${escapeHtml(assignedTime)}</td>
    <td class="role-col-actions">
      <button type="button" class="secondary btn-edit-user-role" data-action="edit-user-role" ${attrs}><i class="fas fa-edit" aria-hidden="true"></i><span>${editLabel}</span></button>
      <button type="button" class="danger btn-remove-user-role" data-action="remove-user-role" data-email="${escapeHtml(r.email)}" ${isSelfRow ? `disabled title="${escapeHtml(t("admin.roles.err_self_delete"))}"` : ""}><i class="fas fa-trash" aria-hidden="true"></i><span>${delLabel}</span></button>
    </td>
  </tr>`;
}

function renderMobileCard(r, i, { resolveDeptDisplayName, currentAdminEmail }) {
  const roles = Array.isArray(r.roles) ? r.roles : [r.role];
  const scope = buildScopeBadges(r, resolveDeptDisplayName);
  const isSelfRow = String(r.email || "").trim().toLowerCase() === currentAdminEmail;
  const assignedTime = r.assignedAt ? formatVnDateTime(r.assignedAt) : "-";
  const editLabel = escapeHtml(t("admin.roles.btn_edit"));
  const delLabel = escapeHtml(t("admin.roles.btn_delete"));
  const attrs = buildActionAttrs(r, roles);

  const scopeBlock = scope.isClient
    ? `<div class="role-card-scope">
        <div class="role-card-scope-title"><i class="fas fa-chart-pie" aria-hidden="true"></i><span>${escapeHtml(t("admin.roles.col_scope_group"))}</span></div>
        <div class="role-card-scope-row"><span class="role-card-label">${escapeHtml(t("admin.roles.col_company"))}</span><div class="role-card-value">${scope.compHtml}</div></div>
        <div class="role-card-scope-row"><span class="role-card-label">${escapeHtml(t("admin.roles.col_depts"))}</span><div class="role-card-value">${scope.deptHtml}</div></div>
        <div class="role-card-scope-row"><span class="role-card-label">${escapeHtml(t("admin.roles.col_type"))}</span><div class="role-card-value">${scope.typeHtml}</div></div>
      </div>`
    : "";

  return `<article class="role-matrix-card">
    <div class="role-card-top">
      <span class="role-card-index">#${i + 1}</span>
      <span class="role-card-email">${escapeHtml(r.email)}</span>
    </div>
    <div class="role-card-roles">${renderRoleBadges(roles)}</div>
    ${scopeBlock}
    <div class="role-card-meta">
      <span><i class="fas fa-user-check" aria-hidden="true"></i> ${escapeHtml(r.assignedBy || "-")}</span>
      <span><i class="far fa-clock" aria-hidden="true"></i> ${escapeHtml(assignedTime)}</span>
    </div>
    <div class="role-card-actions">
      <button type="button" class="secondary btn-edit-user-role role-card-action-btn" data-action="edit-user-role" ${attrs}><i class="fas fa-edit" aria-hidden="true"></i><span>${editLabel}</span></button>
      <button type="button" class="danger btn-remove-user-role role-card-action-btn" data-action="remove-user-role" data-email="${escapeHtml(r.email)}" ${isSelfRow ? `disabled title="${escapeHtml(t("admin.roles.err_self_delete"))}"` : ""}><i class="fas fa-trash" aria-hidden="true"></i><span>${delLabel}</span></button>
    </div>
  </article>`;
}

export function renderRoleMatrixHtml(list, { resolveDeptDisplayName = (v) => v, currentAdminEmail = "" } = {}) {
  if (!Array.isArray(list) || list.length === 0) {
    return `<div class="empty muted">${escapeHtml(t("admin.roles.empty"))}</div>`;
  }

  const ctx = {
    resolveDeptDisplayName,
    currentAdminEmail: String(currentAdminEmail || "").trim().toLowerCase()
  };

  const desktopTable = `<div class="role-matrix-table-wrap">
    <table class="role-matrix-table">
      <thead>
        <tr>
          <th rowspan="2" class="role-col-num">#</th>
          <th rowspan="2">${escapeHtml(t("admin.roles.col_user"))}</th>
          <th rowspan="2">${escapeHtml(t("admin.roles.col_roles"))}</th>
          <th colspan="3" class="role-col-scope-head">
            <i class="fas fa-chart-pie me-1" aria-hidden="true"></i>${escapeHtml(t("admin.roles.col_scope_group"))}
            <span class="role-col-scope-sub">${escapeHtml(t("admin.roles.col_scope_sub"))}</span>
          </th>
          <th rowspan="2">${escapeHtml(t("admin.roles.col_assigned_by"))}</th>
          <th rowspan="2">${escapeHtml(t("admin.roles.col_time"))}</th>
          <th rowspan="2" class="role-col-actions">${escapeHtml(t("admin.roles.col_actions"))}</th>
        </tr>
        <tr class="role-col-scope-subrow">
          <th class="role-col-scope-start">${escapeHtml(t("admin.roles.col_company"))}</th>
          <th>${escapeHtml(t("admin.roles.col_depts"))}</th>
          <th class="role-col-scope-end">${escapeHtml(t("admin.roles.col_type"))}</th>
        </tr>
      </thead>
      <tbody>${list.map((r, i) => renderDesktopRow(r, i, ctx)).join("")}</tbody>
    </table>
  </div>`;

  const mobileCards = `<div class="role-matrix-cards">${list.map((r, i) => renderMobileCard(r, i, ctx)).join("")}</div>`;

  return `${desktopTable}${mobileCards}`;
}
