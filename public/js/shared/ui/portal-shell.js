/**
 * public/js/shared/ui/portal-shell.js
 * Layer 1 — Shared 3-Tier Portal Shell Navigation & History Primitives.
 * Enforces canonical navigation order: Home (first) -> business pages -> Profile (last).
 * Zero document.getElementById, zero window.* globals, zero inline handlers.
 */

import { escapeHtml } from "../dom.js";
import { t, onLangChange } from "../i18n.js";

/**
 * Pure ordering normalizer locking `home` at index 0 and `profile` at the last index.
 * Preserves caller order for all middle business items.
 */
export function normalizePortalNavItems(items = []) {
  const list = Array.isArray(items)
    ? items.filter((item) => item && typeof item === "object" && String(item.id || "").trim())
    : [];

  let homeItem = null;
  let profileItem = null;
  const middle = [];

  for (const raw of list) {
    const id = String(raw.id).trim();
    if (id === "home") {
      homeItem = {
        icon: "fa-home",
        labelKey: "common.home",
        ...raw,
        id: "home",
        href: raw.href || "/"
      };
      continue;
    }
    if (id === "profile") {
      profileItem = {
        icon: "fa-user-circle",
        labelKey: "common.profile",
        ...raw,
        id: "profile"
      };
      continue;
    }
    middle.push({ ...raw, id });
  }

  if (!homeItem) {
    homeItem = {
      id: "home",
      href: "/",
      icon: "fa-home",
      labelKey: "common.home"
    };
  }
  if (!profileItem) {
    profileItem = {
      id: "profile",
      icon: "fa-user-circle",
      labelKey: "common.profile"
    };
  }

  return [homeItem, ...middle, profileItem];
}

/**
 * Pure URL view resolver validating `?param=...` against `validViews`.
 */
export function resolvePortalView(searchOrUrl = "", { param = "view", defaultView = "", validViews = [] } = {}) {
  const validList = Array.isArray(validViews)
    ? validViews.map((v) => String(v || "").trim()).filter(Boolean)
    : [];
  const validSet = new Set(validList);
  const fallback = validSet.has(defaultView) ? defaultView : (validList[0] || defaultView || "");

  let raw = "";
  try {
    const str = String(searchOrUrl || "");
    if (str.startsWith("http://") || str.startsWith("https://")) {
      raw = new URL(str).searchParams.get(param) || "";
    } else {
      const qs = str.includes("?") ? str.slice(str.indexOf("?")) : str;
      raw = new URLSearchParams(qs).get(param) || "";
    }
  } catch (_) {
    raw = "";
  }

  const candidate = String(raw || "").trim();
  if (candidate && (validSet.size === 0 || validSet.has(candidate))) {
    return candidate;
  }
  return fallback;
}

function getItemLabel(item) {
  if (item.labelKey) {
    const translated = t(item.labelKey);
    if (translated && translated !== item.labelKey) return translated;
  }
  return String(item.label || item.id || "");
}

function renderNavItemHtml(item, activeId) {
  const isActive = item.id === activeId;
  const domIdAttr = item.domId ? ` id="${escapeHtml(item.domId)}"` : "";
  const iconHtml = item.icon ? `<i class="fas ${escapeHtml(item.icon)}" aria-hidden="true"></i>` : "";
  const i18nAttr = item.labelKey ? ` data-i18n="${escapeHtml(item.labelKey)}"` : "";
  const labelHtml = `<span${i18nAttr}>${escapeHtml(getItemLabel(item))}</span>`;

  let badgeHtml = "";
  const hasBadge = item.badgeId || item.badgeCount !== undefined;
  if (hasBadge) {
    const countNum = Number(item.badgeCount || 0);
    const show = countNum > 0 || Boolean(item.showZeroBadge);
    const badgeIdAttr = item.badgeId ? ` id="${escapeHtml(item.badgeId)}"` : "";
    badgeHtml = `<span class="pd-shell-nav-badge"${badgeIdAttr} data-shell-badge-for="${escapeHtml(item.id)}"${show ? "" : " hidden"}>${escapeHtml(String(countNum))}</span>`;
  }

  if (item.href) {
    return `<a${domIdAttr} class="pd-shell-nav-item${isActive ? " active" : ""}" href="${escapeHtml(item.href)}" data-shell-nav-id="${escapeHtml(item.id)}"${isActive ? ' aria-current="page"' : ""}>${iconHtml}${labelHtml}${badgeHtml}</a>`;
  }

  return `<button${domIdAttr} type="button" class="pd-shell-nav-item${isActive ? " active" : ""}" role="tab" aria-selected="${String(isActive)}" data-shell-nav-id="${escapeHtml(item.id)}">${iconHtml}${labelHtml}${badgeHtml}</button>`;
}

/**
 * Mounts the canonical Tier-2 Unified Navigation Panel into `containerEl`.
 */
export function renderPortalNav(
  containerEl,
  { items = [], activeId = "", onNavigate = null, ariaLabel = "", navId = "", hideHome = false } = {}
) {
  if (!containerEl) return null;

  const baseNormalized = normalizePortalNavItems(items);
  const normalized = hideHome ? baseNormalized.filter((it) => it.id !== "home") : baseNormalized;
  let currentActiveId = activeId || normalized[0]?.id || "";
  const navAria = ariaLabel || t("shell.nav_aria");
  const navIdAttr = navId ? ` id="${escapeHtml(navId)}"` : "";

  containerEl.innerHTML = `
    <div class="pd-shell-nav-wrap">
      <nav class="pd-shell-nav"${navIdAttr} aria-label="${escapeHtml(navAria)}">
        <div class="pd-shell-nav-list" role="tablist">
          ${normalized.map((item) => renderNavItemHtml(item, currentActiveId)).join("")}
        </div>
      </nav>
    </div>
  `;

  const wrapEl = containerEl.querySelector(".pd-shell-nav-wrap");
  const navEl = containerEl.querySelector(".pd-shell-nav");
  const listEl = containerEl.querySelector(".pd-shell-nav-list");

  function syncOverflow() {
    if (!wrapEl || !listEl) return;
    const maxScroll = Math.max(0, listEl.scrollWidth - listEl.clientWidth);
    wrapEl.classList.toggle("has-overflow-left", listEl.scrollLeft > 4);
    wrapEl.classList.toggle("has-overflow-right", maxScroll - listEl.scrollLeft > 4);
  }

  function scrollActiveIntoView(behavior = "smooth") {
    if (!listEl) return;
    const activeEl = listEl.querySelector(".pd-shell-nav-item.active");
    if (activeEl && typeof activeEl.scrollIntoView === "function") {
      try {
        activeEl.scrollIntoView({ inline: "center", block: "nearest", behavior });
      } catch (_) {}
    }
    syncOverflow();
  }

  function setActive(nextId, { scroll = true } = {}) {
    currentActiveId = String(nextId || "").trim();
    if (!listEl) return;
    listEl.querySelectorAll(".pd-shell-nav-item").forEach((el) => {
      const id = el.getAttribute("data-shell-nav-id");
      const active = id === currentActiveId;
      el.classList.toggle("active", active);
      if (el.tagName === "BUTTON") {
        el.setAttribute("aria-selected", String(active));
      } else if (active) {
        el.setAttribute("aria-current", "page");
      } else {
        el.removeAttribute("aria-current");
      }
    });
    if (scroll) scrollActiveIntoView("smooth");
  }

  function updateBadge(id, count, { showZero = false } = {}) {
    if (!listEl) return;
    const badgeEl = listEl.querySelector(`[data-shell-badge-for="${CSS?.escape ? CSS.escape(id) : id}"]`);
    if (!badgeEl) return;
    const num = Number(count || 0);
    badgeEl.textContent = String(num);
    badgeEl.hidden = !(num > 0 || showZero);
    syncOverflow();
  }

  function triggerItem(item, sourceEvent = null) {
    if (!item || item.href) return;
    setActive(item.id, { scroll: true });
    if (typeof onNavigate === "function") {
      onNavigate(item.id, item, sourceEvent);
    }
  }

  const onListClick = (e) => {
    const btn = e.target.closest("button[data-shell-nav-id]");
    if (!btn || !listEl?.contains(btn)) return;
    const id = btn.getAttribute("data-shell-nav-id");
    const item = normalized.find((it) => it.id === id);
    if (item) triggerItem(item, e);
  };

  const onShellNavigate = (e) => {
    const targetView = String(e?.detail?.view || "").trim();
    if (!targetView) return;
    const item = normalized.find((it) => it.id === targetView && !it.href);
    if (!item) return;
    e.preventDefault();
    triggerItem(item, e);
    if (e?.detail?.focusPin) {
      setTimeout(() => {
        const pinInput = document.querySelector("[data-profile-pin-input]");
        if (pinInput && typeof pinInput.focus === "function") {
          try {
            pinInput.scrollIntoView({ behavior: "smooth", block: "center" });
          } catch (_) {}
          pinInput.focus();
        }
      }, 100);
    }
  };

  const onResize = () => syncOverflow();
  const offLang = onLangChange(() => {
    if (navEl && !ariaLabel) {
      navEl.setAttribute("aria-label", t("shell.nav_aria"));
    }
    listEl?.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (key) el.textContent = t(key);
    });
    syncOverflow();
  });

  let resizeObserver = null;
  if (typeof ResizeObserver === "function" && listEl) {
    resizeObserver = new ResizeObserver(() => syncOverflow());
    resizeObserver.observe(listEl);
  }

  listEl?.addEventListener("click", onListClick);
  listEl?.addEventListener("scroll", syncOverflow, { passive: true });
  window.addEventListener("resize", onResize);
  window.addEventListener("pd:shell:navigate", onShellNavigate);

  syncOverflow();
  setTimeout(() => scrollActiveIntoView("auto"), 0);

  return {
    setActive,
    updateBadge,
    syncOverflow,
    getItems: () => normalized.map((it) => ({ ...it })),
    destroy: () => {
      listEl?.removeEventListener("click", onListClick);
      listEl?.removeEventListener("scroll", syncOverflow);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pd:shell:navigate", onShellNavigate);
      resizeObserver?.disconnect();
      offLang();
    }
  };
}

/**
 * Synchronizes `?view=` query parameter with History API pushState / popstate.
 */
export function bindPortalHistory({
  param = "view",
  defaultView = "",
  validViews = [],
  onViewChange = null,
  replaceInvalid = true
} = {}) {
  const validList = Array.isArray(validViews)
    ? validViews.map((v) => String(v || "").trim()).filter(Boolean)
    : [];
  const validSet = new Set(validList);
  const fallback = validSet.has(defaultView) ? defaultView : (validList[0] || defaultView || "");

  let currentView = resolvePortalView(window.location.search, {
    param,
    defaultView: fallback,
    validViews: validList
  });

  if (replaceInvalid && typeof window !== "undefined" && window.history?.replaceState) {
    try {
      const url = new URL(window.location.href);
      const rawParam = url.searchParams.get(param);
      if (rawParam !== null && validSet.size > 0 && !validSet.has(rawParam)) {
        url.searchParams.set(param, currentView);
        window.history.replaceState({ ...(window.history.state || {}), [param]: currentView }, "", url.toString());
      }
    } catch (_) {}
  }

  function navigate(viewId, { replace = false, silent = false, extraParams = null } = {}) {
    const candidate = String(viewId || "").trim();
    const target = validSet.size === 0 || validSet.has(candidate) ? (candidate || fallback) : fallback;
    currentView = target;

    if (typeof window !== "undefined" && window.history) {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set(param, target);
        if (extraParams && typeof extraParams === "object") {
          Object.entries(extraParams).forEach(([k, v]) => {
            if (v === null || v === undefined || v === "") url.searchParams.delete(k);
            else url.searchParams.set(k, String(v));
          });
        }
        const nextUrl = `${url.pathname}${url.search}${url.hash}`;
        const curUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
        if (nextUrl !== curUrl) {
          const method = replace ? "replaceState" : "pushState";
          window.history[method]({ ...(window.history.state || {}), [param]: target }, "", nextUrl);
        }
      } catch (_) {}
    }

    if (!silent && typeof onViewChange === "function") {
      onViewChange(target, { source: "navigate" });
    }
    return target;
  }

  const onPopState = () => {
    const next = resolvePortalView(window.location.search, {
      param,
      defaultView: fallback,
      validViews: validList
    });
    currentView = next;
    if (typeof onViewChange === "function") {
      onViewChange(next, { source: "popstate" });
    }
  };

  window.addEventListener("popstate", onPopState);

  return {
    getCurrentView: () => currentView,
    navigate,
    destroy: () => {
      window.removeEventListener("popstate", onPopState);
    }
  };
}
