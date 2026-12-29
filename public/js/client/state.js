/**
 * public/js/client/state.js
 * Portal state store + createApiClient instance + shared modal/toast helpers.
 */

import { createApiClient } from "/js/shared/api-client.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { showToast as sharedToast } from "/js/shared/ui/toast.js";
import { t } from "/js/shared/i18n.js";

const urlParams = new URLSearchParams(window.location.search);

export const URL_TARGET_INQUIRY =
  urlParams.get("inquiryId") ||
  urlParams.get("inquiryid") ||
  urlParams.get("targetInquiryId") ||
  urlParams.get("inquiry") ||
  urlParams.get("id") ||
  "";

export const state = {
  loggedInEmail: "",
  pendingTargetInquiry: URL_TARGET_INQUIRY,
  clientIsEiu: null,
  currentInquiries: [],
  cachedTraineesPayload: null,
  currentEiuTypeFilter: "all",
  sessionExpiredAlertShown: false,
  otpTimerInterval: null
};

export function consumeTargetInquiry() {
  const id = String(state.pendingTargetInquiry || "").trim();
  if (!id) return "";
  state.pendingTargetInquiry = "";
  try {
    const url = new URL(window.location.href);
    ["inquiryId", "inquiryid", "targetInquiryId", "inquiry", "id"].forEach((k) => url.searchParams.delete(k));
    const qs = url.searchParams.toString();
    const clean = url.pathname + (qs ? `?${qs}` : "") + url.hash;
    window.history.replaceState({}, document.title, clean);
  } catch (_) {}
  return id;
}

export function getSessionToken() {
  return localStorage.getItem("pdhub_session_token") || "";
}

export function setSession(email, token, expiresAt, roles) {
  state.loggedInEmail = String(email || "").toLowerCase().trim();
  localStorage.setItem("pdhub_session_email", state.loggedInEmail);
  localStorage.setItem("pdhub_session_time", String(Date.now()));
  if (token) localStorage.setItem("pdhub_session_token", token);
  if (expiresAt) localStorage.setItem("pdhub_session_expires_at", expiresAt);
  if (window.syncMultiPortalSession) {
    try {
      window.syncMultiPortalSession({
        token,
        email: state.loggedInEmail,
        expiresAt,
        roles: roles || ["client"]
      });
    } catch (_) {}
  }
}

export function clearSession() {
  state.loggedInEmail = "";
  if (window.clearMultiPortalSession) {
    try { window.clearMultiPortalSession(); } catch (_) {}
  }
  localStorage.removeItem("pdhub_session_email");
  localStorage.removeItem("pdhub_session_time");
  localStorage.removeItem("pdhub_session_token");
  localStorage.removeItem("pdhub_session_expires_at");
}

export function showLoader(show) {
  const el = document.getElementById("loadingOverlay");
  if (el) el.style.display = show ? "flex" : "none";
}

export function notifyToast(msg, type = "success") {
  const mapped = type === "error" ? "danger" : type;
  sharedToast(msg, { type: mapped });
}

export function showAlert(msg, title) {
  const modalEl = document.getElementById("customAlertModal");
  if (!modalEl) return;
  const titleEl = document.getElementById("customAlertTitle");
  const msgEl = document.getElementById("customAlertMessage");
  if (titleEl) titleEl.innerText = title || t("common.notice");
  if (msgEl) msgEl.innerText = msg;
  mountExistingModal(modalEl, { closeOnBackdrop: true, closeOnEsc: true });
}

export function updateClientPortalTitle(isEiuVal) {
  const titleEl = document.querySelector(".pd-page-title h2");
  if (!titleEl) return;
  const key =
    isEiuVal === true
      ? "client.title_staff"
      : isEiuVal === false
        ? "client.title_industry"
        : "client.title_fallback";
  titleEl.setAttribute("data-i18n", key);
  titleEl.textContent = t(key);
}

export function showPane(id) {
  document.querySelectorAll(".view-pane").forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(id);
  if (target) target.classList.add("active");
}

export function setActiveTab(activeId) {
  ["navTrainees", "navInquiry", "navCorporate", "navPersonal"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", id === activeId);
  });
}

export const clientApi = createApiClient({
  getToken: getSessionToken,
  clearToken: () => {
    localStorage.removeItem("pdhub_session_token");
  },
  onUnauthorized: () => {
    clearSession();
    if (!state.sessionExpiredAlertShown) {
      state.sessionExpiredAlertShown = true;
      showLoader(false);
      showAlert(t("client.err.session_expired"), t("common.session_expired_title"));
      setTimeout(() => {
        location.reload();
      }, 2500);
    }
  },
  checkSuccess: true
});
