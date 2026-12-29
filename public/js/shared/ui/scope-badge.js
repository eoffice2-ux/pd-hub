/**
 * public/js/shared/ui/scope-badge.js
 * Layer 1 — Single-source ScopeBadge renderer.
 * Resolves internal department codes (e.g. T0001) to readable unit names,
 * avoids double colons and trailing inline bullets, and adapts labels to org context.
 */

import { escapeHtml } from "../dom.js";

function resolveDepartmentLabel(raw, lookupMap) {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  const match = lookupMap.get(clean.toLowerCase());
  return match || clean;
}

function formatAudienceType(raw, lang) {
  const low = String(raw || "").toLowerCase().trim();
  if (low === "staff") return lang === "en" ? "Staff / Faculty" : "Cán bộ / Giảng viên";
  if (low === "student") return lang === "en" ? "Students" : "Sinh viên";
  if (low === "industry") return lang === "en" ? "Enterprise" : "Doanh nghiệp";
  return String(raw || "").trim();
}

export function renderScopeBadge({
  isEiu = false,
  clientScope = null,
  resolvedDepartments = [],
  lang = "vi"
} = {}) {
  if (!clientScope || typeof clientScope !== "object") return "";
  const isEn = lang === "en";

  const lookupMap = new Map();
  if (Array.isArray(resolvedDepartments)) {
    resolvedDepartments.forEach((d) => {
      const id = String(d?.id || "").trim().toLowerCase();
      const name = String(d?.name || "").trim();
      if (id && name) lookupMap.set(id, name);
      if (name) lookupMap.set(name.toLowerCase(), name);
    });
  }

  const pills = [];
  if (Array.isArray(clientScope.departments) && clientScope.departments.length > 0) {
    const names = clientScope.departments
      .map((raw) => resolveDepartmentLabel(raw, lookupMap))
      .filter(Boolean);
    if (names.length > 0) {
      const unitLabel = isEn ? "Unit" : (isEiu ? "Khoa/Đơn vị" : "Đơn vị");
      pills.push(
        `<span class="pd-scope-pill"><i class="fas fa-filter"></i><span>${escapeHtml(unitLabel)}:</span> <b>${escapeHtml(names.join(", "))}</b></span>`
      );
    }
  }

  const types = Array.isArray(clientScope.traineeTypes)
    ? clientScope.traineeTypes
    : (clientScope.traineeType && String(clientScope.traineeType).toLowerCase() !== "all"
        ? [clientScope.traineeType]
        : []);
  if (types.length > 0 && types.length < 3) {
    const typeLabels = types.map((tp) => formatAudienceType(tp, isEn ? "en" : "vi")).filter(Boolean);
    if (typeLabels.length > 0) {
      const audienceLabel = isEn ? "Audience" : "Đối tượng";
      pills.push(
        `<span class="pd-scope-pill"><i class="fas fa-users"></i><span>${escapeHtml(audienceLabel)}:</span> <b>${escapeHtml(typeLabels.join(", "))}</b></span>`
      );
    }
  }

  if (pills.length === 0) return "";
  const ariaLabel = isEn ? "Reporting scope" : "Phạm vi báo cáo";
  return `<div class="pd-scope-badge-row" role="status" aria-label="${escapeHtml(ariaLabel)}">${pills.join("")}</div>`;
}
