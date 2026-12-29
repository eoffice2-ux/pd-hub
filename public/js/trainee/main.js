/**
 * public/js/trainee/main.js
 * Thin bootstrap, view navigation, i18n subscription & data-action router.
 */

import { getSessionMe } from "/js/shared/auth-session.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-trainee.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import {
  state,
  PDC_TOKEN_KEY,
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
  submitPin,
  updatePin
} from "./pin.js";
import {
  bindProfSchoolHandler,
  bindProfileFormSubmit,
  fillProfile,
  initOrgSearch,
  selectDisambigCard,
  closeOrgDisambiguationModal,
  confirmDisambigChoice,
  toggleProfile,
  cancelProfileEdit,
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

applyI18n();
// Preserve unsaved profile/feedback form values across VI <-> EN toggles
onLangChange(() => {
  applyI18n();
  renderPdadminPreviewBanner();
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

function revealTraineeShell() {
  document.documentElement.classList.remove("auth-checking");
  document.getElementById("viewLogin")?.classList.remove("active");
  const nav = document.getElementById("mainNav");
  if (nav) nav.style.display = "flex";
  renderPdadminPreviewBanner();
}

function switchView(id, el, { skipLoad = false } = {}) {
  document.querySelectorAll(".view-pane").forEach((v) => v.classList.remove("active"));
  document.getElementById(id)?.classList.add("active");
  if (el) {
    document.querySelectorAll(".nav-link").forEach((n) => n.classList.remove("active"));
    el.classList.add("active");
  }
  if (id === "viewCatalog" && !skipLoad) loadCatalog();
  if (id === "viewHistory") loadHistory();
  if (id === "viewActive") loadActiveSections();
}

function initApp() {
  const urlActionParams = new URLSearchParams(window.location.search);
  const deepAction = String(urlActionParams.get("action") || "").trim().toLowerCase();
  const deepSectionId = String(urlActionParams.get("sectionId") || "").trim();

  showLoader(true);
  callAction("getTraineeProfile", [state.userEmail], {
    onSuccess: (p) => {
      state.cachedProfile = p;
      if (p?.fullName) {
        localStorage.setItem("pdc_name", p.fullName);
        if (window.initUserMenu) window.initUserMenu();
      }
      fillProfile();

      const pinSection = document.getElementById("pinChangeSection");
      if (p.isNew) {
        showLoader(false);
        revealTraineeShell();
        document.getElementById("navItems")?.classList.add("d-none");
        document.getElementById("profileNotice")?.classList.remove("d-none");
        pinSection?.classList.add("d-none");
        switchView("viewProfile");
        toggleProfile(true);
        callAction("preWarmOrgCache", [], { onSuccess: () => {}, onFailure: () => {} });
        return;
      }

      document.getElementById("navItems")?.classList.remove("d-none");
      document.getElementById("profileNotice")?.classList.add("d-none");
      pinSection?.classList.remove("d-none");
      toggleProfile(false);

      if (deepAction === "checkin") {
        handleUniversalCheckinAction({ deferReveal: true });
        return;
      }

      showLoader(false);
      revealTraineeShell();
      if (deepAction === "feedback" && deepSectionId) {
        showActiveSectionDetails(deepSectionId);
        setTimeout(() => viewActiveForms(deepSectionId), 250);
      } else if (state.targetView === "profile") {
        state.targetView = "";
        switchView("viewProfile", document.getElementById("navProfile"));
      } else if (state.targetView === "history") {
        state.targetView = "";
        switchView("viewHistory", document.getElementById("navHistory"));
      } else if (state.targetView === "active") {
        state.targetView = "";
        switchView("viewActive", document.getElementById("navActive"));
      } else {
        const activeEl = document.querySelector(".view-pane.active");
        const activeViewId = activeEl ? activeEl.id : "viewLogin";
        if (activeViewId === "viewLogin" || activeViewId === "viewProfile") {
          switchView("viewCatalog", document.getElementById("navCatalog"));
        }
      }
    },
    onFailure: (err) => {
      showLoader(false);
      document.documentElement.classList.remove("auth-checking");
      showAlert(
        t("trainee.err.load_profile_failed") + (err.message || String(err)),
        t("common.error")
      );
      switchView("viewLogin");
      const nav = document.getElementById("mainNav");
      if (nav) nav.style.display = "none";
    }
  });
}

setProfileViewSwitcher(switchView);
setCoursesViewSwitcher(switchView);
configureCheckinCallbacks({ switchView, revealShell: revealTraineeShell });

bindDataActions(document, {
  "switch-view": (el) => {
    const viewId = el.dataset.view;
    const navEl = el.dataset.nav ? document.getElementById(el.dataset.nav) : el;
    if (viewId) switchView(viewId, navEl);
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
  "update-pin": () => updatePin(),
  "toggle-profile": (el) => toggleProfile(el.dataset.edit === "true"),
  "cancel-profile": () => cancelProfileEdit(),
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
bindProfSchoolHandler();
bindProfileFormSubmit();

async function bootTraineeApp() {
  try {
    const me = await getSessionMe();
    if (me?.authenticated && me.email) {
      state.userEmail = me.email;
      const roles = Array.isArray(me.roles) ? me.roles : [];
      state.isPdadminPreviewMode =
        roles.includes("pdadmin") && !roles.includes("admin") && !roles.includes("super_user");
      localStorage.setItem("pdc_email", state.userEmail);
      localStorage.setItem("userEmail", state.userEmail);
      if (Array.isArray(me.roles)) localStorage.setItem("userRoles", JSON.stringify(me.roles));
      initApp();
      initOrgSearch("profOrg");
      return;
    }
  } catch (_) {}
  localStorage.removeItem(PDC_TOKEN_KEY);
  localStorage.removeItem("pdc_email");
  window.location.replace(
    "/?next=" + encodeURIComponent(window.location.pathname + window.location.search)
  );
}

if (document.readyState === "complete") {
  bootTraineeApp();
} else {
  window.addEventListener("load", bootTraineeApp, { once: true });
}

sendAccessLog({ page: "trainee", scope: "trainee", emailKeys: ["pdc_email"] });
initScrollReveal();
