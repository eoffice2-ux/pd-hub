/**
 * public/js/shared/version-guard.js
 * Layer 1 — Shared Force-Refresh Client (zero Service Worker, zero inline scripts, zero window.*).
 * Checks /version.json on boot, tab focus, iOS bfcache pageshow, every 3 min while visible,
 * and on dynamic module load errors. Preserves all query params & unsaved user edits.
 */

import { t, onLangChange } from "./i18n.js";
import { showToast } from "./ui/toast.js";
import { isGlobalLoadingActive } from "./ui/loading-overlay.js";

const RELOAD_VER_KEY = "pd_force_refresh_ver";
const RELOAD_AT_KEY = "pd_force_refresh_at";
const DEFAULT_COOLDOWN_MS = 60_000;
const VISIBILITY_THROTTLE_MS = 30_000;
const POLL_INTERVAL_MS = 180_000;
const CHUNK_ERR_RE = /Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError/i;
const FILTER_IGNORE_IDS = new Set([
  "filterCourseName",
  "traineeSearchInput",
  "roleSearchInput",
  "bizRoleSearch",
  "orgSearchInput"
]);

let initialized = false;
let lastCheckAt = 0;
let bannerEl = null;
let dismissedForVersion = "";
let bannerShownForVersion = "";
let pendingRemoteVersion = "";

export function stripVersionParam(href) {
  const url = new URL(href);
  if (!url.searchParams.has("_v")) {
    return { changed: false, cleanedRelativeUrl: url.pathname + url.search + url.hash };
  }
  url.searchParams.delete("_v");
  return { changed: true, cleanedRelativeUrl: url.pathname + url.search + url.hash };
}

export function buildReloadUrl(href, remoteVersion) {
  const url = new URL(href);
  url.searchParams.set("_v", String(remoteVersion || ""));
  return url.pathname + url.search + url.hash;
}

export function shouldSuppressAutoReload(storage, remoteVersion, nowMs = Date.now(), cooldownMs = DEFAULT_COOLDOWN_MS) {
  if (!storage || !remoteVersion) return false;
  try {
    const lastVer = storage.getItem(RELOAD_VER_KEY) || "";
    const lastAt = Number(storage.getItem(RELOAD_AT_KEY) || "0");
    return lastVer === remoteVersion && Number.isFinite(lastAt) && nowMs - lastAt < cooldownMs;
  } catch (_) {
    return false;
  }
}

export function recordAutoReload(storage, remoteVersion, nowMs = Date.now()) {
  if (!storage || !remoteVersion) return;
  try {
    storage.setItem(RELOAD_VER_KEY, String(remoteVersion));
    storage.setItem(RELOAD_AT_KEY, String(nowMs));
  } catch (_) {}
}

export function isUserBusy(doc = typeof document !== "undefined" ? document : null) {
  if (isGlobalLoadingActive()) return true;
  if (!doc || typeof doc.querySelector !== "function") return false;
  if (doc.querySelector(".pd-modal--open, .modal.show, .pd-modal-backdrop:not([hidden]), .pd-onboarding-host, [data-policy-consent-modal]")) return true;
  if (doc.querySelector("[data-profile-save]:not(.hidden):not([hidden])")) return true;
  return Boolean(doc.querySelector('[data-pd-dirty="1"]'));
}

function isFilterInput(el) {
  if (!el || typeof el.matches !== "function") return true;
  if (FILTER_IGNORE_IDS.has(el.id)) return true;
  if (el.getAttribute("type") === "search") return true;
  if (el.hasAttribute("data-version-ignore-dirty")) return true;
  return false;
}

function trackDirtyForms() {
  document.addEventListener("input", (e) => {
    const target = e.target;
    if (!target || isFilterInput(target)) return;
    if (target.matches("input, textarea, select") && target.closest("form")) {
      target.setAttribute("data-pd-dirty", "1");
    }
  }, true);

  document.addEventListener("change", (e) => {
    const target = e.target;
    if (!target || isFilterInput(target)) return;
    if (target.matches("input, textarea, select") && target.closest("form")) {
      target.setAttribute("data-pd-dirty", "1");
    }
  }, true);

  const clearFormDirty = (form) => {
    form?.querySelectorAll?.('[data-pd-dirty="1"]')?.forEach((el) => el.removeAttribute("data-pd-dirty"));
  };
  document.addEventListener("reset", (e) => clearFormDirty(e.target), true);
}

async function clearRuntimeCaches() {
  if (typeof caches === "undefined" || !caches?.keys) return;
  try {
    const keys = await Promise.race([
      caches.keys(),
      new Promise((resolve) => setTimeout(() => resolve([]), 350))
    ]);
    await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
  } catch (_) {}
}

async function performForceReload(remoteVersion) {
  recordAutoReload(window.sessionStorage, remoteVersion, Date.now());
  try {
    showToast(t("version.updating"), { type: "info", durationMs: 2500 });
  } catch (_) {}
  await clearRuntimeCaches();
  const nextUrl = buildReloadUrl(window.location.href, remoteVersion);
  window.location.replace(nextUrl);
}

function syncBannerText() {
  if (!bannerEl) return;
  const titleEl = bannerEl.querySelector("[data-version-title]");
  const descEl = bannerEl.querySelector("[data-version-desc]");
  const reloadBtn = bannerEl.querySelector("[data-version-reload]");
  const dismissBtn = bannerEl.querySelector("[data-version-dismiss]");
  if (titleEl) titleEl.textContent = t("version.banner_title");
  if (descEl) descEl.textContent = t("version.banner_desc");
  if (reloadBtn) reloadBtn.textContent = t("version.btn_reload");
  if (dismissBtn) dismissBtn.textContent = t("version.btn_dismiss");
}

function showUpdateBanner(remoteVersion) {
  pendingRemoteVersion = remoteVersion;
  bannerShownForVersion = remoteVersion;
  if (!bannerEl) {
    bannerEl = document.createElement("aside");
    bannerEl.id = "pdVersionBanner";
    bannerEl.className = "pd-version-banner";
    bannerEl.setAttribute("role", "status");
    bannerEl.setAttribute("aria-live", "polite");
    bannerEl.innerHTML = `
      <div class="pd-version-banner-body">
        <i class="fas fa-sync-alt pd-version-banner-icon" aria-hidden="true"></i>
        <div class="pd-version-banner-copy">
          <div class="pd-version-banner-title" data-version-title></div>
          <div class="pd-version-banner-desc" data-version-desc></div>
        </div>
      </div>
      <div class="pd-version-banner-actions">
        <button type="button" class="pd-version-btn-reload" data-version-reload></button>
        <button type="button" class="pd-version-btn-dismiss" data-version-dismiss></button>
      </div>
    `;
    bannerEl.querySelector("[data-version-reload]")?.addEventListener("click", () => {
      if (pendingRemoteVersion) performForceReload(pendingRemoteVersion);
    });
    bannerEl.querySelector("[data-version-dismiss]")?.addEventListener("click", () => {
      dismissedForVersion = pendingRemoteVersion;
      bannerEl.hidden = true;
    });
    document.body.appendChild(bannerEl);
    onLangChange(() => syncBannerText());
  }
  syncBannerText();
  bannerEl.hidden = false;
}

export function initVersionGuard({ pollMs = POLL_INTERVAL_MS, throttleMs = VISIBILITY_THROTTLE_MS } = {}) {
  if (initialized || typeof window === "undefined" || typeof document === "undefined") return;
  initialized = true;

  try {
    const cleaned = stripVersionParam(window.location.href);
    if (cleaned.changed) {
      window.history.replaceState(null, "", cleaned.cleanedRelativeUrl);
    }
  } catch (_) {}

  const localVersion = (document.querySelector('meta[name="pd-build-version"]')?.getAttribute("content") || "").trim();
  if (!localVersion) return;

  trackDirtyForms();

  const checkForUpdate = async ({ force = false } = {}) => {
    const now = Date.now();
    if (!force && now - lastCheckAt < throttleMs) return;
    lastCheckAt = now;

    try {
      const resp = await fetch(`/version.json?_t=${now}`, {
        cache: "no-store",
        credentials: "same-origin"
      });
      if (!resp.ok) return;
      const data = await resp.json().catch(() => null);
      const remoteVersion = String(data?.version || "").trim();
      if (!remoteVersion || remoteVersion === localVersion) return;

      if (dismissedForVersion === remoteVersion) return;
      const suppressed = shouldSuppressAutoReload(window.sessionStorage, remoteVersion, now);
      if (suppressed || bannerShownForVersion === remoteVersion || isUserBusy(document)) {
        showUpdateBanner(remoteVersion);
      } else {
        await performForceReload(remoteVersion);
      }
    } catch (_) {
      // Silently ignore transient network/abort errors to keep console clean.
    }
  };

  setTimeout(() => checkForUpdate({ force: true }), 700);

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      checkForUpdate({ force: false });
    }
  });

  window.addEventListener("pageshow", (event) => {
    if (event?.persisted) {
      checkForUpdate({ force: true });
    }
  });

  setInterval(() => {
    if (document.visibilityState === "visible") {
      checkForUpdate({ force: false });
    }
  }, pollMs);

  const onChunkFailure = (msg) => {
    if (CHUNK_ERR_RE.test(String(msg || ""))) {
      checkForUpdate({ force: true });
    }
  };
  window.addEventListener("error", (e) => onChunkFailure(e?.message || e?.error?.message));
  window.addEventListener("unhandledrejection", (e) => onChunkFailure(e?.reason?.message || e?.reason));
}
