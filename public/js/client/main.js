/**
 * public/js/client/main.js
 * Thin bootstrap, view/tab navigation, onLangChange, and data-action router.
 * Zero window.* exports, zero inline handlers, zero Bootstrap JS dependencies.
 */

import { escapeHtml } from "/js/shared/dom.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import { getSessionMe } from "/js/shared/auth-session.js";
import "/js/shared/i18n-client.js";

import {
  state,
  URL_TARGET_INQUIRY,
  clearSession,
  showAlert,
  showPane,
  setActiveTab,
  updateClientPortalTitle
} from "./state.js";
import {
  handleLoginStep1,
  showPinEntry,
  requestOTP,
  submitPin,
  submitOTP,
  processPinFirst,
  updatePin,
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
  setEiuTypeFilter,
  selectSchoolCard,
  filterTraineesTable,
  viewTraineeProfileDetails,
  exportTraineesCsv
} from "./trainees.js";

applyI18n();

onLangChange(() => {
  if (typeof state.clientIsEiu === "boolean") {
    updateClientPortalTitle(state.clientIsEiu);
  }
});

function showTraineesTab() {
  setActiveTab("navTrainees");
  showPane("viewTrainees");
  document.title = "PD Hub Corporate | Trainees";
  loadTraineesData();
}

function showInquiryTab() {
  setActiveTab("navInquiry");
  showPane("viewInquiryList");
  document.title = "PD Hub Corporate | Inquiries";
  loadInquiryData();
}

function showCorporateTab() {
  setActiveTab("navCorporate");
  showPane("viewCorporate");
  document.title = "PD Hub Corporate | Corporate Profile";
  loadProfileData();
}

function showPersonalTab() {
  setActiveTab("navPersonal");
  showPane("viewPersonal");
  document.title = "PD Hub Corporate | Security Settings";
  const label = document.getElementById("personalEmailLabel");
  if (label) label.innerText = "Logged in as: " + state.loggedInEmail;
}

function onLoginSuccess() {
  const nav = document.getElementById("mainNav");
  if (nav) nav.style.display = "flex";
  if (URL_TARGET_INQUIRY && URL_TARGET_INQUIRY.trim() !== "") {
    showInquiryTab();
  } else {
    showTraineesTab();
  }
}

bindDataActions(document, {
  "tab-trainees": () => showTraineesTab(),
  "tab-inquiry": () => showInquiryTab(),
  "tab-corporate": () => showCorporateTab(),
  "tab-personal": () => showPersonalTab(),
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
  "update-pin": () => updatePin(),
  "process-pin-first": () => processPinFirst(onLoginSuccess)
});
bindDigitsOnly(document);

document.getElementById("inquiryForm")?.addEventListener("submit", (e) => {
  submitInquiryForm(e, showInquiryTab);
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
        state.loggedInEmail = me.email;
        localStorage.setItem("pdhub_session_email", me.email);
        localStorage.setItem("pdhub_session_time", String(Date.now()));
        if (me.expiresAt) localStorage.setItem("pdhub_session_expires_at", me.expiresAt);
        localStorage.setItem("clientEmail", me.email);
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        const emailInput = document.getElementById("emailInput");
        if (emailInput) emailInput.value = me.email;
        document.documentElement.classList.remove("auth-checking");
        if (window.initUserMenu) window.initUserMenu(me);
        onLoginSuccess();
        return;
      }
      if (errBanner) {
        errBanner.innerHTML = '<i class="fas fa-exclamation-circle me-2"></i>Tài khoản chưa được cấp quyền truy cập Cổng Doanh nghiệp (Client Portal).';
        errBanner.classList.remove("d-none");
      }
      document.documentElement.classList.remove("auth-checking");
      showPane("viewLogin");
      return;
    }
  } catch (_) {}

  localStorage.removeItem("pdhub_session_token");
  const savedEmail = localStorage.getItem("pdhub_session_email");
  const savedTime = localStorage.getItem("pdhub_session_time");
  const savedToken = localStorage.getItem("pdhub_session_token");
  const savedExpiresAt = localStorage.getItem("pdhub_session_expires_at");

  if (savedEmail && savedTime && savedToken) {
    const diffHours = (Date.now() - parseInt(savedTime, 10)) / (1000 * 60 * 60);
    const isTokenExpired = savedExpiresAt && new Date(savedExpiresAt).getTime() <= Date.now();
    if (diffHours < 8 && !isTokenExpired) {
      state.loggedInEmail = savedEmail;
      const emailInput = document.getElementById("emailInput");
      if (emailInput) emailInput.value = savedEmail;
      document.documentElement.classList.remove("auth-checking");
      onLoginSuccess();
      return;
    }
    clearSession();
  }

  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}

if (document.readyState === "complete") {
  bootClientApp();
} else {
  window.addEventListener("load", bootClientApp, { once: true });
}

sendAccessLog({
  page: "client",
  scope: "client",
  emailKeys: ["pdhub_session_email", "clientEmail"]
});
initScrollReveal();
