import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";

sendAccessLog({ page: "home", scope: "home" });
initScrollReveal();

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
  $("hubAuthSection")?.classList.add("d-none");
  $("hubPortalSection")?.classList.remove("d-none");

  const emailEl = $("hubSignedInEmail");
  if (emailEl) emailEl.textContent = me.email || "";

  const roleBadges = $("hubRoleBadges");
  if (roleBadges) {
    roleBadges.innerHTML = "";
    (me.roles || []).forEach((role) => {
      const span = document.createElement("span");
      span.className = "badge bg-light text-secondary border";
      span.textContent = role;
      roleBadges.appendChild(span);
    });
  }

  const adminGear = $("hubAdminGear");
  if (adminGear) {
    adminGear.classList.toggle("d-none", !me.canAccessAdmin);
  }

  const grid = $("hubPortalGrid");
  if (!grid) return;

  const cards = [];
  const roles = Array.isArray(me.roles) ? me.roles : [];
  const perms = me.permissions || {};

  if (roles.includes("trainee") || roles.length === 0) {
    cards.push(`
      <a href="/trainee/" class="portal-card trainee">
        <div class="portal-content">
          <div class="d-flex align-items-center gap-3">
            <div class="icon-circle icon-trainee mb-0">
              <i class="fas fa-user-graduate"></i>
            </div>
            <div>
              <h4 class="fw-bold mb-1">Trainee Portal</h4>
              <small class="text-muted en">Cổng dành cho học viên</small>
            </div>
          </div>
          <p class="small text-muted mt-3 mb-0">
            Xem khóa học, đăng ký, điểm danh và theo dõi lịch sử/chứng chỉ.<br />
            <span class="en">Browse courses, register, check in, and review learning history.</span>
          </p>
          <div class="portal-action text-primary">
            <span>Access</span>
            <i class="fas fa-arrow-right"></i>
          </div>
        </div>
      </a>
    `);
  }

  if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
    cards.push(`
      <a href="/client/" class="portal-card client">
        <div class="portal-content">
          <div class="d-flex align-items-center gap-3">
            <div class="icon-circle icon-client mb-0">
              <i class="fas fa-building"></i>
            </div>
            <div>
              <h4 class="fw-bold mb-1">Client Portal</h4>
              <small class="text-muted en">Cổng dành cho doanh nghiệp</small>
            </div>
          </div>
          <p class="small text-muted mt-3 mb-0">
            Quản lý nhu cầu đào tạo, thông tin liên hệ và hồ sơ doanh nghiệp.<br />
            <span class="en">Manage training inquiries, contact details, and corporate profile.</span>
          </p>
          <div class="portal-action text-info">
            <span>Access</span>
            <i class="fas fa-arrow-right"></i>
          </div>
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
            <div>
              <h4 class="fw-bold mb-1">Classroom Management</h4>
              <small class="text-muted en">Quản lý lớp học</small>
            </div>
          </div>
          <p class="small text-muted mt-3 mb-0">
            Theo dõi lớp học, điểm danh, nhắc nhở khảo sát và xuất báo cáo.<br />
            <span class="en">Monitor classes, check-ins, survey reminders, and export reports.</span>
          </p>
          <div class="portal-action text-success">
            <span>Access</span>
            <i class="fas fa-arrow-right"></i>
          </div>
        </div>
      </a>
    `);
  }

  grid.innerHTML = cards.join("");
}

function showUnauthenticated() {
  $("hubPortalSection")?.classList.add("d-none");
  $("hubAuthSection")?.classList.remove("d-none");
  $("hubAdminGear")?.classList.add("d-none");
  setStep("email");
}

async function hydrateHubSession() {
  const token = localStorage.getItem("sessionToken") || localStorage.getItem("pdc_trainee_token") || "";
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin", headers });
    const json = await res.json();
    if (json?.authenticated) {
      if (json.roles) localStorage.setItem("userRoles", JSON.stringify(json.roles));
      if (json.email) localStorage.setItem("userEmail", json.email);
      const next = getNextParam();
      if (next) {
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
    showAlert("Vui lòng nhập địa chỉ email hợp lệ. / Please enter a valid email address.");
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
      showAlert(json?.error || "Không thể kiểm tra tài khoản.");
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
    showAlert(err?.message || "Lỗi kết nối máy chủ.");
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
      showAlert(json?.error || "Không thể gửi mã OTP.");
      return;
    }
    if ($("hubOtpEmailLabel")) $("hubOtpEmailLabel").textContent = activeEmail;
    setStep("otp");
    $("hubOtpInput")?.focus();
  } catch (err) {
    showAlert(err?.message || "Lỗi gửi mã OTP.");
  }
}

async function handleVerifyPin() {
  const pin = String($("hubPinInput")?.value || "").trim();
  if (!/^\d{4}$/.test(pin)) {
    showAlert("Mã PIN phải gồm 4 chữ số. / PIN must be 4 digits.");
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
      showAlert(json?.error || "Mã PIN không đúng. / Invalid PIN.");
      return;
    }
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession();
  } catch (err) {
    showAlert(err?.message || "Lỗi xác thực PIN.");
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function handleVerifyOtp() {
  const otp = String($("hubOtpInput")?.value || "").trim();
  if (!otp || otp.length < 4) {
    showAlert("Vui lòng nhập mã OTP. / Please enter your OTP code.");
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
      showAlert(json?.error || "Mã OTP không hợp lệ hoặc đã hết hạn.");
      return;
    }
    if (window.syncMultiPortalSession) window.syncMultiPortalSession(json.data);
    await hydrateHubSession();
  } catch (err) {
    showAlert(err?.message || "Lỗi xác thực OTP.");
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

  $("hubLogoutBtn")?.addEventListener("click", () => {
    if (window.clearMultiPortalSession) window.clearMultiPortalSession();
    showUnauthenticated();
  });

  hydrateHubSession();
});
