/**
 * public/js/admin/main.js
 * Thin bootstrap, 3-Tier Unified PortalShell routing (?view=), i18n subscription & data-action router.
 */

import { getSessionMe, isAdminUser } from "/js/shared/auth-session.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-admin.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { initVersionGuard } from "/js/shared/version-guard.js";
import { initPolicyPortalHooks } from "/js/shared/ui/policy-consent.js";
import { runGlobalAccessGate } from "/js/shared/ui/onboarding-gate.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import { renderPortalNav, bindPortalHistory } from "/js/shared/ui/portal-shell.js";
import { mountUnifiedProfileView } from "/js/shared/ui/unified-profile.js";
import {
  state,
  ADMIN_TOKEN_KEY,
  adminApi,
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
  renderRolesMatrix,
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
  loadAdminPolicy,
  switchPolicyEditorLang,
  previewPolicyDraft,
  viewPolicyHistoryItem,
  saveAdminPolicy,
  initPolicyEditorLangDefault
} from "./policy-settings.js";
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
  processAdminPinFirst
} from "./pin.js";

const VALID_ADMIN_VIEWS = [
  "status",
  "logs",
  "pendingOrgs",
  "roles",
  "rbac",
  "oauth",
  "policy",
  "docs",
  "versions",
  "profile"
];

const NAV_GROUP_TO_VIEW = {
  monitoring: "status",
  pendingOrgs: "pendingOrgs",
  access: "roles",
  settings: "oauth",
  system: "docs",
  profile: "profile"
};

function viewToNavGroup(view) {
  if (view === "status" || view === "logs") return "monitoring";
  if (view === "roles" || view === "rbac") return "access";
  if (view === "oauth" || view === "policy") return "settings";
  if (view === "docs" || view === "versions") return "system";
  return view;
}

const SUBTAB_WRAP_IDS = ["subtabsMonitoring", "subtabsAccess", "subtabsSettings", "subtabsSystem"];
let subtabsObserversBound = false;

function syncSubtabsOverflow() {
  for (const id of SUBTAB_WRAP_IDS) {
    const wrap = document.getElementById(id);
    const list = wrap?.querySelector(".pd-subtabs");
    if (!wrap || !list) continue;
    const maxScroll = Math.max(0, list.scrollWidth - list.clientWidth);
    wrap.classList.toggle("has-overflow-left", list.scrollLeft > 4);
    wrap.classList.toggle("has-overflow-right", maxScroll - list.scrollLeft > 4);
  }
}

function bindSubtabsOverflow() {
  if (subtabsObserversBound) return;
  subtabsObserversBound = true;
  for (const id of SUBTAB_WRAP_IDS) {
    const list = document.getElementById(id)?.querySelector(".pd-subtabs");
    if (!list) continue;
    list.addEventListener("scroll", syncSubtabsOverflow, { passive: true });
    if (typeof ResizeObserver === "function") {
      new ResizeObserver(() => syncSubtabsOverflow()).observe(list);
    }
  }
  window.addEventListener("resize", syncSubtabsOverflow);
}

let shellNavHandle = null;
let historyHandle = null;
let profileViewHandle = null;
let latestAuthMe = null;

applyI18n();
document.title = t("admin.title");

function mountAdminShell() {
  if (!historyHandle) {
    historyHandle = bindPortalHistory({
      param: "view",
      defaultView: "status",
      validViews: VALID_ADMIN_VIEWS,
      replaceInvalid: true,
      onViewChange: (view) => showTab(view)
    });
  }
  const initialView = historyHandle.getCurrentView();
  const navEl = document.getElementById("adminShellNav");
  if (navEl && !shellNavHandle) {
    shellNavHandle = renderPortalNav(navEl, {
      items: [
        { id: "home", href: "/", icon: "fa-home", labelKey: "common.home" },
        { id: "monitoring", domId: "tabGroupMonitoring", icon: "fa-chart-line", labelKey: "admin.tab.group_monitoring" },
        { id: "pendingOrgs", domId: "tabPendingOrgs", icon: "fa-building", labelKey: "admin.tab.pending_orgs", badgeId: "pendingOrgsBadge", badgeCount: 0 },
        { id: "access", domId: "tabGroupAccess", icon: "fa-user-shield", labelKey: "admin.tab.group_access" },
        { id: "settings", domId: "tabOauth", icon: "fa-cog", labelKey: "admin.tab.group_settings" },
        { id: "system", domId: "tabGroupSystem", icon: "fa-layer-group", labelKey: "admin.tab.group_system" },
        { id: "profile", domId: "tabProfile", icon: "fa-user-circle", labelKey: "common.profile" }
      ],
      activeId: viewToNavGroup(initialView),
      onNavigate: (navId) => {
        if (navId === "settings") {
          const isSuper = Boolean(latestAuthMe?.roles?.includes("super_user"));
          historyHandle?.navigate(isSuper ? "oauth" : "policy");
          return;
        }
        const target = NAV_GROUP_TO_VIEW[navId] || navId;
        historyHandle?.navigate(target);
      }
    });
  }
  return initialView;
}

function openAdmin() {
  document.getElementById("loginCard")?.classList.add("hidden");
  document.getElementById("adminShellNav")?.classList.remove("hidden");
  document.getElementById("adminApp")?.classList.remove("hidden");
  const initialView = mountAdminShell();
  bindSubtabsOverflow();
  initRoleComboboxes();
  refreshPendingOrgsBadge();
  showTab(initialView);
  document.documentElement.classList.remove("auth-checking");
}

function showTab(name) {
  const target = VALID_ADMIN_VIEWS.includes(name) ? name : "status";
  document.title = `${t("admin.title")} · ${cap(target)}`;
  if (target !== "profile") state.lastAdminTab = target;

  const isProfile = target === "profile";
  document.getElementById("adminMainCard")?.classList.toggle("hidden", isProfile);
  shellNavHandle?.setActive(viewToNavGroup(target));

  const groupMonitoring = target === "status" || target === "logs";
  const groupAccess = target === "roles" || target === "rbac";
  const groupSettings = target === "oauth" || target === "policy";
  const groupSystem = target === "docs" || target === "versions";
  document.getElementById("subtabsMonitoring")?.classList.toggle("hidden", !groupMonitoring);
  document.getElementById("subtabsAccess")?.classList.toggle("hidden", !groupAccess);
  document.getElementById("subtabsSettings")?.classList.toggle("hidden", !groupSettings);
  document.getElementById("subtabsSystem")?.classList.toggle("hidden", !groupSystem);
  requestAnimationFrame(syncSubtabsOverflow);

  for (const n of VALID_ADMIN_VIEWS) {
    document.getElementById("panel" + cap(n))?.classList.toggle("active", n === target);
    const subBtn = document.getElementById("tab" + cap(n)) || document.getElementById("subtab" + cap(n));
    if (subBtn && subBtn.classList.contains("pd-subtab")) {
      subBtn.classList.toggle("active", n === target);
    }
  }
  document.getElementById("subtabOauth")?.classList.toggle("active", target === "oauth");
  document.getElementById("subtabPolicy")?.classList.toggle("active", target === "policy");

  if (target === "oauth") loadOAuthSettings();
  if (target === "policy") {
    initPolicyEditorLangDefault();
    loadAdminPolicy();
  }
  if (target === "roles") {
    initRoleComboboxes();
    loadRoles();
  }
  if (target === "logs") {
    document.getElementById("logsEmptyNotice")?.classList.toggle("hidden", Boolean(state.lastStatus));
  }
  if (target === "versions") loadChangelog();
  if (target === "pendingOrgs") loadPendingOrgs();
  if (target === "rbac") loadRbacPolicy();
  if (target === "docs" && !docCache[currentDoc]) {
    switchDoc(
      currentDoc,
      document.querySelector(".dev-nav-item.active") || document.getElementById("btnDocOverview")
    );
  }
  if (target === "profile" && !profileViewHandle) {
    const profileEl = document.getElementById("panelProfile");
    if (profileEl) {
      profileViewHandle = mountUnifiedProfileView(profileEl, {
        apiClient: adminApi,
        enableEiuAcademicFields: true
      });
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
  document.title = t("admin.title");
  if (state.lastStatus) render(state.lastStatus);
  if (Array.isArray(state.cachedRolesList)) renderRolesMatrix();
  requestAnimationFrame(syncSubtabsOverflow);
  if (state.lastStatusMeta) {
    const modeLabel = state.lastStatusMeta.deep ? t("admin.status.mode_deep") : t("admin.status.mode_quick");
    const msgEl = document.getElementById("message");
    if (msgEl) msgEl.innerText = t("admin.status.loaded_msg", { time: state.lastStatusMeta.time, mode: modeLabel });
  }
});

bindDataActions(document, {
  "logout-admin": () => logoutAdmin(),
  "show-tab": (el) => {
    if (!el.dataset.tab) return;
    if (historyHandle) historyHandle.navigate(el.dataset.tab);
    else showTab(el.dataset.tab);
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
  "close-setup-pin": () => state.setupPinModalHandle?.close(),
  "load-status": (el) => loadStatus(el.dataset.deep === "true", el.dataset.debug === "true"),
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
  "load-policy": () => loadAdminPolicy(),
  "policy-lang-tab": (el) => switchPolicyEditorLang(el.dataset.lang || "vi"),
  "policy-preview": () => previewPolicyDraft(),
  "policy-view-history": (el) => viewPolicyHistoryItem(Number(el.dataset.index)),
  "policy-save-current": (el) => saveAdminPolicy("update_current", el),
  "policy-publish-new": (el) => saveAdminPolicy("publish_new", el),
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
        latestAuthMe = me;
        const roles = Array.isArray(me.roles) ? me.roles : [];
        localStorage.setItem("pdhub_admin_email", me.email);
        localStorage.setItem("pdhub_admin_role", roles.includes("super_user") ? "super_user" : "admin");
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        if (window.initUserMenu) window.initUserMenu(me);
        await runGlobalAccessGate(me, {
          portal: "admin",
          apiClient: adminApi,
          mountHostEl: document.getElementById("adminOnboardingHost"),
          hideWhileActiveEls: [document.getElementById("adminShellNav"), document.getElementById("adminApp"), document.getElementById("loginCard")],
          onReady: () => {
            openAdmin();
            loadStatus(false);
            loadRoles();
          }
        });
        return;
      }
      showLogin(`Access Denied: Tài khoản (${me.email}) chưa được cấp quyền Quản trị viên (Admin).`, "bad");
      return;
    }
    if (urlParams.get("local_login") === "1" || urlParams.get("debug") === "1" || me?.networkError) {
      document.getElementById("loginCard")?.classList.remove("hidden");
      document.documentElement.classList.remove("auth-checking");
      if (me?.networkError) showLogin(t("common.network_error"), "bad");
      return;
    }
  } catch (_) {
    document.getElementById("loginCard")?.classList.remove("hidden");
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  localStorage.removeItem(ADMIN_TOKEN_KEY);
  window.location.replace(
    "/?next=" + encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}

sendAccessLog({ page: "admin", scope: "admin", emailKeys: ["pdhub_admin_email"] });
initVersionGuard();
initPolicyPortalHooks({ apiClient: adminApi, getPolicyConsent: () => latestAuthMe?.policyConsent || null });
initScrollReveal();
