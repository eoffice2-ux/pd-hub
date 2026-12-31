/**
 * public/js/client/main.js
 * Thin bootstrap, 3-Tier Unified PortalShell routing (?view=), onLangChange & data-action router.
 * Zero window.* exports, zero inline handlers, zero Bootstrap JS dependencies.
 */

import { escapeHtml } from "/js/shared/dom.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { initVersionGuard } from "/js/shared/version-guard.js";
import { initPolicyPortalHooks } from "/js/shared/ui/policy-consent.js";
import { runGlobalAccessGate } from "/js/shared/ui/onboarding-gate.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import { renderPortalNav, bindPortalHistory } from "/js/shared/ui/portal-shell.js";
import { mountUnifiedProfileView } from "/js/shared/ui/unified-profile.js";
import { getSessionMe } from "/js/shared/auth-session.js";
import "/js/shared/i18n-client.js";

import {
  state,
  clientApi,
  URL_TARGET_INQUIRY,
  clearSession,
  showAlert,
  showPane,
  updateClientPortalTitle
} from "./state.js";
import {
  handleLoginStep1,
  showPinEntry,
  requestOTP,
  submitPin,
  submitOTP,
  processPinFirst,
  backToStep1,
  backToStepChoice,
  resendOTP
} from "./pin.js";
import { loadProfileData, handleProfileFormSubmit, toggleEditMode } from "./profile.js";
import {
  loadInquiryData,
  openInquiryDetail,
  submitInquiryForm,
  toggleOtherLanguage,
  toggleOtherVenue
} from "./inquiry.js";
import {
  loadTraineesData,
  renderTraineesView,
  setEiuTypeFilter,
  selectSchoolCard,
  filterTraineesTable,
  viewTraineeProfileDetails,
  exportTraineesCsv
} from "./trainees.js";

const VALID_CLIENT_VIEWS = ["trainees", "inquiries", "corporate", "profile"];
let shellNavHandle = null;
let historyHandle = null;
let profileViewHandle = null;
let latestAuthMe = null;

applyI18n();

onLangChange(() => {
  applyI18n();
  if (typeof state.clientIsEiu === "boolean") {
    updateClientPortalTitle(state.clientIsEiu);
  }
  if (state.cachedTraineesPayload) {
    renderTraineesView();
  }
});

function activateClientView(viewId) {
  const target = VALID_CLIENT_VIEWS.includes(viewId) ? viewId : "trainees";
  shellNavHandle?.setActive(target);

  if (target === "trainees") {
    showPane("viewTrainees");
    loadTraineesData();
  } else if (target === "inquiries") {
    showPane("viewInquiryList");
    loadInquiryData();
  } else if (target === "corporate") {
    showPane("viewCorporate");
    loadProfileData();
  } else if (target === "profile") {
    showPane("viewPersonal");
    if (!profileViewHandle) {
      const mountEl = document.getElementById("viewPersonal");
      if (mountEl) {
        profileViewHandle = mountUnifiedProfileView(mountEl, {
          apiClient: clientApi,
          enableEiuAcademicFields: true
        });
      }
    }
  }
}

function mountClientShell() {
  if (!historyHandle) {
    historyHandle = bindPortalHistory({
      param: "view",
      defaultView: "trainees",
      validViews: VALID_CLIENT_VIEWS,
      replaceInvalid: true,
      onViewChange: (view) => activateClientView(view)
    });
  }
  const initialView = historyHandle.getCurrentView();
  const navEl = document.getElementById("clientShellNav");
  if (navEl && !shellNavHandle) {
    shellNavHandle = renderPortalNav(navEl, {
      items: [
        { id: "home", href: "/", icon: "fa-home", labelKey: "common.home" },
        { id: "trainees", domId: "navTrainees", icon: "fa-user-graduate", labelKey: "client.nav.trainees" },
        { id: "inquiries", domId: "navInquiry", icon: "fa-clipboard-list", labelKey: "client.nav.inquiries" },
        { id: "corporate", domId: "navCorporate", icon: "fa-building", labelKey: "client.nav.corporate" },
        { id: "profile", domId: "navPersonal", icon: "fa-user-circle", labelKey: "client.nav.personal" }
      ],
      activeId: initialView,
      onNavigate: (view) => historyHandle?.navigate(view)
    });
  }
  return initialView;
}

function navigateClientView(viewId, opts) {
  if (historyHandle) historyHandle.navigate(viewId, opts);
  else activateClientView(viewId);
}

function onLoginSuccess() {
  document.getElementById("clientShellNav")?.classList.remove("hidden");
  const initialView = mountClientShell();
  if (URL_TARGET_INQUIRY && URL_TARGET_INQUIRY.trim() !== "") {
    navigateClientView("inquiries", { replace: true });
  } else {
    activateClientView(initialView);
  }
  document.documentElement.classList.remove("auth-checking");
}

bindDataActions(document, {
  "tab-trainees": () => navigateClientView("trainees"),
  "tab-inquiry": () => navigateClientView("inquiries"),
  "tab-corporate": () => navigateClientView("corporate"),
  "tab-personal": () => navigateClientView("profile"),
  "login-step1": (el) => handleLoginStep1(el),
  "show-pin-entry": () => showPinEntry(),
  "request-otp": () => requestOTP(),
  "back-step1": () => backToStep1(),
  "back-step-choice": () => backToStepChoice(),
  "submit-pin": () => submitPin(onLoginSuccess),
  "submit-otp": () => submitOTP(onLoginSuccess),
  "resend-otp": () => resendOTP(),
  "load-trainees": () => loadTraineesData(),
  "export-trainees": () => exportTraineesCsv(),
  "filter-eiu-type": (el) => setEiuTypeFilter(el.dataset.type || "all"),
  "filter-trainees": () => filterTraineesTable(),
  "select-school": (el) => selectSchoolCard(el.dataset.school || ""),
  "view-trainee": (el) => viewTraineeProfileDetails(el.dataset.email || ""),
  "open-inquiry": (el) => openInquiryDetail(el.dataset.inquiryId || ""),
  "toggle-other-lang": () => toggleOtherLanguage(),
  "toggle-other-venue": () => toggleOtherVenue(),
  "toggle-edit-profile": (el) => toggleEditMode(el.dataset.edit === "true"),
  "process-pin-first": () => processPinFirst(onLoginSuccess)
});
bindDigitsOnly(document);

document.getElementById("inquiryForm")?.addEventListener("submit", (e) => {
  submitInquiryForm(e, () => navigateClientView("inquiries"));
});
document.getElementById("profileForm")?.addEventListener("submit", handleProfileFormSubmit);

async function bootClientApp() {
  const urlParams = new URLSearchParams(window.location.search);
  const errBanner = document.getElementById("clientLoginError");

  if (urlParams.get("access_denied") === "1" || urlParams.get("error") === "unauthorized") {
    const deniedEmail = urlParams.get("email") || "";
    const emailTag = deniedEmail ? "(" + deniedEmail + ") " : "";
    const msg = t("client.err.access_denied_detail", {
      email: deniedEmail ? "<b>" + escapeHtml(deniedEmail) + "</b> " : ""
    });
    if (errBanner) {
      errBanner.innerHTML = '<i class="fas fa-exclamation-circle me-2"></i>' + msg;
      errBanner.classList.remove("d-none");
    }
    showAlert(t("client.err.access_denied_detail", { email: emailTag }), t("common.access_denied"));
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
    clearSession();
    document.documentElement.classList.remove("auth-checking");
    showPane("viewLogin");
    return;
  }

  if (urlParams.get("oauth_error")) {
    const oErr = urlParams.get("oauth_error");
    if (errBanner) {
      errBanner.innerText = t("client.err.oauth_prefix") + oErr;
      errBanner.classList.remove("d-none");
    }
    showAlert(t("client.err.oauth_prefix") + oErr, t("common.oauth_error"));
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch (_) {}
    clearSession();
    document.documentElement.classList.remove("auth-checking");
    showPane("viewLogin");
    return;
  }

  try {
    const me = await getSessionMe();
    if (me?.authenticated && me.email) {
      const roles = Array.isArray(me.roles) ? me.roles : [];
      if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
        latestAuthMe = me;
        state.loggedInEmail = me.email;
        localStorage.setItem("pdhub_session_email", me.email);
        localStorage.setItem("pdhub_session_time", String(Date.now()));
        if (me.expiresAt) localStorage.setItem("pdhub_session_expires_at", me.expiresAt);
        localStorage.setItem("clientEmail", me.email);
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        const emailInput = document.getElementById("emailInput");
        if (emailInput) emailInput.value = me.email;
        if (window.initUserMenu) window.initUserMenu(me);
        await runGlobalAccessGate(me, {
          portal: "client",
          apiClient: clientApi,
          mountHostEl: document.getElementById("clientOnboardingHost"),
          hideWhileActiveEls: [document.getElementById("clientShellNav"), document.getElementById("clientMainCard"), document.getElementById("viewLogin")],
          onReady: () => onLoginSuccess()
        });
        return;
      }
      if (errBanner) {
        errBanner.innerHTML = '<i class="fas fa-exclamation-circle me-2"></i>Tài khoản chưa được cấp quyền truy cập Cổng Doanh nghiệp (Client Portal).';
        errBanner.classList.remove("d-none");
      }
      showPane("viewLogin");
      document.documentElement.classList.remove("auth-checking");
      return;
    }
    if (urlParams.get("local_login") === "1" || me?.networkError) {
      showPane("viewLogin");
      document.documentElement.classList.remove("auth-checking");
      if (me?.networkError) showAlert(t("common.network_error"), t("common.error"));
      return;
    }
  } catch (_) {
    showPane("viewLogin");
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search + window.location.hash));
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootClientApp, { once: true });
} else {
  bootClientApp();
}

sendAccessLog({
  page: "client",
  scope: "client",
  emailKeys: ["pdhub_session_email", "clientEmail"]
});
initVersionGuard();
initPolicyPortalHooks({ apiClient: clientApi, getPolicyConsent: () => latestAuthMe?.policyConsent || null });
initScrollReveal();
