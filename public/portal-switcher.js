/**
 * portal-switcher.js
 * Unified top-right Account & Navigation Dropdown across all 5 portals.
 * Migrated to ES Module in Phase F2.1: consumes Layer 1 portal-registry.js,
 * auth-session.js (single cached /api/auth/me), and dom.js (escapeHtml).
 * Zero top-level await — attaches window.* globals synchronously.
 */
import { escapeHtml } from "/js/shared/dom.js";
import { getAuthorizedNavPortals, getAuthorizedWorkPortals, getPortalByPath } from "/js/shared/portal-registry.js";
const PORTAL_DEFAULT_VIEW = { trainee: "catalog", client: "trainees", report: "classes", admin: "monitoring" };
import { getSessionMe, clearSessionCache } from "/js/shared/auth-session.js";

function getDisplayNameAndInitials(email) {
  const displayName = String(email || "").split("@")[0] || "Account";
  const parts = displayName.replace(/[^a-zA-Z0-9\s._-]/g, " ").trim().split(/[\s._-]+/).filter(Boolean);
  let initials = "U";
  if (parts.length >= 2) {
    initials = (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  } else if (parts.length === 1 && parts[0].length >= 2) {
    initials = parts[0].slice(0, 2).toUpperCase();
  } else if (parts.length === 1) {
    initials = parts[0][0].toUpperCase();
  }
  return { displayName, initials };
}

function injectStyles() {
  if (document.getElementById("portalSwitcherStyles")) return;
  const style = document.createElement("style");
  style.id = "portalSwitcherStyles";
  style.textContent = `
    .pd-oce-header-inner .pd-oce-dept {
      margin-left: auto;
      margin-right: 12px;
    }
    #portalSwitcherDropdown {
      position: relative;
      margin-left: 8px;
      display: inline-flex;
      align-items: center;
      z-index: var(--z-header, 1030);
      font-family: 'Be Vietnam Pro', sans-serif;
    }
    #portalSwitcherBtn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px 4px 5px;
      font-size: 12.5px;
      font-weight: 600;
      color: #ffffff;
      background: rgba(255, 255, 255, 0.14);
      border: 1px solid rgba(255, 255, 255, 0.32);
      border-radius: 9999px;
      cursor: pointer;
      text-decoration: none;
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      transition: all 0.15s ease;
      box-shadow: 0 1px 3px rgba(0,0,0,0.15);
      line-height: 1.25;
      max-width: 210px;
    }
    #portalSwitcherBtn:hover {
      background: rgba(255, 255, 255, 0.25);
      border-color: rgba(255, 255, 255, 0.55);
    }
    .ps-avatar {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: #c9a84c;
      color: #001a4e;
      font-size: 11px;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ps-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    @media (max-width: 576px) {
      .pd-oce-header-inner .pd-oce-dept {
        display: none;
      }
      #pdLangToggle {
        margin-left: auto;
      }
      #portalSwitcherDropdown {
        margin-left: 0;
        min-width: 0;
        flex: 0 1 auto;
      }
      #portalSwitcherBtn {
        max-width: 142px;
        padding: 4px 10px 4px 5px;
        gap: 6px;
        min-height: 44px;
        overflow: hidden;
      }
    }
    #portalSwitcherMenu {
      display: none;
      position: absolute;
      right: 0;
      top: calc(100% + 10px);
      background: #ffffff;
      color: #0f172a;
      border-radius: 14px;
      border: 1px solid rgba(15, 23, 42, 0.08);
      box-shadow: 0 14px 32px -6px rgba(15, 23, 42, 0.18), 0 8px 12px -6px rgba(15, 23, 42, 0.08);
      min-width: 248px;
      padding: 10px !important;
      margin: 0;
      list-style: none !important;
      z-index: var(--z-dropdown, 1040);
    }
    #portalSwitcherMenu li {
      list-style: none !important;
      margin: 0;
      padding: 0;
    }
    #portalSwitcherMenu.show {
      display: block;
      animation: psFadeIn 0.15s ease-out;
    }
    @keyframes psFadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    #portalSwitcherMenu li.ps-header {
      font-size: 10.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #64748b;
      padding: 8px 12px 6px !important;
      list-style: none;
    }
    #portalSwitcherMenu li.ps-divider {
      height: 1px;
      background: #e2e8f0;
      margin: 8px 6px !important;
    }
    .ps-item {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 9px 12px;
      font-size: 13.5px;
      font-weight: 500;
      color: #1e293b;
      text-decoration: none;
      border-radius: 9px;
      border: 0;
      background: transparent;
      text-align: left;
      cursor: pointer;
      transition: background 0.12s ease, color 0.12s ease;
      list-style: none;
    }
    .ps-item i {
      color: #475569;
      width: 16px;
      text-align: center;
      flex-shrink: 0;
    }
    .ps-item:hover {
      background: #f1f5f9;
      color: #003087;
    }
    .ps-item:hover i {
      color: #003087;
    }
    .ps-item.active {
      background: #eef2ff;
      color: #003087;
      font-weight: 600;
    }
    .ps-item.active i {
      color: #003087;
    }
    .ps-item.ps-logout {
      color: #b91c1c;
    }
    .ps-item.ps-logout i {
      color: #b91c1c;
    }
    .ps-item.ps-logout:hover {
      background: #fef2f2;
      color: #991b1b;
    }
    .ps-item.ps-logout:hover i {
      color: #991b1b;
    }
  `;
  document.head.appendChild(style);
}

function tr(key, fallback) {
  if (window.PDI18n && typeof window.PDI18n.t === "function") {
    const val = window.PDI18n.t(key);
    if (val && val !== key) return val;
  }
  return fallback;
}

function getActiveLang() {
  if (window.PDI18n && typeof window.PDI18n.getLang === "function") {
    return window.PDI18n.getLang();
  }
  try {
    const saved = localStorage.getItem("pd_lang");
    if (saved === "vi" || saved === "en") return saved;
  } catch (_) {}
  return "vi";
}

function updateLangToggleUI(lang) {
  const toggle = document.getElementById("pdLangToggle");
  if (!toggle) return;
  toggle.querySelectorAll("[data-lang]").forEach((btn) => {
    const active = btn.getAttribute("data-lang") === lang;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function renderLangToggle() {
  const headerInner = document.querySelector(".pd-oce-header-inner");
  if (!headerInner) return;

  const deptEl = headerInner.querySelector(".pd-oce-dept");
  if (deptEl && !deptEl.getAttribute("data-i18n")) {
    deptEl.setAttribute("data-i18n", "header.dept");
    deptEl.textContent = tr("header.dept", deptEl.textContent);
  }

  let toggle = document.getElementById("pdLangToggle");
  if (!toggle) {
    toggle = document.createElement("div");
    toggle.id = "pdLangToggle";
    toggle.className = "pd-lang-toggle";
    toggle.setAttribute("role", "group");
    toggle.setAttribute("aria-label", "Language");
    toggle.innerHTML = `
      <button type="button" class="pd-lang-btn" data-lang="vi">VI</button>
      <button type="button" class="pd-lang-btn" data-lang="en">EN</button>
    `;
    const switcher = document.getElementById("portalSwitcherDropdown");
    if (switcher) {
      headerInner.insertBefore(toggle, switcher);
    } else {
      headerInner.appendChild(toggle);
    }
    toggle.addEventListener("click", function (e) {
      const btn = e.target.closest("[data-lang]");
      if (!btn) return;
      const lang = btn.getAttribute("data-lang");
      if (window.PDI18n && typeof window.PDI18n.setLang === "function") {
        window.PDI18n.setLang(lang);
      } else {
        try { localStorage.setItem("pd_lang", lang); } catch (_) {}
        updateLangToggleUI(lang);
      }
    });
  }
  updateLangToggleUI(getActiveLang());
}

let lastAuthData = null;
let globalListenersBound = false;

const LOCAL_AUTH_KEYS = [
  "pdhub_admin_token", "pdhub_admin_exp", "pdhub_admin_email", "pdhub_admin_role",
  "pdhub_admin_debug_token",
  "pdhub_report_token", "pdhub_report_exp", "pdhub_report_email", "pdhub_report_role",
  "pdc_trainee_token", "pdc_email",
  "pdhub_session_token", "pdhub_session_email", "pdhub_session_time", "pdhub_session_expires_at",
  "adminSessionToken", "sessionToken", "userRoles", "userEmail", "userName", "pdc_name",
  "pd_user_email", "traineeEmail", "clientEmail", "adminEmail", "pd_client_ctx"
];

function clearLocalAuthKeys({ preserveSessionCache = false } = {}) {
  lastAuthData = null;
  if (!preserveSessionCache) clearSessionCache();
  LOCAL_AUTH_KEYS.forEach((k) => {
    try { localStorage.removeItem(k); } catch (_) {}
    try { sessionStorage.removeItem(k); } catch (_) {}
  });
  const dropdown = document.getElementById("portalSwitcherDropdown");
  if (dropdown) dropdown.remove();
}

function bindGlobalCloseListeners() {
  if (globalListenersBound) return;
  globalListenersBound = true;

  document.addEventListener("click", function (e) {
    const wrapper = document.getElementById("portalSwitcherDropdown");
    const menu = document.getElementById("portalSwitcherMenu");
    const btn = document.getElementById("portalSwitcherBtn");
    if (wrapper && menu && btn && !wrapper.contains(e.target)) {
      menu.classList.remove("show");
      btn.setAttribute("aria-expanded", "false");
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    const menu = document.getElementById("portalSwitcherMenu");
    const btn = document.getElementById("portalSwitcherBtn");
    if (menu && btn && menu.classList.contains("show")) {
      menu.classList.remove("show");
      btn.setAttribute("aria-expanded", "false");
      btn.focus();
    }
  });

  document.addEventListener("click", function (e) {
    const logo = e.target.closest?.(".pd-oce-logo-link");
    if (!logo || !lastAuthData?.authenticated || getAuthorizedWorkPortals(lastAuthData).length > 1) return;
    const defView = PORTAL_DEFAULT_VIEW[getPortalByPath(window.location.pathname)?.id || ""];
    if (!defView) return;
    e.preventDefault();
    window.dispatchEvent(new CustomEvent("pd:shell:navigate", { detail: { view: defView }, cancelable: true }));
  });
}

function resolveClientLabelKey(effectiveAuth) {
  let clientCtx = effectiveAuth?.clientContext;
  if (clientCtx === undefined) {
    try {
      const rawCtx = localStorage.getItem("pd_client_ctx");
      if (rawCtx) clientCtx = JSON.parse(rawCtx);
    } catch (_) {}
  }
  if (clientCtx?.isEiu === true) return "switcher.client_staff";
  if (clientCtx?.isEiu === false) return "switcher.client_industry";
  return "switcher.client_fallback";
}

function renderUserMenu(authData) {
  try {
    const headerInner = document.querySelector(".pd-oce-header-inner");
    if (!headerInner) return;

    renderLangToggle();

    const effectiveAuth = authData || lastAuthData;
    if (!effectiveAuth || effectiveAuth.authenticated === false || !effectiveAuth.email) {
      lastAuthData = null;
      const existingDropdown = document.getElementById("portalSwitcherDropdown");
      if (existingDropdown) existingDropdown.remove();
      return;
    }

    lastAuthData = { ...effectiveAuth, authenticated: true };

    const email = String(effectiveAuth.email || "").trim();
    if (!email) return;

    injectStyles();
    bindGlobalCloseListeners();

    const existingDropdown = document.getElementById("portalSwitcherDropdown");
    if (existingDropdown) existingDropdown.remove();

    const activePortal = getPortalByPath(window.location.pathname);
    const activePortalId = activePortal?.id || "";
    const { displayName, initials } = getDisplayNameAndInitials(email);

    const isSinglePortal = getAuthorizedWorkPortals(effectiveAuth).length <= 1;
    const navHtml = getAuthorizedNavPortals(effectiveAuth)
      .filter((portal) => !(isSinglePortal && portal.id === "home"))
      .map((portal) => {
        const isActive = portal.id === activePortalId;
        const labelKey = portal.id === "client" ? resolveClientLabelKey(effectiveAuth) : portal.labelKey;
        return `<li><a class="ps-item ${isActive ? "active" : ""}" data-ps-portal="${escapeHtml(portal.id)}" href="${escapeHtml(portal.path)}"><i class="fas ${escapeHtml(portal.icon)}"></i><span>${escapeHtml(tr(labelKey, portal.id))}</span></a></li>`;
      })
      .join("\n        ");

    const accountHtml = `
      <li><button type="button" id="psProfileBtn" class="ps-item"><i class="fas fa-id-card"></i><span>${escapeHtml(tr("switcher.profile", "Hồ sơ cá nhân"))}</span></button></li>
      <li><button type="button" id="psSecurityPinBtn" class="ps-item"><i class="fas fa-key"></i><span>${escapeHtml(tr("switcher.security_pin", "Đổi mã PIN / Bảo mật"))}</span></button></li>
      <li><button type="button" id="psHistoryBtn" class="ps-item"><i class="fas fa-history"></i><span>${escapeHtml(tr("switcher.history", "Lịch sử học tập"))}</span></button></li>
      <li><button type="button" id="psPolicyBtn" class="ps-item"><i class="fas fa-file-contract"></i><span>${escapeHtml(tr("switcher.policy", "Điều khoản & Chính sách"))}</span></button></li>
      <li><button type="button" id="psLogoutBtn" class="ps-item ps-logout"><i class="fas fa-sign-out-alt"></i><span>${escapeHtml(tr("switcher.logout", "Đăng xuất"))}</span></button></li>
    `;

    const wrapper = document.createElement("div");
    wrapper.id = "portalSwitcherDropdown";
    wrapper.innerHTML = `
      <button id="portalSwitcherBtn" type="button" aria-expanded="false" aria-controls="portalSwitcherMenu" title="${escapeHtml(email)}">
        <span class="ps-avatar">${escapeHtml(initials)}</span>
        <span class="ps-name">${escapeHtml(displayName)}</span>
        <i class="fas fa-chevron-down" style="font-size:9px; opacity:0.8;"></i>
      </button>
      <ul id="portalSwitcherMenu" role="menu">
        <li class="ps-header">${escapeHtml(tr("switcher.navigation", "Điều hướng"))}</li>
        ${navHtml}
        <li class="ps-divider" role="separator"></li>
        <li class="ps-header">${escapeHtml(tr("switcher.account", "Tài khoản"))}</li>
        ${accountHtml}
      </ul>
    `;

    headerInner.appendChild(wrapper);

    const btn = wrapper.querySelector("#portalSwitcherBtn");
    const menu = wrapper.querySelector("#portalSwitcherMenu");
    const closeMenu = () => {
      menu.classList.remove("show");
      btn.setAttribute("aria-expanded", "false");
    };
    const dispatchShellView = (view, opts = {}) => {
      if (!window.dispatchEvent(new CustomEvent("pd:shell:navigate", { detail: { view, ...opts }, cancelable: true }))) {
        return true;
      }
      const fallbackSel = view === "profile" ? '[data-shell-nav-id="profile"]' : `[data-shell-nav-id="${view}"]`;
      const fallbackBtn = document.querySelector(fallbackSel);
      if (fallbackBtn) { fallbackBtn.click(); return true; }
      return false;
    };

    wrapper.querySelectorAll("a[data-ps-portal]").forEach((link) => {
      if (link.dataset.psPortal !== activePortalId) return;
      link.addEventListener("click", (e) => {
        e.preventDefault();
        closeMenu();
        const defView = PORTAL_DEFAULT_VIEW[activePortalId];
        if (defView) dispatchShellView(defView);
      });
    });

    wrapper.querySelector("#psPolicyBtn")?.addEventListener("click", () => {
      closeMenu();
      window.dispatchEvent(new CustomEvent("pd:open-policy", { detail: { policyConsent: lastAuthData?.policyConsent || null } }));
    });
    wrapper.querySelector("#psProfileBtn")?.addEventListener("click", () => {
      closeMenu();
      if (!dispatchShellView("profile")) window.location.href = "/trainee/?view=profile";
    });
    wrapper.querySelector("#psSecurityPinBtn")?.addEventListener("click", () => {
      closeMenu();
      if (!dispatchShellView("profile", { focusPin: true })) window.location.href = "/trainee/?view=profile&focus=pin";
    });
    wrapper.querySelector("#psHistoryBtn")?.addEventListener("click", () => {
      closeMenu();
      if (activePortalId === "trainee" && dispatchShellView("history")) return;
      window.location.href = "/trainee/?view=history";
    });

    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = menu.classList.contains("show");
      menu.classList.toggle("show");
      btn.setAttribute("aria-expanded", String(!isOpen));
    });

    wrapper.querySelector("#psLogoutBtn")?.addEventListener("click", () => {
      if (window.clearMultiPortalSession) window.clearMultiPortalSession();
      window.location.replace("/");
    });
  } catch (e) {
    console.warn("User menu init note:", e);
  }
}

// Synchronously attach backward-compatible globals before any async work.
window.clearLocalPortalAuth = clearLocalAuthKeys;
window.initUserMenu = renderUserMenu;

window.clearMultiPortalSession = function () {
  try {
    clearLocalAuthKeys();
    document.cookie = "pd_user=; path=/; max-age=0; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    if (typeof fetch === "function") {
      fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        keepalive: true
      }).catch(() => {});
    }
  } catch (err) {
    console.warn("clearMultiPortalSession note:", err);
  }
};

window.syncMultiPortalSession = function (data) {
  if (!data || !data.token) return;
  try {
    const email = data.email || "";
    const token = data.token;
    const expiresAt = data.expiresAt || new Date(Date.now() + 8 * 3600 * 1000).toISOString();
    const rawRoles = Array.isArray(data.roles) ? data.roles : [data.role || data.scope || "trainee"];
    const roles = rawRoles.includes("trainee") ? rawRoles : [...rawRoles, "trainee"];

    localStorage.setItem("sessionToken", token);
    localStorage.setItem("userEmail", email);
    localStorage.setItem("userRoles", JSON.stringify(roles));

    if (roles.includes("admin") || roles.includes("super_user")) {
      localStorage.setItem("adminSessionToken", token);
      localStorage.setItem("adminEmail", email);
      localStorage.setItem("pdhub_admin_token", token);
      localStorage.setItem("pdhub_admin_exp", expiresAt);
      localStorage.setItem("pdhub_admin_email", email);
      localStorage.setItem("pdhub_admin_role", roles.includes("super_user") ? "super_user" : "admin");
    }
    if (roles.includes("report_viewer") || roles.includes("pdadmin") || roles.includes("admin") || roles.includes("super_user")) {
      localStorage.setItem("pdhub_report_token", token);
      localStorage.setItem("pdhub_report_exp", expiresAt);
      localStorage.setItem("pdhub_report_email", email);
      localStorage.setItem("pdhub_report_role", roles.includes("super_user") ? "super_user" : roles.includes("admin") ? "admin" : roles.includes("pdadmin") ? "pdadmin" : "report_viewer");
    }
    if (roles.includes("trainee")) {
      localStorage.setItem("pdc_trainee_token", token);
      localStorage.setItem("pdc_email", email);
    }
    if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
      localStorage.setItem("pdhub_session_token", token);
      localStorage.setItem("pdhub_session_email", email);
      localStorage.setItem("pdhub_session_time", Date.now().toString());
      localStorage.setItem("pdhub_session_expires_at", expiresAt);
      localStorage.setItem("clientEmail", email);
    }
    clearSessionCache();
    renderUserMenu({ email, roles });
  } catch (err) {
    console.warn("syncMultiPortalSession note:", err);
  }
};

async function autoInitUserMenu() {
  renderLangToggle();
  try {
    const me = await getSessionMe();
    if (me?.authenticated && me.email) {
      try {
        localStorage.setItem("userEmail", me.email);
        if (Array.isArray(me.roles)) localStorage.setItem("userRoles", JSON.stringify(me.roles));
        if (me.clientContext !== undefined) {
          if (me.clientContext) localStorage.setItem("pd_client_ctx", JSON.stringify(me.clientContext));
          else localStorage.removeItem("pd_client_ctx");
        }
      } catch (_) {}
      renderUserMenu(me);
      return;
    }
    clearLocalAuthKeys({ preserveSessionCache: true });
  } catch (_) {
    if (!lastAuthData?.authenticated) {
      const dropdown = document.getElementById("portalSwitcherDropdown");
      if (dropdown) dropdown.remove();
    }
  }
}

window.addEventListener("pd:langchange", function (e) {
  updateLangToggleUI(e?.detail?.lang || getActiveLang());
  if (lastAuthData?.authenticated && lastAuthData?.email) {
    renderUserMenu(lastAuthData);
  }
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", autoInitUserMenu);
} else {
  autoInitUserMenu();
}
