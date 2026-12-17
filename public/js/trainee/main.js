import { escapeHtml, safeHttpUrl, setupModalEscape } from "/js/shared/dom.js";
import { initScrollReveal, observeFadeUps } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n } from "/js/shared/i18n.js";
import "/js/shared/i18n-trainee.js";

applyI18n();

function backToStep1() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "none";
  document.getElementById("loginStepOTP").style.display = "none";
  document.getElementById("loginStep1").style.display = "block";
}
function backToStepChoice() {
  document.getElementById("loginStepPIN").style.display = "none";
  document.getElementById("loginStepOTP").style.display = "none";
  document.getElementById("loginStepChoice").style.display = "block";
}

/* =========================================================================
     1. CLOUDFLARE DEEP LINK ROUTER (Handles your prefilled data!)
     This replaces the old <?= targetSectionId ?> GAS templating.
     ========================================================================= */
const urlParams = new URLSearchParams(window.location.search);
let autoOpenSectionId = urlParams.get("sectionId") || "";
let targetView = urlParams.get("view") || "";

if (urlParams.get("oauth_error")) {
  setTimeout(() => {
    showAlert(t("trainee.err.oauth_prefix") + urlParams.get("oauth_error"), t("common.oauth_error"));
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
  }, 300);
}

/* =========================================================================
     2. CLOUDFLARE API BRIDGE
     Keeps the existing UI flow, but all calls now go to /api/trainee/*.
     No Google Apps Script Web App URL is used.
     ========================================================================= */
const PDC_TOKEN_KEY = "pdc_trainee_token";

function getSessionToken() {
  let token = localStorage.getItem(PDC_TOKEN_KEY) || "";
  if (!token) {
    token = localStorage.getItem("sessionToken") || "";
    if (token) {
      localStorage.setItem(PDC_TOKEN_KEY, token);
      if (!localStorage.getItem("pdc_email")) {
        const email = localStorage.getItem("userEmail") || localStorage.getItem("traineeEmail") || "";
        if (email) localStorage.setItem("pdc_email", email);
      }
    }
  }
  return token;
}

function setSessionToken(token, data, email) {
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

function clearSessionToken() {
  if (window.clearMultiPortalSession) {
    try { window.clearMultiPortalSession(); } catch (_) {}
  }
  localStorage.removeItem(PDC_TOKEN_KEY);
  localStorage.removeItem("pdc_email");
}

// --- OPTIMISTIC UI OVERRIDE HELPERS ---
const OV_TTL_MS = 60000; // 60 seconds (user requested 30s-60s)
function ovSet(key, data = {}) {
  localStorage.setItem(key, JSON.stringify({ ts: Date.now(), ...data }));
}
function ovGet(key) {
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
function ovClear(key) {
  localStorage.removeItem(key);
}

// --- CORE API CLIENT ---
async function pdcFetch(path, options = {}) {
  const headers = {
    "content-type": "application/json;charset=UTF-8",
    ...(options.headers || {}),
  };
  const token = getSessionToken();
  if (token && !options._retriedCookie) headers.Authorization = `Bearer ${token}`;

  // Force no-store for UI dynamic fetches (e.g. catalog list, history)
  if (!options.cache) options.cache = "no-store";

  const method = String(options.method || "GET").toUpperCase();

  const response = await fetch(path, { credentials: "same-origin", ...options, headers });
  const payload = await response
    .clone()
    .json()
    .catch(() => ({}));

  if (!response.ok || payload.success === false) {
    if (response.status === 401) {
      if (token && !options._retriedCookie) {
        try {
          const meRes = await fetch("/api/auth/me", { credentials: "same-origin" });
          const me = await meRes.json().catch(() => ({}));
          if (me?.authenticated && me.email) {
            localStorage.removeItem(PDC_TOKEN_KEY);
            return pdcFetch(path, { ...options, _retriedCookie: true });
          }
        } catch (_) {}
      }
      clearSessionToken();
      localStorage.removeItem("pdc_email");
      if (!window.__sessionExpiredAlertShown) {
        window.__sessionExpiredAlertShown = true;
        showLoader(false);
        showLoading(false);
        showAlert(
          t("trainee.err.session_expired"),
          t("common.session_expired_title"),
        );
        setTimeout(() => {
          location.reload();
        }, 2500);
      }
    }
    const msg =
      payload?.code === "PDADMIN_PREVIEW_READONLY"
        ? t("trainee.err.pdadmin_readonly")
        : (payload.message || payload.error || `Request failed (${response.status})`);
    const err = new Error(msg);
    err.status = response.status;
    err.code = payload?.code || "";
    err.payload = payload;
    throw err;
  }
  return payload;
}

function asJsonString(value) {
  return JSON.stringify(value || { plans: [], logs: [] });
}

async function callCloudflareAction(action, args) {
  switch (action) {
    case "getSchools": {
      const res = await pdcFetch("/api/trainee/schools");
      return res.data || [];
    }
    case "getPrograms": {
      const [schoolId] = args;
      const res = await pdcFetch(
        `/api/trainee/programs?schoolId=${encodeURIComponent(schoolId || "")}`,
      );
      return res.data || [];
    }
    case "sendOTP": {
      const [email] = args;
      return pdcFetch("/api/auth/send-otp", {
        method: "POST",
        body: JSON.stringify({ email, scope: "trainee" }),
      });
    }
    case "verifyOTP": {
      const [email, otp] = args;
      const res = await pdcFetch("/api/auth/verify-otp", {
        method: "POST",
        body: JSON.stringify({ email, otp, scope: "trainee" }),
      });
      setSessionToken(res?.data?.token, res?.data, email);
      return true;
    }
    case "checkUserAccessType": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/access-type?email=${encodeURIComponent(email || "")}`,
      );
      return res.data || { exists: false, hasPin: false };
    }
    case "verifyPin": {
      const [email, pin] = args;
      const res = await pdcFetch("/api/trainee/pin/verify", {
        method: "POST",
        body: JSON.stringify({ email, pin }),
      });
      if (res?.data?.token) setSessionToken(res.data.token, res.data, email);
      return Boolean(res?.data?.ok ?? res?.data);
    }
    case "setTraineePin": {
      const [email, pin] = args;
      return pdcFetch("/api/trainee/pin/set", {
        method: "POST",
        body: JSON.stringify({ email, pin, __dryRun: false }),
      });
    }
    case "getTraineeProfile": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/profile?email=${encodeURIComponent(email || "")}`,
      );
      return res.data || {};
    }
    case "updateTraineeProfile": {
      const [email, formData] = args;
      return pdcFetch("/api/trainee/profile/update", {
        method: "POST",
        body: JSON.stringify({
          email,
          ...(formData || {}),
          __dryRun: false,
        }),
      });
    }
    case "searchIndustry": {
      const [query] = args;
      try {
        const res = await pdcFetch(
          `/api/trainee/organizations/search?q=${encodeURIComponent(query || "")}`,
        );
        window.__lastOrgSearchWarning = res.degraded
          ? res.warning || "Organization search is temporarily degraded."
          : "";
        return res.data || [];
      } catch (err) {
        window.__lastOrgSearchWarning =
          t("trainee.err.org_unavailable");
        return { error: window.__lastOrgSearchWarning };
      }
    }
    case "preWarmOrgCache": {
      return pdcFetch("/api/trainee/organizations/prewarm", {
        method: "POST",
        body: JSON.stringify({}),
      });
    }
    case "getSections": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/sections?email=${encodeURIComponent(email || "")}`,
      );
      return res.data || [];
    }
    case "getSectionDetails": {
      const [sectionId] = args;
      const res = await pdcFetch(
        `/api/trainee/section/details?sectionId=${encodeURIComponent(sectionId || "")}`,
      );
      return res.data || {};
    }
    case "handleRegistration": {
      const [payload] = args;
      const res = await pdcFetch("/api/trainee/register", {
        method: "POST",
        body: JSON.stringify({ ...(payload || {}), __dryRun: false }),
      });
      // Return the full object so the handler can inspect both status and message
      return res;
    }
    case "getLearningHistory": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/history?email=${encodeURIComponent(email || "")}`,
      );
      return res.data || [];
    }
    case "getActiveSections": {
      const [email] = args;
      const res = await pdcFetch(
        `/api/trainee/active-sections?email=${encodeURIComponent(email || "")}`,
      );
      return res.data || [];
    }
    case "fetchCheckinDataForSection": {
      const [sectionId, bypass] = args;
      const res = await pdcFetch(
        `/api/trainee/checkin/data?sectionId=${encodeURIComponent(sectionId || "")}${bypass ? "&bypassCache=true" : ""}&_t=${Date.now()}`,
        {
          cache: "no-store",
          headers: {
            "cache-control": "no-cache",
            pragma: "no-cache",
          },
        },
      );
      return asJsonString(res.data || { plans: [], logs: [] });
    }
    case "processCheckIn": {
      const [email, sectionId, inputCode, slotId] = args;
      const res = await pdcFetch("/api/trainee/checkin/submit", {
        method: "POST",
        body: JSON.stringify({
          email,
          sectionId,
          inputCode,
          slotId,
          __dryRun: false,
        }),
      });
      ovSet(`pdc_ov_ci_${sectionId}_${slotId}`);
      return res.message || res.status || "Check-in successful!";
    }
    case "getFormsForSection": {
      const [sectionId] = args;
      const res = await pdcFetch(
        `/api/trainee/forms?sectionId=${encodeURIComponent(sectionId || "")}`,
      );
      return res;
    }
    case "getFormQuestions": {
      const [formId, mappingId] = args;
      const q = new URLSearchParams({
        formId: formId || "",
        mappingId: mappingId || currentRenderingMappingId || "",
      });
      const res = await pdcFetch(
        `/api/trainee/forms/questions?${q.toString()}`,
      );
      return res;
    }
    case "saveFormSubmission": {
      const [formId, mappingId, traineeEmail, answers] = args;
      const res = await pdcFetch("/api/trainee/forms/submit", {
        method: "POST",
        body: JSON.stringify({
          formId,
          mappingId,
          traineeEmail,
          answers: answers || [],
          __dryRun: false,
        }),
      });
      ovSet(`pdc_ov_fb_${mappingId}`);
      return res;
    }
    default:
      throw new Error(`Unsupported Cloudflare API action: ${action}`);
  }
}

const createApiRunProxy = () => {
  const context = { onSuccess: null, onFailure: null };
  const handler = {
    get(target, prop) {
      if (prop === "withSuccessHandler") {
        return (cb) => {
          target.onSuccess = cb;
          return new Proxy(target, handler);
        };
      }
      if (prop === "withFailureHandler") {
        return (cb) => {
          target.onFailure = cb;
          return new Proxy(target, handler);
        };
      }
      return (...args) => {
        callCloudflareAction(prop, args)
          .then((data) => {
            if (target.onSuccess) target.onSuccess(data);
          })
          .catch((err) => {
            if (target.onFailure) target.onFailure(err);
            else showAlert(err.message || String(err), t("common.system_error"));
          });
      };
    },
  };
  return new Proxy(context, handler);
};

const api = {
  get run() {
    return createApiRunProxy();
  },
};

/* =========================================================================
     3. YOUR ORIGINAL UNMODIFIED SYSTEM LOGIC BEGINS HERE
     ========================================================================= */

const INTERNAL_DOMAIN = "@eiu.edu.vn";
const INTERNAL_ORG = "Eastern International University";
let userEmail = localStorage.getItem("pdc_email") || localStorage.getItem("userEmail") || localStorage.getItem("traineeEmail") || "";
let cachedProfile = null;
let cachedHistory = []; // <--- ADD THIS LINE
let isPdadminPreviewMode = false;

function renderPdadminPreviewBanner() {
  if (!isPdadminPreviewMode) return;
  if (document.getElementById("pdadminPreviewBanner")) return;
  const nav = document.getElementById("mainNav");
  if (!nav || !nav.parentNode) return;
  const banner = document.createElement("div");
  banner.id = "pdadminPreviewBanner";
  banner.className = "alert alert-info py-2 px-3 small mb-3 border-info d-flex align-items-center gap-2";
  banner.innerHTML = `<i class="fas fa-eye"></i><span>${escapeHtml(t("trainee.pdadmin_banner"))}</span>`;
  nav.parentNode.insertBefore(banner, nav.nextSibling);
}

const bootTraineeApp = async () => {
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    const me = await res.json();
    if (me?.authenticated && me.email) {
      userEmail = me.email;
      const roles = Array.isArray(me.roles) ? me.roles : [];
      isPdadminPreviewMode = roles.includes("pdadmin") && !roles.includes("admin") && !roles.includes("super_user");
      localStorage.setItem("pdc_email", userEmail);
      localStorage.setItem("userEmail", userEmail);
      if (Array.isArray(me.roles)) localStorage.setItem("userRoles", JSON.stringify(me.roles));
      initApp();
      initSearch("profOrg", "profOrgResults");
      return;
    }
  } catch (_) {}
  localStorage.removeItem(PDC_TOKEN_KEY);
  localStorage.removeItem("pdc_email");
  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
};
if (document.readyState === "complete") {
  bootTraineeApp();
} else {
  window.addEventListener("load", bootTraineeApp, { once: true });
}

function handleLoginStep1(btn) {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  if (!email) {
    showAlert(t("common.enter_email"), t("common.notice"));
    return;
  }

  // 1. Show loader and disable button instantly!
  showLoader(true);
  const originalText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Checking...";

  api.run
    .withSuccessHandler((res) => {
      if (res.hasPin) {
        // Existing User: Hide loader and show PIN screen
        showLoader(false);
        btn.disabled = false;
        btn.innerText = originalText;

        document.getElementById("loginStep1").style.display = "none";
        document.getElementById("loginStepChoice").style.display =
          "block";
      } else {
        // New User: DO NOT hide the loader!
        // Keep it spinning while requestOTP() contacts the server.
        requestOTP(email, btn, originalText);
      }
    })
    .withFailureHandler((err) => {
      showLoader(false);
      btn.disabled = false;
      btn.innerText = originalText;
      showAlert(err.message || String(err), t("common.network_error"));
    })
    .checkUserAccessType(email);
}

function showPinEntry() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "block";
}

function requestOTP(email, btn, originalText) {
  email = (email || document.getElementById("emailInput")?.value || "")
    .toLowerCase()
    .trim();
  if (!email) {
    showLoader(false);
    showAlert(
      t("trainee.err.enter_email_otp"),
      t("common.validation_error"),
    );
    return;
  }
  if (!btn) {
    btn = document.querySelector("#loginStepChoice button.btn-light") || null;
  }
  if (originalText === undefined && btn) originalText = btn.innerText;
  if (btn) {
    btn.innerText = "Sending...";
    btn.disabled = true;
  }
  showLoader(true);

  api.run
    .withSuccessHandler(() => {
      showLoader(false);

      // Switch to OTP screen
      document.getElementById("loginStep1").style.display = "none";
      document.getElementById("loginStepOTP").style.display = "block";

      // Auto-focus the OTP box
      setTimeout(() => document.getElementById("otpInput").focus(), 100);

      // --- NEW: START THE COUNTDOWN TIMER HERE ---
      startOtpTimer(60);
    })
    .withFailureHandler((err) => {
      showLoader(false);
      if (btn) {
        btn.disabled = false;
        btn.innerText = originalText || "Nhận mã qua Email (Email OTP)";
      }
      showAlert(
        t("trainee.err.send_otp_failed") + (err.message || t("common.error_generic")),
        t("common.error"),
      );
    })
    .sendOTP(email);
}

function submitOTP(btnEl) {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  const otp = document.getElementById("otpInput").value.trim();

  // 1. Stop them if the OTP box is invalid!
  if (!/^\d{6}$/.test(otp)) {
    showAlert(
      t("trainee.err.otp_6_digits"),
      t("common.validation_error"),
    );
    return;
  }

  // Optional: Change button text so they know it's loading
  const btn = btnEl || document.querySelector("#loginStepOTP button.btn-success") || document.querySelector("#loginStepOTP button");
  const originalText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Verifying...";

  showLoader(true); // Show loader immediately!

  api.run
    .withSuccessHandler((isValid) => {
      if (isValid) {
        userEmail = email;
        localStorage.setItem("pdc_email", userEmail);

        // Notice we DO NOT hide the loader here.
        // We let the loader spin while it checks the PIN status.
        api.run
          .withSuccessHandler((res) => {
            showLoader(false); // Hide it ONLY when the next popup is ready

            if (!res.hasPin) {
              new bootstrap.Modal(
                document.getElementById("setupPinModal"),
              ).show();
            } else {
              initApp();
            }
          })
          .withFailureHandler((err) => {
            showLoader(false);
            btn.disabled = false;
            btn.innerText = originalText;
            showAlert(
              t("trainee.err.check_profile_status") +
                (err.message || String(err)),
              t("common.error"),
            );
          })
          .checkUserAccessType(userEmail);
      } else {
        showLoader(false); // Only hide if error
        btn.disabled = false;
        btn.innerText = originalText;
        showAlert(t("trainee.err.otp_invalid"), t("common.error"));
      }
    })
    .withFailureHandler((err) => {
      showLoader(false);
      btn.disabled = false;
      btn.innerText = originalText;
      showAlert(
        t("trainee.err.verify_otp_failed") + (err.message || String(err)),
        t("common.error"),
      );
    })
    .verifyOTP(email, otp);
}

let isPinSubmitting = false;
function processPinFirst() {
  const pin = document.getElementById("newPinInput").value;
  if (pin.length < 4) return;
  if (isPinSubmitting) return;

  isPinSubmitting = true;
  const btn = document.querySelector("#setupPinModal button.btn-primary");
  btn.disabled = true;
  btn.innerText = "Saving...";
  showLoader(true); // Show loader immediately on click

  api.run
    .withSuccessHandler(() => {
      isPinSubmitting = false;
      // 1. Hide the modal cleanly
      const modalEl = document.getElementById("setupPinModal");
      const modalInstance = bootstrap.Modal.getInstance(modalEl);
      if (modalInstance) modalInstance.hide();

      // 2. Force remove the dark backdrop
      document.body.classList.remove("modal-open");
      document.body.style = "";
      document
        .querySelectorAll(".modal-backdrop")
        .forEach((b) => b.remove());

      // 3. Boot the app (initApp has its own loader logic)
      initApp();
    })
    .withFailureHandler((err) => {
      isPinSubmitting = false;
      showLoader(false);
      btn.disabled = false;
      btn.innerText = "Save PIN";
      showAlert(
        t("trainee.err.save_pin_failed") + (err.message || String(err)),
        t("common.error"),
      );
    })
    .setTraineePin(userEmail, pin);
}

function submitPin() {
  const email = document.getElementById("emailInput").value;
  const pin = document.getElementById("pinInput").value;

  showLoading(true);
  api.run
    .withSuccessHandler((ok) => {
      showLoading(false);
      if (ok) {
        userEmail = email;
        localStorage.setItem("pdc_email", userEmail);
        initApp();
      } else showAlert(t("common.invalid_pin"), t("common.login_failed"));
    })
    .withFailureHandler((err) => {
      showLoading(false);
      showAlert(
        t("trainee.err.verify_pin_failed") + (err.message || String(err)),
        t("common.error"),
      );
    })
    .verifyPin(email, pin);
}

function updatePin() {
  const pin = document.getElementById("changePinInput").value;
  if (pin.length !== 4 || isNaN(pin))
    return showAlert(t("common.pin_4_digits"), t("common.notice"));

  api.run
    .withSuccessHandler((res) => {
      showToast(t("common.pin_updated"));
      document.getElementById("changePinInput").value = "";
    })
    .setTraineePin(userEmail, pin);
}

function revealTraineeShell() {
  document.documentElement.classList.remove("auth-checking");
  document.getElementById("viewLogin").classList.remove("active");
  document.getElementById("mainNav").style.display = "flex";
  renderPdadminPreviewBanner();
}

function initApp() {
  const urlActionParams = new URLSearchParams(window.location.search);
  const deepAction = String(urlActionParams.get("action") || "").trim().toLowerCase();
  const deepSectionId = String(urlActionParams.get("sectionId") || "").trim();

  showLoader(true); // Show loader while getting profile

  api.run
    .withSuccessHandler((p) => {
      cachedProfile = p;
      if (p?.fullName) {
        localStorage.setItem("pdc_name", p.fullName);
        if (window.initUserMenu) window.initUserMenu();
      }
      fillProfile();

      const pinSection = document.getElementById("pinChangeSection");

      if (p.isNew) {
        showLoader(false);
        revealTraineeShell();
        // --- FIRST LOGIN FLOW (INCOMPLETE PROFILE) ---
        document.getElementById("navItems").classList.add("d-none");
        document
          .getElementById("profileNotice")
          .classList.remove("d-none");
        if (pinSection) pinSection.classList.add("d-none");

        switchView("viewProfile");
        toggleProfile(true);

        // ADD THIS LINE: Silently warm up the cache in the background!
        api.run.preWarmOrgCache();
      } else {
        // --- EXISTING USER FLOW (PROFILE COMPLETE) ---
        document.getElementById("navItems").classList.remove("d-none");
        document.getElementById("profileNotice").classList.add("d-none");
        if (pinSection) pinSection.classList.remove("d-none");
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
        } else if (targetView === "profile") {
          targetView = "";
          switchView("viewProfile", document.getElementById("navProfile"));
        } else if (targetView === "history") {
          targetView = "";
          switchView("viewHistory", document.getElementById("navHistory"));
        } else if (targetView === "active") {
          // 1. If they clicked the ?view=active link
          targetView = ""; // Clear it so it doesn't loop
          switchView("viewActive", document.getElementById("navActive"));
        } else {
          // 2. Normal login or Registration Deep Link
          const activeEl = document.querySelector(".view-pane.active");
          const activeViewId = activeEl ? activeEl.id : "viewLogin";

          if (
            activeViewId === "viewLogin" ||
            activeViewId === "viewProfile"
          ) {
            switchView(
              "viewCatalog",
              document.getElementById("navCatalog"),
            );
          }
        }
      }
    })
    .withFailureHandler((err) => {
      showLoader(false);
      document.documentElement.classList.remove("auth-checking");
      showAlert(
        t("trainee.err.load_profile_failed") + (err.message || String(err)),
        t("common.error"),
      );
      switchView("viewLogin");
      document.getElementById("mainNav").style.display = "none";
    })
    .getTraineeProfile(userEmail);
}

function switchView(id, el) {
  document
    .querySelectorAll(".view-pane")
    .forEach((v) => v.classList.remove("active"));
  document.getElementById(id).classList.add("active");
  if (el) {
    document
      .querySelectorAll(".nav-link")
      .forEach((n) => n.classList.remove("active"));
    el.classList.add("active");
  }

  if (id === "viewCatalog") loadCatalog();
  if (id === "viewHistory") loadHistory();
  // ADD THIS LINE
  if (id === "viewActive") loadActiveSections();
}

let cachedSchools = [];

async function loadSchoolsDropdown(selectedSchoolId, selectedDeptId) {
  try {
    const data = await callCloudflareAction("getSchools", []);
    cachedSchools = data;
    const traineeType = cachedProfile.traineeType || "Industry";
    const filtered =
      traineeType === "Student"
        ? cachedSchools.filter((s) => s.school_office_type === "School")
        : cachedSchools;

    const sel = document.getElementById("profSchool");
    sel.innerHTML =
      '<option value="">Select School / Department...</option>';
    filtered.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.name;
      sel.appendChild(opt);
    });

    if (selectedSchoolId) {
      sel.value = selectedSchoolId;
    }

    if (traineeType === "Student") {
      document.getElementById("field2Eiu").style.display = "block";
      if (selectedSchoolId)
        await loadProgramsDropdown(selectedSchoolId, selectedDeptId);
    } else {
      const selected = cachedSchools.find(
        (s) => s.id === (selectedSchoolId || sel.value),
      );
      const isSchoolType =
        selected && selected.school_office_type === "School";
      document.getElementById("field2Eiu").style.display = isSchoolType
        ? "block"
        : "none";
      if (isSchoolType && selectedSchoolId) {
        await loadProgramsDropdown(selectedSchoolId, selectedDeptId);
      }
    }
  } catch (e) {
    console.error("Error loading schools", e);
  }
}

async function loadProgramsDropdown(schoolId, selectedDeptId) {
  const sel = document.getElementById("profDepartment");
  sel.innerHTML =
    '<option value="">Select Concentration / Major...</option>';
  if (!schoolId) return;
  try {
    const data = await callCloudflareAction("getPrograms", [schoolId]);
    data.forEach((item) => {
      const opt = document.createElement("option");
      opt.value = item.id;
      opt.textContent = item.program_function;
      sel.appendChild(opt);
    });
    if (selectedDeptId) {
      sel.value = selectedDeptId;
    }
  } catch (e) {
    console.error("Error loading programs", e);
  }
}

const bindProfSchoolHandler = () => {
  const profSchool = document.getElementById("profSchool");
  if (profSchool) {
    profSchool.addEventListener("change", function () {
      const traineeType = cachedProfile.traineeType || "Industry";
      const selected = cachedSchools.find((s) => s.id === this.value);
      if (traineeType === "Student") {
        document.getElementById("field2Eiu").style.display = "block";
        loadProgramsDropdown(this.value, "");
      } else {
        const isSchoolType =
          selected && selected.school_office_type === "School";
        document.getElementById("field2Eiu").style.display = isSchoolType
          ? "block"
          : "none";
        document.getElementById("profDepartment").value = "";
        if (isSchoolType) loadProgramsDropdown(this.value, "");
      }
    });
  }
};
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bindProfSchoolHandler, { once: true });
} else {
  bindProfSchoolHandler();
}

function updateOrgStatusPill(isSet, name, isPending) {
  const pill = document.getElementById("profOrgStatusPill");
  const hint = document.getElementById("profOrgHint");
  if (!pill) return;
  if (isSet && name) {
    pill.className = isPending
      ? "badge bg-warning-subtle text-dark border border-warning-subtle"
      : "badge bg-success-subtle text-success border border-success-subtle";
    pill.innerHTML = isPending
      ? `<i class="fas fa-clock me-1"></i> ${escapeHtml(name.length > 20 ? name.substring(0, 18) + "..." : name)} (Pending PD)`
      : `<i class="fas fa-check-circle me-1"></i> Đã chọn`;
    pill.classList.remove("d-none");
    if (hint) hint.classList.add("d-none");
  } else {
    pill.classList.add("d-none");
    if (hint) {
      const orgVal = document.getElementById("profOrg")?.value?.trim();
      hint.classList.toggle("d-none", !orgVal);
    }
  }
}

function fillProfile() {
  const f = document.getElementById("profileForm");
  // THÊM DÒNG NÀY VÀO:
  const emailInput = document.getElementById("profEmail");
  if (emailInput) emailInput.value = userEmail || "";
  f.fullName.value = cachedProfile.fullName || "";
  f.phone.value = cachedProfile.phone || "";
  f.gender.value = cachedProfile.gender || "";

  // Check if the user is internal
  const isEIU =
    userEmail && userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
  if (isEIU) {
    document.getElementById("profOrg").value = INTERNAL_ORG;
    document.getElementById("profOrgId").value = "EIU"; // Or whatever ID EIU uses
    updateOrgStatusPill(true, INTERNAL_ORG, false);
  } else {
    const orgVal = cachedProfile.organization || "";
    let orgIdVal = cachedProfile.organizationId || "";

    // Layer 5: Legacy Profile Auto-Recovery
    if (orgVal && !orgIdVal) {
      const legacySlug = orgVal
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      orgIdVal = legacySlug ? `pd_${legacySlug}` : `pd_legacy_${Date.now()}`;
      cachedProfile.organizationId = orgIdVal;
    }

    document.getElementById("profOrg").value = orgVal;
    document.getElementById("profOrgId").value = orgIdVal;

    if (orgVal && orgIdVal) {
      updateOrgStatusPill(true, orgVal, String(orgIdVal).startsWith("pd_"));
    } else {
      updateOrgStatusPill(false);
    }
  }

  f.position.value = cachedProfile.position || "";

  const asterisk = document.getElementById("deptAsterisk");
  if (asterisk) {
    if (cachedProfile.traineeType === "Staff") {
      asterisk.style.display = "none";
    } else {
      asterisk.style.display = "inline";
    }
  }

  document.getElementById("field1Group").style.display = "block";
  if (isEIU) {
    document.getElementById("field1Eiu").style.display = "block";
    document.getElementById("field1NonEiu").style.display = "none";
    loadSchoolsDropdown(cachedProfile.school, cachedProfile.department);
  } else {
    document.getElementById("field1Eiu").style.display = "none";
    document.getElementById("field1NonEiu").style.display = "block";
    document.getElementById("field2Eiu").style.display = "none";
    document.getElementById("profDeptText").value =
      cachedProfile.department || "";
  }
}

// REWRITE initSearch to use the local memory instead of asking Code.gs
function initSearch(inputID, resultsID) {
  const inp = document.getElementById(inputID);
  const res = document.getElementById(resultsID);
  let timer;
  let currentSearchTerm = ""; // NEW: Keep track of what we are searching

  inp.addEventListener("input", () => {
    document.getElementById("profOrgId").value = "";
    updateOrgStatusPill(false);

    clearTimeout(timer);
    const val = inp.value.trim();
    const hint = document.getElementById("profOrgHint");
    if (hint) hint.classList.toggle("d-none", !val);

    if (val.length < 2) {
      res.style.display = "none";
      currentSearchTerm = "";
      window.__lastOrgSearchResults = [];
      return;
    }

    timer = setTimeout(() => {
      // NEW: If they somehow trigger a search for the exact same word, ignore it
      if (currentSearchTerm === val) return;
      currentSearchTerm = val;

      res.innerHTML = `<div class="result-item text-muted"><i class="fas fa-spinner fa-spin"></i> Connecting to DB...</div>`;
      res.style.display = "block";

      api.run
        .withSuccessHandler((data) => {
          if (data && data.error) {
            res.innerHTML = `<div class="result-item text-danger small" style="line-height: 1.4;">${escapeHtml(data.error)}</div>`;
            currentSearchTerm = ""; // Reset so they can try again
          } else {
            let h = "";
            const note = window.__lastOrgSearchWarning
              ? `<div class="result-item text-warning small" style="line-height:1.4;">${window.__lastOrgSearchWarning}</div>`
              : "";
            if (note) h += note;

            const items = Array.isArray(data) ? data : [];
            window.__lastOrgSearchResults = items;

            if (items.length === 0) {
              h += `<div class="result-item text-muted">No matches found.</div>`;
            } else {
              items.forEach((item) => {
                if (item.name) {
                  let safeName = item.name.replace(/'/g, "\\'");
                  let badge = "";
                  if (item.source === "pending") {
                    if (item.resolved_status === "Verified") {
                      badge = `<span class="badge bg-success ms-2" style="font-size:10px; font-weight:600;">PD</span>`;
                    } else if (item.resolved_status !== "OCE List Updated") {
                      badge = `<span class="badge bg-warning text-dark ms-2" style="font-size:10px; font-weight:600;">PD</span>`;
                    }
                  }
                  h += `<div class="result-item d-flex justify-content-between align-items-center" onclick="selectOrg('${inputID}','${resultsID}','${safeName}', '${item.id}')">
                    <span>${escapeHtml(item.name)}</span>${badge}
                  </div>`;
                }
              });
            }

            const hasExactMatch = items.some(
              (it) => String(it.name || "").trim().toLowerCase() === val.toLowerCase()
            );

            if (!hasExactMatch && val.length >= 2) {
              let safeVal = val.replace(/'/g, "\\'");
              h += `<div class="result-item text-primary fw-semibold" id="useThisNameBtn"
                      onclick="submitCustomOrg('${inputID}','${resultsID}','${safeVal}')"
                      style="cursor:pointer; border-top:1px solid #eee; margin-top:4px; padding-top:8px;">
                      <i class="fas fa-plus-circle me-1"></i> ${t("trainee.disambig.use_name")} "<b>${escapeHtml(val)}</b>"
                    </div>`;
            }

            res.innerHTML = h;
          }
        })
        .searchIndustry(val);
    }, 300);
  });

  document.addEventListener("click", (e) => {
    if (e.target !== inp) res.style.display = "none";
  });
}


async function submitCustomOrg(inpID, resID, name) {
  const btn = document.getElementById("useThisNameBtn");
  if (btn) {
    btn.style.pointerEvents = "none";
    btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> ${t("trainee.disambig.registering")}`;
  }

  try {
    const res = await pdcFetch("/api/trainee/organizations/register-pending", {
      method: "POST",
      body: JSON.stringify({ name })
    });
    if (res && res.success && res.pd_id) {
      selectOrg(inpID, resID, res.name || name, res.pd_id);
      return { success: true, pd_id: res.pd_id, name: res.name || name };
    } else {
      const err = res?.error || t("trainee.disambig.err");
      if (btn) {
        btn.style.pointerEvents = "auto";
        btn.innerHTML = `<span class="text-danger small"><i class="fas fa-exclamation-circle me-1"></i>${escapeHtml(err)}</span>`;
      }
      return { success: false, error: err };
    }
  } catch (err) {
    if (btn) {
      btn.style.pointerEvents = "auto";
      btn.innerHTML = `<span class="text-danger small"><i class="fas fa-exclamation-circle me-1"></i>${escapeHtml(err.message || String(err))}</span>`;
    }
    return { success: false, error: err.message || String(err) };
  }
}

// Update selectOrg to accept and store the orgId
function selectOrg(inpID, resID, val, orgId) {
  document.getElementById(inpID).value = val;
  document.getElementById("profOrgId").value = orgId || ""; // Store ID in hidden field
  const resEl = document.getElementById(resID);
  if (resEl) resEl.style.display = "none";
  const isPending = String(orgId || "").startsWith("pd_");
  updateOrgStatusPill(true, val, isPending);
}

let disambigSelectedChoice = null;

async function openOrgDisambiguationModal(rawName) {
  const typedEl = document.getElementById("disambigTypedText");
  if (typedEl) typedEl.textContent = rawName;
  const container = document.getElementById("disambigCandidatesContainer");
  if (container) {
    container.innerHTML = `<div class="text-center py-3 text-muted"><i class="fas fa-spinner fa-spin me-2"></i>Đang tìm các tổ chức tương tự...</div>`;
  }

  disambigSelectedChoice = null;
  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> ${t("trainee.disambig.confirm")}`;
  }

  const modalEl = document.getElementById("orgDisambiguationModal");
  if (modalEl) modalEl.classList.remove("d-none");

  // Fetch candidate search if last search is empty
  let items = window.__lastOrgSearchResults || [];
  if (!items || items.length === 0) {
    try {
      const fetched = await callCloudflareAction("searchIndustry", [rawName]);
      if (Array.isArray(fetched)) items = fetched;
      window.__lastOrgSearchResults = items;
    } catch (e) {
      console.warn("Disambiguation candidate search error:", e);
    }
  }

  const candidates = (items || []).filter((it) => it && it.name).slice(0, 3);
  let html = "";

  if (candidates.length > 0) {
    candidates.forEach((cand, idx) => {
      const optId = `cand_opt_${idx}`;
      const safeName = String(cand.name).replace(/'/g, "\\'");
      const safeId = String(cand.id).replace(/'/g, "\\'");
      const isOfficial = cand.source === "official" || !String(cand.id).startsWith("pd_");
      const badge = isOfficial
        ? `<span class="badge bg-primary-subtle text-primary border border-primary-subtle" style="font-size:10px; font-weight:700;">HỆ THỐNG CÓ SẴN</span>`
        : `<span class="badge bg-success-subtle text-success border border-success-subtle" style="font-size:10px; font-weight:700;">PENDING PD</span>`;

      html += `
        <div class="option-card" id="${optId}" onclick="selectDisambigCard('${optId}', '${safeId}', '${safeName}', false)" style="border:2px solid #e2e8f0; border-radius:14px; padding:12px 14px; margin-bottom:10px; cursor:pointer; display:flex; align-items:flex-start; gap:12px; transition:all 0.2s; background:#ffffff;">
          <div class="option-radio" style="width:18px; height:18px; border:2px solid #94a3b8; border-radius:50%; margin-top:2px; flex-shrink:0;"></div>
          <div class="flex-grow-1 min-w-0">
            <div class="d-flex justify-content-between align-items-start gap-1">
              <strong class="text-dark d-block text-truncate" style="font-size:13px;">${escapeHtml(cand.name)}</strong>
              ${badge}
            </div>
            <div class="text-muted small mt-1" style="font-size:11px;">
              <i class="fas fa-check-double me-1 text-primary"></i> Trùng khớp với tên trong hệ thống
            </div>
          </div>
        </div>
      `;
    });
  }

  // Always append the New Custom Org card
  const safeRaw = String(rawName).replace(/'/g, "\\'");
  html += `
    <div class="option-card new-org" id="cand_opt_new" onclick="selectDisambigCard('cand_opt_new', 'NEW', '${safeRaw}', true)" style="border:2px dashed #cbd5e1; background:#fafaf9; border-radius:14px; padding:12px 14px; margin-bottom:10px; cursor:pointer; display:flex; align-items:flex-start; gap:12px; transition:all 0.2s;">
      <div class="option-radio" style="width:18px; height:18px; border:2px solid #94a3b8; border-radius:50%; margin-top:2px; flex-shrink:0;"></div>
      <div class="flex-grow-1 min-w-0">
        <div class="d-flex justify-content-between align-items-start gap-1">
          <strong class="text-dark d-block" style="font-size:13px;">
            <i class="fas fa-plus-circle text-warning me-1"></i> Không thuộc các đơn vị trên
          </strong>
          <span class="badge bg-warning-subtle text-dark border border-warning-subtle" style="font-size:10px; font-weight:700;">ĐĂNG KÝ TÊN MỚI</span>
        </div>
        <div class="text-muted small mt-1" style="font-size:11px;">
          Dùng chính xác tên: <b class="text-dark">"${escapeHtml(rawName)}"</b> và gửi xét duyệt.
        </div>
      </div>
    </div>
  `;

  if (container) container.innerHTML = html;
}

function selectDisambigCard(cardId, id, name, isNew) {
  disambigSelectedChoice = { id, name, isNew };
  document.querySelectorAll("#disambigCandidatesContainer .option-card").forEach((el) => {
    el.style.borderColor = el.classList.contains("new-org") ? "#cbd5e1" : "#e2e8f0";
    el.style.background = el.classList.contains("new-org") ? "#fafaf9" : "#ffffff";
    const radio = el.querySelector(".option-radio");
    if (radio) {
      radio.style.borderColor = "#94a3b8";
      radio.style.background = "transparent";
      radio.innerHTML = "";
    }
  });

  const activeCard = document.getElementById(cardId);
  if (activeCard) {
    const isGold = activeCard.classList.contains("new-org");
    activeCard.style.borderColor = isGold ? "#c59b27" : "#003087";
    activeCard.style.background = isGold ? "#fffdf0" : "#f0f4ff";
    const radio = activeCard.querySelector(".option-radio");
    if (radio) {
      radio.style.borderColor = isGold ? "#c59b27" : "#003087";
      radio.style.background = isGold ? "#c59b27" : "#003087";
      radio.innerHTML = '<div style="width:6px; height:6px; background:white; border-radius:50%; margin:auto;"></div>';
    }
  }

  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = false;
    const displayLabel = name.length > 24 ? name.substring(0, 22) + "..." : name;
    confirmBtn.innerHTML = `<i class="fas fa-check-circle me-1"></i> Chọn "${escapeHtml(displayLabel)}" & Tiếp tục`;
  }
}

function closeOrgDisambiguationModal() {
  const modal = document.getElementById("orgDisambiguationModal");
  if (modal) modal.classList.add("d-none");
  const inp = document.getElementById("profOrg");
  if (inp) inp.focus();
}

async function confirmDisambigChoice() {
  if (!disambigSelectedChoice) return;
  const { id, name, isNew } = disambigSelectedChoice;
  const confirmBtn = document.getElementById("disambigConfirmBtn");
  if (confirmBtn) {
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i> Đang xử lý...`;
  }

  if (isNew) {
    await submitCustomOrg("profOrg", "profOrgResults", name);
  } else {
    selectOrg("profOrg", "profOrgResults", name, id);
  }

  closeOrgDisambiguationModal();
  const form = document.getElementById("profileForm");
  if (form && typeof form.requestSubmit === "function") {
    form.requestSubmit();
  } else if (form) {
    form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  }
}

function validateProfileForm() {
  const isEIU =
    userEmail && userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);
  const f = document.getElementById("profileForm");
  const errors = [];

  document
    .querySelectorAll("#profileForm .is-invalid")
    .forEach((el) => el.classList.remove("is-invalid"));
  const existingErr = document.getElementById("profileFormError");
  if (existingErr) existingErr.remove();

  function check(value, elementId, label, focusElementId) {
    if (!value || !String(value).trim()) {
      const el =
        document.getElementById(focusElementId || elementId) ||
        f[elementId];
      if (el) el.classList.add("is-invalid");
      errors.push(label);
    }
  }

  check(f.fullName.value, "fullName", t("trainee.profile.field.full_name"));
  check(f.gender.value, "gender", t("trainee.profile.field.gender"));
  check(f.phone.value, "phone", t("trainee.profile.field.phone"));
  check(f.position.value, "position", t("trainee.profile.field.position"));

  if (!isEIU) {
    check(
      document.getElementById("profOrgId").value,
      "profOrgId",
      t("trainee.err.org_select_hint"),
      "profOrg",
    );
  }

  if (isEIU) {
    check(
      document.getElementById("profSchool").value,
      "profSchool",
      t("trainee.profile.eiu_dept"),
    );
    const majorVisible =
      document.getElementById("field2Eiu").style.display !== "none";
    if (
      majorVisible &&
      (!cachedProfile || cachedProfile.traineeType !== "Staff")
    ) {
      check(
        document.getElementById("profDepartment").value,
        "profDepartment",
        t("trainee.profile.eiu_major"),
      );
    }
  }

  if (errors.length > 0) {
    const div = document.createElement("div");
    div.id = "profileFormError";
    div.className = "alert alert-danger py-2 small mt-2";
    div.textContent = t("trainee.err.fill_required_profile", { fields: errors.join(", ") });
    document.getElementById("saveActions").prepend(div);
    return false;
  }
  return true;
}

let isProfileSubmitting = false;
document.getElementById("profileForm").onsubmit = async (e) => {
  e.preventDefault();
  if (isProfileSubmitting) return;

  const isEIU =
    userEmail && userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN);

  // Check if non-EIU user entered text into profOrg but profOrgId is empty
  if (!isEIU) {
    const rawOrg = (document.getElementById("profOrg")?.value || "").trim();
    const orgId = (document.getElementById("profOrgId")?.value || "").trim();

    if (rawOrg && !orgId) {
      // Unconfirmed organization!
      // First check Tier 1: exact match in last results
      const lastItems = window.__lastOrgSearchResults || [];
      const exact = lastItems.find((it) => 
        String(it.name || "").trim().toLowerCase() === rawOrg.toLowerCase() ||
        String(it.name_gb || "").trim().toLowerCase() === rawOrg.toLowerCase() ||
        String(it.name_vn || "").trim().toLowerCase() === rawOrg.toLowerCase()
      );

      if (exact) {
        selectOrg("profOrg", "profOrgResults", exact.name, exact.id);
      } else {
        // Tier 2 & 3: Open the attractive Disambiguation Card!
        await openOrgDisambiguationModal(rawOrg);
        return;
      }
    }
  }

  if (!validateProfileForm()) return;

  isProfileSubmitting = true;
  const f = e.target;
  const btn = document.getElementById("saveBtn");

  btn.disabled = true;
  btn.innerText = "Saving...";
  showLoader(true);

  const wasNewUser = cachedProfile.isNew;

  let schoolVal = null,
    deptVal = null;
  if (isEIU) {
    schoolVal = document.getElementById("profSchool").value || null;
    deptVal = document.getElementById("profDepartment").value || null;
  } else {
    schoolVal = null;
    deptVal =
      document.getElementById("profDeptText").value.trim() || null;
  }

  const formData = {
    fullName: f.fullName.value,
    phone: f.phone.value,
    gender: f.gender.value,
    organization: document.getElementById("profOrg").value,
    organizationId: document.getElementById("profOrgId").value,
    position: f.position.value,
    school: schoolVal,
    department: deptVal,
  };

  // OPTIMISTIC UPDATE: Write to localStorage override immediately
  ovSet("pdc_ov_profile", formData);

  api.run
    .withSuccessHandler(() => {
      isProfileSubmitting = false;
      showLoader(false); // FIX: Hide loader when done!
      cachedProfile = { ...cachedProfile, ...formData, isNew: false };
      showToast(t("trainee.msg.profile_saved"));

      btn.disabled = false;
      btn.innerText = "Save Changes";

      toggleProfile(false);

      if (wasNewUser) {
        // If they just created their account and clicked the 'Active' link:
        if (targetView === "active") {
          targetView = "";
          switchView("viewActive", document.getElementById("navActive"));
        } else {
          // Otherwise, normal catalog redirect
          switchView(
            "viewCatalog",
            document.getElementById("navCatalog"),
          );
        }
      }
    })
    .withFailureHandler((err) => {
      // ROLLBACK OPTIMISTIC UPDATE
      ovClear("pdc_ov_profile");
      isProfileSubmitting = false;
      showLoader(false);
      if (err?.code === "PDADMIN_PREVIEW_READONLY") {
        showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
      } else {
        showAlert(
          t("trainee.err.save_profile_failed") + (err.message || String(err)),
          t("common.error"),
        );
      }
      btn.disabled = false;
      btn.innerText = "Save Changes";
    })
    .updateTraineeProfile(userEmail, formData);
};

function parseDateString(dateStr) {
  if (!dateStr) return 0;
  const str = String(dateStr).trim();
  // Match DD/MM/YYYY or DD-MM-YYYY
  let match = str.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (match) {
    return new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])).getTime();
  }
  // Match YYYY-MM-DD or YYYY/MM/DD
  match = str.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).getTime();
  }
  const ts = Date.parse(str);
  if (!isNaN(ts)) return ts;
  return 0;
}

// --- CATALOG RENDER ---
function renderCatalog(data) {
  if (Array.isArray(data)) {
    data.sort((a, b) => parseDateString(b.date) - parseDateString(a.date));
  }
  let h = "";

  data.forEach((s) => {
    // 1. Setup our dynamic styling based on the exact status from the backend
    let badgeClass = "bg-secondary"; // Default gray
    let cardOpacity = "1";
    let cursorStyle = "cursor: pointer;";
    let clickAction = "";

    // Override status locally if we just registered successfully in this session
    const ovReg = ovGet(`pdc_ov_reg_${s.id}`);
    if (ovReg) {
      s.status = "Registered";
      s.isRegistered = true;
    }

    // 2. Map the backend statuses to Bootstrap UI
    if (s.status === "Open for registration") {
      badgeClass = "bg-success"; // Green
      clickAction = `onclick="openRegistrationConfirm('${s.id}')"`; // Only click to register if open!
    } else if (s.status === "Registered") {
      badgeClass = "bg-primary"; // Blue
      cardOpacity = "0.8"; // Dim it slightly
      cursorStyle = "cursor: default;"; // Turn off the hand pointer
    } else if (s.status === "Missed") {
      badgeClass = "bg-danger"; // Red
      cardOpacity = "0.7";
      cursorStyle = "cursor: default;";
    } else if (s.status === "Section Full") {
      badgeClass = "bg-warning text-dark"; // Orange
      cardOpacity = "0.75";
      cursorStyle = "cursor: default;";
    } else if (
      s.status.startsWith("Upcoming") ||
      s.status.startsWith("Not Available") ||
      s.status.startsWith("Not Open") ||
      s.status.includes("available for registration")
    ) {
      badgeClass = "bg-info text-dark"; // Informative cyan badge
      cardOpacity = "0.75";
      cursorStyle = "cursor: default;";
    }

    // 3. Build the capacity meter HTML
    let capacityHtml = "";
    if (s.maxParticipants > 0) {
      const pct = Math.min(
        100,
        Math.round((s.currentCount / s.maxParticipants) * 100),
      );
      const barColor =
        pct >= 100
          ? "bg-danger"
          : pct >= 75
            ? "bg-warning"
            : "bg-success";
      capacityHtml = `
    <hr class="my-2" style="opacity: 0.15;">
    <div class="d-flex align-items-center gap-2 small text-muted mt-1">
      <i class="fas fa-users text-secondary"></i>
      <span>Seats:</span>
      <div class="progress flex-grow-1 bg-light" style="height:6px; border-radius:3px;">
        <div id="catalog-progress-${s.id}" class="progress-bar ${barColor}" style="width:${pct}%; border-radius:3px;" data-max="${s.maxParticipants}" data-current="${s.currentCount}"></div>
      </div>
      <span id="catalog-capacity-text-${s.id}" class="fw-semibold text-dark" style="min-width: 45px; text-align: right;">${s.currentCount} / ${s.maxParticipants}</span>
    </div>`;
    }

    // 4. Build the badge HTML
    const statusBadge = `<span id="catalog-badge-${escapeHtml(s.id)}" class="badge ${badgeClass} float-end shadow-sm" style="white-space: normal; line-height: 1.3;">${escapeHtml(s.status)}</span>`;

    // 5. Construct the beautiful Bootstrap card
    h += `<div class="col-md-6">
  <div id="catalog-card-${s.id}" class="card p-3 bg-white shadow-sm section-card" 
       style="${cursorStyle} opacity: ${cardOpacity}; transition: 0.2s;" 
       ${clickAction}>
    ${statusBadge}
          <div class="fw-bold text-dark pe-5">${escapeHtml(s.name)}</div>

          <div class="mt-3">
            <div class="text-muted small mb-2" style="white-space: pre-line;">
              <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(s.date)}
            </div>
            <div class="text-muted small">
              <i class="fas fa-map-marker-alt me-2 text-danger"></i>${escapeHtml(s.venue)}
            </div>
      ${capacityHtml}
    </div>

  </div>
</div>`;
  });

  // Safety check if no courses match the filter
  document.getElementById("catalogList").innerHTML =
    h ||
    '<div class="col-12 text-center text-muted py-4">No courses available at this time.</div>';

  // --- NEW: DEEP LINK AUTO-OPEN LOGIC ---
  if (autoOpenSectionId !== "") {
    // 1. Search the data to see if the requested course exists for this user
    const targetSection = data.find((s) => s.id === autoOpenSectionId);

    if (targetSection) {
      // 2. Check if they are actually allowed to register
      if (targetSection.status === "Open for registration") {
        // Trigger your modal!
        openRegistrationConfirm(autoOpenSectionId);
      } else {
        // If it's closed or they are already registered, let them know gracefully
        showAlert(
          t("trainee.err.section_cannot_open", { status: targetSection.status }),
          t("common.notice"),
        );
      }
    } else {
      showAlert(
        t("trainee.err.section_not_found"),
        t("common.notice"),
      );
    }

    // 3. Clear the variable so it doesn't pop up again if they click "Home"
    autoOpenSectionId = "";
  }
}

function loadCatalog() {
  const listEl = document.getElementById("catalogList");
  if (listEl && !listEl.children.length) {
    listEl.innerHTML = '<div class="col-12 text-center text-muted py-5"><div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>Loading courses...</div>';
  }
  api.run
    .withSuccessHandler((data) => {
      renderCatalog(data);
      observeFadeUps(listEl || document);
    })
    .withFailureHandler((err) => {
      if (listEl) {
        listEl.innerHTML = `<div class="col-12"><div class="alert alert-danger d-flex justify-content-between align-items-center"><span>Failed to load courses: ${escapeHtml(err?.message || "Please try again.")}</span><button type="button" class="btn btn-sm btn-outline-danger" onclick="loadCatalog()">Retry</button></div></div>`;
      }
    })
    .getSections(userEmail);
}

// --- 2. OPEN REGISTRATION CONFIRMATION SCREEN ---
function openRegistrationConfirm(sectionId) {
  // GUARD: Profile must be complete before registration
  if (cachedProfile && cachedProfile.isNew) {
    showToast(
      t("trainee.err.complete_profile_first"),
      "error",
    );
    switchView("viewProfile", document.getElementById("navProfile"));
    return;
  }

  // 1. Swap Views using your actual IDs
  document.getElementById("viewCatalog").classList.remove("active");
  document.getElementById("viewReg").classList.add("active");

  const container = document.getElementById("confirmDetailsContainer");
  container.innerHTML = `
<div class="text-center my-5">
  <i class="fas fa-spinner fa-spin fa-2x text-primary mb-3"></i>
  <p class="text-muted">Loading section details...</p>
</div>`;

  // 2. Ask backend for the data
  api.run
    .withSuccessHandler((data) => {
      if (data.error) {
        container.innerHTML = `<div class="alert alert-danger">${escapeHtml(data.error)}</div>
                         <button class="btn btn-outline-secondary w-100 mt-2" onclick="goBackToCatalog()">Back to Catalog</button>`;
        return;
      }

      // 3. Build the beautiful summary card
      container.innerHTML = `
  <div class="card shadow-sm border-0 mb-4">
    <div class="card-header bg-primary text-white">
      <h5 class="mb-0">Registration Summary</h5>
    </div>
    <div class="card-body">
      <h5 class="text-dark mb-1">${escapeHtml(data.nameEn)}</h5>
            <h6 class="text-muted mb-3">${escapeHtml(data.nameVn)}</h6>

            <ul class="list-group list-group-flush">
              <li class="list-group-item px-0"><strong>Section Number:</strong> <span class="float-end">${escapeHtml(data.sectionNumber)}</span></li>
              <li class="list-group-item px-0"><strong>Course:</strong> <span class="float-end text-end" style="max-width: 60%;">${escapeHtml(data.courseName)}</span></li>

              <li class="list-group-item px-0"><strong>Date:</strong> <span class="float-end text-end">${escapeHtml(String(data.date || "")).replace(/,/g, "<br>").replace(/\n/g, "<br>")}</span></li>

              <li class="list-group-item px-0"><strong>Venue:</strong> <span class="float-end">${escapeHtml(data.venue)}</span></li>
              <li class="list-group-item px-0"><strong>Room:</strong> <span class="float-end">${escapeHtml(data.roomTitle)}</span></li>
              <li class="list-group-item px-0"><strong>Trainee Type:</strong> <span class="float-end">${escapeHtml(data.traineeType)}</span></li>
              <li class="list-group-item px-0"><strong>Section Type:</strong> <span class="float-end">${escapeHtml(data.sectionType)}</span></li>
              <li class="list-group-item px-0"><strong>Status:</strong> <span class="float-end badge bg-info text-dark">${escapeHtml(data.status)}</span></li>
              <li class="list-group-item px-0"><strong>BD In-charge:</strong> <span class="float-end">${escapeHtml(data.bdIncharge)}</span></li>
      </ul>
    </div>
  </div>
  
  <button class="btn btn-success w-100 py-2 mb-2" onclick="finalizeRegistration('${data.sectionId}', this)">
    <i class="fas fa-check-circle me-2"></i> Confirm Registration
  </button>
  <button class="btn btn-light border w-100 py-2 text-muted" onclick="goBackToCatalog()">
    Cancel
  </button>
`;
    })
    .getSectionDetails(sectionId);
}

// --- 3. SUBMIT REGISTRATION ---
// --- 3. SUBMIT REGISTRATION (OPTIMISTIC) ---
function finalizeRegistration(sectionId, btnElement) {
  // 1. Optimistic Update: Save to localStorage override immediately
  ovSet(`pdc_ov_reg_${sectionId}`);

  // 2. Optimistic Update: Update DOM elements immediately
  const card = document.getElementById(`catalog-card-${sectionId}`);
  const badge = document.getElementById(`catalog-badge-${sectionId}`);
  if (card && badge) {
    card.dataset.oldOnclick = card.getAttribute("onclick") || "";
    card.removeAttribute("onclick");
    card.style.cursor = "default";
    card.style.opacity = "0.8";

    badge.dataset.oldClass = badge.className;
    badge.dataset.oldText = badge.innerText;
    badge.className = "badge bg-primary float-end shadow-sm";
    badge.innerText = "Registered";
  }

  const capacityText = document.getElementById(`catalog-capacity-text-${sectionId}`);
  const progressBar = document.getElementById(`catalog-progress-${sectionId}`);
  if (capacityText && progressBar) {
    const max = parseInt(progressBar.dataset.max) || 0;
    let current = parseInt(progressBar.dataset.current) || 0;
    current += 1;
    capacityText.innerText = `${current} / ${max}`;
    progressBar.dataset.current = current;
    const pct = Math.min(100, Math.round((current / max) * 100));
    progressBar.style.width = `${pct}%`;
    const barColor = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-success";
    progressBar.className = `progress-bar ${barColor}`;
  }

  // 3. Provide immediate feedback and redirect
  showToast(t("trainee.msg.reg_requested"), "info");
  switchView("viewCatalog", document.getElementById("navCatalog"));

  // 4. Fire POST to server in background
  api.run
    .withSuccessHandler((res) => {
      const status =
        typeof res === "object" && res !== null ? res.status : res;
      const message =
        typeof res === "object" && res !== null ? res.message : null;

      if (status === "Success" || status === "Already Registered") {
        showToast(
          status === "Success"
            ? t("trainee.msg.reg_confirmed")
            : t("trainee.msg.already_registered"),
          "success",
        );
        // Server success, leave localStorage override intact (self-heals in 45s)
      } else if (status === "Forbidden") {
        rollbackRegistration(
          sectionId,
          message || t("trainee.err.complete_profile_first"),
        );
        switchView("viewProfile", document.getElementById("navProfile"));
      } else if (status === "Section Full") {
        rollbackRegistration(
          sectionId,
          message || t("trainee.err.reg_full"),
        );
      } else {
        rollbackRegistration(
          sectionId,
          message || t("trainee.err.reg_failed"),
        );
      }
    })
    .withFailureHandler((err) => {
      rollbackRegistration(
        sectionId,
        err.message || t("trainee.err.reg_network_failed"),
      );
    })
    .handleRegistration({ email: userEmail, sectionId: sectionId });
}

function rollbackRegistration(sectionId, errorMsg) {
  // Revert local storage
  ovClear(`pdc_ov_reg_${sectionId}`);

  // Revert DOM
  const card = document.getElementById(`catalog-card-${sectionId}`);
  const badge = document.getElementById(`catalog-badge-${sectionId}`);
  if (card && badge) {
    if (card.dataset.oldOnclick)
      card.setAttribute("onclick", card.dataset.oldOnclick);
    card.style.cursor = "pointer";
    card.style.opacity = "1";

    if (badge.dataset.oldClass) badge.className = badge.dataset.oldClass;
    if (badge.dataset.oldText) badge.innerText = badge.dataset.oldText;
  }

  const capacityText = document.getElementById(`catalog-capacity-text-${sectionId}`);
  const progressBar = document.getElementById(`catalog-progress-${sectionId}`);
  if (capacityText && progressBar) {
    const max = parseInt(progressBar.dataset.max) || 0;
    let current = Math.max(0, (parseInt(progressBar.dataset.current) || 1) - 1);
    capacityText.innerText = `${current} / ${max}`;
    progressBar.dataset.current = current;
    const pct = Math.min(100, Math.round((current / max) * 100));
    progressBar.style.width = `${pct}%`;
    const barColor = pct >= 100 ? "bg-danger" : pct >= 75 ? "bg-warning" : "bg-success";
    progressBar.className = `progress-bar ${barColor}`;
  }

  showToast(errorMsg, "error");
}

// --- 4. UTILITIES ---
function goBackToCatalog() {
  switchView("viewCatalog", document.getElementById("navCatalog"));
}

function toggleProfile(on) {
  const f = document.getElementById("profileForm");
  const elements = f.querySelectorAll("input:not(#profEmail), select");
  elements.forEach((el) => (el.disabled = !on));

  const orgInput = document.getElementById("profOrg");
  if (userEmail && userEmail.toLowerCase().endsWith(INTERNAL_DOMAIN)) {
    orgInput.disabled = true;
  } else {
    orgInput.disabled = !on;
  }

  if (on && cachedProfile && cachedProfile.traineeType === "Student") {
    f.position.disabled = true;
  }

  document.getElementById("editBtn").classList.toggle("d-none", on);
  document.getElementById("saveActions").classList.toggle("d-none", !on);

  // --- ADDED FIX: Keep PIN fields enabled at all times ---
  const pinIds = ["changePinInput"]; // Fixed to match your exact HTML ID!
  pinIds.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = false;
  });
}

function cancelProfileEdit() {
  document
    .querySelectorAll("#profileForm .is-invalid")
    .forEach((el) => el.classList.remove("is-invalid"));
  const err = document.getElementById("profileFormError");
  if (err) err.remove();
  fillProfile();
  if (cachedProfile && cachedProfile.isNew) {
    toggleProfile(true);
  } else {
    toggleProfile(false);
  }
}

function renderHistoryList(data) {
  const historyEl = document.getElementById("historyList");
  if (!historyEl) return;
  if (Array.isArray(data)) {
    data.sort((a, b) => {
      const aVal = Number(a.checkinEndTimestamp) || parseDateString(a.dateStart || a.sectionDate || a.registeredAt);
      const bVal = Number(b.checkinEndTimestamp) || parseDateString(b.dateStart || b.sectionDate || b.registeredAt);
      return bVal - aVal;
    });
  }
  cachedHistory = Array.isArray(data) ? data : [];
  let h = "";
  cachedHistory.forEach((i) => {
    const sectionId = i.sectionId || i.id || "";
    const certBadge =
      i.certIssued && i.certIssued.toString().trim() !== ""
        ? `<span class="badge bg-warning text-dark float-end"><i class="fas fa-certificate"></i> Certified</span>`
        : "";
    h += `<div class="card p-3 mb-3 shadow-sm border-0 section-card" style="border-left: 5px solid #0056b3; cursor: pointer;" onclick="openHistoryDetail('${escapeHtml(sectionId)}')">
      ${certBadge}
      <div class="fw-bold text-dark mb-2 pe-5">${escapeHtml(i.sectionNameEn)}</div>
      <div class="text-muted small mb-2" style="white-space: pre-line;">
        <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(i.sectionDate)}
      </div>
      <div class="text-muted small">
        <i class="fas fa-user-check me-2 text-success"></i>Check-in: <span class="fw-bold">${escapeHtml(i.checkin)}</span>
      </div>
    </div>`;
  });
  historyEl.innerHTML = h || '<div class="text-center text-muted py-4">No records.</div>';
  observeFadeUps(historyEl);
}

function loadHistory() {
  const historyEl = document.getElementById("historyList");
  if (Array.isArray(cachedHistory) && cachedHistory.length > 0) {
    renderHistoryList(cachedHistory);
  } else if (historyEl && !historyEl.children.length) {
    historyEl.innerHTML = '<div class="text-center text-muted py-5"><div class="spinner-border spinner-border-sm text-primary me-2" role="status"></div>Loading history...</div>';
  }
  api.run
    .withSuccessHandler((data) => {
      renderHistoryList(data);
    })
    .withFailureHandler((err) => {
      if (historyEl && (!Array.isArray(cachedHistory) || cachedHistory.length === 0)) {
        historyEl.innerHTML = `<div class="alert alert-danger d-flex justify-content-between align-items-center"><span>Failed to load history: ${escapeHtml(err?.message || "Please try again.")}</span><button type="button" class="btn btn-sm btn-outline-danger" onclick="loadHistory()">Retry</button></div>`;
      }
    })
    .getLearningHistory(userEmail);
}

function openHistoryDetail(sectionId) {
  if (!sectionId) return showAlert(t("trainee.err.missing_section_id"), t("common.error"));

  // Look up the personal progress from our cache
  const userProgress =
    cachedHistory.find((h) => h.sectionId === sectionId) || {};

  document.getElementById("viewHistory").classList.remove("active");
  document.getElementById("viewHistoryDetail").classList.add("active");

  const container = document.getElementById("historyDetailsContainer");
  container.innerHTML = `
<div class="text-center my-5">
  <i class="fas fa-spinner fa-spin fa-2x text-primary mb-3"></i>
  <p class="text-muted">Loading complete details...</p>
</div>`;

  api.run
    .withSuccessHandler((data) => {
      if (data.error) {
        container.innerHTML = `<div class="alert alert-danger">${data.error}</div>
                         <button class="btn btn-outline-secondary w-100 mt-2" onclick="goBackToHistory()">Back</button>`;
        return;
      }

      // Handle the certificate display (make it a clickable link if it's a Drive/Web URL)
      let certDisplay = '<span class="text-muted">Pending</span>';
      if (
        userProgress.certIssued &&
        userProgress.certIssued.toString().trim() !== ""
      ) {
        const safeCertUrl = safeHttpUrl(userProgress.certIssued);
              if (safeCertUrl) {
                certDisplay = `<a href="${escapeHtml(safeCertUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-warning"><i class="fas fa-download"></i> View Certificate</a>`;
              } else {
                certDisplay = `<span class="badge bg-success">${escapeHtml(userProgress.certIssued)}</span>`;
              }
      }

      container.innerHTML = `
  <h6 class="mb-2 text-primary fw-bold">Course Details</h6>
  <div class="card shadow-sm border-0 mb-3">
    <div class="card-body py-2">
      <h5 class="text-dark mb-1 mt-2">${escapeHtml(data.nameEn)}</h5>
            <h6 class="text-muted mb-3">${escapeHtml(data.nameVn)}</h6>
            <ul class="list-group list-group-flush">
              <li class="list-group-item px-0 py-1 border-0"><small><strong>Date:</strong> <span class="float-end text-end" style="white-space: pre-line;">${escapeHtml(data.date)}</span></small></li>
              <li class="list-group-item px-0 py-1 border-0"><small><strong>Venue:</strong> <span class="float-end">${escapeHtml(data.venue)}</span></small></li>
              <li class="list-group-item px-0 py-1 border-0"><small><strong>Room:</strong> <span class="float-end">${escapeHtml(data.roomTitle)}</span></small></li>
              <li class="list-group-item px-0 py-1 border-0"><small><strong>Status:</strong> <span class="float-end badge bg-info text-dark">${escapeHtml(data.status)}</span></small></li>
            </ul>
          </div>
        </div>

        <h6 class="mb-2 mt-4 text-success fw-bold">My Learning Progress</h6>
        <div class="card shadow-sm border-0 mb-4" style="border-left: 4px solid #198754 !important;">
          <ul class="list-group list-group-flush">
            <li class="list-group-item px-3 py-2 text-muted"><small><strong>Registered:</strong> <span class="float-end">${escapeHtml(userProgress.registeredAt || "N/A")}</span></small></li>
            <li class="list-group-item px-3 py-2"><strong>Check-in Completion:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.checkin || "0%")}</span></li>
            <li class="list-group-item px-3 py-2"><strong>Assessment Score:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.assessment || "0%")}</span></li>
            <li class="list-group-item px-3 py-2"><strong>Feedback Given:</strong> <span class="float-end fw-bold">${escapeHtml(userProgress.feedback || "0%")}</span></li>
      <li class="list-group-item px-3 py-3 bg-light"><strong>Certificate:</strong> <span class="float-end">${certDisplay}</span></li>
    </ul>
  </div>
  
  <button class="btn btn-light border shadow-sm w-100 py-2 text-dark fw-bold" onclick="goBackToHistory()">
    <i class="fas fa-arrow-left me-2"></i> Back to History
  </button>
`;
    })
    .getSectionDetails(sectionId);
}

// Helper to go back to the history list
function goBackToHistory() {
  document.getElementById("viewHistoryDetail").classList.remove("active");
  document.getElementById("viewHistory").classList.add("active");
}

function logout() {
  clearSessionToken();
  location.reload();
}

// --- ACTIVE SECTION & CHECK-IN LOGIC ---

let cachedActiveSections = null;

function handleUniversalCheckinAction({ deferReveal = false } = {}) {
  const container = document.getElementById("activeList");
  if (!deferReveal) {
    switchView("viewActive", document.getElementById("navActive"));
    if (container) {
      container.innerHTML =
        `<div class="col-12 text-center text-muted py-4"><i class="fas fa-spinner fa-spin me-2"></i>${t("trainee.checkin.checking")}</div>`;
    }
  }
  api.run
    .withSuccessHandler((sections) => {
      cachedActiveSections = Array.isArray(sections) ? sections : [];
      if (cachedActiveSections.length === 1) {
        const only = cachedActiveSections[0];
        showActiveSectionDetails(only.sectionId, only.courseName);
        if (deferReveal) {
          showLoader(false);
          revealTraineeShell();
        }
        return;
      }
      if (deferReveal) {
        showLoader(false);
        revealTraineeShell();
        switchView("viewActive", document.getElementById("navActive"));
      }
      if (cachedActiveSections.length > 1) {
        loadActiveSections();
        if (container) {
          const banner = document.createElement("div");
          banner.className = "col-12";
          banner.innerHTML = `<div class="alert alert-info mb-2">
            <strong>${t("trainee.checkin.select_class")}</strong>
            Bạn đang có ${cachedActiveSections.length} lớp học đang hoạt động bên dưới.
          </div>`;
          container.prepend(banner);
        }
        return;
      }
      if (container) {
        container.innerHTML = `<div class="col-12">
          <div class="card p-4 text-center border-0 shadow-sm">
            <h5 class="fw-bold mb-2">${t("trainee.checkin.no_active")}</h5>
            <p class="small text-muted mb-3">
              Bạn chưa có lớp học nào đang mở điểm danh.<br />
              <span class="en">You currently have no active registered classes for check-in.</span>
            </p>
            <div class="d-flex justify-content-center gap-2 flex-wrap">
              <button type="button" class="btn btn-primary btn-sm" onclick="switchView('viewCatalog', document.getElementById('navCatalog'))">
                <i class="fas fa-book-open me-1"></i>${t("trainee.checkin.go_catalog")}
              </button>
              <button type="button" class="btn btn-outline-secondary btn-sm" onclick="switchView('viewHistory', document.getElementById('navHistory'))">
                <i class="fas fa-history me-1"></i>${t("trainee.checkin.go_history")}
              </button>
            </div>
          </div>
        </div>`;
      }
    })
    .withFailureHandler((err) => {
      if (deferReveal) {
        showLoader(false);
        revealTraineeShell();
        switchView("viewActive", document.getElementById("navActive"));
      }
      if (container) {
        container.innerHTML = `<div class="col-12"><div class="alert alert-danger">${escapeHtml(err?.message || "Failed to load active classes.")}</div></div>`;
      }
    })
    .getActiveSections(userEmail);
}

function loadActiveSections() {
  const container = document.getElementById("activeList");

  const render = (sections) => {
    if (Array.isArray(sections)) {
      sections.sort((a, b) => parseDateString(b.date) - parseDateString(a.date));
    }
    let html = "";
    sections.forEach((s) => {
      html += `
    <div class="col-md-6">
      <div class="card p-3 shadow-sm border-0 section-card" style="border-left: 5px solid #198754; cursor: pointer;" onclick="showActiveSectionDetails('${escapeHtml(s.sectionId)}')">

              <div class="fw-bold text-dark mb-2">${escapeHtml(s.courseName)}</div>

              <div class="text-muted small mb-2" style="white-space: pre-line;">
                <i class="far fa-calendar-alt me-2 text-primary"></i>${escapeHtml(s.date)}
              </div>

              <div class="text-muted small mb-3">
                <i class="fas fa-info-circle me-2 text-info"></i>Status: <span class="badge bg-light text-dark shadow-sm">${escapeHtml(s.status)}</span>
              </div>
        
        <div class="text-primary small fw-bold mt-2 border-top pt-2">
          View Section Details <i class="fas fa-arrow-right float-end mt-1"></i>
        </div>
        
      </div>
    </div>`;
    });
    container.innerHTML =
      html ||
      '<div class="col-12 text-center py-5">No active courses found.</div>';
  };

  if (cachedActiveSections) {
    render(cachedActiveSections);
    // Silently refresh in background
    api.run
      .withSuccessHandler((sections) => {
        cachedActiveSections = sections;
        render(sections);
      })
      .getActiveSections(userEmail);
  } else {
    container.innerHTML =
      '<div class="col-12 text-center text-muted"><i class="fas fa-spinner fa-spin"></i> Checking your courses...</div>';
    api.run
      .withSuccessHandler((sections) => {
        cachedActiveSections = sections;
        render(sections);
      })
      .getActiveSections(userEmail);
  }
}

// NEW: This function builds the check-in page for the selected course
function showActiveSectionDetails(sectionId, courseName) {
  currentActiveSectionId = sectionId;
  const resolvedCourseName = courseName || (Array.isArray(cachedActiveSections) ? cachedActiveSections.find((item) => item.sectionId === sectionId)?.courseName : "") || "Course";
  // Switch to the new detail view
  document
    .querySelectorAll(".view-pane")
    .forEach((v) => v.classList.remove("active"));
  document.getElementById("viewActiveDetail").classList.add("active");

  const container = document.getElementById("activeDetailsContainer");

  // Draw the UI container for the check-in slots AND the new Forms button
  container.innerHTML = `
<h5 class="fw-bold mb-3 text-dark">${escapeHtml(resolvedCourseName)}</h5>

<div class="card mt-2 mb-3 border-0 shadow-sm" style="border-radius: 16px;">
  <div class="card-header bg-white fw-bold d-flex align-items-center justify-content-between gap-2" style="border-radius: 16px 16px 0 0; border-bottom: 2px solid #f8f9fa;">
    <span><i class="fas fa-calendar-check text-primary me-2"></i> Attendance Check-in</span>
    <button type="button" id="btnRefreshCheckinIp" class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="refreshCheckinIpStatus(this)">
      <i class="fas fa-sync-alt me-1"></i><span>${escapeHtml(t("trainee.checkin.refresh_ip"))}</span>
    </button>
  </div>
  <div id="checkinWifiStatus" class="px-3 py-2 border-bottom small d-none"></div>
  <div class="card-body p-0">
    <div id="checkinSlotsContainer" class="p-4 text-center text-muted">
      <div class="spinner-border spinner-border-sm text-primary" role="status"></div> 
      <span class="ms-2">Loading slots...</span>
    </div>
  </div>
</div>

<button class="btn btn-info text-white border-0 shadow-sm w-100 py-2 fw-bold mb-3" style="border-radius: 10px;" onclick="viewActiveForms('${sectionId}')">
  <i class="fas fa-clipboard-list me-2"></i> View Active Forms
</button>

<button class="btn btn-light border shadow-sm w-100 py-2 text-dark fw-bold" style="border-radius: 10px;" onclick="switchView('viewActive', document.getElementById('navActive'))">
  <i class="fas fa-arrow-left me-2"></i> Back to Active Courses
</button>
    `;

  // Trigger the backend to fetch the slots
  loadCheckinSlots(sectionId);
}

// --- NEW CHECK-IN LOGIC ---
let currentActiveSectionId = null;
let pendingCheckinSlotId = null;
let checkinModalInstance = null;
let currentSectionCanBypassCode = false;
let currentSectionBypassReason = null;
let currentSectionBypassEligible = false;
let currentSectionDetectedIp = "";

function renderCheckinWifiStatus() {
  const statusEl = document.getElementById("checkinWifiStatus");
  const refreshBtn = document.getElementById("btnRefreshCheckinIp");
  const showWifiUi = Boolean(
    currentSectionCanBypassCode ||
    (currentSectionBypassEligible && currentSectionBypassReason !== "section_not_eligible")
  );
  if (refreshBtn) {
    refreshBtn.classList.toggle("d-none", !showWifiUi);
  }
  if (!statusEl) return;

  const ipBadgeHtml = currentSectionDetectedIp
    ? `<span id="checkinDetectedIpBadge" class="badge bg-white text-dark border font-monospace">IP: ${escapeHtml(currentSectionDetectedIp)}</span>`
    : "";

  if (currentSectionCanBypassCode) {
    statusEl.className = "px-3 py-2 border-bottom small bg-success-subtle text-success fw-semibold d-flex flex-wrap align-items-center justify-content-between gap-2";
    statusEl.innerHTML = `<span><i class="fas fa-wifi me-1"></i>${escapeHtml(t("trainee.checkin.wifi_ready"))}</span>${ipBadgeHtml}`;
  } else if (showWifiUi) {
    let reasonMsg = t("trainee.checkin.wifi_code_required");
    if (currentSectionBypassReason === "ip_unavailable") {
      reasonMsg = t("trainee.checkin.wifi_ip_unavailable");
    } else if (currentSectionBypassReason === "whitelist_empty") {
      reasonMsg = t("trainee.checkin.wifi_not_configured");
    }
    statusEl.className = "px-3 py-2 border-bottom small bg-light text-muted d-flex flex-wrap align-items-center justify-content-between gap-2";
    statusEl.innerHTML = `<span><i class="fas fa-key me-1"></i>${escapeHtml(reasonMsg)}</span>${ipBadgeHtml}`;
  } else {
    statusEl.className = "px-3 py-2 border-bottom small d-none";
    statusEl.textContent = "";
  }
}

function refreshCheckinIpStatus(btn) {
  const sectionId = document.getElementById("activeSectionId")?.value || currentActiveSectionId || "";
  if (!sectionId) return;
  const iconEl = btn?.querySelector?.("i");
  if (btn) btn.disabled = true;
  if (iconEl) iconEl.classList.add("fa-spin");
  loadCheckinSlots(sectionId, true, (succeeded) => {
    if (btn) btn.disabled = false;
    if (iconEl) iconEl.classList.remove("fa-spin");
    if (succeeded) {
      showToast(t("trainee.checkin.ip_refreshed"), "info");
    }
  });
}

// 1. Fetch filtered data from the backend
function loadCheckinSlots(sectionId, bypassCache = false, onDone = null) {
  currentActiveSectionId = sectionId;
  const activeSecEl = document.getElementById("activeSectionId");
  if (activeSecEl) activeSecEl.value = sectionId;
  const container = document.getElementById("checkinSlotsContainer");

  if (container) {
    container.innerHTML =
      '<div class="p-4 text-center text-muted"><div class="spinner-border spinner-border-sm text-primary"></div><span class="ms-2">Loading slots...</span></div>';
  }

  // Call the new FAST backend function, passing the sectionId
  api.run
    .withSuccessHandler((rawStringData) => {
      try {
        processDataAppSide(rawStringData, sectionId);
        if (typeof onDone === "function") onDone(true);
      } catch (err) {
        if (typeof onDone === "function") onDone(false);
        throw err;
      }
    })
    .withFailureHandler((err) => {
      if (container)
        container.innerHTML = `<div class="p-4 text-danger"><i class="fas fa-exclamation-triangle"></i> ${err.message}</div>`;
      if (typeof onDone === "function") onDone(false);
    })
    .fetchCheckinDataForSection(sectionId, bypassCache);
}

// 2. Process data entirely App Side (Frontend)
function processDataAppSide(rawStringData, sectionId) {
  if (!rawStringData) {
    currentSectionCanBypassCode = false;
    currentSectionBypassReason = null;
    currentSectionBypassEligible = false;
    currentSectionDetectedIp = "";
    renderCheckinWifiStatus();
    renderSlotsUI([]);
    return;
  }

  const parsedDatabaseObject = JSON.parse(rawStringData);
  currentSectionCanBypassCode = Boolean(parsedDatabaseObject.canBypassCode);
  currentSectionBypassReason = parsedDatabaseObject.bypassReason || null;
  currentSectionBypassEligible = Boolean(parsedDatabaseObject.sectionBypassEligible || parsedDatabaseObject.canBypassCode);
  currentSectionDetectedIp = String(parsedDatabaseObject.clientIp || "").trim();
  renderCheckinWifiStatus();
  const plansArray = parsedDatabaseObject.plans;
  const logsArray = parsedDatabaseObject.logs;

  const targetEmail = userEmail.toLowerCase().trim();

  if (plansArray.length === 0) {
    renderSlotsUI([]);
    return;
  }

  const checkedInSlotIds = new Set();
  logsArray.forEach((row) => {
    const rTraineeId = String(row["trainee id"] || "")
      .toLowerCase()
      .trim();
    if (rTraineeId === targetEmail) {
      checkedInSlotIds.add(String(row["checkin slot id"]).trim());
    }
  });

  // Merge local overrides so optimistic updates survive every re-render.
  // Use the generic ovGet helper
  plansArray.forEach((p) => {
    const sid = String(p["checkin slot id"]).trim();
    if (ovGet(`pdc_ov_ci_${sectionId}_${sid}`)) {
      checkedInSlotIds.add(sid);
    }
  });

  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  const todayStr = `${yyyy}-${mm}-${dd}`;
  const currentTimeStr = now.toTimeString().split(" ")[0];

  const uiSlots = plansArray.map((row) => {
    const slotId = String(row["checkin slot id"]).trim();
    const type = String(
      row["checkin type"] || "Flexible Check-In",
    ).trim();

    const rawDate = row["checkin date"];
    const rawFrom = row["checkin valid from"];
    const rawTo = row["checkin valid to"];

    let slotDateStr = "";
    let displayDate = "";

    if (rawDate && String(rawDate).trim() !== "") {
      const strVal = String(rawDate).trim();
      if (strVal.match(/^\d{4}-\d{2}-\d{2}/)) {
        const datePart = strVal.substring(0, 10);
        const parts = datePart.split("-");
        slotDateStr = datePart;
        displayDate = `${parts[2]}/${parts[1]}/${parts[0]}`;
      } else if (strVal.match(/^\d{1,2}\/\d{1,2}\/\d{4}/)) {
        const datePart = strVal.split(" ")[0];
        const parts = datePart.split("/");
        const d = parts[0].padStart(2, "0");
        const m = parts[1].padStart(2, "0");
        const y = parts[2];
        slotDateStr = `${y}-${m}-${d}`;
        displayDate = `${d}/${m}/${y}`;
      } else {
        const d = new Date(strVal);
        if (!isNaN(d.getTime())) {
          const day = String(d.getDate()).padStart(2, "0");
          const month = String(d.getMonth() + 1).padStart(2, "0");
          const year = d.getFullYear();
          slotDateStr = `${year}-${month}-${day}`;
          displayDate = `${day}/${month}/${year}`;
        }
      }
    }

    function extractTime(raw) {
      if (!raw) return null;
      const str = String(raw).trim();

      // Handle plain HH:MM or HH:MM:SS strings first
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(str)) {
        return str.length === 5 ? str + ":00" : str;
      }

      // Try standard Date parsing for ISO formats (like 2026-08-03T01:30:00.000Z)
      const d = new Date(str);
      if (!isNaN(d.getTime())) {
        return d.toTimeString().split(" ")[0]; // returns HH:MM:SS in local timezone
      }

      // Fallback for custom YYYY-MM-DD HH:MM:SS
      if (str.match(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)) {
        return str.split(" ")[1];
      }

      // Final fallback if it just contains a colon but isn't parsed by the above
      if (str.includes(":")) {
        // If it's an ISO string that failed Date parsing for some reason, split by T
        if (str.includes("T")) {
          const timePart = str.split("T")[1].split(".")[0].split("Z")[0];
          return timePart;
        }
        return str;
      }

      return null;
    }

    const fromTime = extractTime(rawFrom) || "00:00:00";
    const toTime = extractTime(rawTo) || "23:59:59";

    let status = "Pending";
    if (checkedInSlotIds.has(slotId)) {
      status = "Checked";
    } else {
      if (slotDateStr && slotDateStr < todayStr) {
        status = "Missed";
      } else if (slotDateStr === todayStr) {
        if (type === "Scheduled Check-In" && currentTimeStr > toTime) {
          status = "Missed";
        }
      }
    }

    return {
      slotId: slotId,
      date: displayDate || "No Date",
      // We include these two hidden fields specifically for sorting
      sortDate: slotDateStr || "9999-12-31",
      sortTime: fromTime,
      type: type,
      timeWindow:
        type === "Scheduled Check-In"
          ? `${fromTime.slice(0, 5)} - ${toTime.slice(0, 5)}`
          : "All Day",
      status: status,
      isClickable:
        status === "Pending" &&
        slotDateStr === todayStr &&
        (type === "Flexible Check-In" ||
          (currentTimeStr >= fromTime && currentTimeStr <= toTime)),
    };
  });

  // --- 🚀 NEW: SORTING LOGIC ---
  uiSlots.sort((a, b) => {
    // Sort by Date first
    if (a.sortDate < b.sortDate) return -1;
    if (a.sortDate > b.sortDate) return 1;
    // If dates are the same, sort by Start Time
    if (a.sortTime < b.sortTime) return -1;
    if (a.sortTime > b.sortTime) return 1;
    return 0;
  });

  renderSlotsUI(uiSlots);
}

function renderSlotsUI(slots) {
  const container = document.getElementById("checkinSlotsContainer");
  if (!container) return;

  if (!slots || slots.length === 0) {
    container.innerHTML =
      '<div class="p-3 text-center text-muted">No check-in slots scheduled for this course.</div>';
    return;
  }

  let html = '<ul class="list-group list-group-flush">';
  slots.forEach((slot) => {
    let badgeHtml =
      slot.status === "Checked"
        ? '<span class="badge bg-success"><i class="fas fa-check"></i> Checked</span>'
        : slot.status === "Missed"
          ? '<span class="badge bg-danger"><i class="fas fa-times"></i> Missed</span>'
          : '<span class="badge bg-warning text-dark"><i class="fas fa-hourglass-half"></i> Pending</span>';

    let btnHtml = "";
    if (slot.status === "Pending") {
      if (slot.isClickable) {
        if (currentSectionCanBypassCode) {
          btnHtml = `<button type="button" class="btn btn-sm btn-success mt-2 w-100 fw-semibold" onclick="submitDirectBypassCheckin('${slot.slotId}', this)"><i class="fas fa-wifi me-1"></i>${escapeHtml(t("trainee.checkin.wifi_btn"))}</button>`;
        } else {
          btnHtml = `<button class="btn btn-sm btn-outline-primary mt-2 w-100" onclick="openCheckinModal('${slot.slotId}')">Check-in Now</button>`;
        }
      } else {
        btnHtml = `<button class="btn btn-sm btn-light text-muted mt-2 w-100" disabled>Not Active Yet</button>`;
      }
    }

    html += `
  <li class="list-group-item px-3 py-3" data-slot-id="${slot.slotId}">
    <div class="d-flex justify-content-between align-items-start mb-1">
      <div>
        <h6 class="mb-0 fw-bold">${slot.date}</h6>
        <small class="text-muted"><i class="far fa-clock"></i> ${slot.timeWindow} (${slot.type})</small>
      </div>
      <div>${badgeHtml}</div>
    </div>
    ${btnHtml}
  </li>
`;
  });
  html += "</ul>";
  container.innerHTML = html;
  container.classList.remove("p-3", "text-center");
}

function markSlotAsChecked(slotId) {
  // Persist in local override set so re-renders don't revert to "Pending"
  const sectionId = document.getElementById("activeSectionId") ? document.getElementById("activeSectionId").value : "";
  if (sectionId) {
    ovSet(`pdc_ov_ci_${sectionId}_${slotId}`);
  }

  const li = document.querySelector(`[data-slot-id="${slotId}"]`);
  if (!li) return;
  // Swap badge
  const badgeEl = li.querySelector(".badge");
  if (badgeEl) {
    badgeEl.className = "badge bg-success";
    badgeEl.innerHTML = '<i class="fas fa-check"></i> Checked';
  }
  // Remove check-in button
  const btn = li.querySelector("button");
  if (btn) btn.remove();
}

function openCheckinModal(slotId) {
  pendingCheckinSlotId = slotId;
  // Save the slotId into the hidden input we added to your HTML
  document.getElementById("pendingSlotId").value = slotId;
  document.getElementById("inputCheckinCode").value = "";
  const errorMsg = document.getElementById("checkinErrorMsg");
  if (errorMsg) {
    errorMsg.style.display = "none";
    errorMsg.innerText = "";
  }
  const successBanner = document.getElementById("checkinSuccessBanner");
  if (successBanner) {
    successBanner.style.display = "none";
    successBanner.innerText = "";
  }

  // Add event listener to strip non-digits if not already added
  const inputEl = document.getElementById("inputCheckinCode");
  if (!inputEl.hasAttribute("data-listener-added")) {
    inputEl.addEventListener("input", function () {
      this.value = this.value.replace(/\D/g, "").slice(0, 6);
      const err = document.getElementById("checkinErrorMsg");
      if (err) err.style.display = "none";
    });
    inputEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        submitCheckin();
      }
    });
    inputEl.setAttribute("data-listener-added", "true");
  }

  if (!checkinModalInstance) {
    checkinModalInstance = new bootstrap.Modal(
      document.getElementById("checkinModal"),
    );
  }
  checkinModalInstance.show();
}

function submitCheckin() {
  const codeInput = document
    .getElementById("inputCheckinCode")
    .value.trim();
  const sectionId = document.getElementById("activeSectionId").value; // Get from hidden input
  const slotId = document.getElementById("pendingSlotId").value; // Get from hidden input
  const errorMsg = document.getElementById("checkinErrorMsg");
  const btn = document.getElementById("btnSubmitCheckin");

  if (!codeInput) {
    errorMsg.innerText = t("trainee.err.enter_checkin_code");
    errorMsg.style.display = "block";
    return;
  }
  if (!/^\d{6}$/.test(codeInput)) {
    errorMsg.innerText = t("trainee.err.checkin_6_digits");
    errorMsg.style.display = "block";
    return;
  }

  errorMsg.style.display = "none";
  btn.innerHTML =
    '<span class="spinner-border spinner-border-sm"></span> Verifying...';
  btn.disabled = true;

  api.run
    .withSuccessHandler((res) => {
      btn.innerHTML = "Confirm Check-in";
      btn.disabled = false;

      // 1. Optimistic update: instantly flip slot to "Checked" in the DOM
      markSlotAsChecked(slotId);

      // 2. Hide the modal
      const modalElement = document.getElementById("checkinModal");
      const modalInstance = bootstrap.Modal.getInstance(modalElement);
      if (modalInstance) modalInstance.hide();

      // 3. User feedback
      showToast(t("trainee.msg.checkin_success"), "success");

      // 4. Background refresh (bypassing cache)
      setTimeout(() => loadCheckinSlots(sectionId, true), 1500);
    })
    .withFailureHandler((err) => {
      errorMsg.innerText = err.message || t("trainee.err.checkin_failed");
      errorMsg.style.display = "block";
      btn.innerHTML = "Confirm Check-in";
      btn.disabled = false;
    })
    .processCheckIn(userEmail, sectionId, codeInput, slotId);
}

function submitDirectBypassCheckin(slotId, btn) {
  const sectionId = document.getElementById("activeSectionId")?.value || currentActiveSectionId || "";
  if (!sectionId || !slotId) return;

  const originalHtml = btn ? btn.innerHTML : "";
  if (btn) {
    btn.innerHTML = `<span class="spinner-border spinner-border-sm me-1"></span>${escapeHtml(t("common.please_wait"))}`;
    btn.disabled = true;
  }

  api.run
    .withSuccessHandler(() => {
      markSlotAsChecked(slotId);
      showToast(t("trainee.msg.checkin_success"), "success");
      setTimeout(() => loadCheckinSlots(sectionId, true), 1500);
    })
    .withFailureHandler((err) => {
      if (btn) {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
      }
      const errMsg = String(err?.message || "");
      const payloadStatus = String(err?.payload?.status || "");
      const needsCodeFallback =
        payloadStatus === "Incorrect Code" ||
        errMsg.toLowerCase().includes("check-in code");

      if (needsCodeFallback) {
        currentSectionCanBypassCode = false;
        currentSectionBypassReason = "ip_not_whitelisted";
        renderCheckinWifiStatus();
        if (btn) {
          btn.className = "btn btn-sm btn-outline-primary mt-2 w-100";
          btn.innerHTML = "Check-in Now";
          btn.setAttribute("onclick", `openCheckinModal('${slotId}')`);
        }
        showToast(t("trainee.checkin.wifi_fallback"), "info");
        openCheckinModal(slotId);
        return;
      }

      showToast(errMsg || t("trainee.err.checkin_failed"), "error");
    })
    .processCheckIn(userEmail, sectionId, "", slotId);
}
// --- END NEW CHECK-IN LOGIC ---
// form hanlding

/**
 * Opens the Forms Modal and fetches mapped forms from AppScript
 */

function formatVietnamDisplayDateTime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (isNaN(d.getTime())) return String(value);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
    .formatToParts(d)
    .reduce((acc, part) => {
      acc[part.type] = part.value;
      return acc;
    }, {});
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
}

function viewActiveForms(sectionId) {
  // We use your global userEmail variable as the trainee ID!
  const traineeId = userEmail;
  currentActiveSectionId = sectionId;

  // Show modal with loading state
  const formsModalBody = document.getElementById("formsModalBody");
  formsModalBody.innerHTML = `
<div class="text-center py-4">
  <div class="spinner-border text-info" role="status"></div>
  <p class="mt-2 text-muted">Checking available forms...</p>
</div>`;

  const formsModal = new bootstrap.Modal(
    document.getElementById("formsModal"),
  );
  formsModal.show();

  api.run
    .withSuccessHandler((res) => {
      if (!res.success) {
        formsModalBody.innerHTML = `<div class="alert alert-danger">${res.message}</div>`;
        return;
      }

      if (res.data.length === 0) {
        formsModalBody.innerHTML = `<div class="alert alert-secondary text-center"><i class="fas fa-info-circle"></i> No forms are currently linked to this section.</div>`;
        return;
      }

      let html = '<div class="list-group">';

      res.data.forEach((form) => {
        // Override status locally if we just submitted successfully in this session
        if (ovGet(`pdc_ov_fb_${form.mappingId}`)) {
          form.status = "Completed";
        }

        // Determine badge colors based on status
        let badgeClass = "bg-secondary";
        if (form.status === "Active") badgeClass = "bg-success";
        if (form.status === "Completed") badgeClass = "bg-primary";
        if (form.status === "Missed") badgeClass = "bg-danger";
        if (form.status === "In-Active")
          badgeClass = "bg-warning text-dark";

        // Format dates as Vietnam local time to avoid mm/dd vs dd/mm confusion.
        const sTime = formatVietnamDisplayDateTime(form.startTime);
        const eTime = formatVietnamDisplayDateTime(form.endTime);

        html += `
      <div class="list-group-item list-group-item-action flex-column align-items-start mb-2 border rounded shadow-sm">
        <div class="d-flex w-100 justify-content-between align-items-center mb-1">
          <h5 class="mb-0 fw-bold text-dark">${form.title}</h5>
          <span id="form-badge-${form.mappingId}" class="badge ${badgeClass} fs-6">${form.status}</span>
        </div>
        <p class="mb-2 text-muted small">${form.description || "No description provided."}</p>
        <div class="d-flex justify-content-between align-items-center mt-2">
          <small class="text-secondary"><i class="far fa-clock"></i> ${sTime} - ${eTime}</small>
          
          ${form.status === "Active" ? `<button id="form-btn-${form.mappingId}" class="btn btn-sm btn-success px-4" onclick="openFormRenderer('${form.formId}', '${form.mappingId}')">Fill Form</button>` : ""}
        </div>
      </div>
    `;
      });
      html += "</div>";
      formsModalBody.innerHTML = html;
    })
    .withFailureHandler((err) => {
      document.getElementById("formsModalBody").innerHTML =
        `<div class="alert alert-danger">Failed to load forms: ${err.message}</div>`;
    })
    .getFormsForSection(sectionId, traineeId);
}
/**
 * Fetches questions and dynamically draws the form UI
 */
let currentRenderingFormId = "";
let currentRenderingMappingId = ""; // NEW

function openFormRenderer(formId, mappingId) {
  currentRenderingFormId = formId;
  currentRenderingMappingId = mappingId;

  // Hide the list modal, show the submission modal
  const listModal = bootstrap.Modal.getInstance(
    document.getElementById("formsModal"),
  );
  if (listModal) listModal.hide();

  const formContainer = document.getElementById("dynamicFormContainer");
  formContainer.innerHTML = `
<div class="text-center py-4">
  <div class="spinner-border text-info" role="status"></div>
  <p class="mt-2 text-muted">Loading questions...</p>
</div>`;

  document.getElementById("btnSubmitForm").disabled = true;

  const subModal = new bootstrap.Modal(
    document.getElementById("formSubmissionModal"),
  );
  subModal.show();

  api.run
    .withSuccessHandler((res) => {
      if (!res.success) {
        formContainer.innerHTML = `<div class="alert alert-danger">${res.message}</div>`;
        return;
      }

      if (res.data.length === 0) {
        formContainer.innerHTML = `<div class="alert alert-warning">No questions found for this form.</div>`;
        return;
      }

      let html = "";

      // The Engine: Read question types and draw inputs
      res.data.forEach((q, index) => {
        const requiredAsterisk = q.isRequired
          ? '<span class="text-danger">*</span>'
          : "";
        const requiredAttr = q.isRequired ? "required" : "";

        html += `<div class="mb-4 p-3 border rounded bg-light shadow-sm question-block" data-qid="${q.questionId}" data-type="${q.type}" data-required="${q.isRequired}">`;
        html += `<label class="form-label fw-bold text-dark">${index + 1}. ${q.text} ${requiredAsterisk}</label>`;

        if (q.type === "short_text") {
          html += `<input type="text" class="form-control" name="${q.questionId}" ${requiredAttr}>`;
        } else if (q.type === "long_text") {
          html += `<textarea class="form-control" name="${q.questionId}" rows="3" ${requiredAttr}></textarea>`;
        } else if (q.type === "radio" && q.options) {
          const opts = q.options.split(";");
          opts.forEach((opt) => {
            const val = opt.trim();
            html += `
          <div class="form-check">
            <input class="form-check-input" type="radio" name="${q.questionId}" value="${val}" ${requiredAttr}>
            <label class="form-check-label">${val}</label>
          </div>`;
          });
        } else if (q.type === "checkbox" && q.options) {
          const opts = q.options.split(";"); // <-- UPDATED TO SEMICOLON
          opts.forEach((opt) => {
            const val = opt.trim();
            if (!val) return;
            html += `
          <div class="form-check mb-2">
            <input class="form-check-input" type="checkbox" name="${q.questionId}" value="${val}" style="transform: scale(1.2); margin-right: 10px;">
            <label class="form-check-label fs-6">${val}</label>
          </div>`;
          });
        } else if (q.type === "scale" && q.options) {
          const range = String(q.options || "")
            .split(/[;,]/)
            .map((x) => x.trim())
            .filter(Boolean);
          const nums = range
            .map((x) => parseInt(x, 10))
            .filter((n) => !isNaN(n));
          const min = nums.length ? Math.min(...nums) : 1;
          const max = nums.length ? Math.max(...nums) : 5;

          html += `<div class="d-flex flex-wrap gap-1 mt-2">`;
          for (let i = min; i <= max; i++) {
            html += `
          <div class="form-check form-check-inline mx-1 px-0">
            <input class="d-none" type="radio" name="${q.questionId}" id="${q.questionId}-${i}" value="${i}" ${requiredAttr} onchange="updateStarUI('${q.questionId}', ${i}, ${min}, ${max})">
            <label class="form-check-label" for="${q.questionId}-${i}" style="cursor: pointer;">
              <i class="fas fa-star fa-2x text-muted" id="star-${q.questionId}-${i}" style="transition: color 0.2s;"></i>
            </label>
          </div>`;
          }
          html += `</div>`;
        } else if (q.type === "nps") {
          // NPS is standard 0-10 scale
          html += `<div class="d-flex flex-wrap justify-content-between px-3 py-3 mt-2 bg-light rounded border">`;
          for (let i = 0; i <= 10; i++) {
            html += `
          <div class="form-check form-check-inline d-flex flex-column align-items-center mx-0 mb-2">
            <label class="form-check-label fw-bold mb-2">${i}</label>
            <input class="form-check-input m-0" type="radio" name="${q.questionId}" value="${i}" ${requiredAttr} style="transform: scale(1.4);">
          </div>`;
          }
          html += `</div>`;
          html += `<div class="d-flex justify-content-between px-2 mt-2 small text-muted fw-bold text-uppercase">
                <span>Not at all likely</span>
                <span>Extremely likely</span>
              </div>`;
        } else {
          html += `<p class="text-danger small">Unsupported question type: ${q.type}</p>`;
        }

        html += `</div>`;
      });

      formContainer.innerHTML = html;
      document.getElementById("btnSubmitForm").disabled = false;
    })
    .withFailureHandler((err) => {
      formContainer.innerHTML = `<div class="alert alert-danger">Failed to load: ${err.message}</div>`;
    })
    .getFormQuestions(formId, mappingId);
}

/**
 * Scrapes the answers from the generated UI and sends them to the database
 */
function submitDynamicForm() {
  const btn = document.getElementById("btnSubmitForm");
  btn.disabled = true;
  btn.innerHTML =
    '<span class="spinner-border spinner-border-sm"></span> Submitting...';

  const formElement = document.getElementById("dynamicFormContainer");
  const questionBlocks = formElement.querySelectorAll(".question-block");

  let isValid = true;
  const answers = [];

  // Scrape data from UI
  questionBlocks.forEach((block) => {
    const qId = block.getAttribute("data-qid");
    const qType = block.getAttribute("data-type");
    const isRequired = block.getAttribute("data-required") === "true";

    let answerVal = "";

    if (qType === "short_text" || qType === "long_text") {
      const input = block.querySelector(`[name="${qId}"]`);
      answerVal = input ? input.value.trim() : "";
    } else if (
      qType === "radio" ||
      qType === "scale" ||
      qType === "nps"
    ) {
      const checked = block.querySelector(`input[name="${qId}"]:checked`);
      answerVal = checked ? checked.value : "";
    }
    // Added checkbox support just in case you use it!
    else if (qType === "checkbox") {
      const checkedBoxes = block.querySelectorAll(
        `input[name="${qId}"]:checked`,
      );
      const vals = Array.from(checkedBoxes).map((cb) => cb.value);
      answerVal = vals.join(", ");
    }

    // Validation: Highlight missed required questions in red
    if (isRequired && answerVal === "") {
      isValid = false;
      block.classList.add("border-danger", "bg-white");
    } else {
      block.classList.remove("border-danger", "bg-white");
    }

    answers.push({ questionId: qId, answer: answerVal });
  });

  if (!isValid) {
    showAlert(t("trainee.err.required_fields"), t("common.warning"));
    btn.disabled = false;
    btn.innerHTML = "Submit Feedback";
    return;
  }

  // NOTE: Replace `currentUserEmail` with wherever you store the active user's email in your frontend.
  // Looking at your flow, it might be tied to your OTP login logic.
  const traineeEmail = typeof userEmail !== "undefined" ? userEmail : "";

  api.run
    .withSuccessHandler((res) => {
      btn.disabled = false;
      btn.innerHTML = "Submit Feedback";

      if (!res.success) {
        showAlert(t("common.system_error") + ": " + res.message, t("common.error"));
        return;
      }

      // Close Modal and Show Success
      showToast(t("trainee.msg.feedback_success"), "success");
      const subModal = bootstrap.Modal.getInstance(
        document.getElementById("formSubmissionModal"),
      );
      if (subModal) subModal.hide();

      // Optimistic UI Update for Form Badge
      const formBadge = document.getElementById(
        `form-badge-${currentRenderingMappingId}`,
      );
      const formBtn = document.getElementById(
        `form-btn-${currentRenderingMappingId}`,
      );
      if (formBadge) {
        formBadge.className = "badge bg-primary fs-6";
        formBadge.innerText = "Completed";
      }
      if (formBtn) {
        formBtn.style.display = "none";
      }

      // Show the list modal again
      const listModal = new bootstrap.Modal(
        document.getElementById("formsModal"),
      );
      listModal.show();

      // Background refresh without jumping screens
      if (currentActiveSectionId !== "") {
        api.run
          .withSuccessHandler((res) => {
            // Silently refreshed in cache if needed
          })
          .getFormsForSection(currentActiveSectionId, traineeEmail);
      }
    })
    .withFailureHandler((err) => {
      btn.disabled = false;
      btn.innerHTML = "Submit Feedback";
      if (err?.code === "PDADMIN_PREVIEW_READONLY") {
        showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
      } else {
        showAlert(
          (err?.message || t("common.network_error")),
          t("common.error"),
        );
      }
    })
    .saveFormSubmission(
      currentRenderingFormId,
      currentRenderingMappingId,
      traineeEmail,
      answers,
    );
}
/**
 * Updates the visual Star Rating when a user clicks a star
 */
function updateStarUI(qId, selectedVal, min, max) {
  for (let i = min; i <= max; i++) {
    const starIcon = document.getElementById(`star-${qId}-${i}`);
    if (starIcon) {
      if (i <= selectedVal) {
        starIcon.classList.remove("text-muted");
        starIcon.classList.add("text-warning"); // Gold Color
      } else {
        starIcon.classList.remove("text-warning");
        starIcon.classList.add("text-muted"); // Gray Color
      }
    }
  }
}

// Function to show/hide the global loader
function showLoading(show) {
  const overlay = document.getElementById("loadingOverlay");
  overlay.style.display = show ? "flex" : "none";
}

// Function to disable/enable button with a spinner
function setBtnLoading(btnId, isLoading, originalText) {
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

// Shows or hides the loading screen
function showLoader(show) {
  showLoading(show);
}

// Replaces the default alert()
function showAlert(msg, title) {
  const modalEl = document.getElementById("customAlertModal");
  if (!modalEl) return;
  document.getElementById("customAlertTitle").innerText = title || t("common.notice");
  document.getElementById("customAlertMessage").innerText = msg;
  if (!modalEl.dataset.stackWired) {
    modalEl.dataset.stackWired = "1";
    modalEl.addEventListener("shown.bs.modal", () => {
      modalEl.style.zIndex = "1070";
      const backdrops = document.querySelectorAll(".modal-backdrop");
      if (backdrops.length > 0) {
        backdrops[backdrops.length - 1].style.zIndex = "1068";
      }
    });
    modalEl.addEventListener("hidden.bs.modal", () => {
      if (document.querySelectorAll(".modal.show").length > 0) {
        document.body.classList.add("modal-open");
      }
    });
  }
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

let otpTimerInterval; // Global variable to track the timer

// Controls the 60-second countdown
function startOtpTimer(durationSeconds = 60) {
  const resendBtn = document.getElementById("resendOtpBtn");
  if (!resendBtn) return;

  // Clear any existing timer just in case
  clearInterval(otpTimerInterval);

  // Disable button and start countdown
  resendBtn.disabled = true;
  resendBtn.classList.add("text-muted");
  let timeLeft = durationSeconds;

  resendBtn.innerText = `Resend OTP in ${timeLeft}s`;

  otpTimerInterval = setInterval(() => {
    timeLeft--;
    if (timeLeft <= 0) {
      // Timer finished! Enable the button
      clearInterval(otpTimerInterval);
      resendBtn.disabled = false;
      resendBtn.classList.remove("text-muted");
      resendBtn.innerText = "Resend OTP";
    } else {
      // Still counting down
      resendBtn.innerText = `Resend OTP in ${timeLeft}s`;
    }
  }, 1000);
}

// Wrapper function when the user clicks "Resend OTP"
function resendOTP() {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  const resendBtn = document.getElementById("resendOtpBtn");

  // Call your existing requestOTP function
  requestOTP(email, resendBtn, "Resend OTP");
}

// -----------------------------------------------------------
// NEW: TOAST NOTIFICATION SYSTEM
// -----------------------------------------------------------
function showToast(msg, type = "success") {
  let title =
    type === "success"
      ? t("common.success")
      : type === "error"
        ? t("common.error")
        : t("common.notice");
  let icon =
    type === "success"
      ? "fa-check-circle"
      : type === "error"
        ? "fa-exclamation-circle"
        : "fa-info-circle";

  // Create toast element
  const toast = document.createElement("div");
  toast.className = `pd-toast ${type}`;
  toast.innerHTML = `
<div class="pd-toast-icon"><i class="fas ${icon}"></i></div>
<div class="pd-toast-content">
  <div class="pd-toast-title">${escapeHtml(title)}</div>
        <div class="pd-toast-msg">${escapeHtml(msg)}</div>
</div>
    `;

  document.getElementById("pdToastContainer").appendChild(toast);

  // Trigger animation
  setTimeout(() => toast.classList.add("show"), 10);

  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

setupModalEscape(document.getElementById("orgDisambiguationModal"), closeOrgDisambiguationModal);
sendAccessLog({ page: "trainee", scope: "trainee", emailKeys: ["pdc_email"] });
initScrollReveal();

Object.assign(window, {
  backToStep1,
  backToStepChoice,
  handleLoginStep1,
  showPinEntry,
  requestOTP,
  submitOTP,
  processPinFirst,
  submitPin,
  updatePin,
  initApp,
  switchView,
  submitCustomOrg,
  selectOrg,
  openOrgDisambiguationModal,
  selectDisambigCard,
  closeOrgDisambiguationModal,
  confirmDisambigChoice,
  renderCatalog,
  loadCatalog,
  openRegistrationConfirm,
  finalizeRegistration,
  goBackToCatalog,
  toggleProfile,
  cancelProfileEdit,
  loadHistory,
  openHistoryDetail,
  goBackToHistory,
  logout,
  loadActiveSections,
  showActiveSectionDetails,
  loadCheckinSlots,
  refreshCheckinIpStatus,
  openCheckinModal,
  submitCheckin,
  submitDirectBypassCheckin,
  viewActiveForms,
  openFormRenderer,
  submitDynamicForm,
  updateStarUI,
  resendOTP,
  showToast
});
