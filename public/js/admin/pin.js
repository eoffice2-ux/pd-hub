/**
 * public/js/admin/pin.js
 * Admin local OTP/PIN login (?local_login=1), #setupPinModal & change PIN (A-8, A-9).
 */

import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import {
  state,
  getAdminToken,
  setAdminSession,
  clearAdminSession,
  setReportSession,
  apiGet,
  apiPost,
  showLogin,
  notifyToast
} from "./state.js";

let adminOtpTimer = null;
let onAuthenticatedRef = null;

export function configurePinCallbacks({ onAuthenticated }) {
  onAuthenticatedRef = onAuthenticated;
}

export function backToChoice() {
  document.getElementById("adminStepPin")?.classList.add("hidden");
  document.getElementById("adminStepOtp")?.classList.add("hidden");
  document.getElementById("adminStepChoice")?.classList.remove("hidden");
}

export function backToEmail() {
  document.getElementById("adminStepChoice")?.classList.add("hidden");
  document.getElementById("adminStepPin")?.classList.add("hidden");
  document.getElementById("adminStepOtp")?.classList.add("hidden");
  document.getElementById("adminStepEmail")?.classList.remove("hidden");
}

export function showAdminPinEntry() {
  document.getElementById("adminStepChoice")?.classList.add("hidden");
  document.getElementById("adminStepPin")?.classList.remove("hidden");
}

export function startAdminOtpTimer(sec = 60) {
  const btn = document.getElementById("adminResendOtpBtn");
  if (!btn) return;
  clearInterval(adminOtpTimer);
  btn.disabled = true;
  let remaining = sec;
  btn.innerText = `Resend OTP in ${remaining}s`;
  adminOtpTimer = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(adminOtpTimer);
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    } else {
      btn.innerText = `Resend OTP in ${remaining}s`;
    }
  }, 1000);
}

export async function requestAdminOtp(email, btn, originalText) {
  const targetEmail =
    email || (document.getElementById("adminEmail")?.value || "").trim().toLowerCase();
  const targetBtn = btn || document.querySelector("#adminStepChoice button.light");
  const savedText = originalText || (targetBtn ? targetBtn.innerText : "");

  if (targetBtn) {
    targetBtn.disabled = true;
    targetBtn.innerText = "Sending...";
  }
  try {
    await apiPost("/api/admin/auth/send-otp", { email: targetEmail }, { retryAuth: false });
    document.getElementById("adminStepEmail")?.classList.add("hidden");
    document.getElementById("adminStepChoice")?.classList.add("hidden");
    document.getElementById("adminStepOtp")?.classList.remove("hidden");
    showLogin("Admin OTP sent. Please check your email.", "ok");
    startAdminOtpTimer();
  } catch (err) {
    showLogin(err.message || "Unable to send admin OTP.", "bad");
  } finally {
    if (targetBtn) {
      targetBtn.disabled = false;
      targetBtn.innerText = savedText;
    }
  }
}

export async function resendAdminOtp() {
  const email = (document.getElementById("adminEmail")?.value || "").trim().toLowerCase();
  if (!email) return showLogin("Please enter an admin email.", "warn");
  const btn = document.getElementById("adminResendOtpBtn");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    await apiPost("/api/admin/auth/send-otp", { email }, { retryAuth: false });
    showLogin("OTP resent. Check your email.", "ok");
    startAdminOtpTimer();
  } catch (err) {
    showLogin(err.message || "Failed to resend OTP.", "bad");
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    }
  }
}

export async function sendAdminOtp(btn) {
  const email = (document.getElementById("adminEmail")?.value || "").trim().toLowerCase();
  if (!email) return showLogin("Please enter an admin email.", "warn");
  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Checking...";
  }
  try {
    const checkRes = await apiGet(
      "/api/auth/access-type?email=" + encodeURIComponent(email) + "&portal=admin",
      { retryAuth: false }
    );
    const data = checkRes.data || {};
    if (data.hasPin) {
      document.getElementById("adminStepEmail")?.classList.add("hidden");
      document.getElementById("adminStepChoice")?.classList.remove("hidden");
      showLogin("Please choose your login method.", "ok");
    } else {
      await requestAdminOtp(email, btn, old);
    }
  } catch (err) {
    showLogin(err.message || "Access Denied.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}

function finalizeAdminLogin(data) {
  if (data.role === "report_viewer" || data.role === "pdadmin") {
    showLogin("You have Report access. Redirecting to Report Dashboard...", "ok");
    setTimeout(() => {
      window.location.href = "/report.html";
    }, 800);
    return;
  }
  if (typeof onAuthenticatedRef === "function") onAuthenticatedRef();
}

export async function submitAdminPin(btn) {
  const email = (document.getElementById("adminEmail")?.value || "").trim().toLowerCase();
  const pin = (document.getElementById("adminPin")?.value || "").trim();
  if (!/^\d{4}$/.test(pin)) return showLogin("Please enter the 4-digit PIN.", "warn");

  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Verifying...";
  }
  try {
    const json = await apiPost(
      "/api/auth/verify-pin",
      { email, pin, portal: "admin" },
      { retryAuth: false }
    );
    const data = json.data || {};
    if (!data.ok) {
      showLogin("Invalid PIN.", "bad");
      return;
    }
    if (data.role === "report_viewer" || data.role === "pdadmin") {
      setReportSession(data);
      clearAdminSession();
      showLogin("You have Report access. Redirecting to Report Dashboard...", "ok");
      setTimeout(() => {
        window.location.href = "/report.html";
      }, 800);
      return;
    }
    setAdminSession(data);
    finalizeAdminLogin(data);
  } catch (err) {
    showLogin(err.message || "Invalid PIN.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}

export async function verifyAdminOtp(btn) {
  const email = (document.getElementById("adminEmail")?.value || "").trim().toLowerCase();
  const otp = (document.getElementById("adminOtp")?.value || "").trim();
  if (!/^\d{6}$/.test(otp)) return showLogin("Please enter the 6-digit OTP.", "warn");

  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Verifying...";
  }
  try {
    const json = await apiPost("/api/admin/auth/verify-otp", { email, otp }, { retryAuth: false });
    const data = json.data || {};
    if (data.role === "report_viewer" || data.role === "pdadmin") {
      setReportSession(data);
    } else {
      setAdminSession(data);
    }

    if (!data.hasPin) {
      const modalEl = document.getElementById("setupPinModal");
      if (modalEl) {
        state.setupPinModalHandle = mountExistingModal(modalEl, {
          closeOnBackdrop: true,
          closeOnEsc: true,
          onClose: () => {
            state.setupPinModalHandle = null;
          }
        });
      }
    } else {
      finalizeAdminLogin(data);
    }
  } catch (err) {
    showLogin(err.message || "Invalid or expired admin OTP.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}

export async function processAdminPinFirst(btn) {
  const pin = (document.getElementById("newPinInput")?.value || "").trim();
  const confirmPin = (document.getElementById("confirmNewPinInput")?.value || "").trim();
  const msgEl = document.getElementById("setupPinMsg");
  if (msgEl) {
    msgEl.className = "empty bad";
    msgEl.classList.remove("hidden");
  }

  if (!/^\d{4}$/.test(pin)) {
    if (msgEl) msgEl.innerText = "Mã PIN phải gồm đúng 4 chữ số.";
    return;
  }
  if (pin !== confirmPin) {
    if (msgEl) msgEl.innerText = "Mã xác nhận PIN không khớp.";
    return;
  }

  const token = getAdminToken() || localStorage.getItem("pdhub_report_token");
  if (!token) {
    if (msgEl) msgEl.innerText = "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.";
    return;
  }

  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await apiPost("/api/auth/set-pin", { pin }, { headers: { Authorization: "Bearer " + token } });
    state.setupPinModalHandle?.close();
    const role =
      localStorage.getItem("pdhub_admin_role") || localStorage.getItem("pdhub_report_role");
    finalizeAdminLogin({ role });
  } catch (err) {
    if (msgEl) msgEl.innerText = "Lỗi cài đặt PIN: " + err.message;
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}

export async function updateAdminPin(btn) {
  const pin = (document.getElementById("changePinInput")?.value || "").trim();
  const confirmPin = (document.getElementById("confirmChangePinInput")?.value || "").trim();
  const msgEl = document.getElementById("changePinMsg");
  if (msgEl) {
    msgEl.className = "empty bad";
    msgEl.classList.remove("hidden");
  }

  if (!/^\d{4}$/.test(pin)) {
    if (msgEl) msgEl.innerText = "Mã PIN phải gồm đúng 4 chữ số.";
    return;
  }
  if (pin !== confirmPin) {
    if (msgEl) msgEl.innerText = "Mã xác nhận PIN không khớp.";
    return;
  }

  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await apiPost("/api/auth/set-pin", { pin });
    if (msgEl) {
      msgEl.className = "empty ok";
      msgEl.innerText = "Cập nhật mã PIN thành công!";
    }
    notifyToast("Cập nhật mã PIN thành công!", "ok");
    const p1 = document.getElementById("changePinInput");
    const p2 = document.getElementById("confirmChangePinInput");
    if (p1) p1.value = "";
    if (p2) p2.value = "";
  } catch (err) {
    if (msgEl) msgEl.innerText = "Lỗi cập nhật PIN: " + err.message;
    notifyToast("Lỗi cập nhật PIN: " + err.message, "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}
