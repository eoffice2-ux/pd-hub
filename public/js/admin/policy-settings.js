/**
 * public/js/admin/policy-settings.js
 * Admin Settings -> Platform Policy Editor (accessible to BOTH `admin` and `super_user`).
 * Supports VI/EN Markdown-lite editing, Preview as User, Update Current Version,
 * Publish New Version (triggers re-consent for all users), and Version History table.
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t, getLang } from "/js/shared/i18n.js";
import { formatVnDateTime } from "/js/shared/date-format.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { openPolicyViewerModal } from "/js/shared/ui/policy-consent.js";
import { apiGet, adminApi, notifyToast, showMessage } from "./state.js";

let policyCache = null;
let activeEditorLang = "vi";

function setEditorLang(lang) {
  activeEditorLang = lang === "en" ? "en" : "vi";
  document.getElementById("policyLangTabVi")?.classList.toggle("active", activeEditorLang === "vi");
  document.getElementById("policyLangTabEn")?.classList.toggle("active", activeEditorLang === "en");
  document.getElementById("policyEditorPaneVi")?.classList.toggle("hidden", activeEditorLang !== "vi");
  document.getElementById("policyEditorPaneEn")?.classList.toggle("hidden", activeEditorLang !== "en");
}

function readDraftFromForm() {
  return {
    version: policyCache?.active?.version || "v1.0",
    titleVi: document.getElementById("policyTitleVi")?.value?.trim() || "",
    titleEn: document.getElementById("policyTitleEn")?.value?.trim() || "",
    contentVi: document.getElementById("policyContentVi")?.value || "",
    contentEn: document.getElementById("policyContentEn")?.value || "",
    contactEmail: document.getElementById("policyContactEmail")?.value?.trim() || "engagement@eiu.edu.vn"
  };
}

function renderPolicyOverview(data) {
  policyCache = data;
  const active = data?.active || {};
  const versions = Array.isArray(data?.versions) ? data.versions : [];

  const verEl = document.getElementById("policyActiveVersionBadge");
  if (verEl) verEl.textContent = active.version || "v1.0";
  const countEl = document.getElementById("policyAcceptedCount");
  const activeRow = versions.find((v) => v.isActive) || versions[0];
  if (countEl) countEl.textContent = String(activeRow?.acceptedCount ?? 0);

  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = String(val || "");
  };
  setVal("policyTitleVi", active.titleVi);
  setVal("policyTitleEn", active.titleEn);
  setVal("policyContentVi", active.contentVi);
  setVal("policyContentEn", active.contentEn);
  setVal("policyContactEmail", active.contactEmail || "engagement@eiu.edu.vn");

  const histEl = document.getElementById("policyHistoryTable");
  if (!histEl) return;
  if (!versions.length) {
    histEl.innerHTML = `<div class="empty muted">${escapeHtml(t("admin.policy.no_history"))}</div>`;
    return;
  }

  const rowsHtml = versions
    .map((v, idx) => {
      const badge = v.isActive
        ? `<span class="badge bg-success">${escapeHtml(t("admin.policy.badge_active"))}</span>`
        : `<span class="badge bg-secondary">${escapeHtml(t("admin.policy.badge_archived"))}</span>`;
      return `<tr>
        <td><b>${escapeHtml(v.version)}</b> ${badge}</td>
        <td class="small muted">${escapeHtml(formatVnDateTime(v.publishedAt) || "-")}</td>
        <td class="small">${escapeHtml(v.publishedBy || "-")}</td>
        <td><span class="badge bg-primary">${escapeHtml(String(v.acceptedCount || 0))}</span></td>
        <td>
          <button type="button" class="light" style="padding:4px 10px;font-size:12px;" data-action="policy-view-history" data-index="${idx}">
            <i class="fas fa-eye me-1"></i>${escapeHtml(t("admin.policy.btn_view"))}
          </button>
        </td>
      </tr>`;
    })
    .join("");

  histEl.innerHTML = `<table><thead><tr>
    <th>${escapeHtml(t("admin.policy.col_version"))}</th>
    <th>${escapeHtml(t("admin.policy.col_published_at"))}</th>
    <th>${escapeHtml(t("admin.policy.col_published_by"))}</th>
    <th>${escapeHtml(t("admin.policy.col_accepted"))}</th>
    <th>${escapeHtml(t("admin.policy.col_action"))}</th>
  </tr></thead><tbody>${rowsHtml}</tbody></table>`;
}

export function switchPolicyEditorLang(lang) {
  setEditorLang(lang);
}

export async function loadAdminPolicy() {
  const errEl = document.getElementById("policySettingsAlert");
  if (errEl) {
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }
  try {
    const json = await apiGet("/api/admin/policy");
    if (json?.data) renderPolicyOverview(json.data);
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || String(err);
      errEl.classList.remove("hidden");
    }
  }
}

export function previewPolicyDraft() {
  const draft = readDraftFromForm();
  openPolicyViewerModal({ policy: draft, apiClient: adminApi });
}

export function viewPolicyHistoryItem(idx) {
  const item = policyCache?.versions?.[idx];
  if (!item) return;
  openPolicyViewerModal({ policy: item, apiClient: adminApi });
}

export async function saveAdminPolicy(mode, btnEl) {
  const errEl = document.getElementById("policySettingsAlert");
  if (errEl) {
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }

  const draft = readDraftFromForm();
  const payload = {
    mode: mode === "publish_new" ? "publish_new" : "update_current",
    ...draft
  };

  if (!draft.titleVi || !draft.titleEn || !draft.contentVi.trim() || !draft.contentEn.trim()) {
    if (errEl) {
      errEl.textContent = t("admin.policy.err_required");
      errEl.classList.remove("hidden");
    }
    return;
  }

  if (payload.mode === "publish_new") {
    const newVer = document.getElementById("policyNewVersionInput")?.value?.trim() || "";
    if (!/^[vV]\d+\.\d+(?:\.\d+)?$/.test(newVer)) {
      if (errEl) {
        errEl.textContent = t("admin.policy.err_version_format");
        errEl.classList.remove("hidden");
      }
      document.getElementById("policyNewVersionInput")?.focus();
      return;
    }
    payload.newVersion = newVer;
  }

  try {
    const json = await withGlobalLoading(
      () => adminApi.put("/api/admin/policy", payload),
      { message: t("common.saving"), buttonEl: btnEl }
    );
    if (json?.data) renderPolicyOverview(json.data);
    if (payload.mode === "publish_new") {
      const verInp = document.getElementById("policyNewVersionInput");
      if (verInp) verInp.value = "";
    }
    const okMsg = payload.mode === "publish_new"
      ? t("admin.policy.msg_published", { version: payload.newVersion })
      : t("admin.policy.msg_updated");
    showMessage(okMsg, "ok");
    notifyToast(okMsg, "ok");
  } catch (err) {
    if (errEl) {
      errEl.textContent = err?.message || String(err);
      errEl.classList.remove("hidden");
    }
    notifyToast(err?.message || t("common.error_generic"), "bad");
  }
}

export function initPolicyEditorLangDefault() {
  setEditorLang(getLang() === "en" ? "en" : "vi");
}
