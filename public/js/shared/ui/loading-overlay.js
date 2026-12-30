/**
 * public/js/shared/ui/loading-overlay.js
 * Layer 1 — Unified ref-counted OCE loading overlay (#pdGlobalLoader).
 * Zero window.* exports, zero inline handlers, finally-safe, prefers-reduced-motion aware.
 */

import { t } from "../i18n.js";

let activeCount = 0;
let loaderEl = null;

function ensureLoaderElement() {
  if (typeof document === "undefined" || !document.body) return null;
  if (loaderEl && document.body.contains(loaderEl)) return loaderEl;

  loaderEl = document.getElementById("pdGlobalLoader");
  if (!loaderEl) {
    loaderEl = document.createElement("div");
    loaderEl.id = "pdGlobalLoader";
    loaderEl.className = "pd-global-loader";
    loaderEl.setAttribute("role", "status");
    loaderEl.setAttribute("aria-live", "polite");
    loaderEl.setAttribute("aria-busy", "true");
    loaderEl.hidden = true;
    loaderEl.innerHTML = `
      <div class="pd-global-loader-card">
        <div class="pd-global-loader-spinner" aria-hidden="true"></div>
        <div class="pd-global-loader-text" id="pdGlobalLoaderText"></div>
      </div>
    `;
    document.body.appendChild(loaderEl);
  }
  return loaderEl;
}

function renderState(message = "") {
  const el = ensureLoaderElement();
  if (!el) return;
  const textEl = el.querySelector("#pdGlobalLoaderText");
  if (textEl) textEl.textContent = String(message || t("common.processing"));
  el.hidden = activeCount <= 0;
  el.setAttribute("aria-busy", activeCount > 0 ? "true" : "false");
}

export function showGlobalLoading(message = "") {
  activeCount += 1;
  renderState(message);
}

export function hideGlobalLoading() {
  activeCount = Math.max(0, activeCount - 1);
  if (activeCount === 0 && loaderEl) {
    loaderEl.hidden = true;
    loaderEl.setAttribute("aria-busy", "false");
  }
}

export function isGlobalLoadingActive() {
  return activeCount > 0;
}

/**
 * Pure ref-count runner exported for unit tests (works in Node without DOM).
 */
export async function runRefCounted(hooks, asyncFn) {
  hooks.onStart();
  try {
    return await asyncFn();
  } finally {
    hooks.onEnd();
  }
}

/**
 * Wraps an async mutation / refresh with the single global overlay and optional button lock.
 * Guarantees cleanup in `finally` even when API calls throw 400/409/500.
 */
export async function withGlobalLoading(asyncFn, { message = "", buttonEl = null } = {}) {
  const prevDisabled = buttonEl ? Boolean(buttonEl.disabled) : false;
  if (buttonEl) buttonEl.disabled = true;
  return runRefCounted(
    {
      onStart: () => showGlobalLoading(message || t("common.saving")),
      onEnd: () => {
        hideGlobalLoading();
        if (buttonEl) buttonEl.disabled = prevDisabled;
      }
    },
    asyncFn
  );
}
