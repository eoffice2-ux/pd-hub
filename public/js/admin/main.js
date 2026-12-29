/**
 * public/js/admin/main.js
 * Thin bootstrap, tab switching, i18n subscription & data-action router.
 */

import { getSessionMe, isAdminUser } from "/js/shared/auth-session.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-admin.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import {
  state,
  ADMIN_TOKEN_KEY,
  cap,
  copyUri,
  logoutAdmin,
  showLogin
} from "./state.js";
import {
  configureStatusCallbacks,
  loadStatus,
  render,
  filterAndRenderRecentLogs,
  loadChangelog,
  switchDoc,
  currentDoc,
  docCache
} from "./status-logs.js";
import {
  initRoleComboboxes,
  loadRoles,
  toggleClientOrgField,
  toggleModalClientOrg,
  setRoleCompanyQuick,
  setModalRoleCompanyQuick,
  toggleAllDepts,
  openEditUserModal,
  closeEditUserModal,
  saveModalUserRoles,
  checkRoleEmailDomain,
  assignRoles,
  removeRole,
  loadRbacPolicy,
  saveRbacPolicyAdmin
} from "./roles-rbac.js";
import { loadOAuthSettings, saveOAuthSettings } from "./oauth-settings.js";
import {
  switchPendingOrgsView,
  refreshCurrentPendingView,
  setPendingOrgsSort,
  debounceTraineeUsedOrgSearch,
  loadPendingOrgs,
  refreshPendingOrgsBadge,
  openBatchReassignModal,
  closeBatchReassignModal,
  toggleSelectAllReassignTrainees,
  updateReassignSelectedCount,
  clearSelectedTargetCompany,
  executeBatchReassignment,
  openEditPendingOrg,
  closeEditPendingOrg,
  submitEditPendingOrg
} from "./pending-orgs.js";
import {
  configurePinCallbacks,
  backToChoice,
  backToEmail,
  showAdminPinEntry,
  requestAdminOtp,
  resendAdminOtp,
  sendAdminOtp,
  submitAdminPin,
  verifyAdminOtp,
  processAdminPinFirst,
  updateAdminPin
} from "./pin.js";

applyI18n();

function openAdmin() {
  document.getElementById("loginCard")?.classList.add("hidden");
  document.getElementById("adminApp")?.classList.remove("hidden");
  document.getElementById("profileBtn")?.classList.remove("hidden");
  initRoleComboboxes();
  refreshPendingOrgsBadge();
}

function showTab(name) {
  document.title = "PD Hub Admin · " + cap(name);
  if (name !== "profile") {
    state.lastAdminTab = name;
    const pBtn = document.getElementById("profileBtn");
    if (pBtn) {
      pBtn.innerHTML = `<i class="fas fa-user-cog"></i><span data-i18n="common.profile">${escapeHtml(t("common.profile"))}</span>`;
    }
  }
  const groupMonitoring = name === "status" || name === "logs";
  const groupAccess = name === "roles" || name === "rbac";
  const groupSystem = name === "docs" || name === "versions";
  document.getElementById("tabGroupMonitoring")?.classList.toggle("active", groupMonitoring);
  document.getElementById("tabGroupAccess")?.classList.toggle("active", groupAccess);
  document.getElementById("tabGroupSystem")?.classList.toggle("active", groupSystem);
  document.getElementById("subtabsMonitoring")?.classList.toggle("hidden", !groupMonitoring);
  document.getElementById("subtabsAccess")?.classList.toggle("hidden", !groupAccess);
  document.getElementById("subtabsSystem")?.classList.toggle("hidden", !groupSystem);

  for (const n of [
    "status",
    "roles",
    "oauth",
    "docs",
    "logs",
    "versions",
    "pendingOrgs",
    "rbac",
    "profile"
  ]) {
    document.getElementById("panel" + cap(n))?.classList.toggle("active", n === name);
    document.getElementById("tab" + cap(n))?.classList.toggle("active", n === name);
  }
  if (name === "oauth") loadOAuthSettings();
  if (name === "roles") {
    initRoleComboboxes();
    loadRoles();
  }
  if (name === "logs") {
    document.getElementById("logsEmptyNotice")?.classList.toggle("hidden", Boolean(state.lastStatus));
  }
  if (name === "versions") loadChangelog();
  if (name === "pendingOrgs") loadPendingOrgs();
  if (name === "rbac") loadRbacPolicy();
  if (name === "docs" && !docCache[currentDoc]) {
    switchDoc(
      currentDoc,
      document.querySelector(".dev-nav-item.active") || document.getElementById("btnDocOverview")
    );
  }
  if (name === "profile") {
    const emailEl = document.getElementById("profileEmail");
    const roleEl = document.getElementById("profileRole");
    if (emailEl) emailEl.innerText = localStorage.getItem("pdhub_admin_email") || "N/A";
    if (roleEl) roleEl.innerText = localStorage.getItem("pdhub_admin_role") || "admin";
  }
}

function toggleAdminProfile() {
  const btn = document.getElementById("profileBtn");
  const panel = document.getElementById("panelProfile");
  const isProfileActive = panel?.classList.contains("active");
  if (isProfileActive) {
    showTab(state.lastAdminTab || "status");
  } else {
    showTab("profile");
    if (btn) {
      btn.innerHTML = `<i class="fas fa-arrow-left"></i><span data-i18n="admin.profile.back_to_admin">${escapeHtml(t("admin.profile.back_to_admin"))}</span>`;
    }
  }
}

configureStatusCallbacks({ openAdmin });
configurePinCallbacks({
  onAuthenticated: () => {
    openAdmin();
    loadStatus(false);
    loadRoles();
  }
});

// Preserve unsaved form inputs & dirty RBAC checkboxes across VI <-> EN toggles
onLangChange(() => {
  applyI18n();
  if (state.lastStatus) render(state.lastStatus);
  if (state.lastStatusMeta) {
    const modeLabel = state.lastStatusMeta.deep ? t("admin.status.mode_deep") : t("admin.status.mode_quick");
    const msgEl = document.getElementById("message");
    if (msgEl) msgEl.innerText = t("admin.status.loaded_msg", { time: state.lastStatusMeta.time, mode: modeLabel });
  }
});

bindDataActions(document, {
  "logout-admin": () => logoutAdmin(),
  "toggle-profile": () => toggleAdminProfile(),
  "show-tab": (el) => {
    if (el.dataset.tab) showTab(el.dataset.tab);
  },
  "send-admin-otp": (el) => sendAdminOtp(el),
  "show-admin-pin": () => showAdminPinEntry(),
  "request-admin-otp": (el) => requestAdminOtp(undefined, el),
  "submit-admin-pin": (el) => submitAdminPin(el),
  "verify-admin-otp": (el) => verifyAdminOtp(el),
  "resend-admin-otp": () => resendAdminOtp(),
  "back-choice": () => backToChoice(),
  "back-email": () => backToEmail(),
  "process-pin-first": (el) => processAdminPinFirst(el),
  "update-admin-pin": (el) => updateAdminPin(el),
  "close-setup-pin": () => state.setupPinModalHandle?.close(),
  "load-status": (el) =>
    loadStatus(el.dataset.deep === "true", el.dataset.debug === "true"),
  "load-changelog": (el) => loadChangelog(el.dataset.force === "true"),
  "switch-doc": (el) => {
    if (el.dataset.doc) switchDoc(el.dataset.doc, el.classList.contains("dev-nav-item") ? el : null);
  },
  "load-roles": () => loadRoles(),
  "assign-roles": (el) => assignRoles(el),
  "check-role-email": (el) => checkRoleEmailDomain(el),
  "toggle-client-org": (el) => toggleClientOrgField(Boolean(el.checked)),
  "toggle-modal-client-org": (el) => toggleModalClientOrg(Boolean(el.checked)),
  "set-role-company": (el) => setRoleCompanyQuick(el.dataset.companyId || "", el.dataset.companyName || ""),
  "set-modal-role-company": (el) => setModalRoleCompanyQuick(el.dataset.companyId || "", el.dataset.companyName || ""),
  "toggle-all-depts": (el) => toggleAllDepts(el.dataset.container, el.dataset.check === "true"),
  "edit-user-role": (el) => {
    let roles = [];
    let scope = null;
    try { roles = JSON.parse(el.dataset.roles || "[]"); } catch (_) {}
    try { scope = JSON.parse(el.dataset.clientScope || "null"); } catch (_) {}
    openEditUserModal(el.dataset.email || "", roles, el.dataset.companyId || "", scope, el.dataset.companyName || "");
  },
  "close-edit-role": () => closeEditUserModal(),
  "save-modal-roles": (el) => saveModalUserRoles(el),
  "remove-user-role": (el) => {
    if (!el.disabled) removeRole(el.dataset.email || "", el);
  },
  "load-oauth": () => loadOAuthSettings(),
  "save-oauth": (el) => saveOAuthSettings(el),
  "copy-uri": (el) => copyUri(el.dataset.uri || "", el),
  "filter-logs": () => filterAndRenderRecentLogs(),
  "switch-pending-view": (el) => switchPendingOrgsView(el.dataset.view || "pending"),
  "refresh-pending": () => refreshCurrentPendingView(),
  "sort-pending-orgs": (el) => setPendingOrgsSort(el.dataset.sort || "created_at"),
  "search-used-orgs": () => debounceTraineeUsedOrgSearch(),
  "open-batch-reassign": (el) => openBatchReassignModal(Number(el.dataset.index), el.dataset.source || "pending"),
  "close-batch-reassign": () => closeBatchReassignModal(),
  "toggle-all-reassign": (el) => toggleSelectAllReassignTrainees(Boolean(el.checked)),
  "update-reassign-count": () => updateReassignSelectedCount(),
  "clear-target-company": () => clearSelectedTargetCompany(),
  "execute-batch-reassign": () => executeBatchReassignment(),
  "edit-pending-org": (el) =>
    openEditPendingOrg(el.dataset.pdId || "", el.dataset.nameVn || "", el.dataset.nameEn || "", el.dataset.status || "pending"),
  "close-edit-pending-org": () => closeEditPendingOrg(),
  "submit-edit-pending-org": () => submitEditPendingOrg(),
  "load-rbac": () => loadRbacPolicy(),
  "save-rbac": (el) => saveRbacPolicyAdmin(el)
});

bindDigitsOnly(document);

async function boot() {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("debug") === "1") {
    document.getElementById("debugTokenContainer")?.classList.remove("hidden");
  }

  if (urlParams.get("access_denied") === "1" || urlParams.get("error") === "unauthorized") {
    const deniedEmail = urlParams.get("email") || "";
    showLogin(
      `Access Denied: Tài khoản ${deniedEmail ? "(" + deniedEmail + ") " : ""}chưa được cấp quyền Quản trị viên (Admin). Vui lòng liên hệ Super User để được phân quyền.`,
      "bad"
    );
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  if (urlParams.get("oauth_error")) {
    showLogin("Lỗi đăng nhập: " + urlParams.get("oauth_error"), "bad");
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  try {
    const me = await getSessionMe();
    if (me?.authenticated && me.email) {
      if (isAdminUser(me)) {
        const roles = Array.isArray(me.roles) ? me.roles : [];
        localStorage.setItem("pdhub_admin_email", me.email);
        localStorage.setItem("pdhub_admin_role", roles.includes("super_user") ? "super_user" : "admin");
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        document.documentElement.classList.remove("auth-checking");
        if (window.initUserMenu) window.initUserMenu(me);
        openAdmin();
        loadStatus(false);
        loadRoles();
        return;
      }
      document.documentElement.classList.remove("auth-checking");
      showLogin(`Access Denied: Tài khoản (${me.email}) chưa được cấp quyền Quản trị viên (Admin).`, "bad");
      return;
    }
  } catch (_) {}

  localStorage.removeItem(ADMIN_TOKEN_KEY);
  if (urlParams.get("local_login") === "1" || urlParams.get("debug") === "1") {
    document.documentElement.classList.remove("auth-checking");
    return;
  }
  window.location.replace(
    "/?next=" + encodeURIComponent(window.location.pathname + window.location.search)
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

sendAccessLog({ page: "admin", scope: "admin", emailKeys: ["pdhub_admin_email"] });
initScrollReveal();
