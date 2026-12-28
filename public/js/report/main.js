import { escapeHtml } from "/js/shared/dom.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { generateQrSvg } from "/js/shared/qr.js";
import { t, applyI18n } from "/js/shared/i18n.js";
import "/js/shared/i18n-report.js";

applyI18n();

const REPORT_TOKEN_KEY = "pdhub_report_token";
const REPORT_EXP_KEY = "pdhub_report_exp";
const REPORT_EMAIL_KEY = "pdhub_report_email";
const REPORT_ROLE_KEY = "pdhub_report_role";

let allSectionsData = [];
let currentFilter = "all";
let currentModalSection = null;
let detailModal = null;
let livePermissions = {
  classroom_view_export: true,
  classroom_profile_register: false,
  classroom_checkin_reminder: false,
  assign_business_roles: false
};

function getReportToken() {
  let token = localStorage.getItem(REPORT_TOKEN_KEY) || sessionStorage.getItem(REPORT_TOKEN_KEY) || "";
  let expStr = localStorage.getItem(REPORT_EXP_KEY) || sessionStorage.getItem(REPORT_EXP_KEY) || "";
  let exp = Date.parse(expStr);

  // Self-healing fallback: if legacy key missing/expired but OAuth session token exists
  if (!token || !exp || exp <= Date.now()) {
    const fallbackToken = localStorage.getItem("sessionToken") || localStorage.getItem("adminSessionToken") || "";
    const userRolesJson = localStorage.getItem("userRoles") || "[]";
    let roles = [];
    try { roles = JSON.parse(userRolesJson); } catch (_) {}

    if (fallbackToken && (roles.includes("report_viewer") || roles.includes("pdadmin") || roles.includes("admin") || roles.includes("super_user"))) {
      token = fallbackToken;
      const email = localStorage.getItem("userEmail") || localStorage.getItem("adminEmail") || "";
      const expIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
      setReportSession({
        token,
        expiresAt: expIso,
        email,
        role: roles.includes("super_user") ? "super_user" : roles.includes("admin") ? "admin" : roles.includes("pdadmin") ? "pdadmin" : "report_viewer"
      });
      return token;
    }

    return "";
  }
  return token;
}

function setReportSession(data) {
  localStorage.setItem(REPORT_TOKEN_KEY, data.token || "");
  localStorage.setItem(REPORT_EXP_KEY, data.expiresAt || "");
  localStorage.setItem(REPORT_EMAIL_KEY, data.email || "");
  localStorage.setItem(REPORT_ROLE_KEY, data.role || "report_viewer");
  if (window.syncMultiPortalSession) {
    try { window.syncMultiPortalSession(data); } catch (_) {}
  }
}

function clearReportSession() {
  if (window.clearMultiPortalSession) {
    try { window.clearMultiPortalSession(); } catch (_) {}
  }
  localStorage.removeItem(REPORT_TOKEN_KEY);
  localStorage.removeItem(REPORT_EXP_KEY);
  localStorage.removeItem(REPORT_EMAIL_KEY);
  localStorage.removeItem(REPORT_ROLE_KEY);
  sessionStorage.removeItem(REPORT_TOKEN_KEY);
  sessionStorage.removeItem(REPORT_EXP_KEY);
  sessionStorage.removeItem(REPORT_EMAIL_KEY);
  sessionStorage.removeItem(REPORT_ROLE_KEY);
}

function logoutReport() {
  clearReportSession();
  document.getElementById("profileBtn").classList.add("hidden");
  location.reload();
}

function showLoader(show, text = "Đang xử lý dữ liệu...") {
  const overlay = document.getElementById("loadingOverlay");
  document.getElementById("loadingText").innerText = text;
  overlay.classList.toggle("hidden", !show);
}

function showLoginMsg(text, cls = "") {
  const el = document.getElementById("loginMessage");
  el.className = "empty mt-4 " + cls;
  el.innerText = text;
}

async function checkAutoLogin() {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("debug") === "1") {
    const dbg = document.getElementById("debugTokenContainer");
    if (dbg) dbg.classList.remove("hidden");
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
  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    const me = await res.json();
    if (me?.authenticated && me.email) {
      if (me.permissions?.classroom_view_export) {
        const roles = Array.isArray(me.roles) ? me.roles : [];
        localStorage.setItem("pdhub_report_email", me.email);
        localStorage.setItem("pdhub_report_role", roles.includes("super_user") ? "super_user" : roles.includes("admin") ? "admin" : roles.includes("pdadmin") ? "pdadmin" : "report_viewer");
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        document.documentElement.classList.remove("auth-checking");
        if (window.initUserMenu) window.initUserMenu(me);
        showPane("reportApp");
        document.getElementById("profileBtn").classList.remove("hidden");
        await loadReportData();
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
  } catch (_) {}

  localStorage.removeItem(REPORT_TOKEN_KEY);
  if (urlParams.get("local_login") === "1") {
    document.documentElement.classList.remove("auth-checking");
    showPane("loginCard");
    return;
  }
  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}

function canManageIpWhitelist() {
  const role = String(localStorage.getItem(REPORT_ROLE_KEY) || "").toLowerCase().trim();
  if (role === "pdadmin" || role === "admin" || role === "super_user") return true;
  try {
    const arr = JSON.parse(localStorage.getItem("userRoles") || "[]");
    if (Array.isArray(arr)) {
      return arr.some((r) => ["pdadmin", "admin", "super_user"].includes(String(r || "").toLowerCase().trim()));
    }
  } catch (_) {}
  return false;
}

function showPane(id) {
  document
    .getElementById("loginCard")
    .classList.toggle("hidden", id !== "loginCard");
  document
    .getElementById("reportApp")
    .classList.toggle("hidden", id !== "reportApp");
  document
    .getElementById("reportProfile")
    .classList.toggle("hidden", id !== "reportProfile");
  const qrBtn = document.getElementById("btnShowCheckinQr");
  if (qrBtn) qrBtn.classList.toggle("hidden", id === "loginCard");
  const ipwlBtn = document.getElementById("btnOpenIpWhitelist");
  if (ipwlBtn) ipwlBtn.classList.toggle("hidden", id === "loginCard" || !canManageIpWhitelist());
  const topNav = document.getElementById("reportTopNav");
  if (topNav) topNav.classList.toggle("hidden", id === "loginCard");
}

// Login steps
async function sendOtp(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  if (!email) return showLoginMsg("Vui lòng nhập email Admin.", "warn");

  const oldText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Checking...";

  try {
    const checkRes = await fetch(
      "/api/auth/access-type?email=" +
        encodeURIComponent(email) +
        "&portal=report",
    );
    const json = await checkRes.json().catch(() => ({}));
    if (!checkRes.ok || !json.success)
      throw new Error(json.error || "Access check failed.");

    if (json.data && json.data.hasPin) {
      document.getElementById("stepEmail").classList.add("hidden");
      document.getElementById("stepChoice").classList.remove("hidden");
      showLoginMsg("Please choose your login method.", "ok");
    } else {
      await requestReportOtp(email, btn, oldText);
    }
  } catch (err) {
    showLoginMsg(err.message || "Lỗi kiểm tra quyền truy cập.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = oldText;
  }
}

function showReportPinEntry() {
  document.getElementById("stepChoice").classList.add("hidden");
  document.getElementById("stepPin").classList.remove("hidden");
}

async function requestReportOtp(email, btn, originalText) {
  email =
    email ||
    document.getElementById("adminEmail").value.trim().toLowerCase();
  if (!btn) btn = document.querySelector("#stepChoice button.btn-light");
  if (!originalText && btn) originalText = btn.innerText;

  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    const res = await fetch("/api/admin/auth/send-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Gửi OTP thất bại.");

    document.getElementById("stepEmail").classList.add("hidden");
    document.getElementById("stepChoice").classList.add("hidden");
    document.getElementById("stepOtp").classList.remove("hidden");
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

async function submitReportPin(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  const pin = document.getElementById("reportPin").value.trim();
  if (!/^\d{4}$/.test(pin))
    return showLoginMsg("Vui lòng nhập đúng 4 chữ số PIN.", "warn");

  const oldText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Verifying...";

  try {
    const res = await fetch("/api/auth/verify-pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, pin, portal: "report" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success || !json.data || !json.data.ok) {
      throw new Error(json.error || "Mã PIN không chính xác.");
    }

    setReportSession(json.data || {});
    document.getElementById("profileBtn").classList.remove("hidden");
    showPane("reportApp");
    await loadReportData();
  } catch (err) {
    showLoginMsg(err.message || "Lỗi xác thực PIN.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = oldText;
  }
}

async function verifyOtp(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  const otp = document.getElementById("otpCode").value.trim();
  if (!/^\d{6}$/.test(otp))
    return showLoginMsg("Vui lòng nhập đúng 6 chữ số OTP.", "warn");

  const oldText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Đang xác thực...";

  try {
    const res = await fetch("/api/admin/auth/verify-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, otp }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(
        json.error || "Mã xác thực không đúng hoặc đã hết hạn.",
      );

    const data = json.data || {};
    setReportSession(data);

    if (!data.hasPin) {
      new bootstrap.Modal(
        document.getElementById("setupPinModal"),
      ).show();
    } else {
      finalizeReportLogin();
    }
  } catch (err) {
    showLoginMsg(err.message || "Lỗi xác thực.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = oldText;
  }
}

function finalizeReportLogin() {
  document.getElementById("profileBtn").classList.remove("hidden");
  showPane("reportApp");
  document.title = "Báo cáo Lớp học · PD Hub";
  loadReportData();
}

async function processReportPinFirst(btn) {
  const pin = document.getElementById("newPinInput").value.trim();
  const confirmPin = document.getElementById("confirmNewPinInput").value.trim();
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
      msgEl.textContent =
        "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
      msgEl.classList.remove("hidden");
    }
    return;
  }

  const oldText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";

  try {
    const res = await fetch("/api/auth/set-pin", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ pin }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Set PIN failed.");

    const modalEl = document.getElementById("setupPinModal");
    const modalInstance = bootstrap.Modal.getInstance(modalEl);
    if (modalInstance) modalInstance.hide();
    document.body.classList.remove("modal-open");
    document.body.style = "";
    document
      .querySelectorAll(".modal-backdrop")
      .forEach((b) => b.remove());

    finalizeReportLogin();
  } catch (err) {
    if (msgEl) {
      msgEl.textContent = "Lỗi tạo PIN: " + err.message;
      msgEl.classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.innerText = oldText;
  }
}

async function updateReportPin(btn) {
  const pin = document.getElementById("changePinInput").value.trim();
  const confirmPin = document.getElementById("confirmChangePinInput").value.trim();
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
      msgEl.textContent =
        "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    return;
  }

  const oldText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";

  try {
    const res = await fetch("/api/auth/set-pin", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ pin }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Update PIN failed.");

    if (msgEl) {
      msgEl.className = "small mt-2 text-success fw-bold";
      msgEl.textContent = "Đổi PIN thành công!";
    }
    document.getElementById("changePinInput").value = "";
    document.getElementById("confirmChangePinInput").value = "";
  } catch (err) {
    if (msgEl) {
      msgEl.className = "small mt-2 text-danger";
      msgEl.textContent = "Lỗi đổi PIN: " + err.message;
    }
  } finally {
    btn.disabled = false;
    btn.innerText = oldText;
  }
}

function toggleReportProfile() {
  const btn = document.getElementById("profileBtn");
  const profileVisible = !document
    .getElementById("reportProfile")
    .classList.contains("hidden");
  if (profileVisible) {
    showPane("reportApp");
    btn.innerText = "Profile";
    document.title = "Báo cáo Lớp học · PD Hub";
  } else {
    showPane("reportProfile");
    btn.innerText = "Back to Reports";
    document.title = "Admin Profile · PD Hub";
    document.getElementById("profileEmail").innerText =
      localStorage.getItem(REPORT_EMAIL_KEY) || "N/A";
    document.getElementById("profileRole").innerText =
      localStorage.getItem(REPORT_ROLE_KEY) || "report_viewer";
  }
}

function backToChoice() {
  document.getElementById("stepPin").classList.add("hidden");
  document.getElementById("stepOtp").classList.add("hidden");
  document.getElementById("stepChoice").classList.remove("hidden");
}

function backToEmail() {
  document.getElementById("stepChoice").classList.add("hidden");
  document.getElementById("stepPin").classList.add("hidden");
  document.getElementById("stepOtp").classList.add("hidden");
  document.getElementById("stepEmail").classList.remove("hidden");
  showLoginMsg("Nhập email admin của bạn.");
}

async function loginWithDebugToken() {
  const token = document.getElementById("debugToken").value.trim();
  if (!token) return showLoginMsg("Vui lòng nhập DEBUG_TOKEN.", "warn");

  showLoader(true, "Đang xác thực Token...");
  try {
    const res = await fetch("/api/admin/status", {
      headers: { "x-debug-token": token },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Token không hợp lệ.");

    // Record audit log for debug token usage
    fetch("/api/log/access", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        page: "report",
        scope: "debug_token_auth",
        email: "debug@pdhub",
        path: location.pathname,
        detail: "Emergency DEBUG_TOKEN used on report dashboard",
      }),
      keepalive: true,
    }).catch(() => {});

    // Save mock session exp
    setReportSession({
      token: token,
      email: "debug@pdhub",
      role: "admin",
      expiresAt: new Date(Date.now() + 4 * 3600000).toISOString(),
    });
      showPane("reportApp");
    await loadReportData();
  } catch (err) {
    showLoginMsg(err.message, "bad");
  } finally {
    showLoader(false);
  }
}

// Load Report Data
async function loadReportData(retriedCookie = false, loadingText = "Đang tải danh sách lớp học...") {
  showLoader(true, loadingText || "Đang tải danh sách lớp học...");
  const token = retriedCookie ? "" : getReportToken();

  try {
    const res = await fetch("/api/report/report-data", {
      credentials: "same-origin",
      headers: token ? { Authorization: "Bearer " + token } : {},
    });
    if (res.status === 401) {
      if (token && !retriedCookie) {
        try {
          const meRes = await fetch("/api/auth/me", { credentials: "same-origin" });
          const me = await meRes.json().catch(() => ({}));
          if (me?.authenticated && me.email) {
            localStorage.removeItem(REPORT_TOKEN_KEY);
            return await loadReportData(true, loadingText);
          }
        } catch (_) {}
      }
      clearReportSession();
      window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
      return;
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Không thể tải dữ liệu báo cáo.");

    allSectionsData = json.data || [];
    if (json.permissions) {
      livePermissions = json.permissions;
    }
    const bizBtn = document.getElementById("btnOpenBusinessRoles");
    if (bizBtn) {
      bizBtn.classList.toggle("hidden", !livePermissions.assign_business_roles);
    }
    const ipwlBtn = document.getElementById("btnOpenIpWhitelist");
    if (ipwlBtn) {
      ipwlBtn.classList.toggle("hidden", !canManageIpWhitelist());
    }
    renderCards();
  } catch (err) {
    const grid = document.getElementById("cardsGrid");
    if (grid) {
      grid.innerHTML = `<div class="col-12"><div class="alert alert-danger">${escapeHtml(err.message || "Không thể tải dữ liệu báo cáo.")}</div></div>`;
    }
  } finally {
    showLoader(false);
  }
}

function renderCards() {
  const container = document.getElementById("cardsGrid");
  const label = document.getElementById("totalClassesLabel");

  let filtered = [...allSectionsData];
  if (currentFilter === "open") {
    filtered = filtered.filter((s) => {
      const st = String(s.status).toLowerCase();
      return (
        (st.includes("open") ||
        st.includes("đang mở") ||
        st.includes("in progress")) &&
        st !== "registration closed"
      );
    });
  } else if (currentFilter === "closed") {
    filtered = filtered.filter((s) => {
      const st = String(s.status).toLowerCase();
      return (
        st.includes("completed") ||
        st.includes("hoan thanh") ||
        st === "closed" ||
        st === "registration closed"
      );
    });
  }

  // Advanced Filters
  const searchName = (
    document.getElementById("filterCourseName")?.value || ""
  )
    .toLowerCase()
    .trim();
  const fromDate = document.getElementById("filterDateFrom")?.value;
  const toDate = document.getElementById("filterDateTo")?.value;

  let fromMs = 0;
  if (fromDate) fromMs = new Date(fromDate).getTime();
  let toMs = Infinity;
  if (toDate) toMs = new Date(toDate).getTime() + 86399999; // include the whole day

  let hasUnparseableDates = false;

  if (searchName || fromDate || toDate) {
    filtered = filtered.filter((s) => {
      if (searchName) {
        const cName = String(s.courseName || "").toLowerCase();
        const sId = String(s.sectionId || "").toLowerCase();
        const sDate = String(s.sectionDate || "").toLowerCase();
        const sVenue = String(s.venue || "").toLowerCase();
        if (
          !cName.includes(searchName) &&
          !sId.includes(searchName) &&
          !sDate.includes(searchName) &&
          !sVenue.includes(searchName)
        ) {
          return false;
        }
      }
      if (fromMs > 0 || toMs < Infinity) {
        const sMs = parseDate(s.dateStart || s.sectionDate || "");
        if (sMs > 0) {
          if (sMs < fromMs) return false;
          if (sMs > toMs) return false;
        } else {
          hasUnparseableDates = true;
          if (fromMs > 0) return false;
        }
      }
      return true;
    });
  }

  const dateWarnEl = document.getElementById("dateFilterWarn");
  if (dateWarnEl) {
    dateWarnEl.classList.toggle("hidden", !(hasUnparseableDates && (fromMs > 0 || toMs < Infinity)));
  }

  // Sorting
  const sortMode = document.getElementById("sortSections")?.value || "newest";
  filtered.sort((a, b) => {
    if (sortMode === "name_asc") {
      return String(a.courseName || "").localeCompare(String(b.courseName || ""));
    }
    if (sortMode === "reg_desc") {
      return (b.registeredCount || 0) - (a.registeredCount || 0);
    }
    if (sortMode === "checkin_desc") {
      return (b.checkinRate || 0) - (a.checkinRate || 0);
    }
    const dateA = parseDate(a.dateStart || a.sectionDate || "") || Number(a.checkinEndTimestamp) || 0;
    const dateB = parseDate(b.dateStart || b.sectionDate || "") || Number(b.checkinEndTimestamp) || 0;
    // Always pin TBD / unparseable dates (<= 0) to the bottom
    if (dateA <= 0 && dateB <= 0) return String(a.sectionId || "").localeCompare(String(b.sectionId || ""));
    if (dateA <= 0) return 1;
    if (dateB <= 0) return -1;
    if (sortMode === "oldest") {
      return dateA - dateB;
    }
    // default "newest"
    return dateB - dateA;
  });

  label.innerText = `Tìm thấy ${filtered.length} lớp học`;

  if (filtered.length === 0) {
    container.innerHTML = `<div class="col-12"><div class="empty">Không tìm thấy lớp học nào phù hợp.</div></div>`;
    return;
  }

  container.innerHTML = filtered
    .map((sec) => {
      const regCount = sec.registeredCount || 0;
      const isWalkinCheckin = sec.checkinRate === null;
      const isWalkinFeedback = sec.feedbackRate === null;
      const checkinPercent = regCount > 0 ? Math.round(((sec.checkinCount || 0) / regCount) * 100) : 0;
      const feedbackPercent = regCount > 0 ? Math.round(((sec.feedbackCount || 0) / regCount) * 100) : 0;
      const checkinRateLabel = isWalkinCheckin ? `— (${sec.checkinCount || 0}/0)` : `${checkinPercent}% (${sec.checkinCount || 0}/${regCount})`;
      const feedbackRateLabel = isWalkinFeedback ? `— (${sec.feedbackCount || 0}/0)` : `${feedbackPercent}% (${sec.feedbackCount || 0}/${regCount})`;
      const stBadge = String(sec.status).toLowerCase();
      const isOpen =
        (stBadge.includes("open") ||
        stBadge.includes("đang mở") ||
        stBadge.includes("in progress")) &&
        stBadge !== "registration closed";
      const statusClass = isOpen ? "badge-open" : "badge-closed";

      return `
    <div class="col-lg-4 col-md-6 col-sm-12">
      <div class="card class-card" onclick="openClassDetail('${sec.sectionId}')">
        <div class="d-flex justify-content-between align-items-start mb-2">
          <span class="badge ${statusClass}">${escapeHTML(sec.status)}</span>
          <small class="text-muted fw-bold">${escapeHTML(sec.sectionId)}</small>
        </div>
        <h5 class="class-title">${escapeHTML(sec.courseName)}</h5>
        
        <div class="class-info-item">
          <i class="far fa-clock"></i>
          <span>${escapeHTML(sec.sectionDate || "Chưa xếp lịch")}</span>
        </div>
        <div class="class-info-item">
          <i class="fas fa-map-marker-alt"></i>
          <span>${escapeHTML(sec.venue || "N/A")}</span>
        </div>
        
        <div class="rate-section">
          <div class="rate-label">
            <span>Học viên đăng ký:</span>
            <span class="text-dark fw-bold">${regCount}</span>
          </div>
          <div class="rate-label">
            <span>Tỉ lệ điểm danh:</span>
            <span class="text-primary fw-bold">${checkinRateLabel}</span>
          </div>
          <div class="progress">
            <div class="progress-bar progress-bar-checkin" style="width: ${checkinPercent}%"></div>
          </div>
          
          <div class="rate-label">
            <span>Tỉ lệ feedback:</span>
            <span class="text-info fw-bold">${feedbackRateLabel}</span>
          </div>
          <div class="progress mb-0">
            <div class="progress-bar progress-bar-feedback" style="width: ${feedbackPercent}%"></div>
          </div>
        </div>
      </div>
    </div>
  `;
    })
    .join("");
}

function filterSections(mode) {
  currentFilter = mode;
  document
    .getElementById("btnFilterAll")
    .classList.toggle("active", mode === "all");
  document
    .getElementById("btnFilterOpen")
    .classList.toggle("active", mode === "open");
  document
    .getElementById("btnFilterClosed")
    .classList.toggle("active", mode === "closed");
  renderCards();
}

function openClassDetail(sectionId) {
  const sec = allSectionsData.find((s) => s.sectionId === sectionId);
  if (!sec) return;
  currentModalSection = sec;

  document.getElementById("modalClassTitle").innerText = sec.courseName;
  document.getElementById("modalClassObjectives").innerText =
    sec.courseObjectives || "Nội dung/Mục tiêu chưa được cập nhật.";
  document.getElementById("modalClassId").innerText = sec.sectionId;
  document.getElementById("modalClassDate").innerText =
    sec.sectionDate || "N/A";
  document.getElementById("modalClassVenue").innerText =
    sec.venue || "N/A";
  document.getElementById("modalClassRegCount").innerText =
    sec.registeredCount;
  document.getElementById("modalClassFbCount").innerText =
    sec.feedbackCount;

  applyStaffToolbarPermissions(sec);

  // Reset report tab state on modal open
  const reportEmailSwitch = document.getElementById("reportShowEmail");
  if (reportEmailSwitch) reportEmailSwitch.checked = false;
  if (typeof currentSessionLoggedReveals !== "undefined") currentSessionLoggedReveals.clear();

  renderModalTrainees(sec);

  // Open modal
  if (!detailModal) {
    detailModal = new bootstrap.Modal(
      document.getElementById("classDetailModal"),
    );
  }

  // Default to first tab
  const firstTab = document.querySelector(
    "#detailTabs button:first-child",
  );
  bootstrap.Tab.getInstance(firstTab)?.show() ||
    new bootstrap.Tab(firstTab).show();

  detailModal.show();
}

let currentTrainees = [];
let currentSlots = [];
let currentMappings = [];

let regSort = { column: "registeredAt", asc: false };
let checkinSort = { column: "latestTime", asc: false };
let feedbackSort = { column: "latestTime", asc: false };

const getTraineeDisplayName = (t) => {
  let name = String(t.name || "").trim();
  if (!name || name === "Học viên") {
    if (t.email) {
      name = t.email.split("@")[0];
    } else {
      name = "Học viên";
    }
  }
  return name;
};

function getSortIcon(column, sortState) {
  if (sortState.column !== column) {
    return `<i class="fas fa-sort ms-1 text-muted" style="font-size: 0.8rem;"></i>`;
  }
  return sortState.asc
    ? `<i class="fas fa-sort-up ms-1 text-primary" style="font-size: 0.8rem;"></i>`
    : `<i class="fas fa-sort-down ms-1 text-primary" style="font-size: 0.8rem;"></i>`;
}

function sortRegTab(column) {
  if (regSort.column === column) {
    regSort.asc = !regSort.asc;
  } else {
    regSort.column = column;
    regSort.asc = column === "name" || column === "index";
  }
  renderRegTab();
}

function sortCheckinTab(column) {
  if (checkinSort.column === column) {
    checkinSort.asc = !checkinSort.asc;
  } else {
    checkinSort.column = column;
    checkinSort.asc = column === "name" || column === "index";
  }
  renderCheckinTab();
}

function sortFeedbackTab(column) {
  if (feedbackSort.column === column) {
    feedbackSort.asc = !feedbackSort.asc;
  } else {
    feedbackSort.column = column;
    feedbackSort.asc = column === "name" || column === "index";
  }
  renderFeedbackTab();
}

function renderRegTab() {
  const trainees = [...currentTrainees].filter(
    (tr) => String(tr.registrationStatus || "").trim().toLowerCase() !== "withdrawn"
  );
  const canRemove = Boolean(livePermissions.classroom_profile_register);

  trainees.sort((a, b) => {
    let valA, valB;
    if (regSort.column === "index") {
      valA = a.originalIndex;
      valB = b.originalIndex;
    } else if (regSort.column === "name") {
      valA = String(a.name || "")
        .trim()
        .toLowerCase();
      valB = String(b.name || "")
        .trim()
        .toLowerCase();
    } else if (regSort.column === "registeredAt") {
      valA = parseDate(a.registeredAt || "");
      valB = parseDate(b.registeredAt || "");
    }

    if (valA < valB) return regSort.asc ? -1 : 1;
    if (valA > valB) return regSort.asc ? 1 : -1;
    return 0;
  });

  const headerHtml = `
  <th style="width: 70px; cursor: pointer; user-select: none;" onclick="sortRegTab('index')">STT ${getSortIcon("index", regSort)}</th>
  <th style="cursor: pointer; user-select: none;" onclick="sortRegTab('name')">${t("report.tbl.trainee")} ${getSortIcon("name", regSort)}</th>
  <th style="cursor: pointer; user-select: none;" onclick="sortRegTab('registeredAt')">${t("report.tbl.registered_at")} ${getSortIcon("registeredAt", regSort)}</th>
  ${canRemove ? `<th style="width: 96px;" class="text-end">${t("report.reg.actions")}</th>` : ""}
`;
  document.getElementById("tableRegHeader").innerHTML = headerHtml;

  const body = document.getElementById("tableRegBody");
  if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${canRemove ? 4 : 3}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
  } else {
    body.innerHTML = trainees
      .map(
        (tr, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>
        <div><b>${escapeHTML(getTraineeDisplayName(tr))}</b></div>
        <small class="text-secondary" style="font-size: 11px;">${escapeHTML(tr.email)}</small>
      </td>
      <td class="text-secondary">${escapeHTML(formatTimestampDisplay(tr.registeredAt))}</td>
      ${canRemove ? `<td class="text-end"><button type="button" class="btn btn-outline-danger btn-sm btn-remove-reg" data-remove-email="${escapeHTML(tr.email)}" data-remove-name="${escapeHTML(getTraineeDisplayName(tr))}" title="${escapeHTML(t("report.reg.remove_btn"))}"><i class="fas fa-trash-alt"></i></button></td>` : ""}
    </tr>
  `,
      )
      .join("");
  }

  if (body && !body.dataset.removeDelegated) {
    body.dataset.removeDelegated = "1";
    body.addEventListener("click", (e) => {
      const btn = e.target?.closest?.(".btn-remove-reg");
      if (!btn) return;
      const email = btn.getAttribute("data-remove-email") || "";
      const name = btn.getAttribute("data-remove-name") || email;
      openRemoveRegModal(email, name);
    });
  }
}

function renderCheckinTab() {
  const trainees = [...currentTrainees];
  const slots = currentSlots;

  trainees.sort((a, b) => {
    let valA, valB;
    if (checkinSort.column === "index") {
      valA = a.originalIndex;
      valB = b.originalIndex;
    } else if (checkinSort.column === "name") {
      valA = String(a.name || "")
        .trim()
        .toLowerCase();
      valB = String(b.name || "")
        .trim()
        .toLowerCase();
    } else if (checkinSort.column === "rate") {
      valA = a.checkinCompletionRate;
      valB = b.checkinCompletionRate;
    } else if (checkinSort.column === "latestTime") {
      valA = a.latestCheckinMs;
      valB = b.latestCheckinMs;
    }

    if (valA < valB) return checkinSort.asc ? -1 : 1;
    if (valA > valB) return checkinSort.asc ? 1 : -1;
    return 0;
  });

  const slotHeaders = slots
    .map((s, idx) => {
      const displayDate =
        formatTimestampDisplay(s.dateStr).split(" ")[0] || "Ca";
      return `<th class="text-center" style="font-size: 11px; white-space: nowrap;">Ca ${idx + 1}<br><span class="fw-normal text-muted" style="font-size: 10px;">${escapeHTML(displayDate)}</span></th>`;
    })
    .join("");
  const headerHtml = `
  <th style="width: 70px; cursor: pointer; user-select: none;" onclick="sortCheckinTab('index')">STT ${getSortIcon("index", checkinSort)}</th>
  <th style="cursor: pointer; user-select: none;" onclick="sortCheckinTab('name')">Họ tên / Email ${getSortIcon("name", checkinSort)}</th>
  ${slotHeaders}
  <th class="text-center" style="cursor: pointer; user-select: none;" onclick="sortCheckinTab('latestTime')">Cập nhật lúc ${getSortIcon("latestTime", checkinSort)}</th>
  <th class="text-center" style="cursor: pointer; user-select: none;" onclick="sortCheckinTab('rate')">Tỉ lệ hoàn thành ${getSortIcon("rate", checkinSort)}</th>
`;
  document.getElementById("tableCheckinHeader").innerHTML = headerHtml;

  const body = document.getElementById("tableCheckinBody");
  if (slots.length === 0) {
    document.getElementById("tableCheckinHeader").innerHTML =
      `<tr><th>STT</th><th>Học viên</th><th class="text-center">Trạng thái</th></tr>`;
    body.innerHTML = `<tr><td colspan="3" class="text-center text-muted">Lớp học này chưa cấu hình buổi điểm danh.</td></tr>`;
  } else if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${slots.length + 4}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
  } else {
    body.innerHTML = trainees
      .map((t, idx) => {
        const starCells = t.checkinStatus
          .map((st) => {
            let icon = "";
            if (st.status === "checked") {
              icon = `<i class="fas fa-check-circle text-success" title="Có mặt lúc: ${escapeHTML(formatTimestampDisplay(st.timestamp))}"></i>`;
            } else if (st.status === "absent") {
              icon = `<i class="fas fa-times-circle text-danger" title="Vắng mặt"></i>`;
            } else {
              icon = `<i class="fas fa-minus-circle text-muted" title="Chưa diễn ra"></i>`;
            }
            return `<td class="text-center"><div class="star-indicator">${icon}</div></td>`;
          })
          .join("");

        const rate = Math.round(t.checkinCompletionRate * 100);
        const rateClass =
          rate === 100
            ? "text-success"
            : rate > 0
              ? "text-primary"
              : "text-danger";
        const doneSlots = t.checkinStatus.filter(
          (s) => s.status === "checked",
        ).length;

        return `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div><b>${escapeHTML(getTraineeDisplayName(t))}</b></div>
          <small class="text-secondary" style="font-size: 11px;">${escapeHTML(t.email)}</small>
        </td>
        ${starCells}
        <td class="text-center text-secondary small" style="font-size: 11px;">${escapeHTML(formatTimestampDisplay(t.latestCheckinStr))}</td>
        <td class="text-center fw-bold ${rateClass}">${rate}% (${doneSlots}/${slots.length})</td>
      </tr>
    `;
      })
      .join("");
  }
}

function renderFeedbackTab() {
  const trainees = [...currentTrainees];
  const mappings = currentMappings;

  trainees.sort((a, b) => {
    let valA, valB;
    if (feedbackSort.column === "index") {
      valA = a.originalIndex;
      valB = b.originalIndex;
    } else if (feedbackSort.column === "name") {
      valA = String(a.name || "")
        .trim()
        .toLowerCase();
      valB = String(b.name || "")
        .trim()
        .toLowerCase();
    } else if (feedbackSort.column === "rate") {
      valA = a.feedbackCompletionRate;
      valB = b.feedbackCompletionRate;
    } else if (feedbackSort.column === "latestTime") {
      valA = a.latestFeedbackMs;
      valB = b.latestFeedbackMs;
    }

    if (valA < valB) return feedbackSort.asc ? -1 : 1;
    if (valA > valB) return feedbackSort.asc ? 1 : -1;
    return 0;
  });

  const mappingHeaders = mappings
    .map(
      (m, idx) => {
        const rawTitle = m.formTitle || "Khảo sát";
        const shortTitle = rawTitle.length > 15 ? rawTitle.slice(0, 15) + "..." : rawTitle;
        return `<th class="text-center" style="font-size: 11px; white-space: nowrap;">Đợt ${idx + 1}<br><span class="fw-normal text-muted" style="font-size: 10px;" title="${escapeHTML(rawTitle)}">${escapeHTML(shortTitle)}</span></th>`;
      },
    )
    .join("");
  const headerHtml = `
  <th style="width: 70px; cursor: pointer; user-select: none;" onclick="sortFeedbackTab('index')">STT ${getSortIcon("index", feedbackSort)}</th>
  <th style="cursor: pointer; user-select: none;" onclick="sortFeedbackTab('name')">Họ tên / Email ${getSortIcon("name", feedbackSort)}</th>
  ${mappingHeaders}
  <th class="text-center" style="cursor: pointer; user-select: none;" onclick="sortFeedbackTab('latestTime')">Cập nhật lúc ${getSortIcon("latestTime", feedbackSort)}</th>
  <th class="text-center" style="cursor: pointer; user-select: none;" onclick="sortFeedbackTab('rate')">Tỉ lệ hoàn thành ${getSortIcon("rate", feedbackSort)}</th>
`;
  document.getElementById("tableFeedbackHeader").innerHTML = headerHtml;

  const body = document.getElementById("tableFeedbackBody");
  if (mappings.length === 0) {
    document.getElementById("tableFeedbackHeader").innerHTML =
      `<tr><th>STT</th><th>Học viên</th><th class="text-center">Trạng thái</th></tr>`;
    body.innerHTML = `<tr><td colspan="3" class="text-center text-muted">Lớp học này chưa cấu hình đợt khảo sát.</td></tr>`;
  } else if (trainees.length === 0) {
    body.innerHTML = `<tr><td colspan="${mappings.length + 4}" class="text-center text-muted">Chưa có học viên nào đăng ký.</td></tr>`;
  } else {
    body.innerHTML = trainees
      .map((t, idx) => {
        const starCells = t.feedbackStatus
          .map((st) => {
            let icon = "";
            if (st.status === "submitted") {
              icon = `<i class="fas fa-check-circle text-success" title="Đã nộp lúc: ${escapeHTML(formatTimestampDisplay(st.timestamp))}"></i>`;
            } else if (st.status === "absent") {
              icon = `<i class="fas fa-times-circle text-danger" title="Bỏ lỡ"></i>`;
            } else {
              icon = `<i class="fas fa-minus-circle text-muted" title="Chưa mở"></i>`;
            }
            return `<td class="text-center"><div class="star-indicator">${icon}</div></td>`;
          })
          .join("");

        const rate = Math.round(t.feedbackCompletionRate * 100);
        const rateClass =
          rate === 100
            ? "text-success"
            : rate > 0
              ? "text-primary"
              : "text-danger";
        const doneFeedbacks = t.feedbackStatus.filter(
          (s) => s.status === "submitted",
        ).length;

        return `
      <tr>
        <td>${idx + 1}</td>
        <td>
          <div><b>${escapeHTML(getTraineeDisplayName(t))}</b></div>
          <small class="text-secondary" style="font-size: 11px;">${escapeHTML(t.email)}</small>
        </td>
        ${starCells}
        <td class="text-center text-secondary small" style="font-size: 11px;">${escapeHTML(formatTimestampDisplay(t.latestFeedbackStr))}</td>
        <td class="text-center fw-bold ${rateClass}">${rate}% (${doneFeedbacks}/${mappings.length})</td>
      </tr>
    `;
      })
      .join("");
  }
}

function renderModalTrainees(sec) {
  currentTrainees = (sec.trainees || []).map((t, idx) => {
    // Pick the latest check-in timestamp across all checked slots.
    // Even if parseDate can't parse it (returns 0), still prefer the last found.
    let latestCheckinMs = -1;
    let latestCheckinStr = "";
    (t.checkinStatus || []).forEach((st) => {
      if (st.status === "checked") {
        const raw = st.timestamp || "";
        const ms = parseDate(raw);
        if (ms > latestCheckinMs) {
          latestCheckinMs = ms;
          latestCheckinStr = raw;
        } else if (latestCheckinMs === -1) {
          // Unparseable but still a real check-in — show whatever string we have
          latestCheckinStr = raw;
        }
      }
    });
    if (latestCheckinMs < 0) latestCheckinMs = 0;
    if (!latestCheckinStr) latestCheckinStr = "N/A";

    let latestFeedbackMs = -1;
    let latestFeedbackStr = "";
    (t.feedbackStatus || []).forEach((st) => {
      if (st.status === "submitted") {
        const raw = st.timestamp || "";
        const ms = parseDate(raw);
        if (ms > latestFeedbackMs) {
          latestFeedbackMs = ms;
          latestFeedbackStr = raw;
        } else if (latestFeedbackMs === -1) {
          latestFeedbackStr = raw;
        }
      }
    });
    if (latestFeedbackMs < 0) latestFeedbackMs = 0;
    if (!latestFeedbackStr) latestFeedbackStr = "N/A";

    return {
      ...t,
      originalIndex: idx,
      latestCheckinMs,
      latestCheckinStr,
      latestFeedbackMs,
      latestFeedbackStr,
    };
  });
  currentSlots = sec.slots || [];
  currentMappings = sec.mappings || [];

  // Default sort on load
  regSort = { column: "registeredAt", asc: false };
  checkinSort = { column: "latestTime", asc: false };
  feedbackSort = { column: "latestTime", asc: false };

  renderRegTab();
  renderCheckinTab();
  renderFeedbackTab();
  renderReportTab();
}

function parseDate(dateStr) {
  const raw = String(dateStr || "").trim();
  if (!raw || /^(tbd|n\/a|none|null|-|chưa xếp lịch)$/i.test(raw)) return 0;

  // 1. DD/MMM/YYYY or DD-MMM-YYYY (e.g. "12/Dec/2026", "04-Nov-2026", "15 May 2026")
  const MONTHS = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };
  const mmmMatch = raw.match(/(\d{1,2})[\/\-\s]+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\/\-\s,]+(\d{4})/i);
  if (mmmMatch) {
    const d = parseInt(mmmMatch[1], 10);
    const m = MONTHS[mmmMatch[2].toLowerCase().slice(0, 3)];
    const y = parseInt(mmmMatch[3], 10);
    const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (timeMatch) {
      return new Date(y, m, d, parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), parseInt(timeMatch[3] || "0", 10)).getTime();
    }
    return new Date(y, m, d).getTime();
  }

  // 2. ISO YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = raw.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (isoMatch) {
    const y = parseInt(isoMatch[1], 10);
    const m = parseInt(isoMatch[2], 10) - 1;
    const d = parseInt(isoMatch[3], 10);
    const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (timeMatch) {
      return new Date(y, m, d, parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), parseInt(timeMatch[3] || "0", 10)).getTime();
    }
    return new Date(y, m, d).getTime();
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY (must run BEFORE Date.parse so 04/05/2026 = May 4, not April 5)
  const dmyMatch = raw.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmyMatch) {
    const d = parseInt(dmyMatch[1], 10);
    const m = parseInt(dmyMatch[2], 10) - 1;
    const y = parseInt(dmyMatch[3], 10);
    const timeMatch = raw.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (timeMatch) {
      return new Date(y, m, d, parseInt(timeMatch[1], 10), parseInt(timeMatch[2], 10), parseInt(timeMatch[3] || "0", 10)).getTime();
    }
    return new Date(y, m, d).getTime();
  }

  // 3. Fallback for named-month formats (e.g. "15 May 2026")
  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function formatTimestampDisplay(raw) {
  if (!raw || raw === "N/A") return raw || "";
  const str = String(raw).trim();
  if (!str) return "";

  // Explicit ISO/UTC with Z or timezone offset (+/-HH:MM): render in Asia/Ho_Chi_Minh (GMT+7)
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const dt = new Date(str);
    if (!Number.isNaN(dt.getTime())) {
      const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).formatToParts(dt).reduce((acc, p) => {
        acc[p.type] = p.value;
        return acc;
      }, {});
      return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
    }
  }

  // Naive YYYY-MM-DD HH:MM:SS (or YYYY/MM/DD) stored in GMT+7: format directly without timezone shift
  const isoNaive = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (isoNaive) {
    const yyyy = isoNaive[1];
    const mm = isoNaive[2].padStart(2, "0");
    const dd = isoNaive[3].padStart(2, "0");
    if (isoNaive[4] !== undefined) {
      const hh = isoNaive[4].padStart(2, "0");
      const min = isoNaive[5].padStart(2, "0");
      const ss = (isoNaive[6] || "00").padStart(2, "0");
      return `${yyyy}/${mm}/${dd} ${hh}:${min}:${ss}`;
    }
    return `${yyyy}/${mm}/${dd}`;
  }

  // Naive DD/MM/YYYY HH:MM:SS stored in GMT+7: format directly without timezone shift
  const dmyNaive = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (dmyNaive) {
    const dd = dmyNaive[1].padStart(2, "0");
    const mm = dmyNaive[2].padStart(2, "0");
    const yyyy = dmyNaive[3];
    if (dmyNaive[4] !== undefined) {
      const hh = dmyNaive[4].padStart(2, "0");
      const min = dmyNaive[5].padStart(2, "0");
      const ss = (dmyNaive[6] || "00").padStart(2, "0");
      return `${yyyy}/${mm}/${dd} ${hh}:${min}:${ss}`;
    }
    return `${yyyy}/${mm}/${dd}`;
  }

  const ms = parseDate(str);
  if (ms > 0) {
    const d = new Date(ms);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    const ss = String(d.getSeconds()).padStart(2, "0");
    return `${yyyy}/${mm}/${dd} ${hh}:${min}:${ss}`;
  }
  return str;
}

const escapeHTML = escapeHtml;

// Resend OTP with countdown for Report login
let reportOtpTimer;
function startReportOtpTimer(sec = 60) {
  const btn = document.getElementById("reportResendOtpBtn");
  if (!btn) return;
  clearInterval(reportOtpTimer);
  btn.disabled = true;
  let t = sec;
  btn.innerText = `Resend OTP in ${t}s`;
  reportOtpTimer = setInterval(() => {
    t--;
    if (t <= 0) {
      clearInterval(reportOtpTimer);
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    } else {
      btn.innerText = `Resend OTP in ${t}s`;
    }
  }, 1000);
}
async function resendReportOtp() {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  if (!email) return showLoginMsg("Please enter admin email.", "warn");
  const btn = document.getElementById("reportResendOtpBtn");
  btn.disabled = true;
  btn.innerText = "Sending...";
  try {
    const res = await fetch("/api/admin/auth/send-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Failed to resend OTP.");
    showLoginMsg("OTP resent. Check your email.", "ok");
    startReportOtpTimer();
  } catch (err) {
    showLoginMsg(err.message || "Failed to resend OTP.", "bad");
    btn.disabled = false;
    btn.innerText = "Resend OTP";
  }
}

// Refresh Data button for class detail modal
async function refreshClassDetail(btnEl) {
  if (!currentModalSection) return;
  const sectionId = currentModalSection.sectionId;
  const btn = btnEl || document.querySelector('#classDetailModal button[onclick*="refreshClassDetail"]') || null;
  const originalText = btn ? btn.innerHTML : "";
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<i class="fas fa-spinner fa-spin me-1"></i>Refreshing...`;
  }
  try {
    const token = getReportToken();
    if (!token) throw new Error("Session expired. Please log in again.");
    const res = await fetch("/api/report/report-data", {
      headers: { Authorization: "Bearer " + token },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Failed to reload report data.");

    allSectionsData = json.data || [];
    if (json.permissions) {
      livePermissions = json.permissions;
    }
    const bizBtn = document.getElementById("btnOpenBusinessRoles");
    if (bizBtn) {
      bizBtn.classList.toggle("hidden", !livePermissions.assign_business_roles);
    }
    const ipwlBtn = document.getElementById("btnOpenIpWhitelist");
    if (ipwlBtn) {
      ipwlBtn.classList.toggle("hidden", !canManageIpWhitelist());
    }
    renderCards();

    const updatedSec = allSectionsData.find(
      (s) => s.sectionId === sectionId,
    );
    if (updatedSec) {
      currentModalSection = updatedSec;
      document.getElementById("modalClassTitle").innerText =
        updatedSec.courseName;
      document.getElementById("modalClassObjectives").innerText =
        updatedSec.courseObjectives || "Objectives not yet updated.";
      document.getElementById("modalClassId").innerText =
        updatedSec.sectionId;
      document.getElementById("modalClassDate").innerText =
        updatedSec.sectionDate || "N/A";
      document.getElementById("modalClassVenue").innerText =
        updatedSec.venue || "N/A";
      document.getElementById("modalClassRegCount").innerText =
        updatedSec.registeredCount;
      document.getElementById("modalClassFbCount").innerText =
        updatedSec.feedbackCount;
      currentFeedbackSummary = null;
      renderModalTrainees(updatedSec);
      if (document.getElementById("tabReport")?.classList.contains("active")) {
        loadReportFeedbackSummary(true);
      }
    } else {
      bootstrap.Modal.getInstance(
        document.getElementById("classDetailModal"),
      )?.hide();
    }
  } catch (e) {
    console.error("Failed to refresh:", e);
    document.getElementById("modalClassTitle").innerText =
      "Error: " + escapeHTML(e.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  }
}

function exportModalCsv() {
  if (!currentModalSection) return;
  const sec = currentModalSection;
  const activeTabBtn = document.querySelector("#detailTabs button.active");
  const tabTarget = activeTabBtn ? activeTabBtn.getAttribute("data-bs-target") : "#tabReg";

  let headers = [];
  let rows = [];
  let filename = "";

  if (tabTarget === "#tabReg") {
    filename = `trainees_${sec.sectionId}.csv`;
    headers = ["STT", "Học viên", "Email", "Thời gian đăng ký"];
    rows = currentTrainees.map((t, idx) => [
      idx + 1,
      getTraineeDisplayName(t),
      t.email || "",
      formatTimestampDisplay(t.registeredAt)
    ]);
  } else if (tabTarget === "#tabCheckin") {
    filename = `attendance_${sec.sectionId}.csv`;
    const slotNames = currentSlots.map((s, i) => `Ca ${i + 1} (${formatTimestampDisplay(s.dateStr).split(" ")[0]})`);
    headers = ["STT", "Học viên", "Email", ...slotNames, "Cập nhật lúc", "Tỉ lệ hoàn thành"];
    rows = currentTrainees.map((t, idx) => {
      const slotVals = t.checkinStatus.map((st) =>
        st.status === "checked" ? "Có mặt" : st.status === "absent" ? "Vắng mặt" : "Chưa diễn ra"
      );
      const rate = Math.round(t.checkinCompletionRate * 100);
      return [
        idx + 1,
        getTraineeDisplayName(t),
        t.email || "",
        ...slotVals,
        formatTimestampDisplay(t.latestCheckinStr),
        `${rate}%`
      ];
    });
  } else if (tabTarget === "#tabFeedback") {
    filename = `feedback_${sec.sectionId}.csv`;
    const formNames = currentMappings.map((m, i) => `Đợt ${i + 1} (${m.formTitle || "Khảo sát"})`);
    headers = ["STT", "Học viên", "Email", ...formNames, "Cập nhật lúc", "Tỉ lệ hoàn thành"];
    rows = currentTrainees.map((t, idx) => {
      const formVals = t.feedbackStatus.map((st) =>
        st.status === "submitted" ? "Đã nộp" : st.status === "absent" ? "Bỏ lỡ" : "Chưa mở"
      );
      const rate = Math.round(t.feedbackCompletionRate * 100);
      return [
        idx + 1,
        getTraineeDisplayName(t),
        t.email || "",
        ...formVals,
        formatTimestampDisplay(t.latestFeedbackStr),
        `${rate}%`
      ];
    });
  } else if (tabTarget === "#tabReport") {
    filename = `report_${sec.sectionId}.csv`;
    const showEmail = document.getElementById("reportShowEmail")?.checked || false;
    if (showEmail) {
      logEmailReveal("csv_export");
    }
    headers = ["Đợt khảo sát", "Câu hỏi", "Loại", "Câu trả lời"];
    if (showEmail) headers.push("Email");

    const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
    const round = (currentFeedbackSummary?.rounds || []).find((r) => r.mappingId === selectedMappingId) || (currentFeedbackSummary?.rounds || [])[0];
    if (round) {
      (round.questions || []).forEach((q) => {
        if (q.kind === "single" || q.kind === "multi" || q.kind === "scale") {
          (q.options || []).forEach((opt) => {
            const row = [round.formTitle, q.text, q.type, `${opt.label}: ${opt.count} lượt (${opt.percent}%)`];
            if (showEmail) row.push("");
            rows.push(row);
          });
        } else if (q.kind === "nps") {
          const groups = q.groups || {};
          const npsSummary = `NPS: ${q.npsScore > 0 ? "+" : ""}${q.npsScore} | Điểm TB: ${q.average}/10 (Promoters: ${groups.promoters?.percent || 0}%, Passives: ${groups.passives?.percent || 0}%, Detractors: ${groups.detractors?.percent || 0}%)`;
          const summaryRow = [round.formTitle, q.text, q.type, npsSummary];
          if (showEmail) summaryRow.push("");
          rows.push(summaryRow);

          (q.options || []).forEach((opt) => {
            const row = [round.formTitle, q.text, q.type, `Điểm ${opt.label}: ${opt.count} lượt (${opt.percent}%)`];
            if (showEmail) row.push("");
            rows.push(row);
          });
        } else {
          (q.texts || []).forEach((t) => {
            const row = [round.formTitle, q.text, q.type, t.text || ""];
            if (showEmail) row.push(t.email || "");
            rows.push(row);
          });
        }
      });
    }
  }

  const csvContent =
    "\uFEFF" +
    [
      headers.map((h) => `"${String(h).replace(/"/g, '""')}"`).join(","),
      ...rows.map((row) =>
        row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")
      ),
    ].join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// ==========================================
// CLASS DETAIL: REPORT TAB LOGIC
// ==========================================
let currentFeedbackSummary = null;
const currentSessionLoggedReveals = new Set();
const reportExpandedQuotes = new Set();

function onReportToggleEmail(checked) {
  if (checked) {
    logEmailReveal("show");
  }
  renderReportFeedbackDetails();
}

function onReportRoundChange(mappingId) {
  const showEmail = document.getElementById("reportShowEmail")?.checked;
  if (showEmail) {
    logEmailReveal("show");
  }
  renderReportFeedbackDetails();
}

function logEmailReveal(action = "show") {
  if (!currentModalSection) return;
  const selectedMappingId = document.getElementById("reportRoundSelect")?.value || "";
  const revealKey = `${currentModalSection.sectionId}_${selectedMappingId}_${action}`;
  if (currentSessionLoggedReveals.has(revealKey)) return;
  currentSessionLoggedReveals.add(revealKey);

  const token = getReportToken();
  fetch("/api/report/log-email-view", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {})
    },
    body: JSON.stringify({
      sectionId: currentModalSection.sectionId,
      mappingId: selectedMappingId,
      action
    })
  }).catch((err) => console.warn("Failed to log email view:", err));
}

function toggleShowAllQuotes(questionId) {
  if (reportExpandedQuotes.has(questionId)) {
    reportExpandedQuotes.delete(questionId);
  } else {
    reportExpandedQuotes.add(questionId);
  }
  renderReportFeedbackDetails();
}

function renderReportTab() {
  if (!currentModalSection) return;
  const sec = currentModalSection;
  const regCount = sec.registeredCount || 0;
  const checkinCount = sec.checkinCount || 0;
  const checkinRateStr = sec.checkinRate === null ? "—" : `${Math.round((sec.checkinRate || 0) * 100)}%`;
  const feedbackCount = sec.feedbackCount || 0;
  const feedbackRateStr = sec.feedbackRate === null ? "—" : `${Math.round((sec.feedbackRate || 0) * 100)}%`;

  // 1. Calculate checkin breakdown
  let totalChecked = 0;
  let totalAbsent = 0;
  let totalUpcoming = 0;
  currentTrainees.forEach((t) => {
    (t.checkinStatus || []).forEach((st) => {
      if (st.status === "checked") totalChecked++;
      else if (st.status === "absent") totalAbsent++;
      else totalUpcoming++;
    });
  });

  const checkinDonutSlices = [
    { label: "Có mặt / Present", value: totalChecked, color: "#10b981" },
    { label: "Vắng mặt / Absent", value: totalAbsent, color: "#ef4444" },
    { label: "Chưa diễn ra / Upcoming", value: totalUpcoming, color: "#94a3b8" }
  ];

  const slotBarsHtml = (currentSlots || []).map((s, idx) => {
    let slotDone = 0;
    currentTrainees.forEach((t) => {
      const st = (t.checkinStatus || []).find((x) => x.slotId === s.slotId);
      if (st && st.status === "checked") slotDone++;
    });
    const slotRate = regCount > 0 ? Math.round((slotDone / regCount) * 100) : 0;
    const displayDate = formatTimestampDisplay(s.dateStr).split(" ")[0] || "Ca";
    return `
      <div class="mb-2">
        <div class="d-flex justify-content-between small mb-1">
          <span class="fw-semibold">Ca ${idx + 1} (${escapeHTML(displayDate)})</span>
          <span class="text-primary fw-bold">${slotRate}% (${slotDone}/${regCount})</span>
        </div>
        <div class="progress" style="height: 8px;">
          <div class="progress-bar bg-success" style="width: ${slotRate}%"></div>
        </div>
      </div>
    `;
  }).join("") || '<div class="text-muted small">Lớp học này chưa cấu hình buổi điểm danh.</div>';

  // 2. Calculate feedback breakdown
  let totalFbSubmitted = 0;
  let totalFbAbsent = 0;
  let totalFbUpcoming = 0;
  currentTrainees.forEach((t) => {
    (t.feedbackStatus || []).forEach((st) => {
      if (st.status === "submitted") totalFbSubmitted++;
      else if (st.status === "absent") totalFbAbsent++;
      else totalFbUpcoming++;
    });
  });

  const feedbackDonutSlices = [
    { label: "Đã nộp / Submitted", value: totalFbSubmitted, color: "#3b82f6" },
    { label: "Bỏ lỡ / Missed", value: totalFbAbsent, color: "#f59e0b" },
    { label: "Chưa mở / Upcoming", value: totalFbUpcoming, color: "#94a3b8" }
  ];

  const roundBarsHtml = (currentMappings || []).map((m, idx) => {
    let roundDone = 0;
    currentTrainees.forEach((t) => {
      const st = (t.feedbackStatus || []).find((x) => x.mappingId === m.mappingId);
      if (st && st.status === "submitted") roundDone++;
    });
    const roundRate = regCount > 0 ? Math.round((roundDone / regCount) * 100) : 0;
    return `
      <div class="mb-2">
        <div class="d-flex justify-content-between small mb-1">
          <span class="fw-semibold">Đợt ${idx + 1}: ${escapeHTML(m.formTitle || "Khảo sát")}</span>
          <span class="text-info fw-bold">${roundRate}% (${roundDone}/${regCount})</span>
        </div>
        <div class="progress" style="height: 8px;">
          <div class="progress-bar bg-info" style="width: ${roundRate}%"></div>
        </div>
      </div>
    `;
  }).join("") || '<div class="text-muted small">Lớp học này chưa cấu hình đợt khảo sát.</div>';

  const nowVN = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });

  const html = `
    <!-- Report Header -->
    <div class="rpt-card rpt-avoid-break mb-3">
      <div class="d-flex justify-content-between align-items-start flex-wrap gap-2">
        <div>
          <h4 class="fw-bold mb-1 text-primary">${escapeHTML(sec.courseName)}</h4>
          <div class="text-muted small d-flex flex-wrap gap-3">
            <span><b>Mã lớp / ID:</b> ${escapeHTML(sec.sectionId)}</span>
            <span><b>Ngày / Date:</b> ${escapeHTML(sec.sectionDate || "N/A")}</span>
            <span><b>Địa điểm / Venue:</b> ${escapeHTML(sec.venue || "N/A")}</span>
          </div>
        </div>
        <div class="text-end small text-secondary">
          <div><b>Thời gian xuất / Generated:</b> ${escapeHTML(nowVN)} (ICT)</div>
        </div>
      </div>

      <!-- KPI Row -->
      <div class="row g-2 mt-2">
        <div class="col-6 col-md-3">
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-val text-primary">${regCount}</div>
            <div class="rpt-kpi-lbl">Học viên / Registered</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-val text-success">${checkinRateStr}</div>
            <div class="rpt-kpi-lbl">Điểm danh / Check-in</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-val text-info">${feedbackRateStr}</div>
            <div class="rpt-kpi-lbl">Khảo sát / Feedback</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-val text-warning" id="reportKpiRating">--</div>
            <div class="rpt-kpi-lbl">Đánh giá TB / Avg Rating</div>
          </div>
        </div>
      </div>
    </div>

    <!-- Section 1 & 2: Rates Overview -->
    <div class="row g-3 mb-3">
      <!-- 1. Checkin Overview -->
      <div class="col-12 col-lg-6">
        <div class="rpt-card rpt-avoid-break h-100 mb-0">
          <h6 class="fw-bold text-dark mb-3"><i class="fas fa-user-check me-2 text-success"></i>1. Tỉ lệ điểm danh / Attendance Summary</h6>
          <div class="d-flex align-items-center justify-content-center mb-3">
            ${svgPie({ slices: checkinDonutSlices, size: 160, isDonut: true, centerLabel: checkinRateStr, centerSub: "Hoàn thành" })}
          </div>
          <hr class="my-3 opacity-25">
          <div class="small fw-bold text-secondary mb-2">Chi tiết từng ca điểm danh:</div>
          ${slotBarsHtml}
        </div>
      </div>

      <!-- 2. Feedback Overview -->
      <div class="col-12 col-lg-6">
        <div class="rpt-card rpt-avoid-break h-100 mb-0">
          <h6 class="fw-bold text-dark mb-3"><i class="fas fa-poll me-2 text-info"></i>2. Tỉ lệ khảo sát / Feedback Participation</h6>
          <div class="d-flex align-items-center justify-content-center mb-3">
            ${svgPie({ slices: feedbackDonutSlices, size: 160, isDonut: true, centerLabel: feedbackRateStr, centerSub: "Hoàn thành" })}
          </div>
          <hr class="my-3 opacity-25">
          <div class="small fw-bold text-secondary mb-2">Chi tiết từng đợt khảo sát:</div>
          ${roundBarsHtml}
        </div>
      </div>
    </div>

    <!-- Section 3: Feedback Details by Question -->
    <div class="rpt-card mb-0">
      <h5 class="fw-bold text-dark mb-3"><i class="fas fa-comments me-2 text-primary"></i>3. Kết quả khảo sát chi tiết / Survey Results</h5>
      <div id="reportFeedbackDetails">
        <div class="text-center py-4 text-muted">
          <div class="spinner-border spinner-border-sm text-primary me-2"></div> Đang tải kết quả khảo sát...
        </div>
      </div>
    </div>
  `;

  const reportContainer = document.getElementById("reportContent");
  if (reportContainer) {
    reportContainer.innerHTML = html;
  }

  // If feedback summary is already loaded for this section, render details immediately
  if (currentFeedbackSummary && currentFeedbackSummary.sectionId === sec.sectionId) {
    renderReportFeedbackDetails();
  }
}

async function loadReportFeedbackSummary(forceReload = false) {
  if (!currentModalSection) return;
  const sectionId = currentModalSection.sectionId;
  if (!forceReload && currentFeedbackSummary && currentFeedbackSummary.sectionId === sectionId) {
    renderReportFeedbackDetails();
    return;
  }

  const detailsContainer = document.getElementById("reportFeedbackDetails");
  if (detailsContainer) {
    detailsContainer.innerHTML = `<div class="text-center py-4 text-muted"><div class="spinner-border spinner-border-sm text-primary me-2"></div> Đang tải kết quả khảo sát...</div>`;
  }

  try {
    const token = getReportToken();
    const res = await fetch(`/api/report/feedback-summary?sectionId=${encodeURIComponent(sectionId)}`, {
      headers: token ? { Authorization: "Bearer " + token } : {}
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || "Không thể tải chi tiết khảo sát.");
    }

    currentFeedbackSummary = json.data;

    // Populate rounds dropdown
    const select = document.getElementById("reportRoundSelect");
    if (select) {
      const rounds = currentFeedbackSummary.rounds || [];
      if (rounds.length === 0) {
        select.innerHTML = '<option value="">(Không có đợt khảo sát nào)</option>';
      } else {
        select.innerHTML = rounds.map((r, i) =>
          `<option value="${escapeHTML(r.mappingId)}">Đợt ${i + 1}: ${escapeHTML(r.formTitle || "Khảo sát")} (${r.submittedCount} lượt)</option>`
        ).join("");
        // Pick first round with submissions > 0, or first round
        const firstWithSubs = rounds.find((r) => r.submittedCount > 0);
        if (firstWithSubs) {
          select.value = firstWithSubs.mappingId;
        } else {
          select.value = rounds[0].mappingId;
        }
      }
    }

    renderReportFeedbackDetails();
  } catch (err) {
    console.error("Error loading feedback summary:", err);
    if (detailsContainer) {
      detailsContainer.innerHTML = `
        <div class="alert alert-warning my-3 d-flex align-items-center justify-content-between">
          <span><i class="fas fa-exclamation-triangle me-2"></i> ${escapeHTML(err.message)}</span>
          <button class="btn btn-sm btn-outline-dark" onclick="loadReportFeedbackSummary(true)"><i class="fas fa-sync-alt me-1"></i> Thử lại</button>
        </div>
      `;
    }
  }
}

function getQuestionTypeBadge(q) {
  const t = (q.type || "").toLowerCase();
  const k = q.kind || "";
  if (k === "single" || t === "radio") return { label: "Chọn 1 / Single choice", cls: "bg-primary-subtle text-primary border-primary-subtle" };
  if (k === "multi" || t === "checkbox") return { label: "Chọn nhiều / Multiple choice", cls: "bg-info-subtle text-info-emphasis border-info-subtle" };
  if (k === "scale" || t === "scale" || t === "rating") return { label: "Thang điểm / Rating scale", cls: "bg-warning-subtle text-warning-emphasis border-warning-subtle" };
  if (k === "nps" || t === "nps") return { label: "Chỉ số NPS", cls: "bg-success-subtle text-success-emphasis border-success-subtle" };
  if (t === "short_text") return { label: "Văn bản ngắn / Short text", cls: "bg-light text-secondary border" };
  if (t === "long_text") return { label: "Văn bản dài / Long text", cls: "bg-light text-secondary border" };
  if (t === "text") return { label: "Ý kiến / Text", cls: "bg-light text-secondary border" };
  return { label: `Ý kiến / ${escapeHTML(q.type || "Text")}`, cls: "bg-light text-secondary border" };
}

function renderReportFeedbackDetails() {
  const detailsContainer = document.getElementById("reportFeedbackDetails");
  if (!detailsContainer) return;
  if (!currentFeedbackSummary || !currentFeedbackSummary.rounds) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Chưa có dữ liệu khảo sát.</div>';
    return;
  }

  const rounds = currentFeedbackSummary.rounds || [];
  if (rounds.length === 0) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Lớp học này chưa có cấu hình khảo sát.</div>';
    return;
  }

  const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
  const currentRound = rounds.find((r) => r.mappingId === selectedMappingId) || rounds[0];
  const showEmail = document.getElementById("reportShowEmail")?.checked || false;

  // Calculate average satisfaction for this round across scale/rating questions
  const scaleQuestions = (currentRound.questions || []).filter((q) => (q.kind === "scale" || q.type === "scale" || q.type === "rating") && q.average > 0);
  const ratingKpiEl = document.getElementById("reportKpiRating");
  if (ratingKpiEl) {
    if (scaleQuestions.length > 0) {
      const overallAvg = scaleQuestions.reduce((acc, q) => acc + q.average, 0) / scaleQuestions.length;
      ratingKpiEl.innerHTML = `${Math.round(overallAvg * 10) / 10} <span style="font-size: 0.9rem; color: #f59e0b;">⭐</span>`;
    } else {
      ratingKpiEl.innerText = "--";
    }
  }

  if (!currentRound.questions || currentRound.questions.length === 0) {
    detailsContainer.innerHTML = '<div class="text-muted text-center py-4">Đợt khảo sát này chưa có câu hỏi nào.</div>';
    return;
  }

  const choiceColors = ["#3b82f6", "#10b981", "#8b5cf6", "#f59e0b", "#ec4899", "#06b6d4", "#f97316", "#64748b"];
  const ratingColors = {
    "5": "#10b981",
    "4": "#3b82f6",
    "3": "#f59e0b",
    "2": "#f97316",
    "1": "#ef4444"
  };

  const questionsHtml = currentRound.questions.map((q, qIdx) => {
    let bodyHtml = "";
    if (q.kind === "single" || q.type === "radio" || q.type === "choice") {
      const slices = (q.options || []).map((opt, i) => ({
        label: opt.label,
        value: opt.count,
        color: choiceColors[i % choiceColors.length]
      }));
      bodyHtml = `
        <div class="row align-items-center g-3">
          <div class="col-12 col-md-5 d-flex justify-content-center">
            ${svgPie({ slices, size: 150, isDonut: false })}
          </div>
          <div class="col-12 col-md-7">
            <div class="text-muted small mb-2">${q.answered || 0} lượt trả lời</div>
            <div class="d-flex flex-wrap gap-2">
              ${(q.options || []).map((opt, i) => `
                <div class="rpt-legend-item">
                  <span class="rpt-legend-color" style="background:${choiceColors[i % choiceColors.length]}"></span>
                  <span class="small"><b>${escapeHTML(opt.label)}:</b> ${opt.count} (${opt.percent}%)</span>
                </div>
              `).join("")}
            </div>
          </div>
        </div>
      `;
    } else if (q.kind === "scale" || q.type === "scale" || q.type === "rating") {
      const slices = (q.options || []).map((opt) => ({
        label: opt.label,
        value: opt.count,
        color: ratingColors[String(opt.level)] || ratingColors[String(opt.label).replace(/[^\d]/g, "")] || "#6366f1"
      }));
      bodyHtml = `
        <div class="row align-items-center g-3">
          <div class="col-12 col-md-5 d-flex justify-content-center">
            ${svgPie({ slices, size: 150, isDonut: false })}
          </div>
          <div class="col-12 col-md-7">
            <div class="d-flex align-items-center gap-2 mb-2 flex-wrap">
              <span class="badge bg-warning text-dark px-3 py-2 fs-6 fw-bold">
                ⭐ Điểm TB: ${q.average || 0} / ${q.max || 5}
              </span>
              <span class="text-muted small">(${q.answered || 0} lượt trả lời)</span>
            </div>
            <div class="d-flex flex-wrap gap-2">
              ${(q.options || []).map((opt) => {
                const col = ratingColors[String(opt.level)] || ratingColors[String(opt.label).replace(/[^\d]/g, "")] || "#6366f1";
                return `
                  <div class="rpt-legend-item">
                    <span class="rpt-legend-color" style="background:${col}"></span>
                    <span class="small"><b>${escapeHTML(opt.label)}:</b> ${opt.count} (${opt.percent}%)</span>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        </div>
      `;
    } else if (q.kind === "multi" || q.type === "checkbox") {
      const opts = q.options || [];
      if (opts.length === 0) {
        bodyHtml = '<div class="text-muted small italic">Chưa có lựa chọn nào được ghi nhận.</div>';
      } else {
        const barsHtml = opts.map((opt, i) => {
          const color = choiceColors[i % choiceColors.length];
          return `
            <div class="mb-2">
              <div class="d-flex justify-content-between align-items-center small mb-1">
                <span class="fw-semibold text-dark">${escapeHTML(opt.label)}</span>
                <span class="text-secondary fw-bold">${opt.percent}% <span class="text-muted fw-normal">(${opt.count}/${q.answered || 0})</span></span>
              </div>
              <div class="progress" style="height: 10px; background: #e2e8f0; border-radius: 6px;">
                <div class="progress-bar" style="width: ${opt.percent}%; background-color: ${color}; border-radius: 6px;"></div>
              </div>
            </div>
          `;
        }).join("");

        bodyHtml = `
          <div>
            <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1">
              <span class="text-muted small">${q.answered || 0} người trả lời (chọn nhiều đáp án)</span>
              <span class="text-muted small fst-italic">% tính trên tổng số người trả lời</span>
            </div>
            <div class="rpt-bars-container mt-1">
              ${barsHtml}
            </div>
          </div>
        `;
      }
    } else if (q.kind === "nps" || q.type === "nps") {
      const groups = q.groups || {
        promoters: { count: 0, percent: 0 },
        passives: { count: 0, percent: 0 },
        detractors: { count: 0, percent: 0 }
      };
      const npsVal = q.npsScore ?? 0;
      const npsBadgeCls = npsVal > 30 ? "bg-success" : npsVal > 0 ? "bg-info text-dark" : npsVal === 0 ? "bg-secondary" : "bg-danger";

      bodyHtml = `
        <div>
          <div class="d-flex align-items-center gap-3 flex-wrap mb-3">
            <span class="badge ${npsBadgeCls} px-3 py-2 fs-6 fw-bold">
              NPS Score: ${npsVal > 0 ? "+" : ""}${npsVal}
            </span>
            <span class="badge bg-light text-dark border px-3 py-2 fw-semibold">
              Điểm TB: ${q.average || 0} / 10
            </span>
            <span class="text-muted small">(${q.answered || 0} lượt đánh giá)</span>
          </div>

          <!-- 3-tier NPS group distribution -->
          <div class="row g-2 mb-3">
            <div class="col-12 col-md-4">
              <div class="p-2 rounded border bg-light">
                <div class="d-flex justify-content-between small mb-1">
                  <span class="fw-bold text-success"><i class="fas fa-smile me-1"></i> Promoters (9-10)</span>
                  <span class="fw-bold text-success">${groups.promoters.percent}% (${groups.promoters.count})</span>
                </div>
                <div class="progress" style="height: 6px;">
                  <div class="progress-bar bg-success" style="width: ${groups.promoters.percent}%"></div>
                </div>
              </div>
            </div>
            <div class="col-12 col-md-4">
              <div class="p-2 rounded border bg-light">
                <div class="d-flex justify-content-between small mb-1">
                  <span class="fw-bold text-warning"><i class="fas fa-meh me-1"></i> Passives (7-8)</span>
                  <span class="fw-bold text-warning">${groups.passives.percent}% (${groups.passives.count})</span>
                </div>
                <div class="progress" style="height: 6px;">
                  <div class="progress-bar bg-warning" style="width: ${groups.passives.percent}%"></div>
                </div>
              </div>
            </div>
            <div class="col-12 col-md-4">
              <div class="p-2 rounded border bg-light">
                <div class="d-flex justify-content-between small mb-1">
                  <span class="fw-bold text-danger"><i class="fas fa-frown me-1"></i> Detractors (0-6)</span>
                  <span class="fw-bold text-danger">${groups.detractors.percent}% (${groups.detractors.count})</span>
                </div>
                <div class="progress" style="height: 6px;">
                  <div class="progress-bar bg-danger" style="width: ${groups.detractors.percent}%"></div>
                </div>
              </div>
            </div>
          </div>

          <!-- Detailed 0-10 score chips -->
          <div class="small fw-semibold text-secondary mb-1">Phân bố chi tiết thang điểm 0 - 10:</div>
          <div class="d-flex flex-wrap gap-1">
            ${(q.options || []).map((opt) => {
              const score = opt.level;
              const col = score >= 9 ? "#10b981" : score >= 7 ? "#f59e0b" : "#ef4444";
              return `
                <span class="badge border bg-white text-dark py-1 px-2" style="font-size: 11px;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${col};margin-right:4px;"></span>
                  <b>${score}:</b> ${opt.count} (${opt.percent}%)
                </span>
              `;
            }).join("")}
          </div>
        </div>
      `;
    } else {
      // Text quotes (text, short_text, long_text, and unknown types)
      const texts = q.texts || [];
      if (texts.length === 0) {
        bodyHtml = '<div class="text-muted small italic">Chưa có ý kiến phản hồi nào.</div>';
      } else {
        const isExpanded = reportExpandedQuotes.has(q.questionId);
        const visibleTexts = isExpanded ? texts : texts.slice(0, 10);
        const quotesHtml = visibleTexts.map((t) => `
          <div class="rpt-quote">
            <div>"${escapeHTML(t.text)}"</div>
            ${showEmail && t.email ? `<span class="rpt-email">(${escapeHTML(t.email)})</span>` : ""}
          </div>
        `).join("");

        let expandBtnHtml = "";
        if (texts.length > 10) {
          expandBtnHtml = `
            <div class="rpt-no-print mt-2">
              <button class="btn btn-sm btn-link p-0 text-decoration-none fw-semibold" onclick="toggleShowAllQuotes('${escapeHTML(q.questionId)}')">
                ${isExpanded ? 'Thu gọn / Show less' : `Xem thêm ${texts.length - 10} ý kiến khác / Show all (${texts.length})`}
              </button>
            </div>
          `;
        }

        bodyHtml = `
          <div class="text-muted small mb-2">${texts.length} ý kiến phản hồi:</div>
          <div class="rpt-quotes-container">${quotesHtml}</div>
          ${expandBtnHtml}
        `;
      }
    }

    const badge = getQuestionTypeBadge(q);
    return `
      <div class="rpt-card rpt-avoid-break mb-3">
        <div class="d-flex justify-content-between align-items-center mb-2 flex-wrap gap-1">
          <h6 class="fw-bold mb-0 text-dark">Câu ${qIdx + 1}: ${escapeHTML(q.text)}</h6>
          <span class="badge ${badge.cls} small">${escapeHTML(badge.label)}</span>
        </div>
        ${bodyHtml}
      </div>
    `;
  }).join("");

  detailsContainer.innerHTML = questionsHtml;
}

function svgPie({ slices = [], size = 160, isDonut = false, centerLabel = "", centerSub = "" }) {
  const total = slices.reduce((acc, s) => acc + (s.value || 0), 0);
  const r = (size / 2) - 10;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = isDonut ? r * 0.62 : 0;

  if (total === 0) {
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="2" />
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="11" fill="#94a3b8">0</text>
      </svg>
    `;
  }

  const nonZeroSlices = slices.filter((s) => (s.value || 0) > 0);
  if (nonZeroSlices.length === 1) {
    const s = nonZeroSlices[0];
    return `
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="${s.color}" />
        ${isDonut ? `
          <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#ffffff" />
          <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">${escapeHTML(centerLabel)}</text>
          <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHTML(centerSub)}</text>
        ` : ''}
      </svg>
    `;
  }

  let startAngle = -Math.PI / 2;
  const paths = slices.map((s) => {
    if (!s.value) return "";
    const sliceAngle = (s.value / total) * 2 * Math.PI;
    const endAngle = startAngle + sliceAngle;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    const largeArc = sliceAngle > Math.PI ? 1 : 0;

    let d = "";
    if (isDonut) {
      const x3 = cx + innerR * Math.cos(endAngle);
      const y3 = cy + innerR * Math.sin(endAngle);
      const x4 = cx + innerR * Math.cos(startAngle);
      const y4 = cy + innerR * Math.sin(startAngle);
      d = `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} L ${x3} ${y3} A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4} ${y4} Z`;
    } else {
      d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
    }
    startAngle = endAngle;
    return `<path d="${d}" fill="${s.color}" stroke="#ffffff" stroke-width="1.5" />`;
  }).join("");

  const centerText = isDonut ? `
    <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="#ffffff" />
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="16" font-weight="700" fill="#1e293b">${escapeHTML(centerLabel)}</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="#64748b">${escapeHTML(centerSub)}</text>
  ` : '';

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      ${paths}
      ${centerText}
    </svg>
  `;
}

function printClassReport() {
  if (!currentModalSection) return;
  const showEmail = document.getElementById("reportShowEmail")?.checked || false;
  if (showEmail) {
    logEmailReveal("print");
  }

  const contentEl = document.getElementById("reportContent");
  if (!contentEl) return;

  const tempSummary = currentFeedbackSummary;
  const selectedMappingId = document.getElementById("reportRoundSelect")?.value;
  const round = (tempSummary?.rounds || []).find((r) => r.mappingId === selectedMappingId) || (tempSummary?.rounds || [])[0];
  const roundTitle = round ? round.formTitle : "Báo cáo lớp học";

  // Temporarily expand all collapsed text quotes for print output, then restore UI state
  const tempAddedIds = [];
  if (round && Array.isArray(round.questions)) {
    round.questions.forEach((q) => {
      if ((q.texts || []).length > 10 && !reportExpandedQuotes.has(q.questionId)) {
        reportExpandedQuotes.add(q.questionId);
        tempAddedIds.push(q.questionId);
      }
    });
  }
  if (tempAddedIds.length > 0) {
    renderReportFeedbackDetails();
  }
  const printableHtml = contentEl.innerHTML;
  if (tempAddedIds.length > 0) {
    tempAddedIds.forEach((id) => reportExpandedQuotes.delete(id));
    renderReportFeedbackDetails();
  }

  const printIframe = document.createElement("iframe");
  printIframe.style.position = "fixed";
  printIframe.style.right = "0";
  printIframe.style.bottom = "0";
  printIframe.style.width = "0";
  printIframe.style.height = "0";
  printIframe.style.border = "0";
  document.body.appendChild(printIframe);

  const cleanupPrintIframe = () => {
    if (document.body.contains(printIframe)) {
      document.body.removeChild(printIframe);
    }
  };

  const printDoc = printIframe.contentWindow.document;
  printDoc.open();
  printDoc.write(`
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="utf-8">
      <title>Báo cáo ${escapeHTML(currentModalSection.sectionId)} - ${escapeHTML(roundTitle)}</title>
      <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0/css/all.min.css" />
      <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800&display=swap" rel="stylesheet" />
      <style>
        @page { size: A4; margin: 12mm; }
        body { font-family: 'Be Vietnam Pro', system-ui, -apple-system, "Segoe UI", sans-serif; font-size: 12px; color: #1e293b; margin: 0; padding: 0; background: #fff; }
        * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; box-sizing: border-box; }
        .rpt-card { border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin-bottom: 12px; background: #fff; }
        .rpt-avoid-break { break-inside: avoid; page-break-inside: avoid; }
        .rpt-no-print { display: none !important; }
        .rpt-kpi-card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; text-align: center; }
        .rpt-kpi-val { font-size: 1.3rem; font-weight: 700; color: #1e293b; }
        .rpt-kpi-lbl { font-size: 0.7rem; color: #64748b; text-transform: uppercase; font-weight: 600; margin-top: 2px; }
        .rpt-quote { border-left: 3px solid #6366f1; background: #f8fafc; padding: 8px 12px; margin-bottom: 6px; font-size: 11px; line-height: 1.4; break-inside: avoid; page-break-inside: avoid; }
        .rpt-email { font-size: 10px; color: #64748b; font-weight: 600; margin-left: 6px; }
        .rpt-legend-item { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; margin-right: 12px; margin-bottom: 4px; }
        .rpt-legend-color { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
        .progress { background: #e2e8f0; border-radius: 4px; height: 8px; overflow: hidden; margin-top: 4px; }
        .progress-bar { height: 100%; }
        .bg-success { background-color: #10b981 !important; }
        .bg-info { background-color: #06b6d4 !important; }
        .bg-primary-subtle { background-color: #e0e7ff !important; color: #3730a3 !important; border: 1px solid #c7d2fe !important; }
        .bg-info-subtle { background-color: #e0f2fe !important; color: #0369a1 !important; border: 1px solid #bae6fd !important; }
        .bg-warning-subtle { background-color: #fef3c7 !important; color: #92400e !important; border: 1px solid #fde68a !important; }
        .bg-success-subtle { background-color: #dcfce7 !important; color: #166534 !important; border: 1px solid #bbf7d0 !important; }
        .text-info-emphasis { color: #0369a1 !important; }
        .text-warning-emphasis { color: #92400e !important; }
        .text-success-emphasis { color: #166534 !important; }
        .row { display: flex; flex-wrap: wrap; margin-left: -6px; margin-right: -6px; }
        .col-12 { width: 100%; padding-left: 6px; padding-right: 6px; }
        .col-6 { width: 50%; padding-left: 6px; padding-right: 6px; }
        .col-md-3 { width: 25%; padding-left: 6px; padding-right: 6px; }
        .col-md-4 { width: 33.333%; padding-left: 6px; padding-right: 6px; }
        .col-md-5 { width: 41.6667%; padding-left: 6px; padding-right: 6px; }
        .col-md-7 { width: 58.3333%; padding-left: 6px; padding-right: 6px; }
        .col-lg-6 { width: 50%; padding-left: 6px; padding-right: 6px; }
        .d-flex { display: flex; }
        .align-items-center { align-items: center; }
        .justify-content-between { justify-content: space-between; }
        .justify-content-center { justify-content: center; }
        .flex-wrap { flex-wrap: wrap; }
        .fw-bold { font-weight: 700; }
        .fw-semibold { font-weight: 600; }
        .text-primary { color: #4338ca !important; }
        .text-secondary { color: #64748b !important; }
        .text-muted { color: #64748b !important; }
        .text-dark { color: #1e293b !important; }
        .text-success { color: #10b981 !important; }
        .text-info { color: #0284c7 !important; }
        .text-warning { color: #d97706 !important; }
        .text-danger { color: #dc2626 !important; }
        .text-end { text-align: right; }
        .badge { display: inline-block; padding: 4px 8px; border-radius: 4px; font-size: 10px; font-weight: 600; }
        .bg-light { background-color: #f1f5f9 !important; }
        .bg-warning { background-color: #fef3c7 !important; color: #92400e !important; }
        .bg-danger { background-color: #fee2e2 !important; color: #991b1b !important; }
        .bg-secondary { background-color: #f1f5f9 !important; color: #475569 !important; }
        .bg-white { background-color: #ffffff !important; }
        .p-2 { padding: 8px; }
        .rounded { border-radius: 6px; }
        .fst-italic { font-style: italic; }
        .gap-1 { gap: 4px; }
        .gap-2 { gap: 8px; }
        .gap-3 { gap: 12px; }
        .border { border: 1px solid #cbd5e1; }
        hr { border: 0; border-top: 1px solid #e2e8f0; margin: 12px 0; }
        .rpt-footer-note { font-size: 10px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; margin-top: 16px; text-align: center; }
      </style>
    </head>
    <body>
      ${printableHtml}
      ${showEmail ? '<div class="rpt-footer-note">Báo cáo có chứa thông tin cá nhân (email học viên) - Chỉ lưu hành nội bộ / Contains trainee personal data - internal use only.</div>' : ''}
    </body>
    </html>
  `);
  printDoc.close();

  let cleaned = false;
  const safeCleanup = () => {
    if (cleaned) return;
    cleaned = true;
    cleanupPrintIframe();
  };
  if (printIframe.contentWindow) {
    printIframe.contentWindow.onafterprint = safeCleanup;
  }

  setTimeout(() => {
    try {
      printIframe.contentWindow?.focus();
      printIframe.contentWindow?.print();
    } finally {
      setTimeout(safeCleanup, 10000);
    }
  }, 450);
}

// Hook tab switch event to load feedback summary
const bootReportPortal = () => {
  const reportTabBtn = document.getElementById("tabReport-tab");
  if (reportTabBtn) {
    reportTabBtn.addEventListener("shown.bs.tab", () => {
      loadReportFeedbackSummary();
    });
  }
  checkAutoLogin();
};
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootReportPortal, { once: true });
} else {
  bootReportPortal();
}

// ---- M7.2 Classroom Operations, QR & Conditional Role Assignment ----
function openCheckinQrModal() {
  const url = "https://pd-onestop.centralhub.io.vn/trainee/?action=checkin";
  const svgBox = document.getElementById("checkinQrSvgBox");
  const urlInput = document.getElementById("checkinQrUrlInput");
  const copyMsg = document.getElementById("checkinQrCopyMsg");
  if (svgBox) svgBox.innerHTML = generateQrSvg(url, { size: 220 });
  if (urlInput) urlInput.value = url;
  if (copyMsg) copyMsg.classList.add("hidden");
  const modalEl = document.getElementById("checkinQrModal");
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function copyCheckinQrLink() {
  const urlInput = document.getElementById("checkinQrUrlInput");
  const copyMsg = document.getElementById("checkinQrCopyMsg");
  if (!urlInput) return;
  try {
    await navigator.clipboard.writeText(urlInput.value);
    if (copyMsg) copyMsg.classList.remove("hidden");
  } catch (_) {
    urlInput.select();
    document.execCommand("copy");
    if (copyMsg) copyMsg.classList.remove("hidden");
  }
}

function clearReportFilters() {
  const courseInput = document.getElementById("filterCourseName");
  const dateFrom = document.getElementById("filterDateFrom");
  const dateTo = document.getElementById("filterDateTo");
  const sortSel = document.getElementById("sortSections");
  if (courseInput) courseInput.value = "";
  if (dateFrom) dateFrom.value = "";
  if (dateTo) dateTo.value = "";
  if (sortSel) sortSel.value = "newest";
  filterSections("all");
}

function applyStaffToolbarPermissions(sec) {
  const toolbar = document.getElementById("staffOpsToolbar");
  const btnProfileReg = document.getElementById("btnStaffProfileReg");
  const btnCheckin = document.getElementById("btnStaffAssistedCheckin");
  const btnReminder = document.getElementById("btnStaffFeedbackReminder");
  const badge = document.getElementById("modalLastRemindedBadge");

  const canProfile = Boolean(livePermissions.classroom_profile_register);
  const canCheckin = Boolean(livePermissions.classroom_checkin_reminder);

  if (btnProfileReg) btnProfileReg.classList.toggle("hidden", !canProfile);
  if (btnCheckin) btnCheckin.classList.toggle("hidden", !canCheckin);
  if (btnReminder) btnReminder.classList.toggle("hidden", !canCheckin);
  if (toolbar) toolbar.classList.toggle("hidden", !canProfile && !canCheckin);

  if (badge) {
    if (sec?.lastRemindedAt) {
      const dt = new Date(sec.lastRemindedAt);
      const formatted = Number.isNaN(dt.getTime())
        ? String(sec.lastRemindedAt)
        : dt.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false });
      badge.textContent = `Đã nhắc lúc ${formatted}`;
      badge.classList.remove("hidden");
    } else {
      badge.textContent = "";
      badge.classList.add("hidden");
    }
  }
}

function showStaffModalMsg(id, msg, type = "danger") {
  const el = document.getElementById(id);
  if (!el) return;
  if (!msg) {
    el.className = "alert d-none small py-2 px-3 mb-3";
    el.textContent = "";
    return;
  }
  el.className = `alert alert-${type} small py-2 px-3 mb-3`;
  el.textContent = msg;
}

function bindStackedModalLayering(modalEl) {
  if (!modalEl || modalEl.dataset.stackedBound) return;
  modalEl.dataset.stackedBound = "1";
  modalEl.addEventListener("shown.bs.modal", () => {
    const backdrops = document.querySelectorAll(".modal-backdrop");
    if (backdrops.length > 1) {
      backdrops[backdrops.length - 1].style.zIndex = "1060";
    }
  });
  modalEl.addEventListener("hidden.bs.modal", () => {
    const detailEl = document.getElementById("classDetailModal");
    const ipwlEl = document.getElementById("ipWhitelistModal");
    if (detailEl?.classList.contains("show") || ipwlEl?.classList.contains("show")) {
      document.body.classList.add("modal-open");
    }
  });
}

let staffRegLookedUpEmail = "";
let staffRegProfileExists = false;
let staffOrgSearchTimer = null;
let massRegPreviewData = null;

function setStaffRegUnlocked(unlocked) {
  const fs = document.getElementById("staffRegFields");
  const btn = document.getElementById("btnStaffSaveAndRegister");
  if (fs) fs.disabled = !unlocked;
  if (btn) btn.disabled = !unlocked;
}

function onStaffRegEmailInput() {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  if (email !== staffRegLookedUpEmail) {
    staffRegLookedUpEmail = "";
    staffRegProfileExists = false;
    setStaffRegUnlocked(false);
  }
}

function openStaffRegisterModal() {
  showStaffModalMsg("staffRegMsg", "");
  showStaffModalMsg("massRegMsg", "");
  staffRegLookedUpEmail = "";
  staffRegProfileExists = false;
  massRegPreviewData = null;
  const emailEl = document.getElementById("staffRegEmail");
  if (emailEl) emailEl.value = "";
  ["staffRegName", "staffRegPhone", "staffRegOrg", "staffRegOrgId", "staffRegPosition"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const genderEl = document.getElementById("staffRegGender");
  if (genderEl) genderEl.value = "Male";
  document.getElementById("staffRegOrgResults")?.classList.add("d-none");
  document.getElementById("massRegPreviewBox")?.classList.add("d-none");
  const fileEl = document.getElementById("massRegFileInput");
  if (fileEl) fileEl.value = "";
  setStaffRegUnlocked(false);

  const modalEl = document.getElementById("staffRegisterModal");
  bindStackedModalLayering(modalEl);
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function lookupStaffTraineeProfile() {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  if (!email || !email.includes("@")) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng nhập email hợp lệ / Enter a valid email.");
  }
  showStaffModalMsg("staffRegMsg", "");
  const lookupBtn = document.getElementById("btnStaffLookup");
  if (lookupBtn) lookupBtn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch(`/api/report/trainee-profile?email=${encodeURIComponent(email)}`, {
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Lookup failed.");
    const p = json.data?.profile;
    staffRegLookedUpEmail = email;
    setStaffRegUnlocked(true);

    if (!p) {
      staffRegProfileExists = false;
      ["staffRegName", "staffRegPhone", "staffRegOrg", "staffRegOrgId", "staffRegPosition"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      if (email.endsWith("@eiu.edu.vn")) {
        const orgEl = document.getElementById("staffRegOrg");
        const orgIdEl = document.getElementById("staffRegOrgId");
        if (orgEl) orgEl.value = "Trường Đại học Quốc tế Miền Đông";
        if (orgIdEl) orgIdEl.value = "EIU";
      }
      showStaffModalMsg("staffRegMsg", "Chưa có hồ sơ. Vui lòng điền Họ tên, Giới tính, Tổ chức, Chức vụ (SĐT tùy chọn) rồi bấm Lưu & Đăng ký.", "warning");
      return;
    }

    staffRegProfileExists = true;
    if (document.getElementById("staffRegName")) document.getElementById("staffRegName").value = p["trainee full name"] || p.full_name || "";
    if (document.getElementById("staffRegPhone")) document.getElementById("staffRegPhone").value = p["trainee phone"] || p["phone number"] || p.phone || "";
    if (document.getElementById("staffRegGender")) document.getElementById("staffRegGender").value = p["trainee gender"] || p["gender"] || "Male";
    if (document.getElementById("staffRegOrg")) document.getElementById("staffRegOrg").value = p["trainee organization new"] || p["organization name"] || p["trainee organization id"] || "";
    if (document.getElementById("staffRegOrgId")) document.getElementById("staffRegOrgId").value = p["trainee organization id"] || p["organization id"] || "";
    if (document.getElementById("staffRegPosition")) document.getElementById("staffRegPosition").value = p["trainee position"] || p["position"] || "";
    showStaffModalMsg("staffRegMsg", "Đã tải hồ sơ học viên. Kiểm tra thông tin và bấm Lưu & Đăng ký.", "success");
  } catch (err) {
    staffRegLookedUpEmail = "";
    setStaffRegUnlocked(false);
    showStaffModalMsg("staffRegMsg", err?.message || String(err));
  } finally {
    if (lookupBtn) lookupBtn.disabled = false;
  }
}

function searchStaffOrganizations(query) {
  const resultsEl = document.getElementById("staffRegOrgResults");
  const orgIdEl = document.getElementById("staffRegOrgId");
  if (orgIdEl) orgIdEl.value = "";
  if (!resultsEl) return;
  const q = String(query || "").trim();
  if (q.length < 2) {
    resultsEl.classList.add("d-none");
    resultsEl.innerHTML = "";
    return;
  }
  clearTimeout(staffOrgSearchTimer);
  staffOrgSearchTimer = setTimeout(async () => {
    try {
      const res = await fetch(`/api/trainee/organizations/search?q=${encodeURIComponent(q)}`, {
        credentials: "same-origin"
      });
      const json = await res.json();
      const rows = Array.isArray(json?.data) ? json.data : [];
      if (rows.length === 0) {
        resultsEl.classList.add("d-none");
        resultsEl.innerHTML = "";
        return;
      }
      resultsEl.innerHTML = rows.slice(0, 12).map((o) => {
        const name = String(o.nameVn || o.name || o.nameEn || o.id || "").trim();
        const id = String(o.id || "").trim();
        return `<button type="button" class="list-group-item list-group-item-action py-1 px-2 small" onclick="selectStaffOrg('${escapeHtml(name).replace(/'/g, "\\'")}', '${escapeHtml(id).replace(/'/g, "\\'")}')">${escapeHtml(name)} <span class="text-muted">(${escapeHtml(id)})</span></button>`;
      }).join("");
      resultsEl.classList.remove("d-none");
    } catch (_) {
      resultsEl.classList.add("d-none");
    }
  }, 220);
}

function selectStaffOrg(name, id) {
  const orgEl = document.getElementById("staffRegOrg");
  const orgIdEl = document.getElementById("staffRegOrgId");
  const resultsEl = document.getElementById("staffRegOrgResults");
  if (orgEl) orgEl.value = name;
  if (orgIdEl) orgIdEl.value = id;
  if (resultsEl) resultsEl.classList.add("d-none");
}

async function submitSaveAndRegisterOnBehalf(btn) {
  const email = String(document.getElementById("staffRegEmail")?.value || "").trim().toLowerCase();
  const sectionId = currentModalSection?.sectionId || "";
  if (!email || !sectionId) {
    return showStaffModalMsg("staffRegMsg", "Thiếu email học viên hoặc mã lớp.");
  }
  if (email !== staffRegLookedUpEmail) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng bấm Kiểm tra (Lookup) cho email này trước.");
  }

  const fullName = String(document.getElementById("staffRegName")?.value || "").trim();
  const phone = String(document.getElementById("staffRegPhone")?.value || "").trim();
  const gender = String(document.getElementById("staffRegGender")?.value || "").trim();
  const organization = String(document.getElementById("staffRegOrg")?.value || "").trim();
  const organizationId = String(document.getElementById("staffRegOrgId")?.value || "").trim();
  const position = String(document.getElementById("staffRegPosition")?.value || "").trim();

  if (!fullName || !gender || !organization || !position) {
    return showStaffModalMsg("staffRegMsg", "Vui lòng điền đủ Họ tên, Giới tính, Tổ chức và Chức vụ (SĐT tùy chọn).");
  }

  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const profRes = await fetch("/api/report/trainee-profile", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        email,
        fullName,
        phone: phone || "N/A",
        gender,
        organization,
        organizationId,
        position
      }),
    });
    const profJson = await profRes.json();
    if (!profRes.ok || !profJson.success) throw new Error(profJson?.error || "Failed to save profile.");

    const regRes = await fetch("/api/report/register-on-behalf", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ email, sectionId, overrideCapacity: true, overrideWindow: true }),
    });
    const regJson = await regRes.json();
    if (!regRes.ok || !regJson.success) throw new Error(regJson?.error || "Registration failed.");

    const emailNote = regJson.data?.emailSkippedReason === "section_ended"
      ? " (Không gửi email vì lớp đã kết thúc)"
      : (regJson.data?.emailSent ? " (Đã gửi email xác nhận)" : "");
    showStaffModalMsg("staffRegMsg", `Đã lưu & đăng ký ${email} (${regJson.data?.status || "Success"})${emailNote}.`, "success");
    await loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) openClassDetail(refreshed.sectionId);
  } catch (err) {
    showStaffModalMsg("staffRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

function downloadMassRegisterTemplate() {
  if (!window.XLSX) {
    return showStaffModalMsg("massRegMsg", "Thư viện Excel đang tải, vui lòng thử lại sau vài giây.");
  }
  const rows = [
    ["email", "full_name", "gender", "phone", "organization", "position"],
    ["nguyenvana@eiu.edu.vn", "Nguyen Van A", "Male", "0901234567", "Trường Đại học Quốc tế Miền Đông", "Lecturer"]
  ];
  const ws = window.XLSX.utils.aoa_to_sheet(rows);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, "MassRegister");
  window.XLSX.writeFile(wb, "PDHub_Mass_Register_Template.xlsx");
}

async function handleMassRegisterFile(input) {
  showStaffModalMsg("massRegMsg", "");
  const file = input?.files?.[0];
  if (!file) return;
  if (!window.XLSX) {
    return showStaffModalMsg("massRegMsg", "Thư viện Excel chưa sẵn sàng, vui lòng thử lại.");
  }
  const sectionId = currentModalSection?.sectionId || "";
  if (!sectionId) return showStaffModalMsg("massRegMsg", "Không xác định được lớp học.");

  try {
    const buf = await file.arrayBuffer();
    const wb = window.XLSX.read(buf, { type: "array" });
    const firstSheet = wb.SheetNames[0];
    if (!firstSheet) throw new Error("File Excel trống.");
    const rawRows = window.XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: "" });
    if (rawRows.length === 0) throw new Error("Không có dòng dữ liệu nào trong file.");
    if (rawRows.length > 100) throw new Error("Tối đa 100 dòng mỗi lần tải lên.");

    const normalized = rawRows.map((r) => {
      const lower = {};
      Object.keys(r).forEach((k) => {
        lower[String(k || "").trim().toLowerCase().replace(/\s+/g, "_")] = String(r[k] ?? "").trim();
      });
      return {
        email: lower.email || lower.trainee_email || "",
        fullName: lower.full_name || lower.fullname || lower.name || "",
        gender: lower.gender || "",
        phone: lower.phone || "",
        organization: lower.organization || lower.org || "",
        position: lower.position || ""
      };
    });

    const token = getReportToken();
    const res = await fetch("/api/report/mass-register", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ mode: "preview", sectionId, rows: normalized })
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Preview failed.");

    massRegPreviewData = json.data;
    renderMassRegPreviewTable();
  } catch (err) {
    document.getElementById("massRegPreviewBox")?.classList.add("d-none");
    showStaffModalMsg("massRegMsg", err?.message || String(err));
  }
}

function renderMassRegPreviewTable() {
  if (!massRegPreviewData) return;
  const { rows = [], orgOptions = [] } = massRegPreviewData;
  const box = document.getElementById("massRegPreviewBox");
  const badgesEl = document.getElementById("massRegSummaryBadges");
  const tbody = document.getElementById("massRegPreviewBody");
  if (!box || !tbody) return;

  const counts = { existing_ready: 0, new_ready: 0, needs_org: 0, already_registered: 0, invalid: 0 };
  rows.forEach((r) => { counts[r.status] = (counts[r.status] || 0) + 1; });

  if (badgesEl) {
    badgesEl.innerHTML = `
      <span class="badge bg-info">Existing: ${counts.existing_ready}</span>
      <span class="badge bg-success">New Ready: ${counts.new_ready}</span>
      <span class="badge bg-warning">Needs Org: ${counts.needs_org}</span>
      <span class="badge bg-secondary">Already Reg: ${counts.already_registered}</span>
      <span class="badge bg-danger">Invalid: ${counts.invalid}</span>
    `;
  }

  tbody.innerHTML = rows.map((r, idx) => {
    const statusMap = {
      existing_ready: '<span class="badge bg-info">Existing (Ready)</span>',
      new_ready: '<span class="badge bg-success">New (Ready)</span>',
      needs_org: '<span class="badge bg-warning">Select Org</span>',
      already_registered: '<span class="badge bg-secondary">Already Registered</span>',
      invalid: `<span class="badge bg-danger">${escapeHtml(r.error || "Invalid")}</span>`
    };
    const isEditableOrg = r.status === "new_ready" || r.status === "needs_org";
    const orgCell = isEditableOrg
      ? `<select class="form-select form-select-sm" onchange="onMassRegOrgChange(${idx}, this.value)">
           <option value="">-- Select Organization --</option>
           ${orgOptions.map((o) => `<option value="${escapeHtml(o.id)}" ${o.id === r.organizationId ? "selected" : ""}>${escapeHtml(o.name)}</option>`).join("")}
         </select>`
      : `<span class="small text-muted">${escapeHtml(r.organization || "-")}</span>`;
    return `
      <tr>
        <td>${r.index}</td>
        <td>${escapeHtml(r.email)}</td>
        <td>${escapeHtml(r.fullName || "-")}</td>
        <td>${escapeHtml(r.gender || "-")}</td>
        <td>${escapeHtml(r.position || "-")}</td>
        <td>${statusMap[r.status] || escapeHtml(r.status)}</td>
        <td>${orgCell}</td>
      </tr>
    `;
  }).join("");

  const readyCount = counts.existing_ready + counts.new_ready;
  const commitBtn = document.getElementById("btnMassRegCommit");
  if (commitBtn) commitBtn.disabled = readyCount === 0;
  box.classList.remove("d-none");
}

function onMassRegOrgChange(idx, orgId) {
  if (!massRegPreviewData?.rows?.[idx]) return;
  const row = massRegPreviewData.rows[idx];
  const opt = (massRegPreviewData.orgOptions || []).find((o) => o.id === orgId);
  row.organizationId = orgId;
  row.organization = opt ? opt.name : "";
  if (row.status === "needs_org" && orgId) {
    row.status = "new_ready";
    row.error = null;
  } else if (row.status === "new_ready" && !orgId) {
    row.status = "needs_org";
    row.error = "Select Organization";
  }
  renderMassRegPreviewTable();
}

async function submitMassRegister(btn) {
  if (!massRegPreviewData) return;
  const sectionId = massRegPreviewData.sectionId || currentModalSection?.sectionId || "";
  const actionable = (massRegPreviewData.rows || []).filter(
    (r) => r.status === "existing_ready" || r.status === "new_ready"
  );
  if (actionable.length === 0) {
    return showStaffModalMsg("massRegMsg", "Không có dòng hợp lệ để đăng ký.");
  }
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/mass-register", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ mode: "commit", sectionId, rows: actionable })
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Mass register failed.");
    const s = json.data?.summary || {};
    const emailNote = s.sectionEnded
      ? " (Không gửi email vì lớp đã kết thúc)"
      : ` (Đã gửi ${s.emailSentCount || 0} email)`;
    showStaffModalMsg(
      "massRegMsg",
      `Hoàn tất: Tạo mới & ĐK ${s.createdAndRegistered || 0}, ĐK hồ sơ có sẵn ${s.registeredExisting || 0}, Đã ĐK trước đó ${s.alreadyRegistered || 0}, Lỗi ${s.failed || 0}.${emailNote}`,
      (s.failed || 0) > 0 ? "warning" : "success"
    );
    await loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = allSectionsData.find((sec) => sec.sectionId === sectionId);
    if (refreshed) openClassDetail(refreshed.sectionId);
  } catch (err) {
    showStaffModalMsg("massRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

let pendingRemoveRegEmail = "";

function openRemoveRegModal(email, name) {
  pendingRemoveRegEmail = String(email || "").trim().toLowerCase();
  showStaffModalMsg("removeRegMsg", "");
  const promptEl = document.getElementById("removeRegPrompt");
  if (promptEl) {
    const secName = currentModalSection?.courseName || currentModalSection?.sectionId || "";
    promptEl.innerHTML = `Bạn có chắc muốn xóa học viên <b>${escapeHTML(name || pendingRemoveRegEmail)}</b> (<span class="text-muted">${escapeHTML(pendingRemoveRegEmail)}</span>) khỏi lớp <b>${escapeHTML(secName)}</b>?`;
  }
  const btn = document.getElementById("btnConfirmRemoveReg");
  if (btn) btn.disabled = !pendingRemoveRegEmail;
  const modalEl = document.getElementById("removeRegConfirmModal");
  bindStackedModalLayering(modalEl);
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function confirmRemoveReg(btn) {
  const email = pendingRemoveRegEmail;
  const sectionId = currentModalSection?.sectionId || "";
  if (!email || !sectionId) return showStaffModalMsg("removeRegMsg", "Missing trainee email or sectionId.");
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/remove-registration", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ email, sectionId }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to remove trainee.");
    const modalEl = document.getElementById("removeRegConfirmModal");
    if (modalEl && window.bootstrap?.Modal) {
      window.bootstrap.Modal.getInstance(modalEl)?.hide();
    }
    await loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) {
      currentModalSection = refreshed;
      openClassDetail(refreshed.sectionId);
    }
  } catch (err) {
    showStaffModalMsg("removeRegMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

function updateAssistedCheckinSelectedCount() {
  const boxes = Array.from(document.querySelectorAll(".assisted-checkin-cb"));
  const editable = boxes.filter((b) => !b.disabled);
  const checked = boxes.filter((b) => b.checked);
  const editableChecked = editable.filter((b) => b.checked);
  const badge = document.getElementById("assistedCheckinSelectedCount");
  if (badge) badge.textContent = `${checked.length} / ${boxes.length}`;
  const selectAll = document.getElementById("assistedCheckinSelectAll");
  if (selectAll) {
    selectAll.disabled = editable.length === 0;
    selectAll.checked = editable.length > 0 && editableChecked.length === editable.length;
    selectAll.indeterminate = editableChecked.length > 0 && editableChecked.length < editable.length;
  }
  const hasChanges = editable.some((cb) => {
    const initial = cb.getAttribute("data-initial") || "unchecked";
    const wasChecked = initial === "assisted";
    return cb.checked !== wasChecked;
  });
  const submitBtn = document.getElementById("btnAssistedCheckinSubmit");
  if (submitBtn) submitBtn.disabled = !hasChanges;
}

function toggleAllAssistedCheckinRows(checked) {
  document.querySelectorAll(".assisted-checkin-cb:not(:disabled)").forEach((cb) => {
    cb.checked = Boolean(checked);
  });
  updateAssistedCheckinSelectedCount();
}

function populateAssistedCheckinTrainees() {
  const listEl = document.getElementById("assistedCheckinList");
  const slotSel = document.getElementById("assistedCheckinSlot");
  const selectAll = document.getElementById("assistedCheckinSelectAll");
  const submitBtn = document.getElementById("btnAssistedCheckinSubmit");
  if (!listEl) return;

  const slotId = String(slotSel?.value || "").trim();
  const trainees = (currentModalSection?.trainees || []).filter(
    (tr) => String(tr.registrationStatus || "").trim().toLowerCase() !== "withdrawn"
  );
  if (trainees.length === 0) {
    listEl.innerHTML = `<div class="text-center text-muted small py-3">${escapeHTML(t("report.checkin.all_done"))}</div>`;
    if (selectAll) {
      selectAll.checked = false;
      selectAll.indeterminate = false;
      selectAll.disabled = true;
    }
    if (submitBtn) submitBtn.disabled = true;
    const badge = document.getElementById("assistedCheckinSelectedCount");
    if (badge) badge.textContent = "0 / 0";
    return;
  }

  listEl.innerHTML = trainees
    .map((tr, idx) => {
      const st = slotId
        ? (tr.checkinStatus || []).find((c) => String(c.slotId || "") === slotId)
        : null;
      const isChecked = st?.status === "checked";
      const isAssisted = isChecked && st?.source === "assisted";
      const isSelf = isChecked && !isAssisted;
      const initial = isSelf ? "self" : (isAssisted ? "assisted" : "unchecked");
      const badgeHtml = isSelf
        ? `<span class="badge bg-success ms-auto">${escapeHTML(t("report.checkin.badge_self"))}</span>`
        : (isAssisted
          ? `<span class="badge bg-info ms-auto">${escapeHTML(t("report.checkin.badge_assisted"))}</span>`
          : "");
      return `
      <label class="d-flex align-items-center justify-content-between gap-2 p-2 border-bottom mb-0" style="cursor: ${isSelf ? "not-allowed" : "pointer"};" for="acCb_${idx}">
        <span class="d-flex align-items-center gap-2 min-w-0">
          <input class="form-check-input assisted-checkin-cb mt-0" type="checkbox" id="acCb_${idx}" value="${escapeHTML(tr.email)}" data-initial="${initial}" ${isChecked ? "checked" : ""} ${isSelf ? "disabled" : ""} onchange="updateAssistedCheckinSelectedCount()" />
          <span class="small ${isSelf ? "text-muted" : ""}"><b>${escapeHTML(tr.name || tr.email)}</b> <span class="text-muted">(${escapeHTML(tr.email)})</span></span>
        </span>
        ${badgeHtml}
      </label>`;
    })
    .join("");
  updateAssistedCheckinSelectedCount();
}

function openAssistedCheckinModal() {
  showStaffModalMsg("assistedCheckinMsg", "");
  const sel = document.getElementById("assistedCheckinSlot");
  const slots = currentModalSection?.checkinSlots || currentModalSection?.slots || [];
  if (sel) {
    sel.innerHTML = slots.length
      ? slots.map((s) => `<option value="${escapeHtml(s.slotId || s.id)}">${escapeHtml(s.dateStr || s.date || s.slotId || s.id)} (${escapeHtml(s.validFrom ? `${s.validFrom} - ${s.validTo || ""}` : (s.type || "Slot"))})</option>`).join("")
      : '<option value="">No check-in slots</option>';
  }
  populateAssistedCheckinTrainees();
  const modalEl = document.getElementById("assistedCheckinModal");
  bindStackedModalLayering(modalEl);
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function submitAssistedCheckin(btn) {
  const boxes = Array.from(document.querySelectorAll(".assisted-checkin-cb:not(:disabled)"));
  const checkEmails = [];
  const uncheckEmails = [];
  for (const cb of boxes) {
    const em = String(cb.value || "").trim().toLowerCase();
    if (!em) continue;
    const initial = cb.getAttribute("data-initial") || "unchecked";
    if (cb.checked && initial === "unchecked") checkEmails.push(em);
    else if (!cb.checked && initial === "assisted") uncheckEmails.push(em);
  }
  const slotId = String(document.getElementById("assistedCheckinSlot")?.value || "").trim();
  const sectionId = currentModalSection?.sectionId || "";
  if ((checkEmails.length === 0 && uncheckEmails.length === 0) || !slotId || !sectionId) {
    return showStaffModalMsg("assistedCheckinMsg", "No check-in changes to save.");
  }
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/assisted-checkin", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ sectionId, slotId, checkEmails, uncheckEmails }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Assisted check-in failed.");
    const d = json.data || {};
    const failCount = d.failedCount || 0;
    showStaffModalMsg(
      "assistedCheckinMsg",
      `Đã cập nhật điểm danh: +${d.checkedCount || 0} có mặt, -${d.uncheckedCount || 0} bỏ chọn${failCount > 0 ? ` (${failCount} lỗi)` : ""}.`,
      failCount > 0 ? "warning" : "success"
    );
    await loadReportData(false, "Đang cập nhật dữ liệu lớp học...");
    const refreshed = allSectionsData.find((s) => s.sectionId === sectionId);
    if (refreshed) {
      currentModalSection = refreshed;
      openClassDetail(refreshed.sectionId);
    }
    populateAssistedCheckinTrainees();
  } catch (err) {
    showStaffModalMsg("assistedCheckinMsg", err?.message || String(err));
  } finally {
    updateAssistedCheckinSelectedCount();
  }
}

function formatReminderTimeShort(isoStr) {
  if (!isoStr) return "";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date(isoStr));
  } catch (_) {
    return String(isoStr);
  }
}

function sendSectionFeedbackReminder() {
  openFeedbackReminderModal();
}

function openFeedbackReminderModal() {
  if (!currentModalSection) return;
  showStaffModalMsg("fbRemMsg", "");
  document.getElementById("fbRemConfirmBox")?.classList.add("d-none");

  const trainees = currentModalSection.trainees || [];
  const mappings = currentModalSection.mappings || [];
  const incomplete = trainees.filter((tr) => {
    if (!tr.email) return false;
    if (mappings.length === 0) return true;
    const fbList = tr.feedbackStatus || [];
    if (fbList.length > 0) {
      return fbList.some((f) => f.status !== "submitted");
    }
    return Number(tr.feedbackCompletionRate || 0) < 1;
  });

  const listEl = document.getElementById("fbRemList");
  const selectAllEl = document.getElementById("fbRemSelectAll");
  const sendBtn = document.getElementById("btnFbRemOpenConfirm");

  if (incomplete.length === 0) {
    if (listEl) {
      listEl.innerHTML = `<div class="text-center text-muted small py-4"><i class="fas fa-check-circle text-success me-1"></i>${escapeHtml(t("report.fbrem.all_done"))}</div>`;
    }
    if (selectAllEl) { selectAllEl.checked = false; selectAllEl.disabled = true; }
    if (sendBtn) sendBtn.disabled = true;
    updateFeedbackReminderSelectionCount();
  } else {
    const COOLDOWN_MS = 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    let eligibleCount = 0;
    if (listEl) {
      listEl.innerHTML = incomplete.map((tr) => {
        const remindedTime = formatReminderTimeShort(tr.lastRemindedAt);
        const remindedMs = tr.lastRemindedAt ? Date.parse(tr.lastRemindedAt) : NaN;
        const inCooldown = Number.isFinite(remindedMs) && (nowMs - remindedMs) < COOLDOWN_MS;
        if (!inCooldown) eligibleCount++;
        const hoursLeft = inCooldown ? Math.max(1, Math.ceil((COOLDOWN_MS - (nowMs - remindedMs)) / 3600000)) : 0;
        const badgeHtml = inCooldown
          ? `<span class="badge bg-warning text-dark ms-auto">${escapeHtml(t("report.fbrem.reminded_at"))} ${escapeHtml(remindedTime)} · ${escapeHtml(t("report.fbrem.cooldown_left", { hours: hoursLeft }))}</span>`
          : (remindedTime
            ? `<span class="badge bg-info ms-auto">${escapeHtml(t("report.fbrem.reminded_at"))} ${escapeHtml(remindedTime)}</span>`
            : `<span class="badge bg-secondary ms-auto">${escapeHtml(t("report.fbrem.not_reminded"))}</span>`);
        return `
          <label class="d-flex align-items-center gap-2 p-2 border-bottom small mb-0" style="cursor: ${inCooldown ? "not-allowed" : "pointer"};">
            <input type="checkbox" class="form-check-input fb-rem-chk mt-0" value="${escapeHtml(tr.email)}" ${inCooldown ? "disabled" : "checked"} onchange="updateFeedbackReminderSelectionCount()" />
            <div class="flex-grow-1 min-w-0">
              <div class="fw-semibold text-truncate ${inCooldown ? "text-muted" : ""}">${escapeHtml(tr.name || tr.email)}</div>
              <div class="text-muted text-truncate" style="font-size: 11.5px;">${escapeHtml(tr.email)}</div>
            </div>
            ${badgeHtml}
          </label>
        `;
      }).join("");
    }
    if (selectAllEl) {
      selectAllEl.checked = eligibleCount > 0;
      selectAllEl.disabled = eligibleCount === 0;
    }
    updateFeedbackReminderSelectionCount();
  }

  const modalEl = document.getElementById("feedbackReminderModal");
  bindStackedModalLayering(modalEl);
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

function toggleAllFeedbackReminderRows(checked) {
  document.querySelectorAll(".fb-rem-chk:not(:disabled)").forEach((chk) => {
    chk.checked = Boolean(checked);
  });
  cancelFeedbackReminderConfirm();
  updateFeedbackReminderSelectionCount();
}

function getSelectedFeedbackReminderEmails() {
  return Array.from(document.querySelectorAll(".fb-rem-chk:not(:disabled):checked"))
    .map((chk) => String(chk.value || "").trim().toLowerCase())
    .filter(Boolean);
}

function updateFeedbackReminderSelectionCount() {
  const selectable = document.querySelectorAll(".fb-rem-chk:not(:disabled)").length;
  const selected = getSelectedFeedbackReminderEmails().length;
  const countBadge = document.getElementById("fbRemSelectedCount");
  const selectAllEl = document.getElementById("fbRemSelectAll");
  const sendBtn = document.getElementById("btnFbRemOpenConfirm");
  if (countBadge) countBadge.textContent = `${selected} / ${selectable}`;
  if (selectAllEl) {
    selectAllEl.disabled = selectable === 0;
    selectAllEl.checked = selectable > 0 && selected === selectable;
  }
  if (sendBtn) sendBtn.disabled = selected === 0;
}

function requestFeedbackReminderConfirm() {
  const selected = getSelectedFeedbackReminderEmails();
  if (selected.length === 0) {
    return showStaffModalMsg("fbRemMsg", "Vui lòng chọn ít nhất 1 học viên.");
  }
  showStaffModalMsg("fbRemMsg", "");
  const confirmBox = document.getElementById("fbRemConfirmBox");
  const confirmText = document.getElementById("fbRemConfirmText");
  if (confirmText) {
    confirmText.textContent = `Xác nhận gửi email nhắc nhở khảo sát tới ${selected.length} học viên đã chọn?`;
  }
  confirmBox?.classList.remove("d-none");
}

function cancelFeedbackReminderConfirm() {
  document.getElementById("fbRemConfirmBox")?.classList.add("d-none");
}

async function confirmSendFeedbackReminder(btn) {
  if (!currentModalSection) return;
  const emails = getSelectedFeedbackReminderEmails();
  if (emails.length === 0) {
    return showStaffModalMsg("fbRemMsg", "Vui lòng chọn ít nhất 1 học viên.");
  }
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/feedback-reminder", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        sectionId: currentModalSection.sectionId,
        sectionName: currentModalSection.courseName,
        emails,
      }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to send reminders.");
    const remindedAt = json.data?.remindedAt || new Date().toISOString();
    const sentSet = new Set((json.data?.recipients || emails).map((e) => String(e).toLowerCase()));
    currentModalSection.lastRemindedAt = remindedAt;
    (currentModalSection.trainees || []).forEach((tr) => {
      if (sentSet.has(String(tr.email || "").toLowerCase())) {
        tr.lastRemindedAt = remindedAt;
      }
    });
    cancelFeedbackReminderConfirm();
    applyStaffToolbarPermissions(currentModalSection);
    openFeedbackReminderModal();
    showStaffModalMsg("fbRemMsg", `Đã gửi email nhắc nhở tới ${json.data?.sentCount || sentSet.size} học viên.`, "success");
  } catch (err) {
    showStaffModalMsg("fbRemMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function openBusinessRolesModal() {
  showStaffModalMsg("businessRolesMsg", "");
  const modalEl = document.getElementById("businessRolesModal");
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
  await loadBusinessRoles();
}

let cachedBizUsers = [];
let bizOrgSearchTimer = null;
const DEFAULT_EIU_DEPARTMENTS = [
  { id: "BBS", name: "Becamex Business School" },
  { id: "SET", name: "School of Engineering & Technology" },
  { id: "SNS", name: "School of Nursing" },
  { id: "CIT", name: "Center for Innovation & Technology" },
  { id: "SHS", name: "School of Health Sciences" },
  { id: "FLC", name: "Foreign Language Center" },
  { id: "Office", name: "Phòng ban chức năng (Offices)" }
];
let cachedBizDepartments = [...DEFAULT_EIU_DEPARTMENTS];
let selectedBizDepartments = new Set();

async function loadBizDepartments() {
  try {
    const token = getReportToken();
    const res = await fetch("/api/trainee/schools", {
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json.success && Array.isArray(json.data) && json.data.length > 0) {
      const merged = new Map();
      for (const d of DEFAULT_EIU_DEPARTMENTS) merged.set(d.name.toLowerCase(), d);
      for (const raw of json.data) {
        const name = typeof raw === "string" ? raw : (raw?.name || raw?.school || raw?.department || raw?.id || "");
        const id = typeof raw === "string" ? raw : (raw?.id || name);
        if (name) merged.set(String(name).toLowerCase(), { id: String(id), name: String(name) });
      }
      cachedBizDepartments = Array.from(merged.values());
    }
  } catch (_) {}
  renderBizDeptCheckboxes();
}

function renderBizDeptCheckboxes(disabled = false) {
  const container = document.getElementById("bizDeptList");
  if (!container) return;
  const q = String(document.getElementById("bizDeptSearch")?.value || "").trim().toLowerCase();
  const filtered = q
    ? cachedBizDepartments.filter((d) =>
        String(d.name || "").toLowerCase().includes(q) || String(d.id || "").toLowerCase().includes(q)
      )
    : cachedBizDepartments;
  if (filtered.length === 0) {
    container.innerHTML = '<span class="small text-muted">Không tìm thấy đơn vị phù hợp.</span>';
    return;
  }
  container.innerHTML = filtered.map((d) => {
    const val = String(d.name || d.id || "").trim();
    const cleanVal = escapeHtml(val);
    const isChecked = !disabled && (selectedBizDepartments.has(val.toLowerCase()) || selectedBizDepartments.has(String(d.id || "").toLowerCase().trim()));
    return `
      <label class="small border rounded-pill px-2 py-1 bg-light d-inline-flex align-items-center gap-1 mb-0" style="cursor:${disabled ? "not-allowed" : "pointer"};">
        <input type="checkbox" class="form-check-input mt-0 biz-dept-chk" value="${cleanVal}" ${isChecked ? "checked" : ""} ${disabled ? "disabled" : ""} onchange="onBizDeptToggle(this.value, this.checked)" />
        <span>${cleanVal}</span>
      </label>
    `;
  }).join("");
}

function onBizDeptToggle(val, checked) {
  const key = String(val || "").trim().toLowerCase();
  if (!key) return;
  if (checked) selectedBizDepartments.add(key);
  else selectedBizDepartments.delete(key);
}

function isEiuOrganization(companyId, companyName) {
  const cid = String(companyId || "").trim().toUpperCase();
  const cname = String(companyName || "").trim().toUpperCase();
  return (
    cid === "EIU" ||
    cid.includes("EASTERN") ||
    cid.includes("MIỀN ĐÔNG") ||
    cname === "EIU" ||
    cname.includes("EASTERN INTERNATIONAL") ||
    cname.includes("MIỀN ĐÔNG")
  );
}

function syncBizClientScopeState() {
  const compInput = document.getElementById("bizRoleCompany");
  const isEiu = isEiuOrganization(
    compInput?.dataset?.companyId,
    compInput?.dataset?.companyName || compInput?.value
  );
  const ind = document.getElementById("bizScopeTypeIndustry");
  const stf = document.getElementById("bizScopeTypeStaff");
  const stu = document.getElementById("bizScopeTypeStudent");
  const deptBox = document.getElementById("bizDeptBox");
  const deptSearch = document.getElementById("bizDeptSearch");

  if (isEiu) {
    if (ind) { ind.checked = false; ind.disabled = true; }
    if (stf) stf.disabled = false;
    if (stu) stu.disabled = false;
    if (stf && stu && !stf.checked && !stu.checked) {
      stf.checked = true;
      stu.checked = true;
    }
    if (deptBox) deptBox.classList.remove("opacity-50");
    if (deptSearch) deptSearch.disabled = false;
    renderBizDeptCheckboxes(false);
  } else {
    if (ind) { ind.checked = true; ind.disabled = true; }
    if (stf) { stf.checked = false; stf.disabled = true; }
    if (stu) { stu.checked = false; stu.disabled = true; }
    selectedBizDepartments.clear();
    if (deptBox) deptBox.classList.add("opacity-50");
    if (deptSearch) { deptSearch.value = ""; deptSearch.disabled = true; }
    renderBizDeptCheckboxes(true);
  }
}

function filterBizDepartments() {
  const compInput = document.getElementById("bizRoleCompany");
  const isEiu = isEiuOrganization(
    compInput?.dataset?.companyId,
    compInput?.dataset?.companyName || compInput?.value
  );
  renderBizDeptCheckboxes(!isEiu);
}

function getSelectedBizTypes() {
  const types = [];
  if (document.getElementById("bizScopeTypeIndustry")?.checked) types.push("Industry");
  if (document.getElementById("bizScopeTypeStaff")?.checked) types.push("Staff");
  if (document.getElementById("bizScopeTypeStudent")?.checked) types.push("Student");
  return types;
}

function setSelectedBizTypes(typesArray = ["Industry"]) {
  const set = new Set((typesArray || []).map((t) => String(t || "").toLowerCase().trim()));
  const isAll = set.has("all");
  const ind = document.getElementById("bizScopeTypeIndustry");
  const stf = document.getElementById("bizScopeTypeStaff");
  const stu = document.getElementById("bizScopeTypeStudent");
  if (ind) ind.checked = isAll || set.has("industry") || set.size === 0;
  if (stf) stf.checked = isAll || set.has("staff");
  if (stu) stu.checked = isAll || set.has("student");
}

function toggleBizDeptBox() {
  // #bizDeptBox remains visible; syncBizClientScopeState controls enabled/muted state
}

function toggleBizClientCompanyBox() {
  const box = document.getElementById("bizClientCompanyBox");
  const isClient = Boolean(document.getElementById("bizChkClient")?.checked);
  if (box) box.classList.toggle("d-none", !isClient);
  if (isClient) {
    const em = String(document.getElementById("bizRoleEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("bizRoleCompany");
    if (em.endsWith("@eiu.edu.vn") && compInput && !compInput.value.trim()) {
      compInput.value = "Eastern International University";
      compInput.dataset.companyId = "EIU";
      compInput.dataset.companyName = "Eastern International University";
    }
    syncBizClientScopeState();
  }
}

function searchBizOrganizations(query) {
  const resultsEl = document.getElementById("bizRoleCompanyResults");
  const input = document.getElementById("bizRoleCompany");
  if (input) {
    delete input.dataset.companyId;
    delete input.dataset.companyName;
  }
  syncBizClientScopeState();
  if (!resultsEl) return;
  const q = String(query || "").trim();
  if (q.length < 2) {
    resultsEl.classList.add("d-none");
    resultsEl.innerHTML = "";
    return;
  }
  clearTimeout(bizOrgSearchTimer);
  bizOrgSearchTimer = setTimeout(async () => {
    try {
      const token = getReportToken();
      const res = await fetch(`/api/trainee/organizations/search?q=${encodeURIComponent(q)}`, {
        credentials: "same-origin",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json();
      const items = json?.data || [];
      if (!items.length) {
        resultsEl.classList.add("d-none");
        return;
      }
      resultsEl.innerHTML = items.slice(0, 10).map((org) => `
        <button type="button" class="list-group-item list-group-item-action py-1 px-2 small js-biz-org-opt" data-cid="${escapeHtml(org.id || org.companyId || "")}" data-cname="${escapeHtml(org.name || org.companyName || "")}">
          ${escapeHtml(org.name || org.companyName || "")}
        </button>
      `).join("");
      resultsEl.classList.remove("d-none");
      resultsEl.querySelectorAll(".js-biz-org-opt").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (input) {
            input.value = btn.dataset.cname || "";
            input.dataset.companyId = btn.dataset.cid || "";
            input.dataset.companyName = btn.dataset.cname || "";
          }
          resultsEl.classList.add("d-none");
          syncBizClientScopeState();
        });
      });
    } catch (_) {
      resultsEl.classList.add("d-none");
    }
  }, 220);
}

function renderBusinessRolesTable(users) {
  const tbody = document.getElementById("businessRolesList");
  if (!tbody) return;
  tbody.innerHTML = users.map((u) => {
    const actionBtn = u.editable
      ? `<button type="button" class="btn btn-outline-danger btn-xs py-0 px-2 js-revoke-biz-role" data-email="${escapeHtml(u.email)}">Revoke</button>`
      : '<span class="text-muted">Protected</span>';
    const scope = u.clientScope || null;
    const scopeTypes = Array.isArray(scope?.traineeTypes)
      ? scope.traineeTypes
      : (scope?.traineeType && String(scope.traineeType).toLowerCase() !== "all" ? [scope.traineeType] : []);
    const scopeLabel = scopeTypes.length ? ` · Scope: ${scopeTypes.join(", ")}` : "";
    const companyBadge = (u.companyName || scopeLabel)
      ? `<div class="text-muted" style="font-size:11px;">${escapeHtml((u.companyName || "") + scopeLabel)}</div>`
      : "";
    return `<tr class="${u.editable ? "js-edit-biz-row" : ""}" data-email="${escapeHtml(u.email)}" style="${u.editable ? "cursor:pointer;" : ""}">
      <td>${escapeHtml(u.email)}${companyBadge}</td>
      <td>${(u.roles || []).map((r) => `<span class="badge bg-light text-dark border me-1">${escapeHtml(r)}</span>`).join("")}</td>
      <td>${actionBtn}</td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll(".js-edit-biz-row").forEach((row) => {
    row.addEventListener("click", (e) => {
      if (e.target?.closest?.(".js-revoke-biz-role")) return;
      const u = cachedBizUsers.find((x) => x.email === row.dataset.email);
      if (!u) return;
      const emInput = document.getElementById("bizRoleEmail");
      if (emInput) emInput.value = u.email;
      const rList = Array.isArray(u.roles) ? u.roles : [];
      const chkClient = document.getElementById("bizChkClient");
      const chkViewer = document.getElementById("bizChkReportViewer");
      if (chkClient) chkClient.checked = rList.includes("client");
      if (chkViewer) chkViewer.checked = rList.includes("report_viewer");
      const compInput = document.getElementById("bizRoleCompany");
      if (compInput) {
        compInput.value = u.companyName || "";
        compInput.dataset.companyId = u.companyId || "";
        compInput.dataset.companyName = u.companyName || "";
      }
      const sc = u.clientScope || null;
      const types = Array.isArray(sc?.traineeTypes)
        ? sc.traineeTypes
        : (sc?.traineeType ? [sc.traineeType] : ["Industry"]);
      selectedBizDepartments = new Set((sc?.departments || []).map((d) => String(d || "").trim().toLowerCase()).filter(Boolean));
      setSelectedBizTypes(types);
      toggleBizClientCompanyBox();
      if (chkClient?.checked) syncBizClientScopeState();
    });
  });
  tbody.querySelectorAll(".js-revoke-biz-role").forEach((btn) => {
    btn.addEventListener("click", () => deleteBusinessRoleEntry(btn.dataset.email));
  });
}

function filterBusinessRoles() {
  const q = String(document.getElementById("bizRoleSearch")?.value || "").trim().toLowerCase();
  if (!q) return renderBusinessRolesTable(cachedBizUsers);
  const filtered = cachedBizUsers.filter((u) =>
    String(u.email || "").toLowerCase().includes(q) ||
    String(u.companyName || "").toLowerCase().includes(q) ||
    (u.roles || []).some((r) => String(r).toLowerCase().includes(q))
  );
  renderBusinessRolesTable(filtered);
}

async function loadBusinessRoles() {
  const tbody = document.getElementById("businessRolesList");
  if (!tbody) return;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/business-roles", {
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to load roles.");
    cachedBizUsers = json.data?.users || [];
    await loadBizDepartments();
    filterBusinessRoles();
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  }
}

async function saveBusinessRoles(btn) {
  const email = String(document.getElementById("bizRoleEmail")?.value || "").trim().toLowerCase();
  const roles = [];
  if (document.getElementById("bizChkClient")?.checked) roles.push("client");
  if (document.getElementById("bizChkReportViewer")?.checked) roles.push("report_viewer");
  if (!email || roles.length === 0) return showStaffModalMsg("businessRolesMsg", "Email and at least one business role are required.");
  const compInput = document.getElementById("bizRoleCompany");
  let companyId = roles.includes("client") ? (compInput?.dataset?.companyId || "") : "";
  let companyName = roles.includes("client") ? (compInput?.dataset?.companyName || compInput?.value?.trim() || "") : "";
  let clientScope = null;
  if (roles.includes("client")) {
    const isEiu = isEiuOrganization(companyId, companyName);
    if (isEiu) {
      companyId = "EIU";
      companyName = "Eastern International University";
      const eiuTypes = getSelectedBizTypes().filter((t) => t === "Staff" || t === "Student");
      const resolvedTypes = eiuTypes.length > 0 ? eiuTypes : ["Staff", "Student"];
      const depts = cachedBizDepartments
        .filter((d) => selectedBizDepartments.has(String(d.name || "").trim().toLowerCase()) || selectedBizDepartments.has(String(d.id || "").trim().toLowerCase()))
        .map((d) => d.name || d.id);
      clientScope = {
        traineeTypes: resolvedTypes,
        traineeType: resolvedTypes.length === 1 ? resolvedTypes[0] : "all",
        departments: depts
      };
    } else {
      clientScope = {
        traineeTypes: ["Industry"],
        traineeType: "Industry",
        departments: []
      };
    }
  }
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/business-roles", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ email, roles, companyId, companyName, clientScope }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to save business roles.");
    showStaffModalMsg("businessRolesMsg", `Saved roles for ${email}.`, "success");
    await loadBusinessRoles();
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function deleteBusinessRoleEntry(email) {
  try {
    const token = getReportToken();
    const res = await fetch(`/api/report/business-roles?email=${encodeURIComponent(email)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to revoke role.");
    await loadBusinessRoles();
  } catch (err) {
    showStaffModalMsg("businessRolesMsg", err?.message || String(err));
  }
}

let cachedIpWhitelist = [];
let currentDetectedPublicIp = "";
let pendingDeleteIpwlId = "";

function formatIpwlTime(iso) {
  if (!iso) return "-";
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false
    }).format(new Date(iso));
  } catch (_) {
    return String(iso);
  }
}

function renderIpWhitelistTable(entries = []) {
  const tbody = document.getElementById("ipwlList");
  if (!tbody) return;
  if (!tbody.dataset.delegatedBound) {
    tbody.dataset.delegatedBound = "1";
    tbody.addEventListener("click", (e) => {
      const btn = e.target?.closest?.(".js-del-ipwl");
      if (!btn) return;
      openDeleteIpWhitelistModal(btn.dataset.id || "", btn.dataset.ip || "");
    });
  }
  if (!Array.isArray(entries) || entries.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-3">${escapeHtml(t("report.ipwl.empty"))}</td></tr>`;
    return;
  }
  tbody.innerHTML = entries.map((item) => `
    <tr>
      <td><code class="fw-semibold text-primary">${escapeHtml(item.ip)}</code></td>
      <td>${escapeHtml(item.note || "-")}</td>
      <td class="text-muted">${escapeHtml(item.addedBy || "-")}</td>
      <td class="text-muted text-nowrap">${escapeHtml(formatIpwlTime(item.addedAt))}</td>
      <td class="text-end">
        <button type="button" class="btn btn-outline-danger btn-sm py-0 px-2 js-del-ipwl" data-id="${escapeHtml(item.id)}" data-ip="${escapeHtml(item.ip)}">
          <i class="fas fa-trash-alt me-1"></i>${escapeHtml(t("report.ipwl.del_btn"))}
        </button>
      </td>
    </tr>
  `).join("");
}

async function loadIpWhitelist({ showFeedback = false, refreshBtn = null } = {}) {
  const ipEl = document.getElementById("ipwlCurrentIp");
  const quickBtn = document.getElementById("btnIpwlQuickAdd");
  const iconEl = refreshBtn?.querySelector?.("i");
  if (refreshBtn) refreshBtn.disabled = true;
  if (iconEl) iconEl.classList.add("fa-spin");
  if (ipEl) ipEl.textContent = "...";
  if (quickBtn) quickBtn.disabled = true;
  currentDetectedPublicIp = "";
  try {
    const token = getReportToken();
    const res = await fetch(`/api/report/ip-whitelist?t=${Date.now()}`, {
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to load IP whitelist.");
    currentDetectedPublicIp = String(json.data?.currentIp || "").trim();
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : [];
    if (ipEl) ipEl.textContent = currentDetectedPublicIp || "Unavailable";
    if (quickBtn) quickBtn.disabled = !currentDetectedPublicIp;
    renderIpWhitelistTable(cachedIpWhitelist);
    if (showFeedback && currentDetectedPublicIp) {
      let timeSuffix = "";
      if (json.data?.serverTime) {
        try {
          const hhmmss = new Intl.DateTimeFormat("en-GB", {
            timeZone: "Asia/Ho_Chi_Minh",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false
          }).format(new Date(json.data.serverTime));
          timeSuffix = ` (${hhmmss})`;
        } catch (_) {}
      }
      showStaffModalMsg("ipwlMsg", `${t("report.ipwl.refreshed", { ip: currentDetectedPublicIp })}${timeSuffix}`, "success");
    }
  } catch (err) {
    if (ipEl) ipEl.textContent = "Unavailable";
    if (quickBtn) quickBtn.disabled = true;
    showStaffModalMsg("ipwlMsg", err?.message || String(err));
  } finally {
    if (refreshBtn) refreshBtn.disabled = false;
    if (iconEl) iconEl.classList.remove("fa-spin");
  }
}

async function refreshCurrentPublicIp(btn) {
  showStaffModalMsg("ipwlMsg", "");
  await loadIpWhitelist({ showFeedback: true, refreshBtn: btn });
}

async function openIpWhitelistModal() {
  showStaffModalMsg("ipwlMsg", "");
  const modalEl = document.getElementById("ipWhitelistModal");
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
  await loadIpWhitelist();
}

async function submitIpWhitelistEntry({ ip, note, btn, clearInputIds = [] }) {
  const cleanIp = String(ip || "").trim();
  const cleanNote = String(note || "").trim();
  if (!cleanIp) {
    return showStaffModalMsg("ipwlMsg", t("report.ipwl.err_missing_ip"));
  }
  showStaffModalMsg("ipwlMsg", "");
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch("/api/report/ip-whitelist", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: JSON.stringify({ ip: cleanIp, note: cleanNote })
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to add IP.");
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : cachedIpWhitelist;
    renderIpWhitelistTable(cachedIpWhitelist);
    clearInputIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = "";
    });
    const savedIp = json.data?.entry?.ip || cleanIp;
    showStaffModalMsg("ipwlMsg", t("report.ipwl.added", { ip: savedIp }), "success");
  } catch (err) {
    showStaffModalMsg("ipwlMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function addCurrentIpToWhitelist(btn) {
  const note = document.getElementById("ipwlQuickNote")?.value || "";
  await submitIpWhitelistEntry({
    ip: currentDetectedPublicIp,
    note,
    btn,
    clearInputIds: ["ipwlQuickNote"]
  });
}

async function addManualIpToWhitelist(btn) {
  const ip = document.getElementById("ipwlManualIp")?.value || "";
  const note = document.getElementById("ipwlManualNote")?.value || "";
  await submitIpWhitelistEntry({
    ip,
    note,
    btn,
    clearInputIds: ["ipwlManualIp", "ipwlManualNote"]
  });
}

function openDeleteIpWhitelistModal(id, ip) {
  pendingDeleteIpwlId = String(id || "").trim();
  showStaffModalMsg("ipwlDeleteMsg", "");
  const promptEl = document.getElementById("ipwlDeletePrompt");
  if (promptEl) {
    promptEl.innerHTML = escapeHtml(t("report.ipwl.del_prompt", { ip: String(ip || "") }));
  }
  const btn = document.getElementById("btnConfirmDeleteIpwl");
  if (btn) btn.disabled = !pendingDeleteIpwlId;
  const modalEl = document.getElementById("ipWhitelistDeleteModal");
  bindStackedModalLayering(modalEl);
  if (modalEl && window.bootstrap?.Modal) {
    window.bootstrap.Modal.getOrCreateInstance(modalEl).show();
  }
}

async function confirmDeleteIpWhitelist(btn) {
  if (!pendingDeleteIpwlId) return;
  if (btn) btn.disabled = true;
  try {
    const token = getReportToken();
    const res = await fetch(`/api/report/ip-whitelist?id=${encodeURIComponent(pendingDeleteIpwlId)}`, {
      method: "DELETE",
      credentials: "same-origin",
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to remove IP.");
    cachedIpWhitelist = Array.isArray(json.data?.entries) ? json.data.entries : [];
    renderIpWhitelistTable(cachedIpWhitelist);
    const modalEl = document.getElementById("ipWhitelistDeleteModal");
    if (modalEl && window.bootstrap?.Modal) {
      window.bootstrap.Modal.getInstance(modalEl)?.hide();
    }
    const removedIp = json.data?.removed?.ip || "";
    showStaffModalMsg("ipwlMsg", t("report.ipwl.deleted", { ip: removedIp }), "success");
    pendingDeleteIpwlId = "";
  } catch (err) {
    showStaffModalMsg("ipwlDeleteMsg", err?.message || String(err));
  } finally {
    if (btn) btn.disabled = false;
  }
}

sendAccessLog({
  page: "report",
  scope: "admin",
  emailKeys: ["pdhub_report_email"]
});
initScrollReveal();

Object.assign(window, {
  logoutReport,
  showPane,
  sendOtp,
  showReportPinEntry,
  requestReportOtp,
  submitReportPin,
  verifyOtp,
  processReportPinFirst,
  updateReportPin,
  toggleReportProfile,
  backToChoice,
  backToEmail,
  loginWithDebugToken,
  renderCards,
  filterSections,
  openClassDetail,
  sortRegTab,
  sortCheckinTab,
  sortFeedbackTab,
  escapeHTML,
  resendReportOtp,
  refreshClassDetail,
  exportModalCsv,
  onReportToggleEmail,
  onReportRoundChange,
  toggleShowAllQuotes,
  loadReportFeedbackSummary,
  printClassReport,
  openCheckinQrModal,
  copyCheckinQrLink,
  clearReportFilters,
  openStaffRegisterModal,
  onStaffRegEmailInput,
  lookupStaffTraineeProfile,
  searchStaffOrganizations,
  selectStaffOrg,
  submitSaveAndRegisterOnBehalf,
  downloadMassRegisterTemplate,
  handleMassRegisterFile,
  onMassRegOrgChange,
  submitMassRegister,
  populateAssistedCheckinTrainees,
  toggleAllAssistedCheckinRows,
  updateAssistedCheckinSelectedCount,
  openAssistedCheckinModal,
  submitAssistedCheckin,
  openRemoveRegModal,
  confirmRemoveReg,
  sendSectionFeedbackReminder,
  openFeedbackReminderModal,
  toggleAllFeedbackReminderRows,
  updateFeedbackReminderSelectionCount,
  requestFeedbackReminderConfirm,
  cancelFeedbackReminderConfirm,
  confirmSendFeedbackReminder,
  openBusinessRolesModal,
  saveBusinessRoles,
  deleteBusinessRoleEntry,
  toggleBizClientCompanyBox,
  toggleBizDeptBox,
  filterBizDepartments,
  onBizDeptToggle,
  searchBizOrganizations,
  filterBusinessRoles,
  openIpWhitelistModal,
  refreshCurrentPublicIp,
  addCurrentIpToWhitelist,
  addManualIpToWhitelist,
  confirmDeleteIpWhitelist
});
