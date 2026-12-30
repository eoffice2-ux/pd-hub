/**
 * public/js/trainee/state.js
 * Shared portal state, Layer 1 API adapter, optimistic overrides & UI helpers.
 */

import { createApiClient } from "/js/shared/api-client.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { showToast as layerToast } from "/js/shared/ui/toast.js";
import { showGlobalLoading, hideGlobalLoading } from "/js/shared/ui/loading-overlay.js";

export const PDC_TOKEN_KEY = "pdc_trainee_token";
export const INTERNAL_DOMAIN = "@eiu.edu.vn";
export const INTERNAL_ORG = "Eastern International University";

const OV_TTL_MS = 60000;
const urlParams = new URLSearchParams(window.location.search);

export const state = {
  userEmail:
    localStorage.getItem("pdc_email") ||
    localStorage.getItem("userEmail") ||
    localStorage.getItem("traineeEmail") ||
    "",
  autoOpenSectionId: urlParams.get("sectionId") || "",
  targetView: urlParams.get("view") || "",
  cachedProfile: null,
  cachedHistory: [],
  cachedSchools: [],
  cachedActiveSections: null,
  isPdadminPreviewMode: false,
  currentActiveSectionId: null,
  pendingCheckinSlotId: null,
  currentSectionCanBypassCode: false,
  currentSectionBypassReason: null,
  currentSectionBypassEligible: false,
  currentSectionDetectedIp: "",
  currentRenderingFormId: "",
  currentRenderingMappingId: "",
  lastOrgSearchResults: [],
  lastOrgSearchWarning: "",
  sessionExpiredAlertShown: false,
  alertModalHandle: null,
  checkinModalHandle: null,
  formsModalHandle: null,
  formSubmissionModalHandle: null,
  setupPinModalHandle: null,
  disambigModalHandle: null
};

export function getSessionToken() {
  let token = localStorage.getItem(PDC_TOKEN_KEY) || "";
  if (!token) {
    token = localStorage.getItem("sessionToken") || "";
    if (token) {
      localStorage.setItem(PDC_TOKEN_KEY, token);
      if (!localStorage.getItem("pdc_email")) {
        const email =
          localStorage.getItem("userEmail") || localStorage.getItem("traineeEmail") || "";
        if (email) localStorage.setItem("pdc_email", email);
      }
    }
  }
  return token;
}

export function setSessionToken(token, data, email) {
  if (token) localStorage.setItem(PDC_TOKEN_KEY, token);
  if (window.syncMultiPortalSession && data) {
    try {
      window.syncMultiPortalSession({
        token,
        email: email || data.email || localStorage.getItem("pdc_email") || "",
        expiresAt: data.expiresAt,
        roles: data.roles || ["trainee"]
      });
    } catch (_) {}
  }
}

export function clearSessionToken() {
  if (window.clearMultiPortalSession) {
    try {
      window.clearMultiPortalSession();
    } catch (_) {}
  }
  localStorage.removeItem(PDC_TOKEN_KEY);
  localStorage.removeItem("pdc_email");
}

export function ovSet(key, data = {}) {
  localStorage.setItem(key, JSON.stringify({ ts: Date.now(), ...data }));
}

export function ovGet(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null");
    if (!raw) return null;
    if (Date.now() - raw.ts > OV_TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export function ovClear(key) {
  localStorage.removeItem(key);
}

export function showLoading(show, msg = "") {
  const legacy = document.getElementById("loadingOverlay");
  if (legacy) legacy.style.display = "none";
  if (show) showGlobalLoading(msg || t("common.processing"));
  else hideGlobalLoading();
}

export function showLoader(show) {
  showLoading(show);
}

export function setBtnLoading(btnId, isLoading, originalText) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  if (isLoading) {
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span> Processing...`;
  } else {
    btn.disabled = false;
    btn.innerHTML = originalText;
  }
}

export function showAlert(msg, title) {
  const modalEl = document.getElementById("customAlertModal");
  if (!modalEl) return;
  const titleEl = document.getElementById("customAlertTitle");
  const msgEl = document.getElementById("customAlertMessage");
  if (titleEl) titleEl.innerText = title || t("common.notice");
  if (msgEl) msgEl.innerText = msg;
  state.alertModalHandle = mountExistingModal(modalEl, {
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => {
      state.alertModalHandle = null;
    }
  });
}

export function notifyToast(msg, type = "success") {
  const variant = type === "error" ? "danger" : type === "warning" ? "warning" : type === "info" ? "info" : "success";
  layerToast(String(msg || ""), { type: variant, durationMs: 3000 });
}

export function renderPdadminPreviewBanner() {
  if (!state.isPdadminPreviewMode) return;
  if (document.getElementById("pdadminPreviewBanner")) return;
  const nav = document.getElementById("traineeShellNav") || document.getElementById("mainNav");
  if (!nav || !nav.parentNode) return;
  const banner = document.createElement("div");
  banner.id = "pdadminPreviewBanner";
  banner.className =
    "alert alert-info py-2 px-3 small mb-3 border-info d-flex align-items-center gap-2";
  banner.innerHTML = `<i class="fas fa-eye"></i><span data-i18n="trainee.pdadmin_banner">${escapeHtml(t("trainee.pdadmin_banner"))}</span>`;
  nav.parentNode.insertBefore(banner, nav.nextSibling);
}

export function parseDateString(dateStr) {
  if (!dateStr) return 0;
  const str = String(dateStr).trim();
  let match = str.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (match) {
    return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])).getTime();
  }
  match = str.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
  }
  const ts = Date.parse(str);
  return isNaN(ts) ? 0 : ts;
}

export const traineeApi = createApiClient({
  getToken: getSessionToken,
  clearToken: () => localStorage.removeItem(PDC_TOKEN_KEY),
  checkSuccess: true,
  onUnauthorized: () => {
    clearSessionToken();
    if (!state.sessionExpiredAlertShown) {
      state.sessionExpiredAlertShown = true;
      showLoader(false);
      showLoading(false);
      showAlert(t("trainee.err.session_expired"), t("common.session_expired_title"));
      setTimeout(() => location.reload(), 2500);
    }
  },
  mapError: (err) => {
    if (err?.code === "PDADMIN_PREVIEW_READONLY") {
      const mapped = new Error(t("trainee.err.pdadmin_readonly"));
      mapped.code = err.code;
      mapped.status = err.status;
      mapped.payload = err.payload;
      return mapped;
    }
    const payloadMsg = err?.payload?.message || err?.payload?.error;
    if (payloadMsg && payloadMsg !== err.message) {
      const next = new Error(payloadMsg);
      next.status = err.status;
      next.code = err.code;
      next.payload = err.payload;
      return next;
    }
    return err;
  }
});

export function pdcFetch(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const rawBody = options.body;
  const parsedBody =
    typeof rawBody === "string"
      ? (() => {
          try {
            return JSON.parse(rawBody);
          } catch {
            return rawBody;
          }
        })()
      : rawBody;
  return traineeApi.request(path, {
    ...options,
    method,
    body: parsedBody,
    cache: options.cache || "no-store"
  });
}

function asJsonString(value) {
  return JSON.stringify(value || { plans: [], logs: [] });
}

export async function callCloudflareAction(action, args = []) {
  switch (action) {
    case "getSchools": {
      const res = await pdcFetch("/api/trainee/schools");
      return res.data || [];
    }
    case "getPrograms": {
      const [schoolId] = args;
      const res = await pdcFetch(
        `/api/trainee/programs?schoolId=${encodeURIComponent(schoolId || "")}`
      );
      return res.data || [];
    }
    case "sendOTP": {
      const [email] = args;
      return pdcFetch("/api/auth/send-otp", {
        method: "POST",
        body: { email, scope: "trainee" }
      });
    }
    case "verifyOTP": {
      const [email, otp] = args;
      const res = await pdcFetch("/api/auth/verify-otp", {
        method: "POST",
        body: { email, otp, scope: "trainee" }
      });
      setSessionToken(res?.data?.token, res?.data, email);
      return true;
    }
    case "checkUserAccessType": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/access-type?email=${encodeURIComponent(email || "")}`
      );
      return res.data || { exists: false, hasPin: false };
    }
    case "verifyPin": {
      const [email, pin] = args;
      const res = await pdcFetch("/api/trainee/pin/verify", {
        method: "POST",
        body: { email, pin }
      });
      if (res?.data?.token) setSessionToken(res.data.token, res.data, email);
      return Boolean(res?.data?.ok ?? res?.data);
    }
    case "setTraineePin": {
      const [email, pin] = args;
      return pdcFetch("/api/trainee/pin/set", {
        method: "POST",
        body: { email, pin, __dryRun: false }
      });
    }
    case "getTraineeProfile": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/profile?email=${encodeURIComponent(email || "")}`
      );
      return res.data || {};
    }
    case "updateTraineeProfile": {
      const [email, formData] = args;
      return pdcFetch("/api/trainee/profile/update", {
        method: "POST",
        body: { email, ...(formData || {}), __dryRun: false }
      });
    }
    case "searchIndustry": {
      const [query] = args;
      try {
        const res = await pdcFetch(
          `/api/trainee/organizations/search?q=${encodeURIComponent(query || "")}`
        );
        state.lastOrgSearchWarning = res.degraded
          ? res.warning || "Organization search is temporarily degraded."
          : "";
        return res.data || [];
      } catch (_) {
        state.lastOrgSearchWarning = t("trainee.err.org_unavailable");
        return { error: state.lastOrgSearchWarning };
      }
    }
    case "preWarmOrgCache":
      return pdcFetch("/api/trainee/organizations/prewarm", {
        method: "POST",
        body: {}
      });
    case "getSections": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/sections?email=${encodeURIComponent(email || "")}`
      );
      return res.data || [];
    }
    case "getSectionDetails": {
      const [sectionId] = args;
      const res = await pdcFetch(
        `/api/trainee/section/details?sectionId=${encodeURIComponent(sectionId || "")}`
      );
      return res.data || {};
    }
    case "handleRegistration": {
      const [payload] = args;
      return pdcFetch("/api/trainee/register", {
        method: "POST",
        body: { ...(payload || {}), __dryRun: false }
      });
    }
    case "getLearningHistory": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/history?email=${encodeURIComponent(email || "")}`
      );
      return res.data || [];
    }
    case "getActiveSections": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/active-sections?email=${encodeURIComponent(email || "")}`
      );
      return res.data || [];
    }
    case "fetchCheckinDataForSection": {
      const [sectionId, bypass] = args;
      const res = await pdcFetch(
        `/api/trainee/checkin/data?sectionId=${encodeURIComponent(sectionId || "")}${bypass ? "&bypassCache=true" : ""}&_t=${Date.now()}`,
        {
          cache: "no-store",
          headers: { "cache-control": "no-cache", pragma: "no-cache" }
        }
      );
      return asJsonString(res.data || { plans: [], logs: [] });
    }
    case "processCheckIn": {
      const [email, sectionId, inputCode, slotId] = args;
      const res = await pdcFetch("/api/trainee/checkin/submit", {
        method: "POST",
        body: { email, sectionId, inputCode, slotId, __dryRun: false }
      });
      ovSet(`pdc_ov_ci_${sectionId}_${slotId}`);
      return res.message || res.status || "Check-in successful!";
    }
    case "getFormsForSection": {
      const [sectionId] = args;
      return pdcFetch(
        `/api/trainee/forms?sectionId=${encodeURIComponent(sectionId || "")}`
      );
    }
    case "getFormQuestions": {
      const [formId, mappingId] = args;
      const q = new URLSearchParams({
        formId: formId || "",
        mappingId: mappingId || state.currentRenderingMappingId || ""
      });
      return pdcFetch(`/api/trainee/forms/questions?${q.toString()}`);
    }
    case "saveFormSubmission": {
      const [formId, mappingId, traineeEmail, answers] = args;
      const res = await pdcFetch("/api/trainee/forms/submit", {
        method: "POST",
        body: {
          formId,
          mappingId,
          traineeEmail,
          answers: answers || [],
          __dryRun: false
        }
      });
      ovSet(`pdc_ov_fb_${mappingId}`);
      return res;
    }
    default:
      throw new Error(`Unsupported Cloudflare API action: ${action}`);
  }
}

export function callAction(action, args = [], { onSuccess, onFailure } = {}) {
  return callCloudflareAction(action, args)
    .then((data) => {
      if (typeof onSuccess === "function") onSuccess(data);
      return data;
    })
    .catch((err) => {
      if (typeof onFailure === "function") onFailure(err);
      else showAlert(err.message || String(err), t("common.system_error"));
      return null;
    });
}
