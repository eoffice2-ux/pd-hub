/**
 * public/js/admin/pending-orgs.js
 * Pending orgs queue, used trainee orgs, edit modal (A-6) & batch reassign modal (A-7)
 * with Layer 1 combobox inside modal (dynamic activeDialogZ + 2).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { createCombobox, renderBilingualOrgOption } from "/js/shared/ui/combobox.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { t } from "/js/shared/i18n.js";
import { state, apiGet, apiPost, showMessage, notifyToast } from "./state.js";
import { metric, formatTime } from "./status-logs.js";

let targetCompanyCombo = null;
let traineeUsedOrgSearchTimer = null;

export function switchPendingOrgsView(view) {
  state.currentPendingView = view;
  const btnQueue = document.getElementById("btnViewPendingQueue");
  const btnAll = document.getElementById("btnViewAllTraineeOrgs");
  const searchBox = document.getElementById("usedOrgSearchBox");
  const sortBar = document.getElementById("pendingOrgsSortBar");

  if (view === "pending") {
    if (btnQueue) btnQueue.className = "primary";
    if (btnAll) btnAll.className = "light";
    searchBox?.classList.add("hidden");
    sortBar?.classList.remove("hidden");
    loadPendingOrgs();
  } else {
    if (btnQueue) btnQueue.className = "light";
    if (btnAll) btnAll.className = "primary";
    searchBox?.classList.remove("hidden");
    sortBar?.classList.add("hidden");
    loadAllUsedTraineeOrgs();
  }
}

export function refreshCurrentPendingView(opts = {}) {
  if (state.currentPendingView === "pending") return loadPendingOrgs(opts);
  return loadAllUsedTraineeOrgs(opts);
}

export function setPendingOrgsSort(col) {
  if (state.pendingOrgsSort === col) {
    state.pendingOrgsOrder = state.pendingOrgsOrder === "asc" ? "desc" : "asc";
  } else {
    state.pendingOrgsSort = col;
    state.pendingOrgsOrder = col === "created_at" ? "desc" : "asc";
  }
  if (state.currentPendingView === "pending") loadPendingOrgs();
}

export function debounceTraineeUsedOrgSearch() {
  clearTimeout(traineeUsedOrgSearchTimer);
  traineeUsedOrgSearchTimer = setTimeout(() => loadAllUsedTraineeOrgs(), 300);
}

function renderPendingOrgStatus(status) {
  if (status === "OCE List Updated") {
    return '<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>OCE List Updated</span>';
  }
  if (status === "Verified") {
    return '<span class="badge bg-primary"><i class="fas fa-shield-alt me-1"></i>Verified</span>';
  }
  if (status === "Unverified" || status === "pending") {
    return '<span class="badge bg-warning">Unverified</span>';
  }
  if (status === "Removed" || status === "removed") {
    return '<span class="badge bg-danger"><i class="fas fa-times-circle me-1"></i>Removed</span>';
  }
  return `<span class="badge bg-secondary">${escapeHtml(status)}</span>`;
}

export async function loadAllUsedTraineeOrgs({ silent = false } = {}) {
  const tableEl = document.getElementById("pendingOrgsTable");
  const summaryEl = document.getElementById("pendingOrgsSummary");
  if (tableEl && !silent) {
    tableEl.innerHTML = '<div class="empty muted">Loading all organizations used by trainees...</div>';
  }
  const q = (document.getElementById("traineeUsedOrgSearchInput")?.value || "").trim();
  try {
    const json = await apiGet(`/api/admin/pending-orgs?view=trainee_orgs&search=${encodeURIComponent(q)}`);
    const rows = json.data || [];
    state.cachedUsedTraineeOrgs = rows;

    const totalUniqueOrgs = rows.length;
    const totalTrainees = rows.reduce((sum, r) => sum + (r.traineeCount || 0), 0);
    const pendingCount = rows.filter((r) => r.isPendingOrg).length;
    const officialCount = rows.filter((r) => r.isOfficialOce).length;
    const customCount = rows.filter((r) => !r.isPendingOrg && !r.isOfficialOce).length;

    if (summaryEl) {
      summaryEl.innerHTML = [
        metric("Unique Org IDs Used", String(totalUniqueOrgs), "ok"),
        metric("Total Trainees Mapped", String(totalTrainees), "ok"),
        metric("Official OCE", String(officialCount), "ok"),
        metric("Unverified / Pending (pd_*)", String(pendingCount), pendingCount > 0 ? "warn" : ""),
        metric("Custom / Raw Orgs", String(customCount), customCount > 0 ? "bad" : "")
      ].join("");
    }

    if (!rows.length) {
      if (tableEl) {
        tableEl.innerHTML = '<div class="empty ok"><i class="fas fa-check-circle me-1"></i>No organizations found matching search.</div>';
      }
      return;
    }

    const bodyRows = rows
      .map((r, i) => {
        const statusPill = r.isOfficialOce
          ? `<span class="badge bg-success"><i class="fas fa-check me-1"></i>Official OCE (${escapeHtml(r.oceId)})</span>`
          : r.isPendingOrg
            ? `<span class="badge bg-warning text-dark"><i class="fas fa-clock me-1"></i>Pending pd_* (${escapeHtml(r.pendingStatus || "pending")})</span>`
            : `<span class="badge bg-danger"><i class="fas fa-exclamation-triangle me-1"></i>Custom / Non-OCE</span>`;

        const traineesCount = r.traineeCount || 0;
        const traineesList = r.trainees || [];
        const previewNames =
          traineesList.slice(0, 2).map((item) => escapeHtml(item.fullName)).join(", ") +
          (traineesCount > 2 ? ` +${traineesCount - 2}` : "");

        return `<tr>
          <td><code class="small fw-bold">${escapeHtml(r.orgId)}</code></td>
          <td><b>${escapeHtml(r.orgName)}</b></td>
          <td>${statusPill}</td>
          <td>
            <span class="badge ${traineesCount > 0 ? "bg-primary" : "bg-secondary"}" style="cursor:pointer;" data-action="open-batch-reassign" data-index="${i}" data-source="used_org">👥 ${traineesCount} trainee(s)</span>
            <span class="muted small" style="margin-left:6px;font-size:11px;">${previewNames}</span>
          </td>
          <td>
            <button type="button" class="primary" style="padding:4px 10px;font-size:11px;border-radius:4px;" data-action="open-batch-reassign" data-index="${i}" data-source="used_org">
              <i class="fas fa-exchange-alt me-1"></i>Reassign / Fix
            </button>
          </td>
        </tr>`;
      })
      .join("");

    if (tableEl) {
      tableEl.innerHTML = `<table><thead><tr><th># Organization ID</th><th>Organization Name (trainee profile)</th><th>Type / OCE Status</th><th>How Many & Who (Trainees)</th><th>Action</th></tr></thead><tbody>${bodyRows}</tbody></table>`;
    }
  } catch (err) {
    if (tableEl) tableEl.innerHTML = `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

export async function loadPendingOrgs({ silent = false } = {}) {
  const tableEl = document.getElementById("pendingOrgsTable");
  const summaryEl = document.getElementById("pendingOrgsSummary");
  if (tableEl && !silent) tableEl.innerHTML = '<div class="empty muted">Loading...</div>';

  for (const col of ["name", "created_at", "status"]) {
    const btn = document.getElementById("sortPendingOrgs_" + col);
    if (!btn) continue;
    const isActive = col === state.pendingOrgsSort;
    btn.style.background = isActive
      ? "linear-gradient(135deg, var(--c-navy), var(--c-deep-navy))"
      : "";
    btn.style.color = isActive ? "#fff" : "";
    btn.title = isActive ? (state.pendingOrgsOrder === "asc" ? "▲ Ascending" : "▼ Descending") : "";
  }

  try {
    const url = `/api/admin/pending-orgs?sort=${encodeURIComponent(state.pendingOrgsSort)}&order=${encodeURIComponent(state.pendingOrgsOrder)}`;
    const json = await apiGet(url);
    const rows = json.data || [];
    state.cachedPendingOrgsRows = rows;

    const total = rows.length;
    const oceUpdated = rows.filter((r) => r.resolved_status === "OCE List Updated").length;
    const unverified = rows.filter((r) => r.resolved_status === "Unverified").length;
    updatePendingOrgsBadge(unverified);
    const verified = rows.filter((r) => r.resolved_status === "Verified").length;
    const removed = rows.filter((r) => r.resolved_status === "Removed").length;
    const totalTraineesUsingPending = rows.reduce((sum, r) => sum + (r.trainee_count || 0), 0);

    if (summaryEl) {
      summaryEl.innerHTML = [
        metric("Total pending orgs", String(total), "ok"),
        metric("Trainees Waiting", String(totalTraineesUsingPending), totalTraineesUsingPending > 0 ? "warn" : "ok"),
        metric("OCE List Updated", String(oceUpdated), oceUpdated > 0 ? "ok" : ""),
        metric("Unverified", String(unverified), unverified > 0 ? "warn" : ""),
        metric("Verified", String(verified), "ok"),
        metric("Removed", String(removed), removed > 0 ? "bad" : "")
      ].join("");
    }

    if (!rows.length) {
      if (tableEl) {
        tableEl.innerHTML = '<div class="empty ok"><i class="fas fa-check-circle me-1"></i>No pending organizations submitted yet.</div>';
      }
      return;
    }

    const arrowFor = (col) =>
      state.pendingOrgsSort === col ? (state.pendingOrgsOrder === "asc" ? " ▲" : " ▼") : "";

    const bodyRows = rows
      .map((r, i) => {
        const traineesCount = r.trainee_count || 0;
        const statusBadge = renderPendingOrgStatus(r.resolved_status);
        const reassignAttrs =
          traineesCount > 0
            ? `data-action="open-batch-reassign" data-index="${i}" data-source="pending" title="Reassign all trainees to official company"`
            : `disabled aria-disabled="true" title="No trainees linked to reassign"`;
        const actionHtml =
          r.resolved_status === "OCE List Updated"
            ? `<span class="badge bg-light text-muted" title="Linked to OCE list"><i class="fas fa-lock me-1"></i>Locked</span>`
            : `<div style="display:flex;gap:4px;">
                <button type="button" class="primary" style="padding:3px 8px;font-size:11px;border-radius:4px;" ${reassignAttrs}>
                  <i class="fas fa-exchange-alt me-1"></i>Reassign (${traineesCount})
                </button>
                <button type="button" class="light btn-edit-pending-org" style="padding:3px 8px;font-size:11px;border-radius:4px;"
                  data-action="edit-pending-org"
                  data-pd-id="${escapeHtml(r.pd_id)}"
                  data-name-vn="${escapeHtml(r.name || "")}"
                  data-name-en="${escapeHtml(r.name_en || "")}"
                  data-status="${escapeHtml(r.status || "pending")}">
                  <i class="fas fa-edit me-1"></i>Edit
                </button>
              </div>`;

        const traineesList = r.trainees || [];
        const previewNames =
          traineesList.slice(0, 2).map((item) => escapeHtml(item.fullName)).join(", ") +
          (traineesCount > 2 ? ` +${traineesCount - 2}` : "");
        const countBadgeAttrs =
          traineesCount > 0
            ? `style="cursor:pointer;" data-action="open-batch-reassign" data-index="${i}" data-source="pending"`
            : "";

        return `<tr>
          <td><b>${i + 1}</b>&nbsp; ${escapeHtml(r.name)}</td>
          <td>${escapeHtml(r.name_en || "-")}</td>
          <td><code class="small">${escapeHtml(r.pd_id)}</code></td>
          <td>
            <span class="badge ${traineesCount > 0 ? "bg-primary" : "bg-secondary"}" ${countBadgeAttrs}>👥 ${traineesCount} trainee(s)</span>
            <span class="muted small" style="margin-left:6px;font-size:11px;">${previewNames}</span>
          </td>
          <td class="muted small">${escapeHtml(r.submitted_by || "-")}</td>
          <td class="muted small">${escapeHtml(formatTime(r.created_at))}</td>
          <td>${statusBadge}</td>
          <td>${actionHtml}</td>
        </tr>`;
      })
      .join("");

    if (tableEl) {
      tableEl.innerHTML = `<table><thead><tr>
        <th style="cursor:pointer" data-action="sort-pending-orgs" data-sort="name">#&nbsp; Company VN${arrowFor("name")}</th>
        <th>Company EN</th><th>PD ID</th><th>Trainees (How Many & Who)</th><th>Submitted by</th>
        <th style="cursor:pointer" data-action="sort-pending-orgs" data-sort="created_at">Date Submitted${arrowFor("created_at")}</th>
        <th style="cursor:pointer" data-action="sort-pending-orgs" data-sort="status">Status${arrowFor("status")}</th>
        <th>Action</th>
      </tr></thead><tbody>${bodyRows}</tbody></table>`;
    }
  } catch (err) {
    if (tableEl) tableEl.innerHTML = `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

export function selectTargetCompany(companyId, companyName) {
  document.getElementById("selectedTargetCompanyIdHidden").value = companyId;
  document.getElementById("selectedTargetCompanyNameHidden").value = companyName;
  document.getElementById("selectedTargetCompanyId").innerText = companyId;
  document.getElementById("selectedTargetCompanyName").innerText = companyName;
  document.getElementById("selectedTargetCompanyDisplay")?.classList.remove("hidden");
  const input = document.getElementById("targetCompanySearchInput");
  if (input) input.value = "";
  targetCompanyCombo?.close();
}

export function clearSelectedTargetCompany() {
  const h1 = document.getElementById("selectedTargetCompanyIdHidden");
  const h2 = document.getElementById("selectedTargetCompanyNameHidden");
  if (h1) h1.value = "";
  if (h2) h2.value = "";
  document.getElementById("selectedTargetCompanyDisplay")?.classList.add("hidden");
  const input = document.getElementById("targetCompanySearchInput");
  if (input) input.value = "";
  targetCompanyCombo?.close();
}

export function updatePendingOrgsBadge(count) {
  const badge = document.getElementById("pendingOrgsBadge");
  if (!badge) return;
  const n = Number(count || 0);
  badge.innerText = String(n);
  badge.hidden = n <= 0;
  badge.classList.toggle("hidden", n <= 0);
}

export async function refreshPendingOrgsBadge() {
  try {
    const json = await apiGet("/api/admin/pending-orgs?sort=created_at&order=desc");
    const rows = Array.isArray(json?.data) ? json.data : [];
    const pendingCount = rows.filter(
      (r) => r.resolved_status === "Unverified" || String(r.status || "").toLowerCase() === "pending"
    ).length;
    updatePendingOrgsBadge(pendingCount);
  } catch (_) {}
}

function initTargetCompanyCombobox() {
  const input = document.getElementById("targetCompanySearchInput");
  if (!input || targetCompanyCombo) return;
  targetCompanyCombo = createCombobox(input, {
    labelKey: "label",
    valueKey: "company_id",
    allowOtherValues: false,
    minQueryLength: 2,
    debounceMs: 250,
    loadingText: "Searching official OCE list...",
    emptyText: "No matching official companies found.",
    fetchItems: async (q) => {
      const excludeId = state.activeReassignContext?.sourceOrgId || "";
      const res = await apiGet(
        `/api/admin/pending-orgs?search_oce=${encodeURIComponent(q)}&exclude_id=${encodeURIComponent(excludeId)}`
      );
      const items = (res.data || []).map((c) => ({
        company_id: c.company_id,
        company_name_vn: c.company_name_vn || "",
        company_name_en: c.company_name_en || "",
        tax_code: c.tax_code || "",
        source: c.source || "official",
        label: c.company_name_vn || c.company_name_en || c.company_id
      }));
      return { items };
    },
    renderOption: (c, idx) => renderBilingualOrgOption(c, idx, { lang: document.documentElement.lang === "en" ? "en" : "vi" }),
    onSelect: (_val, c) => selectTargetCompany(c.company_id, c.label)
  });
}

export function openBatchReassignModal(index, sourceView) {
  const rowData =
    sourceView === "pending" ? state.cachedPendingOrgsRows[index] : state.cachedUsedTraineeOrgs[index];
  if (!rowData || !Array.isArray(rowData.trainees) || rowData.trainees.length === 0) return;

  state.activeReassignContext =
    sourceView === "pending"
      ? { sourceOrgId: rowData.pd_id, sourceOrgName: rowData.name, pendingPdId: rowData.pd_id, trainees: rowData.trainees || [] }
      : { sourceOrgId: rowData.orgId, sourceOrgName: rowData.orgName, pendingPdId: rowData.isPendingOrg ? rowData.orgId : "", trainees: rowData.trainees || [] };

  document.getElementById("reassignSourceOrgId").innerText = state.activeReassignContext.sourceOrgId;
  document.getElementById("reassignSourceOrgName").innerText = state.activeReassignContext.sourceOrgName;
  document.getElementById("reassignSourceTraineeCount").innerText = `${state.activeReassignContext.trainees.length} Trainees`;

  const listEl = document.getElementById("reassignTraineesList");
  if (listEl) {
    listEl.innerHTML =
      state.activeReassignContext.trainees.length === 0
        ? `<div class="text-muted p-2 small">Không có học viên nào đang liên kết với mã công ty này.</div>`
        : state.activeReassignContext.trainees
            .map(
              (item) => `<div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;border-bottom:1px solid #f1f5f9;font-size:12px;">
                <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
                  <input type="checkbox" class="chk-reassign-trainee" value="${escapeHtml(item.email)}" checked data-action-change="update-reassign-count" />
                  <b>${escapeHtml(item.fullName)}</b> (${escapeHtml(item.email)})
                </label>
                <span class="muted small">${escapeHtml(item.position || item.phone || "")}</span>
              </div>`
            )
            .join("");
  }

  const allChk = document.getElementById("reassignSelectAllTrainees");
  if (allChk) allChk.checked = true;
  updateReassignSelectedCount();
  clearSelectedTargetCompany();

  const errEl = document.getElementById("batchReassignError");
  if (errEl) {
    errEl.innerText = "";
    errEl.classList.add("hidden");
  }

  const modalEl = document.getElementById("batchReassignOrgModal");
  if (modalEl) {
    state.batchReassignModalHandle = mountExistingModal(modalEl, {
      closeOnBackdrop: true,
      closeOnEsc: true,
      onClose: () => {
        targetCompanyCombo?.close();
        state.batchReassignModalHandle = null;
        state.activeReassignContext = null;
      }
    });
    initTargetCompanyCombobox();
  }
}

export function closeBatchReassignModal() {
  state.batchReassignModalHandle?.close();
}

export function toggleSelectAllReassignTrainees(checked) {
  document.querySelectorAll(".chk-reassign-trainee").forEach((chk) => {
    chk.checked = Boolean(checked);
  });
  updateReassignSelectedCount();
}

export function updateReassignSelectedCount() {
  const count = document.querySelectorAll(".chk-reassign-trainee:checked").length;
  const el = document.getElementById("reassignSelectedCount");
  if (el) el.innerText = String(count);
}

export async function executeBatchReassignment() {
  if (!state.activeReassignContext) return;
  const targetCompanyId = (document.getElementById("selectedTargetCompanyIdHidden")?.value || "").trim();
  const targetCompanyName = (document.getElementById("selectedTargetCompanyNameHidden")?.value || "").trim();
  const errEl = document.getElementById("batchReassignError");

  if (!targetCompanyId) {
    if (errEl) {
      errEl.innerText = "Vui lòng tìm và chọn một công ty chính thức từ danh sách OCE.";
      errEl.classList.remove("hidden");
    }
    return;
  }

  const selectedEmails = Array.from(document.querySelectorAll(".chk-reassign-trainee:checked")).map(
    (chk) => chk.value
  );
  if (selectedEmails.length === 0) {
    if (errEl) {
      errEl.innerText = "Vui lòng chọn ít nhất 1 học viên để cập nhật.";
      errEl.classList.remove("hidden");
    }
    return;
  }

  const btn = document.getElementById("btnExecuteBatchReassign");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Đang cập nhật...';
  }

  try {
    const res = await withGlobalLoading(async () => {
      const out = await apiPost("/api/admin/pending-orgs", {
        action: "batch_reassign",
        sourceOrgId: state.activeReassignContext.sourceOrgId,
        sourceOrgName: state.activeReassignContext.sourceOrgName,
        traineeEmails: selectedEmails,
        targetCompanyId,
        targetCompanyName,
        pendingPdId: state.activeReassignContext.pendingPdId
      });
      await refreshCurrentPendingView({ silent: true });
      if (state.currentPendingView !== "pending") await refreshPendingOrgsBadge();
      return out;
    }, { message: t("common.saving"), buttonEl: btn });
    closeBatchReassignModal();
    showMessage(res.message || "Cập nhật thành công!", "ok");
    notifyToast(res.message || "Cập nhật hàng loạt thành công!", "ok");
  } catch (err) {
    if (errEl) {
      errEl.innerText = err.message || String(err);
      errEl.classList.remove("hidden");
    }
    notifyToast(err.message || "Batch reassignment failed.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-check-circle me-1"></i> Cập Nhật Hàng Loạt / Batch Update';
    }
  }
}

export function openEditPendingOrg(pdId, nameVn, nameEn, status) {
  document.getElementById("editPendingOrgId").value = pdId;
  document.getElementById("editPendingOrgIdDisplay").value = pdId;
  document.getElementById("editPendingOrgNameVn").value = nameVn || "";
  document.getElementById("editPendingOrgNameEn").value = nameEn || "";
  let normalizedStatus = (status || "pending").toLowerCase();
  if (normalizedStatus === "unverified") normalizedStatus = "pending";
  document.getElementById("editPendingOrgStatus").value = normalizedStatus;

  const errEl = document.getElementById("editPendingOrgError");
  if (errEl) {
    errEl.innerText = "";
    errEl.style.display = "none";
  }

  const modalEl = document.getElementById("editPendingOrgModal");
  if (modalEl) {
    state.editPendingOrgModalHandle = mountExistingModal(modalEl, {
      closeOnBackdrop: true,
      closeOnEsc: true,
      onClose: () => {
        state.editPendingOrgModalHandle = null;
      }
    });
  }
}

export function closeEditPendingOrg() {
  state.editPendingOrgModalHandle?.close();
}

export async function submitEditPendingOrg() {
  const pd_id = (document.getElementById("editPendingOrgId")?.value || "").trim();
  const name = (document.getElementById("editPendingOrgNameVn")?.value || "").trim();
  const name_en = (document.getElementById("editPendingOrgNameEn")?.value || "").trim();
  const status = document.getElementById("editPendingOrgStatus")?.value || "pending";
  const errEl = document.getElementById("editPendingOrgError");
  const btn = document.getElementById("savePendingOrgBtn");

  if (!name) {
    if (errEl) {
      errEl.innerText = "Company VN cannot be empty.";
      errEl.style.display = "block";
    }
    return;
  }

  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await withGlobalLoading(async () => {
      await apiPost("/api/admin/pending-orgs", { pd_id, name, name_en, status });
      await loadPendingOrgs({ silent: true });
    }, { message: t("common.saving"), buttonEl: btn });
    targetCompanyCombo?.close();
    closeEditPendingOrg();
    notifyToast("Organization updated.", "ok");
  } catch (err) {
    if (errEl) {
      errEl.innerText = err.message || String(err);
      errEl.style.display = "block";
    }
    notifyToast(err.message || "Update failed.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Save Changes";
    }
  }
}
