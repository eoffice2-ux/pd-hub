/**
 * public/js/shared/ui/toast.js
 * Layer 1 — Unified Toast (#appToastRoot at --z-toast) & Inline Alert Banners.
 */

import { escapeHtml } from "../dom.js";

function ensureToastRoot() {
  let root = document.getElementById("appToastRoot");
  if (!root) {
    root = document.createElement("div");
    root.id = "appToastRoot";
    root.setAttribute("aria-live", "polite");
    document.body.appendChild(root);
  }
  return root;
}

export function showToast(message, { type = "info", durationMs = 4000 } = {}) {
  const root = ensureToastRoot();
  const safeType = ["info", "success", "warning", "danger"].includes(type) ? type : "info";
  const toast = document.createElement("div");
  toast.className = `pd-toast pd-toast--${safeType}`;
  toast.setAttribute("role", safeType === "danger" ? "alert" : "status");
  toast.innerHTML = `
    <span>${escapeHtml(message)}</span>
    <button type="button" class="pd-toast-close" aria-label="Dismiss">&times;</button>
  `;

  const remove = () => toast.remove();
  toast.querySelector(".pd-toast-close")?.addEventListener("click", remove);
  root.appendChild(toast);

  if (durationMs > 0) {
    setTimeout(remove, durationMs);
  }
  return { dismiss: remove };
}

export function showInlineAlert(container, message, type = "danger") {
  if (!container) return;
  const safeType = ["info", "success", "warning", "danger"].includes(type) ? type : "info";
  if (!message) {
    clearInlineAlert(container);
    return;
  }
  container.className = `pd-inline-alert pd-inline-alert--${safeType}`;
  container.setAttribute("role", safeType === "danger" ? "alert" : "status");
  container.textContent = String(message);
}

export function clearInlineAlert(container) {
  if (!container) return;
  container.className = "";
  container.textContent = "";
  container.hidden = true;
}
