/**
 * portal-switcher.js
 * Unified top-right Account & Navigation Dropdown across all 5 portals.
 * Zero dependency on Bootstrap CSS or JS.
 */
(function () {
  function escapeHtml(value) {
    return String(value || "").replace(/[&<>'"]/g, (ch) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;"
    }[ch]));
  }

  function getDisplayNameAndInitials(email) {
    const rawName = String(
      localStorage.getItem("userName") ||
      localStorage.getItem("pdc_name") ||
      ""
    ).trim();
    const fallbackName = String(email || "").split("@")[0] || "Account";
    const displayName = rawName || fallbackName;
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
        z-index: 10050;
        font-family: 'Be Vietnam Pro', sans-serif;
      }
      @media (max-width: 576px) {
        .pd-oce-header-inner .pd-oce-dept {
          display: none;
        }
        #portalSwitcherDropdown {
          margin-left: auto;
        }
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
      }
      #portalSwitcherMenu {
        display: none;
        position: absolute;
        right: 0;
        top: calc(100% + 8px);
        background: #ffffff;
        color: #0f172a;
        border-radius: 12px;
        border: 1px solid rgba(0, 0, 0, 0.08);
        box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.18), 0 8px 10px -6px rgba(0, 0, 0, 0.1);
        min-width: 225px;
        padding: 6px;
        margin: 0;
        list-style: none !important;
        z-index: 10060;
      }
      #portalSwitcherMenu, #portalSwitcherMenu li {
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
      .ps-header {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.6px;
        color: #64748b;
        padding: 6px 10px 4px;
        list-style: none;
      }
      .ps-divider {
        height: 1px;
        background: #e2e8f0;
        margin: 5px 6px;
      }
      .ps-item {
        display: flex;
        align-items: center;
        gap: 9px;
        width: 100%;
        padding: 8px 10px;
        font-size: 13px;
        font-weight: 500;
        color: #1e293b;
        text-decoration: none;
        border-radius: 8px;
        border: 0;
        background: transparent;
        text-align: left;
        cursor: pointer;
        transition: background 0.12s ease, color 0.12s ease;
        list-style: none;
      }
      .ps-item:hover {
        background: #f1f5f9;
        color: #003087;
      }
      .ps-item.active {
        background: #e0f2fe;
        color: #0369a1;
        font-weight: 600;
      }
      .ps-item.ps-logout {
        color: #b91c1c;
      }
      .ps-item.ps-logout:hover {
        background: #fef2f2;
        color: #991b1b;
      }
    `;
    document.head.appendChild(style);
  }

  function renderUserMenu(authData) {
    try {
      const headerInner = document.querySelector(".pd-oce-header-inner");
      if (!headerInner) return;

      const email = String(
        authData?.email ||
        localStorage.getItem("userEmail") ||
        localStorage.getItem("pdc_email") ||
        localStorage.getItem("pdhub_session_email") ||
        localStorage.getItem("pdhub_report_email") ||
        localStorage.getItem("pdhub_admin_email") ||
        ""
      ).trim();

      let roles = Array.isArray(authData?.roles) ? authData.roles : [];
      if (roles.length === 0) {
        try {
          const parsed = JSON.parse(localStorage.getItem("userRoles") || "[]");
          if (Array.isArray(parsed)) roles = parsed;
        } catch (_) {}
      }

      if (!email) return;

      const permissions = authData?.permissions || {};
      const isAdmin = Boolean(
        authData?.canAccessAdmin ||
        roles.includes("admin") ||
        roles.includes("super_user")
      );

      injectStyles();

      let existingGear = document.getElementById("hubAdminGear");
      if (isAdmin) {
        if (!existingGear) {
          existingGear = document.createElement("a");
          existingGear.id = "hubAdminGear";
          existingGear.href = "/admin/";
          existingGear.className = "pd-admin-gear-link";
          existingGear.setAttribute("aria-label", "Admin Panel");
          existingGear.setAttribute("title", "Admin Panel");
          existingGear.innerHTML = '<i class="fas fa-cog"></i>';
          headerInner.appendChild(existingGear);
        } else {
          existingGear.classList.remove("d-none");
        }
      } else if (existingGear) {
        existingGear.classList.add("d-none");
      }

      const existingDropdown = document.getElementById("portalSwitcherDropdown");
      if (existingDropdown) existingDropdown.remove();

      const currentPath = window.location.pathname.toLowerCase();
      const isHome = currentPath === "/" || currentPath === "/index.html";
      const isTrainee = currentPath.includes("trainee");
      const isClient = currentPath.includes("client");
      const isReport = currentPath.includes("report");
      const isAdminPage = currentPath.includes("admin");

      const { displayName, initials } = getDisplayNameAndInitials(email);

      let navHtml = `
        <li><a class="ps-item ${isHome ? "active" : ""}" href="/"><i class="fas fa-home" style="color:#003087; width:16px; text-align:center;"></i><span>Home</span></a></li>
        <li><a class="ps-item ${isTrainee ? "active" : ""}" href="/trainee/"><i class="fas fa-user-graduate" style="color:#2563eb; width:16px; text-align:center;"></i><span>Trainee Portal</span></a></li>
      `;

      if (roles.includes("client") || isAdmin) {
        navHtml += `<li><a class="ps-item ${isClient ? "active" : ""}" href="/client/"><i class="fas fa-building" style="color:#0284c7; width:16px; text-align:center;"></i><span>Client Portal</span></a></li>`;
      }
      if (permissions.classroom_view_export || roles.includes("report_viewer") || roles.includes("pdadmin") || isAdmin) {
        navHtml += `<li><a class="ps-item ${isReport ? "active" : ""}" href="/report"><i class="fas fa-chalkboard-teacher" style="color:#16a34a; width:16px; text-align:center;"></i><span>Classroom Management</span></a></li>`;
      }
      if (isAdmin) {
        navHtml += `<li><a class="ps-item ${isAdminPage ? "active" : ""}" href="/admin/"><i class="fas fa-user-shield" style="color:#dc2626; width:16px; text-align:center;"></i><span>Admin Panel</span></a></li>`;
      }

      const accountHtml = `
        <li><a class="ps-item" href="/trainee/?view=profile"><i class="fas fa-id-card" style="color:#475569; width:16px; text-align:center;"></i><span>Profile</span></a></li>
        <li><a class="ps-item" href="/trainee/?view=history"><i class="fas fa-history" style="color:#475569; width:16px; text-align:center;"></i><span>History</span></a></li>
        <li><button type="button" id="psLogoutBtn" class="ps-item ps-logout"><i class="fas fa-sign-out-alt" style="width:16px; text-align:center;"></i><span>Logout</span></button></li>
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
          <li class="ps-header">Navigation</li>
          ${navHtml}
          <li class="ps-divider" role="separator"></li>
          <li class="ps-header">Account</li>
          ${accountHtml}
        </ul>
      `;

      headerInner.appendChild(wrapper);

      const btn = wrapper.querySelector("#portalSwitcherBtn");
      const menu = wrapper.querySelector("#portalSwitcherMenu");
      const logoutBtn = wrapper.querySelector("#psLogoutBtn");

      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        const isOpen = menu.classList.contains("show");
        menu.classList.toggle("show");
        btn.setAttribute("aria-expanded", String(!isOpen));
      });

      logoutBtn?.addEventListener("click", function () {
        if (window.clearMultiPortalSession) window.clearMultiPortalSession();
        window.location.replace("/");
      });

      document.addEventListener("click", function (e) {
        if (!wrapper.contains(e.target)) {
          menu.classList.remove("show");
          btn.setAttribute("aria-expanded", "false");
        }
      });

      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && menu.classList.contains("show")) {
          menu.classList.remove("show");
          btn.setAttribute("aria-expanded", "false");
          btn.focus();
        }
      });
    } catch (e) {
      console.warn("User menu init note:", e);
    }
  }

  window.initUserMenu = renderUserMenu;

  // Global helper to wipe sessions across all portals cleanly on logout
  window.clearMultiPortalSession = function () {
    try {
      const keysToClear = [
        "pdhub_admin_token", "pdhub_admin_exp", "pdhub_admin_email", "pdhub_admin_role",
        "pdhub_report_token", "pdhub_report_exp", "pdhub_report_email", "pdhub_report_role",
        "pdc_trainee_token", "pdc_email",
        "pdhub_session_token", "pdhub_session_email", "pdhub_session_time", "pdhub_session_expires_at",
        "adminSessionToken", "sessionToken", "userRoles", "userEmail", "userName", "pdc_name",
        "traineeEmail", "clientEmail", "adminEmail"
      ];
      keysToClear.forEach((k) => {
        try { localStorage.removeItem(k); } catch (_) {}
        try { sessionStorage.removeItem(k); } catch (_) {}
      });

      const dropdown = document.getElementById("portalSwitcherDropdown");
      if (dropdown) dropdown.remove();
      const gear = document.getElementById("hubAdminGear");
      if (gear) gear.classList.add("d-none");

      // Clear legacy non-HttpOnly user cookie and call server-side HttpOnly logout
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

  // Global helper to sync multi-role session after PIN/OTP login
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
      renderUserMenu({ email, roles });
    } catch (err) {
      console.warn("syncMultiPortalSession note:", err);
    }
  };

  async function autoInitUserMenu() {
    const localEmail =
      localStorage.getItem("userEmail") ||
      localStorage.getItem("pdc_email") ||
      localStorage.getItem("pdhub_session_email") ||
      localStorage.getItem("pdhub_report_email") ||
      localStorage.getItem("pdhub_admin_email") ||
      "";
    if (localEmail) {
      renderUserMenu();
      return;
    }
    try {
      if (typeof fetch === "function") {
        const res = await fetch("/api/auth/me", { credentials: "same-origin" });
        const me = await res.json();
        if (me?.authenticated && me.email) {
          localStorage.setItem("userEmail", me.email);
          if (Array.isArray(me.roles)) localStorage.setItem("userRoles", JSON.stringify(me.roles));
          renderUserMenu(me);
        }
      }
    } catch (_) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoInitUserMenu);
  } else {
    autoInitUserMenu();
  }
})();
