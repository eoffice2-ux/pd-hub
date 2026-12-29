/**
 * public/js/report/pin.js
 * Session bootstrap (via auth-session.js — 0 raw fetch), local OTP/PIN login,
 * #setupPinModal lifecycle, profile toggle & change PIN (R-12).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { getSessionMe } from "/js/shared/auth-session.js";
import { mountExistingModal, closeModalByElement } from "/js/shared/ui/modal-engine.js";
import {
  REPORT_TOKEN_KEY,
  REPORT_EMAIL_KEY,
  REPORT_ROLE_KEY,
  reportState,
  getReportToken,
  setReportSession,
  notifyToast,
  showLoader,
  showLoginMsg,
  showPane,
  reportGet,
  reportPost
} from "./state.js";

let reportOtpTimer = null;

export async function checkAutoLogin() {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("debug") === "1") {
    document.getElementById("debugTokenContainer")?.classList.remove("hidden");
  }
  if (urlParams.get("access_denied") === "1" || urlParams.get("error") === "unauthorized") {
    const deniedEmail = urlParams.get("email") || "";
    showLoginMsg(
      `Access Denied: Tài khoản ${deniedEmail ? "(" + deniedEmail + ") " : ""}chưa được cấp quyền xem Báo cáo (Report Viewer). Vui lòng liên hệ Admin.`,
      "bad"
    );
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    showPane("loginCard");
    return;
  }
  if (urlParams.get("oauth_error")) {
    showLoginMsg("Lỗi đăng nhập: " + urlParams.get("oauth_error"), "bad");
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    showPane("loginCard");
    return;
  }

  const me = await getSessionMe();
  if (me?.authenticated && me.email) {
    if (me.permissions?.classroom_view_export) {
      const roles = Array.isArray(me.roles) ? me.roles : [];
      localStorage.setItem(REPORT_EMAIL_KEY, me.email);
      localStorage.setItem(
        REPORT_ROLE_KEY,
        roles.includes("super_user")
          ? "super_user"
          : roles.includes("admin")
            ? "admin"
            : roles.includes("pdadmin")
              ? "pdadmin"
              : "report_viewer"
      );
      localStorage.setItem("userEmail", me.email);
      localStorage.setItem("userRoles", JSON.stringify(roles));
      document.documentElement.classList.remove("auth-checking");
      if (window.initUserMenu) window.initUserMenu(me);
      showPane("reportApp");
      document.getElementById("profileBtn")?.classList.remove("hidden");
      await reportState.callbacks.loadReportData();
      return;
    }
    showLoginMsg(
      `Access Denied: Tài khoản (${me.email}) chưa được cấp quyền truy cập Classroom Management.`,
      "bad"
    );
    document.documentElement.classList.remove("auth-checking");
    showPane("loginCard");
    return;
  }

  localStorage.removeItem(REPORT_TOKEN_KEY);
  if (urlParams.get("local_login") === "1") {
    document.documentElement.classList.remove("auth-checking");
    showPane("loginCard");
    return;
  }
  window.location.replace(
    "/?next=" + encodeURIComponent(window.location.pathname + window.location.search)
  );
}

export async function sendOtp(btn) {
  const email = document.getElementById("adminEmail")?.value.trim().toLowerCase() || "";
  if (!email) return showLoginMsg("Vui lòng nhập email Admin.", "warn");

  const oldText = btn?.innerText || "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Checking...";
  }
  try {
    const json = await reportGet(
      "/api/auth/access-type?email=" + encodeURIComponent(email) + "&portal=report",
      { retryAuth: false }
    );
    if (json.data && json.data.hasPin) {
      document.getElementById("stepEmail")?.classList.add("hidden");
      document.getElementById("stepChoice")?.classList.remove("hidden");
      showLoginMsg("Please choose your login method.", "ok");
    } else {
      await requestReportOtp(email, btn, oldText);
    }
  } catch (err) {
    showLoginMsg(err.message || "Lỗi kiểm tra quyền truy cập.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  }
}

export function showReportPinEntry() {
  document.getElementById("stepChoice")?.classList.add("hidden");
  document.getElementById("stepPin")?.classList.remove("hidden");
}

function startReportOtpTimer(sec = 60) {
  const btn = document.getElementById("reportResendOtpBtn");
  if (!btn) return;
  clearInterval(reportOtpTimer);
  btn.disabled = true;
  let remaining = sec;
  btn.innerText = `Resend OTP in ${remaining}s`;
  reportOtpTimer = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(reportOtpTimer);
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    } else {
      btn.innerText = `Resend OTP in ${remaining}s`;
    }
  }, 1000);
}

export async function requestReportOtp(email, btn, originalText) {
  email = email || document.getElementById("adminEmail")?.value.trim().toLowerCase() || "";
  if (!btn) btn = document.querySelector("#stepChoice button.btn-light");
  if (!originalText && btn) originalText = btn.innerText;

  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    await reportPost("/api/admin/auth/send-otp", { email }, { retryAuth: false });
    document.getElementById("stepEmail")?.classList.add("hidden");
    document.getElementById("stepChoice")?.classList.add("hidden");
    document.getElementById("stepOtp")?.classList.remove("hidden");
    showLoginMsg("OTP sent to your admin email.", "ok");
    startReportOtpTimer();
  } catch (err) {
    showLoginMsg(err.message || "Lỗi gửi OTP.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText;
    }
  }
}

export async function resendReportOtp() {
  const email = document.getElementById("adminEmail")?.value.trim().toLowerCase() || "";
  if (!email) return showLoginMsg("Please enter admin email.", "warn");
  const btn = document.getElementById("reportResendOtpBtn");
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    await reportPost("/api/admin/auth/send-otp", { email }, { retryAuth: false });
    showLoginMsg("OTP resent. Check your email.", "ok");
    startReportOtpTimer();
  } catch (err) {
    showLoginMsg(err.message || "Failed to resend OTP.", "bad");
    if (btn) {
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    }
  }
}

export async function submitReportPin(btn) {
  const email = document.getElementById("adminEmail")?.value.trim().toLowerCase() || "";
  const pin = document.getElementById("reportPin")?.value.trim() || "";
  if (!/^\d{4}$/.test(pin)) return showLoginMsg("Vui lòng nhập đúng 4 chữ số PIN.", "warn");

  const oldText = btn?.innerText || "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Verifying...";
  }
  try {
    const json = await reportPost("/api/auth/verify-pin", { email, pin, portal: "report" }, { retryAuth: false });
    if (!json.data || !json.data.ok) {
      throw new Error(json.error || "Mã PIN không chính xác.");
    }
    setReportSession(json.data || {});
    document.getElementById("profileBtn")?.classList.remove("hidden");
    showPane("reportApp");
    await reportState.callbacks.loadReportData();
  } catch (err) {
    showLoginMsg(err.message || "Lỗi xác thực PIN.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  }
}

function finalizeReportLogin() {
  document.getElementById("profileBtn")?.classList.remove("hidden");
  showPane("reportApp");
  document.title = "Báo cáo Lớp học · PD Hub";
  reportState.callbacks.loadReportData();
}

export async function verifyOtp(btn) {
  const email = document.getElementById("adminEmail")?.value.trim().toLowerCase() || "";
  const otp = document.getElementById("otpCode")?.value.trim() || "";
  if (!/^\d{6}$/.test(otp)) return showLoginMsg("Vui lòng nhập đúng 6 chữ số OTP.", "warn");

  const oldText = btn?.innerText || "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Đang xác thực...";
  }
  try {
    const json = await reportPost("/api/admin/auth/verify-otp", { email, otp }, { retryAuth: false });
    const data = json.data || {};
    setReportSession(data);
    if (!data.hasPin) {
      mountExistingModal(document.getElementById("setupPinModal"), {
        closeOnBackdrop: false,
        closeOnEsc: false
      });
    } else {
      finalizeReportLogin();
    }
  } catch (err) {
    showLoginMsg(err.message || "Lỗi xác thực.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  }
}

export async function processReportPinFirst(btn) {
  const pin = document.getElementById("newPinInput")?.value.trim() || "";
  const confirmPin = document.getElementById("confirmNewPinInput")?.value.trim() || "";
  const msgEl = document.getElementById("setupPinMsg");
  if (msgEl) msgEl.classList.add("hidden");

  if (!/^\d{4}$/.test(pin)) {
    if (msgEl) {
      msgEl.textContent = "Mã PIN phải gồm đúng 4 chữ số.";
      msgEl.classList.remove("hidden");
    }
    return;
  }
  if (pin !== confirmPin) {
    if (msgEl) {
      msgEl.textContent = "Mã xác nhận PIN không khớp.";
      msgEl.classList.remove("hidden");
    }
    return;
  }
  const token = getReportToken();
  if (!token) {
    if (msgEl) {
      msgEl.textContent = "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
      msgEl.classList.remove("hidden");
    }
    return;
  }

  const oldText = btn?.innerText || "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await reportPost("/api/auth/set-pin", { pin }, { headers: { Authorization: "Bearer " + token } });
    closeModalByElement(document.getElementById("setupPinModal"));
    finalizeReportLogin();
  } catch (err) {
    if (msgEl) {
      msgEl.textContent = "Lỗi tạo PIN: " + err.message;
      msgEl.classList.remove("hidden");
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  }
}

export async function updateReportPin(btn) {
  const pin = document.getElementById("changePinInput")?.value.trim() || "";
  const confirmPin = document.getElementById("confirmChangePinInput")?.value.trim() || "";
  const msgEl = document.getElementById("changePinMsg");
  if (msgEl) msgEl.className = "small mt-2 hidden";

  if (!/^\d{4}$/.test(pin)) {
    if (msgEl) {
      msgEl.className = "small mt-2 text-danger";
      msgEl.textContent = "Mã PIN phải gồm đúng 4 chữ số.";
    }
    return;
  }
  if (pin !== confirmPin) {
    if (msgEl) {
      msgEl.className = "small mt-2 text-danger";
      msgEl.textContent = "Mã xác nhận PIN không khớp.";
    }
    return;
  }
  const token = getReportToken();
  if (!token) {
    if (msgEl) {
      msgEl.className = "small mt-2 text-danger";
      msgEl.textContent = "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    return;
  }

  const oldText = btn?.innerText || "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await reportPost("/api/auth/set-pin", { pin }, { headers: { Authorization: "Bearer " + token } });
    if (msgEl) {
      msgEl.className = "small mt-2 text-success fw-bold";
      msgEl.textContent = "Đổi PIN thành công!";
    }
    notifyToast("Đổi PIN thành công!", "success");
    const pinEl = document.getElementById("changePinInput");
    const confirmEl = document.getElementById("confirmChangePinInput");
    if (pinEl) pinEl.value = "";
    if (confirmEl) confirmEl.value = "";
  } catch (err) {
    if (msgEl) {
      msgEl.className = "small mt-2 text-danger";
      msgEl.textContent = "Lỗi đổi PIN: " + err.message;
    }
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = oldText;
    }
  }
}

export function toggleReportProfile() {
  const btn = document.getElementById("profileBtn");
  const profileVisible = !document.getElementById("reportProfile")?.classList.contains("hidden");
  if (profileVisible) {
    showPane("reportApp");
    if (btn) btn.innerHTML = `<i class="fas fa-user-cog me-2"></i><span data-i18n="common.profile">${escapeHtml(t("common.profile"))}</span>`;
    document.title = "Báo cáo Lớp học · PD Hub";
  } else {
    showPane("reportProfile");
    if (btn) btn.innerHTML = `<i class="fas fa-arrow-left me-2"></i><span data-i18n="report.profile.back">${escapeHtml(t("report.profile.back"))}</span>`;
    document.title = "Admin Profile · PD Hub";
    const emailEl = document.getElementById("profileEmail");
    const roleEl = document.getElementById("profileRole");
    if (emailEl) emailEl.innerText = localStorage.getItem(REPORT_EMAIL_KEY) || "N/A";
    if (roleEl) roleEl.innerText = localStorage.getItem(REPORT_ROLE_KEY) || "report_viewer";
  }
}

export function backToChoice() {
  document.getElementById("stepPin")?.classList.add("hidden");
  document.getElementById("stepOtp")?.classList.add("hidden");
  document.getElementById("stepChoice")?.classList.remove("hidden");
}

export function backToEmail() {
  document.getElementById("stepChoice")?.classList.add("hidden");
  document.getElementById("stepPin")?.classList.add("hidden");
  document.getElementById("stepOtp")?.classList.add("hidden");
  document.getElementById("stepEmail")?.classList.remove("hidden");
  showLoginMsg("Nhập email admin của bạn.");
}

export async function loginWithDebugToken() {
  const token = document.getElementById("debugToken")?.value.trim() || "";
  if (!token) return showLoginMsg("Vui lòng nhập DEBUG_TOKEN.", "warn");

  showLoader(true, "Đang xác thực Token...");
  try {
    await reportGet("/api/admin/status", { headers: { "x-debug-token": token }, retryAuth: false });
    reportPost(
      "/api/log/access",
      {
        page: "report",
        scope: "debug_token_auth",
        email: "debug@pdhub",
        path: location.pathname,
        detail: "Emergency DEBUG_TOKEN used on report dashboard"
      },
      { keepalive: true, retryAuth: false }
    ).catch(() => {});

    setReportSession({
      token,
      email: "debug@pdhub",
      role: "admin",
      expiresAt: new Date(Date.now() + 4 * 3600000).toISOString()
    });
    showPane("reportApp");
    await reportState.callbacks.loadReportData();
  } catch (err) {
    showLoginMsg(err.message, "bad");
  } finally {
    showLoader(false);
  }
}
