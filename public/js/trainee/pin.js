/**
 * public/js/trainee/pin.js
 * Trainee local login steps (Email / OTP / PIN), setup & update (T-6, T-7).
 */

import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import {
  state,
  callAction,
  showLoader,
  showLoading,
  showAlert,
  notifyToast
} from "./state.js";

let otpTimerInterval = null;
let isPinSubmitting = false;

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

export function showPinEntry() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "block";
}

export function startOtpTimer(durationSeconds = 60) {
  const resendBtn = document.getElementById("resendOtpBtn");
  if (!resendBtn) return;

  clearInterval(otpTimerInterval);
  resendBtn.disabled = true;
  resendBtn.classList.add("text-muted");
  let timeLeft = durationSeconds;
  resendBtn.innerText = `Resend OTP in ${timeLeft}s`;

  otpTimerInterval = setInterval(() => {
    timeLeft--;
    if (timeLeft <= 0) {
      clearInterval(otpTimerInterval);
      resendBtn.disabled = false;
      resendBtn.classList.remove("text-muted");
      resendBtn.innerText = "Resend OTP";
    } else {
      resendBtn.innerText = `Resend OTP in ${timeLeft}s`;
    }
  }, 1000);
}

export function requestOTP(email, btn, originalText) {
  const targetEmail = (email || document.getElementById("emailInput")?.value || "")
    .toLowerCase()
    .trim();
  if (!targetEmail) {
    showLoader(false);
    showAlert(t("trainee.err.enter_email_otp"), t("common.validation_error"));
    return;
  }
  const targetBtn = btn || document.querySelector("#loginStepChoice button.btn-light") || null;
  const savedText = originalText === undefined && targetBtn ? targetBtn.innerText : originalText;
  if (targetBtn) {
    targetBtn.innerText = "Sending...";
    targetBtn.disabled = true;
  }
  showLoader(true);

  callAction("sendOTP", [targetEmail], {
    onSuccess: () => {
      showLoader(false);
      document.getElementById("loginStep1").style.display = "none";
      document.getElementById("loginStepOTP").style.display = "block";
      setTimeout(() => document.getElementById("otpInput")?.focus(), 100);
      startOtpTimer(60);
    },
    onFailure: (err) => {
      showLoader(false);
      if (targetBtn) {
        targetBtn.disabled = false;
        targetBtn.innerText = savedText || "Nhận mã qua Email (Email OTP)";
      }
      showAlert(
        t("trainee.err.send_otp_failed") + (err.message || t("common.error_generic")),
        t("common.error")
      );
    }
  });
}

export function resendOTP() {
  const email = (document.getElementById("emailInput")?.value || "").toLowerCase().trim();
  const resendBtn = document.getElementById("resendOtpBtn");
  requestOTP(email, resendBtn, "Resend OTP");
}

export function handleLoginStep1(btn) {
  const email = (document.getElementById("emailInput")?.value || "").toLowerCase().trim();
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

  callAction("checkUserAccessType", [email], {
    onSuccess: (res) => {
      if (res.hasPin) {
        showLoader(false);
        if (btn) {
          btn.disabled = false;
          btn.innerText = originalText;
        }
        document.getElementById("loginStep1").style.display = "none";
        document.getElementById("loginStepChoice").style.display = "block";
      } else {
        requestOTP(email, btn, originalText);
      }
    },
    onFailure: (err) => {
      showLoader(false);
      if (btn) {
        btn.disabled = false;
        btn.innerText = originalText;
      }
      showAlert(err.message || String(err), t("common.network_error"));
    }
  });
}

export function submitOTP(btnEl, onAuthenticated) {
  const email = (document.getElementById("emailInput")?.value || "").toLowerCase().trim();
  const otp = (document.getElementById("otpInput")?.value || "").trim();

  if (!/^\d{6}$/.test(otp)) {
    showAlert(t("trainee.err.otp_6_digits"), t("common.validation_error"));
    return;
  }

  const btn =
    btnEl ||
    document.querySelector("#loginStepOTP button.btn-success") ||
    document.querySelector("#loginStepOTP button");
  const originalText = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Verifying...";
  }
  showLoader(true);

  callAction("verifyOTP", [email, otp], {
    onSuccess: (isValid) => {
      if (isValid) {
        state.userEmail = email;
        localStorage.setItem("pdc_email", state.userEmail);

        callAction("checkUserAccessType", [state.userEmail], {
          onSuccess: (res) => {
            showLoader(false);
            if (!res.hasPin) {
              const modalEl = document.getElementById("setupPinModal");
              if (modalEl) {
                state.setupPinModalHandle = mountExistingModal(modalEl, {
                  closeOnBackdrop: false,
                  closeOnEsc: false,
                  onClose: () => {
                    state.setupPinModalHandle = null;
                  }
                });
              }
            } else if (typeof onAuthenticated === "function") {
              onAuthenticated();
            }
          },
          onFailure: (err) => {
            showLoader(false);
            if (btn) {
              btn.disabled = false;
              btn.innerText = originalText;
            }
            showAlert(
              t("trainee.err.check_profile_status") + (err.message || String(err)),
              t("common.error")
            );
          }
        });
      } else {
        showLoader(false);
        if (btn) {
          btn.disabled = false;
          btn.innerText = originalText;
        }
        showAlert(t("trainee.err.otp_invalid"), t("common.error"));
      }
    },
    onFailure: (err) => {
      showLoader(false);
      if (btn) {
        btn.disabled = false;
        btn.innerText = originalText;
      }
      showAlert(
        t("trainee.err.verify_otp_failed") + (err.message || String(err)),
        t("common.error")
      );
    }
  });
}

export function processPinFirst(onAuthenticated) {
  const pin = document.getElementById("newPinInput")?.value || "";
  if (pin.length < 4 || isPinSubmitting) return;

  isPinSubmitting = true;
  const btn = document.querySelector("#setupPinModal button.btn-primary");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  showLoader(true);

  callAction("setTraineePin", [state.userEmail, pin], {
    onSuccess: () => {
      isPinSubmitting = false;
      if (btn) {
        btn.disabled = false;
        btn.innerText = "Create PIN";
      }
      if (state.setupPinModalHandle) {
        state.setupPinModalHandle.close();
      }
      if (typeof onAuthenticated === "function") onAuthenticated();
    },
    onFailure: (err) => {
      isPinSubmitting = false;
      showLoader(false);
      if (btn) {
        btn.disabled = false;
        btn.innerText = "Save PIN";
      }
      showAlert(
        t("trainee.err.save_pin_failed") + (err.message || String(err)),
        t("common.error")
      );
    }
  });
}

export function submitPin(onAuthenticated) {
  const email = document.getElementById("emailInput")?.value || "";
  const pin = document.getElementById("pinInput")?.value || "";

  showLoading(true);
  callAction("verifyPin", [email, pin], {
    onSuccess: (ok) => {
      showLoading(false);
      if (ok) {
        state.userEmail = email;
        localStorage.setItem("pdc_email", state.userEmail);
        if (typeof onAuthenticated === "function") onAuthenticated();
      } else {
        showAlert(t("common.invalid_pin"), t("common.login_failed"));
      }
    },
    onFailure: (err) => {
      showLoading(false);
      showAlert(
        t("trainee.err.verify_pin_failed") + (err.message || String(err)),
        t("common.error")
      );
    }
  });
}

export function updatePin() {
  const input = document.getElementById("changePinInput");
  const pin = input?.value || "";
  if (pin.length !== 4 || isNaN(pin)) {
    showAlert(t("common.pin_4_digits"), t("common.notice"));
    return;
  }

  callAction("setTraineePin", [state.userEmail, pin], {
    onSuccess: () => {
      notifyToast(t("common.pin_updated"), "success");
      if (input) input.value = "";
    },
    onFailure: (err) => {
      showAlert(
        t("trainee.err.save_pin_failed") + (err.message || String(err)),
        t("common.error")
      );
    }
  });
}
