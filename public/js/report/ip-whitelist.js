/**
 * public/js/report/ip-whitelist.js
 * IP Whitelist Page-First view (#viewReportWifi) & contextual delete confirm (#ipWhitelistDeleteModal) (R-7/R-8).
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal, closeModalByElement } from "/js/shared/ui/modal-engine.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import {
  notifyToast,
  showStaffModalMsg,
  reportGet,
  reportPost,
  reportDelete
} from "./state.js";

let cachedIpWhitelist = [];
let currentDetectedPublicIp = "";
let pendingDeleteIpwlId = "";

function formatIpwlTime(iso) {
  if (!iso) return "-";
  return formatVnDateTime(iso) || String(iso);
}

function renderIpWhitelistTable(entries = []) {
  const tbody = document.getElementById("ipwlList");
  if (!tbody) return;
  if (!tbody.dataset.delegatedBound) {
    tbody.dataset.delegatedBound = "1";
    tbody.addEventListener("click", (e) => {
      const btn = e.target?.closest?.(".js-del-ipwl");
      if (!btn) return;
      openDeleteIpWhitelistModal(btn.dataset.id || "", btn.dataset.ip || "");
    });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">${escapeHtml(t("report.ipwl.empty"))}</td></tr>`;
    return;
  }
  tbody.innerHTML = entries
    .map(
      (item) => `
    <tr>
      <td><code class="fw-semibold text-primary">${escapeHtml(item.ip)}</code></td>
      <td>${escapeHtml(item.note || "-")}</td>
      <td class="text-muted">${escapeHtml(item.addedBy || "-")}</td>
      <td class="text-muted text-nowrap">${escapeHtml(formatIpwlTime(item.addedAt))}</td>
      <td class="text-end">
        <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2 js-del-ipwl" data-id="${escapeHtml(item.id)}" data-ip="${escapeHtml(item.ip)}">
          <i class="fas fa-trash-alt me-1"></i>${escapeHtml(t("report.ipwl.del_btn"))}
        </button>
      </td>
    </tr>
  `
    )
    .join("");
}

export async function loadIpWhitelist({ showFeedback = false, refreshBtn = null } = {}) {
  const ipEl = document.getElementById("ipwlCurrentIp");
  const quickBtn = document.getElementById("btnIpwlQuickAdd");
  const iconEl = refreshBtn?.querySelector?.("i");
  if (refreshBtn) refreshBtn.disabled = true;
  if (iconEl) iconEl.classList.add("fa-spin");
  if (ipEl) ipEl.textContent = "...";
  if (quickBtn) quickBtn.disabled = true;
  currentDetectedPublicIp = "";
  try {
    const json = await reportGet(`/api/report/ip-whitelist?t=${Date.now()}`, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache", Pragma: "no-cache" }
    });
    currentDetectedPublicIp = String(json.data?.currentIp || "").trim();
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : [];
    if (ipEl) ipEl.textContent = currentDetectedPublicIp || "Unavailable";
    if (quickBtn) quickBtn.disabled = !currentDetectedPublicIp;
    renderIpWhitelistTable(cachedIpWhitelist);
    if (showFeedback && currentDetectedPublicIp) {
      const timeSuffix = json.data?.serverTime ? ` (${formatVnDateTime(json.data.serverTime)})` : "";
      showStaffModalMsg(
        "ipwlMsg",
        `${t("report.ipwl.refreshed", { ip: currentDetectedPublicIp })}${timeSuffix}`,
        "success"
      );
    }
  } catch (err) {
    if (ipEl) ipEl.textContent = "Unavailable";
    if (quickBtn) quickBtn.disabled = true;
    showStaffModalMsg("ipwlMsg", err?.message || String(err));
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
    if (iconEl) iconEl.classList.remove("fa-spin");
  }
}

export async function refreshCurrentPublicIp(btn) {
  showStaffModalMsg("ipwlMsg", "");
  await loadIpWhitelist({ showFeedback: true, refreshBtn: btn });
}

async function submitIpWhitelistEntry({ ip, note, btn, clearInputIds = [] }) {
  const cleanIp = String(ip || "").trim();
  const cleanNote = String(note || "").trim();
  if (!cleanIp) {
    return showStaffModalMsg("ipwlMsg", t("report.ipwl.err_missing_ip"));
  }
  showStaffModalMsg("ipwlMsg", "");
  if (btn) btn.disabled = true;
  try {
    const json = await withGlobalLoading(
      () => reportPost("/api/report/ip-whitelist", { ip: cleanIp, note: cleanNote }),
      { message: t("common.saving"), buttonEl: btn }
    );
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : cachedIpWhitelist;
    renderIpWhitelistTable(cachedIpWhitelist);
    clearInputIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    const savedIp = json.data?.entry?.ip || cleanIp;
    const msgText = t("report.ipwl.added", { ip: savedIp });
    showStaffModalMsg("ipwlMsg", msgText, "success");
    notifyToast(msgText, "success");
  } catch (err) {
    showStaffModalMsg("ipwlMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

export async function addCurrentIpToWhitelist(btn) {
  const note = document.getElementById("ipwlQuickNote")?.value || "";
  await submitIpWhitelistEntry({
    ip: currentDetectedPublicIp,
    note,
    btn,
    clearInputIds: ["ipwlQuickNote"]
  });
}

export async function addManualIpToWhitelist(btn) {
  const ip = document.getElementById("ipwlManualIp")?.value || "";
  const note = document.getElementById("ipwlManualNote")?.value || "";
  await submitIpWhitelistEntry({
    ip,
    note,
    btn,
    clearInputIds: ["ipwlManualIp", "ipwlManualNote"]
  });
}

export function openDeleteIpWhitelistModal(id, ip) {
  pendingDeleteIpwlId = String(id || "").trim();
  showStaffModalMsg("ipwlDeleteMsg", "");
  const promptEl = document.getElementById("ipwlDeletePrompt");
  if (promptEl) {
    promptEl.innerHTML = escapeHtml(t("report.ipwl.del_prompt", { ip: String(ip || "") }));
  }
  const btn = document.getElementById("btnConfirmDeleteIpwl");
  if (btn) btn.disabled = !pendingDeleteIpwlId;
  mountExistingModal(document.getElementById("ipWhitelistDeleteModal"), {
    closeOnBackdrop: true,
    closeOnEsc: true
  });
}

export async function confirmDeleteIpWhitelist(btn) {
  if (!pendingDeleteIpwlId) return;
  if (btn) btn.disabled = true;
  try {
    const json = await withGlobalLoading(
      () => reportDelete(`/api/report/ip-whitelist?id=${encodeURIComponent(pendingDeleteIpwlId)}`),
      { message: t("common.processing"), buttonEl: btn }
    );
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : [];
    renderIpWhitelistTable(cachedIpWhitelist);
    closeModalByElement(document.getElementById("ipWhitelistDeleteModal"));
    const removedIp = json.data?.removed?.ip || "";
    const msgText = t("report.ipwl.deleted", { ip: removedIp });
    showStaffModalMsg("ipwlMsg", msgText, "success");
    notifyToast(msgText, "success");
    pendingDeleteIpwlId = "";
  } catch (err) {
    showStaffModalMsg("ipwlDeleteMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}
