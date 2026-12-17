import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-home.js";

sendAccessLog({ page: "home", scope: "home" });
initScrollReveal();
applyI18n();

let lastAuthMe = null;

const $ = (id) => document.getElementById(id);

function sanitizeNextPath(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^\/(?!\/)[^\x00-\x1f\\]*$/.test(val)) return val;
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

  const cards = [];
  const roles = Array.isArray(me.roles) ? me.roles : [];
  const perms = me.permissions || {};

  // Trainee Portal is always available for every authenticated user
  cards.push(`
    <a href="/trainee/" class="portal-card trainee">
      <div class="portal-content">
        <div class="d-flex align-items-center gap-3">
          <div class="icon-circle icon-trainee mb-0">
            <i class="fas fa-user-graduate"></i>
          </div>
          <div class="flex-grow-1 min-w-0">
            <h4 class="fw-bold mb-1">${t("home.card.trainee.title")}</h4>
          </div>
          <i class="fas fa-arrow-right text-muted ms-auto portal-chevron"></i>
        </div>
        <p class="small text-muted mt-3 mb-0">${t("home.card.trainee.desc")}</p>
      </div>
    </a>
  `);

  if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
    const clientTitleKey =
      me.clientContext?.isEiu === true
        ? "home.card.client.title_staff"
        : me.clientContext?.isEiu === false
          ? "home.card.client.title_industry"
          : "home.card.client.title_fallback";
    cards.push(`
      <a href="/client/" class="portal-card client">
        <div class="portal-content">
          <div class="d-flex align-items-center gap-3">
            <div class="icon-circle icon-client mb-0">
              <i class="fas fa-building"></i>
            </div>
            <div class="flex-grow-1 min-w-0">
              <h4 class="fw-bold mb-1">${t(clientTitleKey)}</h4>
            </div>
            <i class="fas fa-arrow-right text-muted ms-auto portal-chevron"></i>
          </div>
          <p class="small text-muted mt-3 mb-0">${t("home.card.client.desc")}</p>
        </div>
      </a>
    `);
  }

  if (perms.classroom_view_export) {
    cards.push(`
      <a href="/report" class="portal-card classroom">
        <div class="portal-content">
          <div class="d-flex align-items-center gap-3">
            <div class="icon-circle icon-classroom mb-0">
              <i class="fas fa-chalkboard-teacher"></i>
            </div>
            <div class="flex-grow-1 min-w-0">
              <h4 class="fw-bold mb-1">${t("home.card.report.title")}</h4>
            </div>
            <i class="fas fa-arrow-right text-muted ms-auto portal-chevron"></i>
          </div>
          <p class="small text-muted mt-3 mb-0">${t("home.card.report.desc")}</p>
        </div>
      </a>
    `);
  }

  grid.innerHTML = cards.join("");
}

function showUnauthenticated() {
  lastAuthMe = null;
  if (window.clearLocalPortalAuth) window.clearLocalPortalAuth();
  document.getElementById("portalSwitcherDropdown")?.remove();
  document.documentElement.classList.remove("auth-checking");
  $("hubPortalSection")?.classList.add("d-none");
  $("hubAuthSection")?.classList.remove("d-none");
  setStep("email");
}

async function hydrateHubSession() {
  const token = localStorage.getItem("sessionToken") || localStorage.getItem("pdc_trainee_token") || "";
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store", headers });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.authenticated && json?.email) {
      if (json.roles) localStorage.setItem("userRoles", JSON.stringify(json.roles));
      if (json.email) localStorage.setItem("userEmail", json.email);
      if (json.clientContext !== undefined) {
        try {
          if (json.clientContext) localStorage.setItem("pd_client_ctx", JSON.stringify(json.clientContext));
          else localStorage.removeItem("pd_client_ctx");
        } catch (_) {}
      }
      const next = getNextParam();
      if (next && next !== "/" && next !== "/index.html") {
        window.location.replace(next);
        return;
      }
      renderAuthorizedPortals(json);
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
    const res = await fetch(`/api/auth/access-type?email=${encodeURIComponent(email)}&portal=hub`);
    const json = await res.json();
    if (!res.ok || !json.success) {
      showAlert(json?.error || t("home.err.account_check"));
      return;
    }
    if (json.data?.hasPin) {
      if ($("hubPinEmailLabel")) $("hubPinEmailLabel").textContent = email;
      setStep("pin");
      $("hubPinInput")?.focus();
    } else {
      await triggerSendOtp();
    }
  } catch (err) {
    showAlert(err?.message || t("home.err.server"));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function triggerSendOtp() {
  if (!activeEmail) return;
  showAlert("");
  try {
    const res = await fetch("/api/auth/send-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: activeEmail, scope: "hub" })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showAlert(json?.error || t("home.err.send_otp"));
      return;
    }
    if ($("hubOtpEmailLabel")) $("hubOtpEmailLabel").textContent = activeEmail;
    setStep("otp");
    $("hubOtpInput")?.focus();
  } catch (err) {
    showAlert(err?.message || t("home.err.send_otp_net"));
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
    const res = await fetch("/api/auth/verify-pin", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: activeEmail, pin, portal: "hub" })
    });
    const json = await res.json();
    if (!res.ok || !json.success || !json.data?.ok) {
      showAlert(json?.error || t("home.err.pin_invalid"));
      return;
    }
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession();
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
    const res = await fetch("/api/auth/verify-otp", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: activeEmail, otp, scope: "hub" })
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      showAlert(json?.error || t("home.err.otp_invalid"));
      return;
    }
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession();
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
