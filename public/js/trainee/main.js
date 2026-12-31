/**
 * public/js/trainee/main.js
 * Thin bootstrap, 3-Tier Unified PortalShell routing (?view=), i18n subscription & data-action router.
 */

import { getSessionMe } from "/js/shared/auth-session.js";
import { getAuthorizedWorkPortals } from "/js/shared/portal-registry.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-trainee.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { initVersionGuard } from "/js/shared/version-guard.js";
import { initPolicyPortalHooks } from "/js/shared/ui/policy-consent.js";
import { runGlobalAccessGate } from "/js/shared/ui/onboarding-gate.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import { renderPortalNav, bindPortalHistory } from "/js/shared/ui/portal-shell.js";
import {
  state,
  PDC_TOKEN_KEY,
  traineeApi,
  clearSessionToken,
  callAction,
  showLoader,
  showAlert,
  renderPdadminPreviewBanner
} from "./state.js";
import {
  backToStep1,
  backToStepChoice,
  showPinEntry,
  requestOTP,
  resendOTP,
  handleLoginStep1,
  submitOTP,
  processPinFirst,
  submitPin
} from "./pin.js";
import {
  mountTraineeProfileView,
  focusTraineeProfilePin,
  selectDisambigCard,
  closeOrgDisambiguationModal,
  confirmDisambigChoice,
  setProfileViewSwitcher
} from "./profile-org.js";
import {
  loadCatalog,
  openRegistrationConfirm,
  finalizeRegistration,
  goBackToCatalog,
  loadHistory,
  openHistoryDetail,
  goBackToHistory,
  setCoursesViewSwitcher
} from "./courses.js";
import {
  configureCheckinCallbacks,
  handleUniversalCheckinAction,
  loadActiveSections,
  showActiveSectionDetails,
  openCheckinModal,
  submitCheckin,
  submitDirectBypassCheckin
} from "./checkin.js";
import {
  viewActiveForms,
  openFormRenderer,
  submitDynamicForm,
  updateStarUI
} from "./feedback.js";

const VALID_TRAINEE_VIEWS = ["catalog", "active", "history", "profile"];
const VIEW_PARAM_TO_DOM = {
  catalog: "viewCatalog",
  active: "viewActive",
  history: "viewHistory",
  profile: "viewProfile"
};
const DOM_TO_VIEW_PARAM = {
  viewCatalog: "catalog",
  viewActive: "active",
  viewHistory: "history",
  viewProfile: "profile"
};

let shellNavHandle = null;
let historyHandle = null;
let currentTraineeParam = "catalog";
let latestAuthMe = null;

applyI18n();
onLangChange(() => {
  applyI18n();
  renderPdadminPreviewBanner();
  shellNavHandle?.syncOverflow?.();
});

const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get("oauth_error")) {
  setTimeout(() => {
    showAlert(t("trainee.err.oauth_prefix") + urlParams.get("oauth_error"), t("common.oauth_error"));
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
  }, 300);
}

function getTraineeNavItems() {
  return [
    { id: "home", labelKey: "common.home", icon: "fa-home", href: "/" },
    { id: "catalog", labelKey: "trainee.nav.catalog", icon: "fa-book-open", domId: "navCatalog" },
    { id: "active", labelKey: "trainee.nav.active", icon: "fa-calendar-check", domId: "navActive" },
    { id: "history", labelKey: "trainee.nav.history", icon: "fa-history", domId: "navHistory" },
    { id: "profile", labelKey: "trainee.nav.profile", icon: "fa-user-cog", domId: "navProfile" }
  ];
}

function mountTraineeShell() {
  const navEl = document.getElementById("traineeShellNav");
  if (!navEl) return;

  if (!historyHandle) {
    historyHandle = bindPortalHistory({
      param: "view",
      defaultView: "catalog",
      validViews: VALID_TRAINEE_VIEWS,
      onViewChange: (view) => {
        if (state.cachedProfile?.isNew && view !== "profile") {
          historyHandle?.navigate?.("profile", { replace: true, silent: true });
          applyTraineeView("viewProfile", { skipHistory: true, forceEdit: true });
          return;
        }
        const domId = VIEW_PARAM_TO_DOM[view] || "viewCatalog";
        applyTraineeView(domId, { skipHistory: true });
      }
    });
  }

  if (!shellNavHandle) {
    shellNavHandle = renderPortalNav(navEl, {
      items: getTraineeNavItems(),
      activeId: currentTraineeParam,
      hideHome: getAuthorizedWorkPortals(latestAuthMe).length <= 1,
      onNavigate: (itemId) => {
        if (state.cachedProfile?.isNew && itemId !== "profile") return;
        const domId = VIEW_PARAM_TO_DOM[itemId] || "viewCatalog";
        applyTraineeView(domId, { skipHistory: false });
      }
    });
  }
}

function revealTraineeShell() {
  document.documentElement.classList.remove("auth-checking");
  document.getElementById("viewLogin")?.classList.remove("active");
  mountTraineeShell();
  const navEl = document.getElementById("traineeShellNav");
  if (navEl) navEl.classList.remove("hidden");
  renderPdadminPreviewBanner();
}

function applyTraineeView(id, { skipLoad = false, skipHistory = false, forceEdit = false } = {}) {
  const viewParam = DOM_TO_VIEW_PARAM[id];
  if (viewParam) {
    currentTraineeParam = viewParam;
    shellNavHandle?.setActive?.(viewParam);
    if (!skipHistory) historyHandle?.navigate?.(viewParam);
  }

  document.querySelectorAll(".view-pane").forEach((v) => v.classList.remove("active"));
  document.getElementById(id)?.classList.add("active");

  if (id === "viewCatalog" && !skipLoad) loadCatalog();
  if (id === "viewHistory") loadHistory();
  if (id === "viewActive") loadActiveSections();
  if (id === "viewProfile") {
    const profileEl = document.getElementById("viewProfile");
    if (profileEl) {
      mountTraineeProfileView(profileEl, state.cachedProfile, {
        forceEdit,
        onOnboardingComplete: () => shellNavHandle?.syncOverflow?.()
      });
    }
  }
}

function switchView(id, _el, opts = {}) {
  applyTraineeView(id, opts);
}

function initApp() {
  const urlActionParams = new URLSearchParams(window.location.search);
  const deepAction = String(urlActionParams.get("action") || "").trim().toLowerCase();
  const deepSectionId = String(urlActionParams.get("sectionId") || "").trim();
  const deepView = String(urlActionParams.get("view") || "").trim();

  showLoader(true);
  callAction("getTraineeProfile", [state.userEmail], {
    onSuccess: (p) => {
      state.cachedProfile = p;
      if (p?.fullName) {
        localStorage.setItem("pdc_name", p.fullName);
        if (window.initUserMenu) window.initUserMenu();
      }

      if (p.isNew) {
        showLoader(false);
        revealTraineeShell();
        document.getElementById("traineeShellNav")?.classList.add("hidden");
        applyTraineeView("viewProfile", { skipHistory: true });
        callAction("preWarmOrgCache", [], { onSuccess: () => {}, onFailure: () => {} });
        return;
      }

      if (deepAction === "checkin") {
        handleUniversalCheckinAction({ deferReveal: true, sectionId: deepSectionId });
        return;
      }

      showLoader(false);
      revealTraineeShell();
      if (deepAction === "feedback" && deepSectionId) {
        showActiveSectionDetails(deepSectionId);
        setTimeout(() => viewActiveForms(deepSectionId), 250);
      } else if (VALID_TRAINEE_VIEWS.includes(deepView)) {
        state.targetView = "";
        applyTraineeView(VIEW_PARAM_TO_DOM[deepView], { skipHistory: true });
        if (deepView === "profile" && urlActionParams.get("focus") === "pin") {
          setTimeout(() => focusTraineeProfilePin(), 120);
        }
      } else if (state.targetView && VALID_TRAINEE_VIEWS.includes(state.targetView)) {
        const nextView = state.targetView;
        state.targetView = "";
        applyTraineeView(VIEW_PARAM_TO_DOM[nextView], { skipHistory: true });
      } else {
        applyTraineeView("viewCatalog", { skipHistory: true });
      }
    },
    onFailure: (err) => {
      showLoader(false);
      document.documentElement.classList.remove("auth-checking");
      showAlert(
        t("trainee.err.load_profile_failed") + (err.message || String(err)),
        t("common.error")
      );
      applyTraineeView("viewLogin", { skipHistory: true });
      document.getElementById("traineeShellNav")?.classList.add("hidden");
    }
  });
}

setProfileViewSwitcher(switchView);
setCoursesViewSwitcher(switchView);
configureCheckinCallbacks({ switchView, revealShell: revealTraineeShell });

bindDataActions(document, {
  "switch-view": (el) => {
    const viewId = el.dataset.view;
    if (viewId) switchView(viewId);
  },
  "login-step1": (el) => handleLoginStep1(el),
  "show-pin-entry": () => showPinEntry(),
  "request-otp": (el) => requestOTP(undefined, el),
  "back-step1": () => backToStep1(),
  "back-step-choice": () => backToStepChoice(),
  "submit-pin": () => submitPin(initApp),
  "submit-otp": (el) => submitOTP(el, initApp),
  "resend-otp": () => resendOTP(),
  "process-pin-first": () => processPinFirst(initApp),
  "open-registration": (el) => openRegistrationConfirm(el.dataset.sectionId),
  "finalize-registration": (el) => finalizeRegistration(el.dataset.sectionId),
  "back-catalog": () => goBackToCatalog(),
  "reload-catalog": () => loadCatalog(),
  "open-history": (el) => openHistoryDetail(el.dataset.sectionId),
  "back-history": () => goBackToHistory(),
  "reload-history": () => loadHistory(),
  "open-active-section": (el) => showActiveSectionDetails(el.dataset.sectionId),
  "open-checkin-modal": (el) => openCheckinModal(el.dataset.slotId),
  "submit-checkin": () => submitCheckin(),
  "bypass-checkin": (el) => submitDirectBypassCheckin(el.dataset.slotId, el),
  "view-active-forms": (el) => viewActiveForms(el.dataset.sectionId),
  "open-form-renderer": (el) => openFormRenderer(el.dataset.formId, el.dataset.mappingId),
  "submit-dynamic-form": () => submitDynamicForm(),
  "update-star": (el) =>
    updateStarUI(
      el.dataset.qid,
      Number(el.dataset.val),
      Number(el.dataset.min),
      Number(el.dataset.max)
    ),
  "select-disambig": (el) =>
    selectDisambigCard(
      el.dataset.cardId,
      el.dataset.orgId,
      el.dataset.orgName,
      el.dataset.isNew === "true"
    ),
  "confirm-disambig": () => confirmDisambigChoice(),
  "close-disambig": () => closeOrgDisambiguationModal(),
  logout: () => {
    clearSessionToken();
    location.reload();
  }
});

bindDigitsOnly(document);

async function bootTraineeApp() {
  try {
    const me = await getSessionMe();
    if (me?.authenticated && me.email) {
      latestAuthMe = me;
      state.userEmail = me.email;
      const roles = Array.isArray(me.roles) ? me.roles : [];
      state.isPdadminPreviewMode =
        roles.includes("pdadmin") && !roles.includes("admin") && !roles.includes("super_user");
      localStorage.setItem("pdc_email", state.userEmail);
      localStorage.setItem("userEmail", state.userEmail);
      if (Array.isArray(me.roles)) localStorage.setItem("userRoles", JSON.stringify(me.roles));
      if (state.isPdadminPreviewMode) {
        initApp();
        return;
      }
      if (window.initUserMenu) window.initUserMenu(me);
      await runGlobalAccessGate(me, {
        portal: "trainee",
        apiClient: traineeApi,
        mountHostEl: document.getElementById("traineeOnboardingHost"),
        hideWhileActiveEls: [document.getElementById("traineeShellNav"), document.getElementById("traineeMainCard"), document.getElementById("viewLogin")],
        onReady: () => initApp()
      });
      return;
    }
    if (urlParams.get("local_login") === "1" || me?.networkError) {
      applyTraineeView("viewLogin", { skipHistory: true });
      document.documentElement.classList.remove("auth-checking");
      if (me?.networkError) showAlert(t("common.network_error"), t("common.error"));
      return;
    }
  } catch (_) {
    applyTraineeView("viewLogin", { skipHistory: true });
    document.documentElement.classList.remove("auth-checking");
    return;
  }
  localStorage.removeItem(PDC_TOKEN_KEY);
  localStorage.removeItem("pdc_email");
  window.location.replace(
    "/?next=" + encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)
  );
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootTraineeApp, { once: true });
} else {
  bootTraineeApp();
}

sendAccessLog({ page: "trainee", scope: "trainee", emailKeys: ["pdc_email"] });
initVersionGuard();
initPolicyPortalHooks({ apiClient: traineeApi, getPolicyConsent: () => latestAuthMe?.policyConsent || null });
initScrollReveal();
