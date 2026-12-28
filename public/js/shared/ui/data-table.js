/**
 * public/js/shared/ui/data-table.js
 * Layer 1 — Compact Data Table with Expandable Detail Rows, Pagination & States.
 */

import { escapeHtml } from "../dom.js";

export function renderDataTable(container, options = {}) {
  if (!container) return;

  const {
    columns = [],
    rows = [],
    total = rows.length,
    page = 1,
    pageSize = 25,
    onPageChange = null,
    expandableRow = null,
    loading = false,
    emptyText = "No records found.",
    errorText = "",
    onRetry = null
  } = options;

  if (loading) {
    container.innerHTML = `<div class="pd-table-card"><div class="pd-table-state">Loading data...</div></div>`;
    return;
  }

  if (errorText) {
    container.innerHTML = `
      <div class="pd-table-card">
        <div class="pd-table-state">
          <div style="margin-bottom:10px;color:var(--status-danger-fg)">${escapeHtml(errorText)}</div>
          ${onRetry ? `<button type="button" class="pd-btn pd-btn-outline pd-btn-sm" data-dt-retry>Retry</button>` : ""}
        </div>
      </div>
    `;
    if (onRetry) {
      container.querySelector("[data-dt-retry]")?.addEventListener("click", onRetry);
    }
    return;
  }

  if (!Array.isArray(rows) || rows.length === 0) {
    container.innerHTML = `<div class="pd-table-card"><div class="pd-table-state">${escapeHtml(emptyText)}</div></div>`;
    return;
  }

  const colSpan = columns.length + (expandableRow ? 1 : 0);
  const theadHtml = `
    <thead>
      <tr>
        ${expandableRow ? `<th style="width:40px" aria-label="Details"></th>` : ""}
        ${columns.map((c) => `<th${c.width ? ` style="width:${escapeHtml(c.width)}"` : ""}>${escapeHtml(c.label || c.key)}</th>`).join("")}
      </tr>
    </thead>
  `;

  const tbodyHtml = rows
    .map((row, idx) => {
      const cells = columns
        .map((c) => {
          const content = typeof c.render === "function" ? c.render(row, idx) : escapeHtml(row?.[c.key] ?? "");
          return `<td>${content}</td>`;
        })
        .join("");

      const expandBtn = expandableRow
        ? `<td><button type="button" class="pd-btn pd-btn-outline pd-btn-sm" data-dt-expand="${idx}" aria-expanded="false">+</button></td>`
        : "";

      const expandRow = expandableRow
        ? `<tr class="pd-table-expand-row" data-dt-detail="${idx}" hidden><td colspan="${colSpan}">${expandableRow(row, idx)}</td></tr>`
        : "";

      return `<tr>${expandBtn}${cells}</tr>${expandRow}`;
    })
    .join("");

  const totalPages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const startItem = (page - 1) * pageSize + 1;
  const endItem = Math.min(total, page * pageSize);

  const paginationHtml =
    typeof onPageChange === "function" && total > pageSize
      ? `
        <div class="pd-pagination">
          <span>Showing ${startItem}–${endItem} of ${total}</span>
          <div class="pd-pagination-controls">
            <button type="button" class="pd-btn pd-btn-outline pd-btn-sm" data-dt-prev ${page <= 1 ? "disabled" : ""}>Prev</button>
            <span>Page ${page} / ${totalPages}</span>
            <button type="button" class="pd-btn pd-btn-outline pd-btn-sm" data-dt-next ${page >= totalPages ? "disabled" : ""}>Next</button>
          </div>
        </div>
      `
      : "";

  container.innerHTML = `
    <div class="pd-table-card">
      <div class="pd-table-wrap">
        <table class="pd-table">
          ${theadHtml}
          <tbody>${tbodyHtml}</tbody>
        </table>
      </div>
      ${paginationHtml}
    </div>
  `;

  if (expandableRow) {
    container.querySelectorAll("[data-dt-expand]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = btn.getAttribute("data-dt-expand");
        const detail = container.querySelector(`[data-dt-detail="${idx}"]`);
        if (!detail) return;
        const nextOpen = detail.hidden;
        detail.hidden = !nextOpen;
        btn.setAttribute("aria-expanded", String(nextOpen));
        btn.textContent = nextOpen ? "−" : "+";
      });
    });
  }

  if (typeof onPageChange === "function") {
    container.querySelector("[data-dt-prev]")?.addEventListener("click", () => {
      if (page > 1) onPageChange(page - 1);
    });
    container.querySelector("[data-dt-next]")?.addEventListener("click", () => {
      if (page < totalPages) onPageChange(page + 1);
    });
  }
}
