import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import { getAuthorizedHomeCards, getAuthorizedWorkPortals } from "/js/shared/portal-registry.js";
import { getSessionMe, clearSessionCache } from "/js/shared/auth-session.js";
import { createApiClient } from "/js/shared/api-client.js";
import { initVersionGuard } from "/js/shared/version-guard.js";
import { initPolicyPortalHooks } from "/js/shared/ui/policy-consent.js";
import { runGlobalAccessGate } from "/js/shared/ui/onboarding-gate.js";
import "/js/shared/i18n-home.js";

const homeApi = createApiClient({ retryAuth: false });

initVersionGuard();
initPolicyPortalHooks({ apiClient: homeApi, getPolicyConsent: () => lastAuthMe?.policyConsent || null });
sendAccessLog({ page: "home", scope: "home" });
initScrollReveal();
applyI18n();

let lastAuthMe = null;

const $ = (id) => document.getElementById(id);

function sanitizeNextPath(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^\/(?!\/)[^\x00-\x1f\\<>"'`]*$/.test(val)) return val;
  return "";
}

function showAlert(msg, type = "danger") {
  const el = $("hubAuthAlert");
  if (!el) return;
  if (!msg) {
    el.className = "alert d-none small py-2 px-3 mb-3";
    el.textContent = "";
    return;
  }
  el.className = `alert alert-${type} small py-2 px-3 mb-3`;
  el.textContent = msg;
}

function setStep(step) {
  $("hubLoginStepEmail")?.classList.toggle("d-none", step !== "email");
  $("hubLoginStepPin")?.classList.toggle("d-none", step !== "pin");
  $("hubLoginStepOtp")?.classList.toggle("d-none", step !== "otp");
  showAlert("");
}

function getNextParam() {
  const params = new URLSearchParams(window.location.search);
  return sanitizeNextPath(params.get("next") || "");
}

function resolvePostReadyRedirect(me) {
  const next = getNextParam();
  if (next && next !== "/" && next !== "/index.html") return next;
  const workPortals = getAuthorizedWorkPortals(me);
  if (workPortals.length === 1) return workPortals[0].path;
  return "";
}

function renderAuthorizedPortals(me) {
  lastAuthMe = me;
  document.documentElement.classList.remove("auth-checking");
  $("hubAuthSection")?.classList.add("d-none");
  $("hubPortalSection")?.classList.remove("d-none");

  if (window.initUserMenu) {
    window.initUserMenu(me);
  }

  const grid = $("hubPortalGrid");
  if (!grid) return;

  if (getAuthorizedWorkPortals(me).length === 0) {
    grid.innerHTML = `<div class="alert alert-warning mb-0 small" role="alert" data-home-no-portal-access>${t("home.no_portal_access")}</div>`;
    return;
  }

  const cards = getAuthorizedHomeCards(me).map((portal) => {
    let titleKey = portal.cardTitleKey || portal.labelKey;
    if (portal.id === "client") {
      titleKey =
        me.clientContext?.isEiu === true
          ? "home.card.client.title_staff"
          : me.clientContext?.isEiu === false
            ? "home.card.client.title_industry"
            : "home.card.client.title_fallback";
    }
    const cardClass = portal.cardClass || portal.id;
    const iconClass = portal.iconClass || `icon-${portal.id}`;
    return `
      <a href="${portal.path}" class="portal-card ${cardClass}">
        <div class="portal-content">
          <div class="d-flex align-items-center gap-3">
            <div class="icon-circle ${iconClass} mb-0">
              <i class="fas ${portal.icon}"></i>
            </div>
            <div class="flex-grow-1 min-w-0">
              <h4 class="fw-bold mb-1">${t(titleKey)}</h4>
            </div>
            <i class="fas fa-arrow-right text-muted ms-auto portal-chevron"></i>
          </div>
          <p class="small text-muted mt-3 mb-0">${t(portal.cardDescKey || "")}</p>
        </div>
      </a>
    `;
  });

  grid.innerHTML = cards.join("");
}

function showUnauthenticated() {
  lastAuthMe = null;
  clearSessionCache();
  if (window.clearLocalPortalAuth) window.clearLocalPortalAuth();
  document.getElementById("portalSwitcherDropdown")?.remove();
  document.documentElement.classList.remove("auth-checking");
  $("hubPortalSection")?.classList.add("d-none");
  $("hubAuthSection")?.classList.remove("d-none");
  setStep("email");
}

async function hydrateHubSession({ forceRefresh = false } = {}) {
  try {
    const json = await getSessionMe({ forceRefresh });
    if (json?.authenticated && json?.email) {
      if (json.roles) localStorage.setItem("userRoles", JSON.stringify(json.roles));
      if (json.email) localStorage.setItem("userEmail", json.email);
      if (json.clientContext !== undefined) {
        try {
          if (json.clientContext) localStorage.setItem("pd_client_ctx", JSON.stringify(json.clientContext));
          else localStorage.removeItem("pd_client_ctx");
        } catch (_) {}
      }
      if (window.initUserMenu) window.initUserMenu(json);
      await runGlobalAccessGate(json, {
        portal: "hub",
        apiClient: homeApi,
        mountHostEl: $("hubOnboardingSection"),
        hideWhileActiveEls: [$("hubLandingRow"), $("hubAuthSection"), $("hubPortalSection")],
        shouldRestoreOnReady: () => !resolvePostReadyRedirect(json),
        onReady: () => {
          const redirectTarget = resolvePostReadyRedirect(json);
          if (redirectTarget) {
            document.documentElement.classList.add("auth-checking");
            window.location.replace(redirectTarget);
            return;
          }
          renderAuthorizedPortals(json);
        }
      });
      return;
    }
  } catch (_) {}
  showUnauthenticated();
}

let activeEmail = "";

async function handleEmailContinue() {
  const email = String($("hubEmailInput")?.value || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    showAlert(t("home.err.invalid_email"));
    return;
  }
  activeEmail = email;
  const btn = $("hubContinueBtn");
  if (btn) btn.disabled = true;
  showAlert("");

  try {
    const json = await homeApi.get(`/api/auth/access-type?email=${encodeURIComponent(email)}&portal=hub`);
    if (json?.data?.hasPin) {
      if ($("hubPinEmailLabel")) $("hubPinEmailLabel").textContent = email;
      setStep("pin");
      $("hubPinInput")?.focus();
    } else {
      await triggerSendOtp();
    }
  } catch (err) {
    showAlert(err?.message || t("home.err.account_check"));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function triggerSendOtp() {
  if (!activeEmail) return;
  showAlert("");
  try {
    await homeApi.post("/api/auth/send-otp", { email: activeEmail, scope: "hub" });
    if ($("hubOtpEmailLabel")) $("hubOtpEmailLabel").textContent = activeEmail;
    setStep("otp");
    $("hubOtpInput")?.focus();
  } catch (err) {
    showAlert(err?.message || t("home.err.send_otp"));
  }
}

async function handleVerifyPin() {
  const pin = String($("hubPinInput")?.value || "").trim();
  if (!/^\d{4}$/.test(pin)) {
    showAlert(t("home.err.pin_4"));
    return;
  }
  const btn = $("hubVerifyPinBtn");
  if (btn) btn.disabled = true;
  showAlert("");

  try {
    const json = await homeApi.post("/api/auth/verify-pin", { email: activeEmail, pin, portal: "hub" });
    if (!json?.data?.ok) {
      showAlert(json?.error || t("home.err.pin_invalid"));
      return;
    }
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession({ forceRefresh: true });
  } catch (err) {
    showAlert(err?.message || t("home.err.pin_verify"));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleVerifyOtp() {
  const otp = String($("hubOtpInput")?.value || "").trim();
  if (!otp || otp.length < 4) {
    showAlert(t("home.err.otp_required"));
    return;
  }
  const btn = $("hubVerifyOtpBtn");
  if (btn) btn.disabled = true;
  showAlert("");

  try {
    const json = await homeApi.post("/api/auth/verify-otp", { email: activeEmail, otp, scope: "hub" });
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession({ forceRefresh: true });
  } catch (err) {
    showAlert(err?.message || t("home.err.otp_verify"));
  } finally {
    if (btn) btn.disabled = false;
  }
}

function startOAuth(provider) {
  const next = getNextParam();
  const nextQuery = next ? `&next=${encodeURIComponent(next)}` : "";
  window.location.href = `/api/auth/oauth/login?provider=${encodeURIComponent(provider)}&portal=hub${nextQuery}`;
}

document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(window.location.search);
  const oauthError = params.get("oauth_error");
  if (oauthError) showAlert(oauthError);

  $("hubContinueBtn")?.addEventListener("click", handleEmailContinue);
  $("hubEmailInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleEmailContinue();
  });

  $("hubVerifyPinBtn")?.addEventListener("click", handleVerifyPin);
  $("hubPinInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleVerifyPin();
  });

  $("hubVerifyOtpBtn")?.addEventListener("click", handleVerifyOtp);
  $("hubOtpInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleVerifyOtp();
  });

  $("hubUseOtpBtn")?.addEventListener("click", triggerSendOtp);
  $("hubResendOtpBtn")?.addEventListener("click", triggerSendOtp);
  $("hubBackFromPinBtn")?.addEventListener("click", () => setStep("email"));
  $("hubBackFromOtpBtn")?.addEventListener("click", () => setStep("email"));

  $("hubGoogleBtn")?.addEventListener("click", () => startOAuth("google"));
  $("hubMsBtn")?.addEventListener("click", () => startOAuth("microsoft"));

  onLangChange(() => {
    if (lastAuthMe) renderAuthorizedPortals(lastAuthMe);
  });

  hydrateHubSession();
});
