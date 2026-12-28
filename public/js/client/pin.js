/**
 * public/js/client/pin.js
 * Client login, OTP, PIN setup & change flows (C-3).
 */

import { t } from "/js/shared/i18n.js";
import { mountExistingModal, closeTopModal } from "/js/shared/ui/modal-engine.js";
import {
  state,
  clientApi,
  getSessionToken,
  setSession,
  showLoader,
  showAlert
} from "./state.js";

export function startOtpTimer(durationSeconds = 60) {
  const resendBtn = document.getElementById("resendOtpBtn");
  if (!resendBtn) return;
  clearInterval(state.otpTimerInterval);
  resendBtn.disabled = true;
  resendBtn.classList.add("text-muted");
  let timeLeft = durationSeconds;
  resendBtn.innerText = `Resend OTP in ${timeLeft}s`;

  state.otpTimerInterval = setInterval(() => {
    timeLeft--;
    if (timeLeft <= 0) {
      clearInterval(state.otpTimerInterval);
      resendBtn.disabled = false;
      resendBtn.classList.remove("text-muted");
      resendBtn.innerText = "Resend OTP";
    } else {
      resendBtn.innerText = `Resend OTP in ${timeLeft}s`;
    }
  }, 1000);
}

export async function resendOTP() {
  const email = document.getElementById("emailInput")?.value.toLowerCase().trim() || "";
  const btn = document.getElementById("resendOtpBtn");
  if (!email) {
    showAlert(t("common.enter_email"), t("common.notice"));
    return;
  }
  showLoader(true);
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    await clientApi.post("/api/auth/send-otp", { email });
    showLoader(false);
    startOtpTimer(60);
  } catch (err) {
    showLoader(false);
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    }
    showAlert(err.message, t("common.error"));
  }
}

export async function handleLoginStep1(btn) {
  const email = document.getElementById("emailInput")?.value.toLowerCase().trim() || "";
  if (!email) {
    showAlert(t("common.enter_email"), t("common.notice"));
    return;
  }

  showLoader(true);
  const originalText = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Checking...";
  }

  try {
    const checkRes = await clientApi.get(
      "/api/auth/access-type?email=" + encodeURIComponent(email) + "&portal=client"
    );
    const data = checkRes.data || {};
    state.loggedInEmail = email;
    if (data.hasPin) {
      showLoader(false);
      if (btn) {
        btn.disabled = false;
        btn.innerText = originalText;
      }
      document.getElementById("loginStep1").style.display = "none";
      document.getElementById("loginStepChoice").style.display = "block";
    } else {
      await requestOTP(email, btn, originalText);
    }
  } catch (err) {
    showLoader(false);
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText;
    }
    const errBanner = document.getElementById("clientLoginError");
    if (errBanner) {
      errBanner.innerText = err.message || t("common.access_denied");
      errBanner.classList.remove("d-none");
    }
    showAlert(err.message, t("common.access_denied"));
  }
}

export function showPinEntry() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "block";
}

export async function requestOTP(email, btn, originalText) {
  email = email || document.getElementById("emailInput")?.value.toLowerCase().trim() || "";
  if (!btn) btn = document.querySelector("#loginStepChoice button");
  if (!originalText && btn) originalText = btn.innerText;

  showLoader(true);
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }

  try {
    await clientApi.post("/api/auth/send-otp", { email });
    showLoader(false);
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText;
    }
    document.getElementById("loginStep1").style.display = "none";
    document.getElementById("loginStepChoice").style.display = "none";
    document.getElementById("loginStepOTP").style.display = "block";
    startOtpTimer(60);
  } catch (err) {
    showLoader(false);
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText;
    }
    showAlert(err.message, t("common.error"));
  }
}

export async function submitPin(onLoginSuccess) {
  const email = document.getElementById("emailInput")?.value.toLowerCase().trim() || "";
  const pin = document.getElementById("pinInput")?.value.trim() || "";
  if (!/^\d{4}$/.test(pin)) {
    showAlert(t("common.pin_4_digits"), t("common.notice"));
    return;
  }
  showLoader(true);
  try {
    const res = await clientApi.post("/api/auth/verify-pin", {
      email,
      pin,
      portal: "client"
    });
    showLoader(false);
    if (res.data && res.data.ok) {
      setSession(res.data.email || email, res.data.token, res.data.expiresAt, res.data.roles);
      if (typeof onLoginSuccess === "function") onLoginSuccess();
    } else {
      showAlert(t("common.invalid_pin"), t("common.login_failed"));
    }
  } catch (err) {
    showLoader(false);
    showAlert(err.message, t("common.error"));
  }
}

export async function submitOTP(onLoginSuccess) {
  const email = document.getElementById("emailInput")?.value.toLowerCase().trim() || "";
  const otp = document.getElementById("otpInput")?.value.trim() || "";
  if (!email) {
    showAlert(t("common.enter_email"), t("common.notice"));
    return;
  }
  if (!/^\d{6}$/.test(otp)) {
    showAlert(t("common.otp_6_digits"), t("common.notice"));
    return;
  }

  showLoader(true);
  try {
    const res = await clientApi.post("/api/auth/verify-otp", { email, otp });
    const data = res.data || {};
    setSession(data.email || email, data.token, data.expiresAt, data.roles);
    showLoader(false);

    if (!data.hasPin) {
      mountExistingModal(document.getElementById("setupPinModal"), {
        closeOnBackdrop: false,
        closeOnEsc: false
      });
    } else if (typeof onLoginSuccess === "function") {
      onLoginSuccess();
    }
  } catch (err) {
    showLoader(false);
    showAlert(err.message, t("common.auth_error"));
  }
}

export async function processPinFirst(onLoginSuccess) {
  const pin = document.getElementById("newPinInput")?.value.trim() || "";
  if (!/^\d{4}$/.test(pin)) {
    showAlert(t("common.pin_4_digits"), t("common.notice"));
    return;
  }
  if (!getSessionToken()) {
    showAlert(t("common.session_expired"), t("common.error"));
    return;
  }

  showLoader(true);
  try {
    await clientApi.post("/api/auth/set-pin", { pin });
    showLoader(false);
    closeTopModal();
    if (typeof onLoginSuccess === "function") onLoginSuccess();
  } catch (err) {
    showLoader(false);
    showAlert(err.message, t("common.error"));
  }
}

export async function updatePin() {
  const pin = document.getElementById("changePinInput")?.value.trim() || "";
  if (!/^\d{4}$/.test(pin)) {
    showAlert(t("common.pin_4_digits"), t("common.notice"));
    return;
  }
  if (!getSessionToken()) {
    showAlert(t("common.session_expired"), t("common.error"));
    return;
  }

  showLoader(true);
  try {
    await clientApi.post("/api/auth/set-pin", { pin });
    showLoader(false);
    showAlert(t("common.pin_updated"), t("common.success"));
    const input = document.getElementById("changePinInput");
    if (input) input.value = "";
  } catch (err) {
    showLoader(false);
    showAlert(err.message, t("common.error"));
  }
}

export function backToStep1() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "none";
  document.getElementById("loginStepOTP").style.display = "none";
  document.getElementById("loginStep1").style.display = "block";
}

export function backToStepChoice() {
  document.getElementById("loginStepPIN").style.display = "none";
  document.getElementById("loginStepOTP").style.display = "none";
  document.getElementById("loginStepChoice").style.display = "block";
}
