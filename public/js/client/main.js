import { escapeHtml, safeHttpUrl } from "/js/shared/dom.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-client.js";

applyI18n();

function updateClientPortalTitle(isEiuVal) {
  const titleEl = document.querySelector(".pd-page-title h2");
  if (!titleEl) return;
  const key =
    isEiuVal === true
      ? "client.title_staff"
      : isEiuVal === false
        ? "client.title_industry"
        : "client.title_fallback";
  titleEl.setAttribute("data-i18n", key);
  titleEl.textContent = t(key);
}

onLangChange(() => {
  const isEiuVal = typeof window.__clientIsEiu === "boolean" ? window.__clientIsEiu : null;
  if (isEiuVal !== null) updateClientPortalTitle(isEiuVal);
});

function showToast(msg, type = "success") {
  let title =
    type === "success"
      ? "Success"
      : type === "error"
        ? "Error"
        : "Notice";
  let icon =
    type === "success"
      ? "fa-check-circle"
      : type === "error"
        ? "fa-exclamation-circle"
        : "fa-info-circle";
  const toast = document.createElement("div");
  toast.className = "pd-toast " + type;
  toast.innerHTML =
    '<div class="pd-toast-icon"><i class="fas ' +
    icon +
    '"></i></div><div class="pd-toast-content"><div class="pd-toast-title">' +
    escapeHtml(title) +
    '</div><div class="pd-toast-msg">' +
    escapeHtml(msg) +
    "</div></div>";
  const c = document.getElementById("pdToastContainer");
  if (c) {
    c.appendChild(toast);
    setTimeout(() => toast.classList.add("show"), 10);
    setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }
}

/* =========================================================================
     CLIENT PORTAL API MODE
     - Client frontend now calls Cloudflare Pages Functions under /api/*.
     - GAS bridge is no longer used by this page in mock backend mode.
     ========================================================================= */

const urlParams = new URLSearchParams(window.location.search);
const URL_TARGET_INQUIRY =
  urlParams.get("inquiryId") ||
  urlParams.get("inquiryid") ||
  urlParams.get("targetInquiryId") ||
  urlParams.get("inquiry") ||
  urlParams.get("id") ||
  "";

let loggedInEmail = "";
let currentInquiries = [];
let otpTimerInterval;

function getSessionToken() {
  return localStorage.getItem("pdhub_session_token") || "";
}

function setSession(email, token, expiresAt, roles) {
  loggedInEmail = String(email || "")
    .toLowerCase()
    .trim();
  localStorage.setItem("pdhub_session_email", loggedInEmail);
  localStorage.setItem("pdhub_session_time", new Date().getTime());
  if (token) localStorage.setItem("pdhub_session_token", token);
  if (expiresAt)
    localStorage.setItem("pdhub_session_expires_at", expiresAt);
  if (window.syncMultiPortalSession) {
    try {
      window.syncMultiPortalSession({
        token,
        email: loggedInEmail,
        expiresAt,
        roles: roles || ["client"]
      });
    } catch (_) {}
  }
}

function clearSession() {
  loggedInEmail = "";
  if (window.clearMultiPortalSession) {
    try { window.clearMultiPortalSession(); } catch (_) {}
  }
  localStorage.removeItem("pdhub_session_email");
  localStorage.removeItem("pdhub_session_time");
  localStorage.removeItem("pdhub_session_token");
  localStorage.removeItem("pdhub_session_expires_at");
}

async function apiJson(path, options = {}) {
  const token = getSessionToken();
  const headers = {
    accept: "application/json",
    ...(options.headers || {}),
  };

  if (token) headers["authorization"] = "Bearer " + token;

  const response = await fetch(path, { ...options, headers });
  const json = await response.json().catch(() => ({}));

  if (!response.ok || json.success === false) {
    if (response.status === 401) {
      clearSession();
      if (!window.__sessionExpiredAlertShown) {
        window.__sessionExpiredAlertShown = true;
        showLoader(false);
        showAlert(
          t("client.err.session_expired"),
          "Session Expired",
        );
        setTimeout(() => {
          location.reload();
        }, 2500);
      }
    }
    const message =
      json.error || json.message || "API error: " + response.status;
    const err = new Error(message);
    err.status = response.status;
    err.code = json.code || "";
    err.payload = json;
    throw err;
  }
  return json;
}

function showLoader(show) {
  document.getElementById("loadingOverlay").style.display = show
    ? "flex"
    : "none";
}

function showAlert(msg, title = "Notice") {
  document.getElementById("customAlertTitle").innerText = title;
  document.getElementById("customAlertMessage").innerText = msg;
  new bootstrap.Modal(document.getElementById("customAlertModal")).show();
}

// Identical Timer Logic from your code
function startOtpTimer(durationSeconds = 60) {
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

async function resendOTP() {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  const btn = document.getElementById("resendOtpBtn");
  if (!email) {
    showAlert("Please enter your email.", "Notice");
    return;
  }
  showLoader(true);
  btn.disabled = true;
  btn.innerText = "Sending...";
  try {
    await apiJson("/api/auth/send-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
    showLoader(false);
    startOtpTimer(60);
  } catch (err) {
    showLoader(false);
    btn.disabled = false;
    btn.innerText = "Resend OTP";
    showAlert(err.message, "Error");
  }
}

async function handleLoginStep1(btn) {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  if (!email) {
    showAlert("Please enter your email.", "Notice");
    return;
  }

  showLoader(true);
  const originalText = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Checking...";

  try {
    const checkRes = await apiJson(
      "/api/auth/access-type?email=" +
        encodeURIComponent(email) +
        "&portal=client",
    );
    const data = checkRes.data || {};
    loggedInEmail = email;
    if (data.hasPin) {
      showLoader(false);
      btn.disabled = false;
      btn.innerText = originalText;
      document.getElementById("loginStep1").style.display = "none";
      document.getElementById("loginStepChoice").style.display = "block";
    } else {
      await requestOTP(email, btn, originalText);
    }
  } catch (err) {
    showLoader(false);
    btn.disabled = false;
    btn.innerText = originalText;
    const errBanner = document.getElementById("clientLoginError");
    if (errBanner) {
      errBanner.innerText = err.message || "Access Denied";
      errBanner.classList.remove("d-none");
    }
    showAlert(err.message, "Access Denied");
  }
}

function showPinEntry() {
  document.getElementById("loginStepChoice").style.display = "none";
  document.getElementById("loginStepPIN").style.display = "block";
}

async function requestOTP(email, btn, originalText) {
  email =
    email ||
    document.getElementById("emailInput").value.toLowerCase().trim();
  if (!btn) btn = document.querySelector("#loginStepChoice button");
  if (!originalText && btn) originalText = btn.innerText;

  showLoader(true);
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }

  try {
    await apiJson("/api/auth/send-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email }),
    });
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
    showAlert(err.message, "Error");
  }
}

async function submitPin() {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  const pin = document.getElementById("pinInput").value.trim();
  if (!/^\d{4}$/.test(pin)) {
    showAlert("PIN must be 4 digits.", "Notice");
    return;
  }
  showLoader(true);
  try {
    const res = await apiJson("/api/auth/verify-pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, pin, portal: "client" }),
    });
    showLoader(false);
    if (res.data && res.data.ok) {
      setSession(
        res.data.email || email,
        res.data.token,
        res.data.expiresAt,
        res.data.roles
      );
      onLoginSuccess();
    } else {
      showAlert("Invalid PIN", "Login Failed");
    }
  } catch (err) {
    showLoader(false);
    showAlert(err.message, "Error");
  }
}

async function submitOTP() {
  const email = document
    .getElementById("emailInput")
    .value.toLowerCase()
    .trim();
  const otp = document.getElementById("otpInput").value.trim();
  if (!email) {
    showAlert("Please enter your email.", "Notice");
    return;
  }
  if (!/^\d{6}$/.test(otp)) {
    showAlert("Vui lòng nhập mã OTP gồm 6 chữ số.", "Thông báo");
    return;
  }

  showLoader(true);
  try {
    const res = await apiJson("/api/auth/verify-otp", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, otp }),
    });

    const data = res.data || {};
    setSession(data.email || email, data.token, data.expiresAt, data.roles);
    showLoader(false);

    if (!data.hasPin) {
      new bootstrap.Modal(
        document.getElementById("setupPinModal"),
      ).show();
    } else {
      onLoginSuccess();
    }
  } catch (err) {
    showLoader(false);
    showAlert(err.message, "Lỗi xác thực");
  }
}

async function processPinFirst() {
  const pin = document.getElementById("newPinInput").value.trim();
  if (!/^\d{4}$/.test(pin)) {
    showAlert("PIN must be 4 digits.", "Notice");
    return;
  }
  const token = getSessionToken();
  if (!token)
    return showAlert("Session expired. Please login again.", "Error");

  showLoader(true);
  try {
    await apiJson("/api/auth/set-pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    showLoader(false);
    const modalEl = document.getElementById("setupPinModal");
    const modalInstance = bootstrap.Modal.getInstance(modalEl);
    if (modalInstance) modalInstance.hide();
    document.body.classList.remove("modal-open");
    document.body.style = "";
    document
      .querySelectorAll(".modal-backdrop")
      .forEach((b) => b.remove());
    onLoginSuccess();
  } catch (err) {
    showLoader(false);
    showAlert(err.message, "Error");
  }
}

async function updatePin() {
  const pin = document.getElementById("changePinInput").value.trim();
  if (!/^\d{4}$/.test(pin)) {
    showAlert("PIN must be 4 digits.", "Notice");
    return;
  }
  const token = getSessionToken();
  if (!token)
    return showAlert("Session expired. Please login again.", "Error");

  showLoader(true);
  try {
    await apiJson("/api/auth/set-pin", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    showLoader(false);
    showAlert("PIN updated successfully!", "Success");
    document.getElementById("changePinInput").value = "";
  } catch (err) {
    showLoader(false);
    showAlert(err.message, "Error");
  }
}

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

// 3. Cập nhật hàm loadProfileData (Gọi sau khi login thành công)
async function loadProfileData() {
  const summaryContainer = document.getElementById("summaryContent");
  if (summaryContainer) {
    summaryContainer.innerHTML = `
    <div class="col-12 text-center p-4">
      <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
      <p class="mt-2 fw-bold text-primary">Loading corporate profile...</p>
    </div>
  `;
  }
  if (document.getElementById("profileEmailLabel")) {
    document.getElementById("profileEmailLabel").innerText =
      "Logged in as: " + loggedInEmail;
  }

  try {
    const res = await apiJson(
      "/api/client/profile?email=" +
        encodeURIComponent(loggedInEmail || ""),
    );
    const profile = res.data || {};

    renderSummary(profile);

    const form = document.getElementById("profileForm");
    Object.keys(profile).forEach((key) => {
      const input = form.querySelector(`[name="${key}"]`);
      if (input) input.value = profile[key] || "";
    });

    showPane("viewCorporate");
    toggleEditMode(false);
  } catch (err) {
    if (summaryContainer) {
      summaryContainer.innerHTML = `<div class="col-12 alert alert-danger">Error loading profile: ${escapeHTML(err.message)}</div>`;
    }
    const rawMsg = String(err && err.message ? err.message : "");
    const errorCode = String(err && err.code ? err.code : "");
    const statusCode = Number(err && err.status ? err.status : 0);
    const isProfileNotFound =
      errorCode === "CLIENT_PROFILE_NOT_FOUND" ||
      statusCode === 404 ||
      /client profile not found|no client profile found|no client found/i.test(
        rawMsg,
      );

    if (isProfileNotFound) {
      showAlert(
        "Chúng tôi chưa tìm thấy hồ sơ doanh nghiệp liên kết với email này.\n\n" +
          "Email của bạn có thể chưa được cấp quyền truy cập, hoặc hồ sơ doanh nghiệp chưa được tạo trên hệ thống. Vui lòng liên hệ PD Team để được hỗ trợ.\n\n" +
          "We could not find a company profile linked to this email. Please contact the PD Team for access support.",
        t("client.err.profile_not_found"),
      );
    } else {
      showAlert(
        "Không thể tải dữ liệu Hồ sơ. Vui lòng thử lại hoặc liên hệ PD Team nếu lỗi vẫn tiếp tục.\n\n" +
          rawMsg,
        t("client.err.data_error"),
      );
    }
  }
}

// 4. Cập nhật hàm handleFormSubmit (Gọi sau khi nhấn Save)
async function handleFormSubmit(event) {
  event.preventDefault();
  showLoader(true);

  const formData = new FormData(event.target);
  const data = Object.fromEntries(formData.entries());
  data["client updater email"] =
    data["client updater email"] || loggedInEmail;

  try {
    await apiJson("/api/client/profile/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    showLoader(false);
    showAlert("Cập nhật thành công!", "Success");
    loadProfileData();
  } catch (err) {
    showLoader(false);
    showAlert("Lỗi khi cập nhật: " + err.message, "Lỗi hệ thống");
  }
}

// Hàm điều hướng chính - THAY THẾ CHO switchView
function showPane(id) {
  document
    .querySelectorAll(".view-pane")
    .forEach((v) => v.classList.remove("active"));
  const target = document.getElementById(id);
  if (target) target.classList.add("active");
}

function logout() {
  clearSession();
  location.reload();
}

function toggleEditMode(isEdit) {
  const summaryDiv = document.getElementById("profileSummary");
  const formDiv = document.getElementById("profileForm");
  const editBtn = document.getElementById("editBtn");

  if (isEdit) {
    summaryDiv.style.display = "none";
    formDiv.style.display = "block";
    editBtn.style.display = "none";
    document.getElementById("agreementCheckbox").checked = false;
  } else {
    summaryDiv.style.display = "block";
    formDiv.style.display = "none";
    editBtn.style.display = "block";
  }
}

const escapeHTML = escapeHtml;

function renderSummary(profile) {
  const container = document.getElementById("summaryContent");
  const fields = [
    { label: "Tên công ty (VN)", val: profile["client name vn"] },
    { label: "Company Name (EN)", val: profile["client name en"] },
    { label: "Địa chỉ (VN)", val: profile["client address vn"] },
    { label: "Address (EN)", val: profile["client address en"] },
    { label: t("client.lbl.tax_code"), val: profile["tax code"] },
    {
      label: t("client.lbl.phone"),
      val: profile["client phone number"],
    },
    {
      label: "Người đại diện (VN)",
      val: profile["representative name vn"],
    },
    { label: "Full Name (EN)", val: profile["representative name en"] },
    { label: "Chức vụ (VN)", val: profile["representative position vn"] },
    {
      label: "Position (EN)",
      val: profile["representative position en"],
    },
  ];

  container.innerHTML = fields
    .map(
      (f) => `
  <div class="col-md-6 mb-3 border-bottom pb-2">
    <label class="text-muted small d-block mb-1">${f.label}</label>
    <div class="fw-bold text-dark">${escapeHTML(f.val || "---")}</div>
  </div>
`,
    )
    .join("");
}

// --- PHẦN ĐIỀU HƯỚNG TABS ---
function setActiveTab(activeId) {
  ["navTrainees", "navInquiry", "navCorporate", "navPersonal"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.classList.toggle("active", id === activeId);
  });
}

function showTraineesTab() {
  setActiveTab("navTrainees");
  showPane("viewTrainees");
  document.title = "PD Hub Corporate | Trainees";
  loadTraineesData();
}

// Hàm hiển thị tab Nhu cầu đào tạo
function showInquiryTab() {
  setActiveTab("navInquiry");
  showPane("viewInquiryList");
  document.title = "PD Hub Corporate | Inquiries";
  // BẮT BUỘC PHẢI CÓ DÒNG NÀY ĐỂ TẢI DATA INQUIRY:
  loadInquiryData();
}

// Hàm hiển thị tab Hồ sơ doanh nghiệp (Corporate)
function showCorporateTab() {
  setActiveTab("navCorporate");
  showPane("viewCorporate");
  document.title = "PD Hub Corporate | Corporate Profile";
  // BẮT BUỘC PHẢI CÓ DÒNG NÀY ĐỂ TẢI DATA PROFILE:
  loadProfileData();
}

// Hàm hiển thị tab Bảo mật cá nhân (Personal)
function showPersonalTab() {
  setActiveTab("navPersonal");
  showPane("viewPersonal");
  document.title = "PD Hub Corporate | Security Settings";
  if (document.getElementById("personalEmailLabel")) {
    document.getElementById("personalEmailLabel").innerText =
      "Logged in as: " + loggedInEmail;
  }
}

// Gắn vào hàm xử lý sau khi Login thành công
function onLoginSuccess() {
  document.getElementById("mainNav").style.display = "flex";

  if (URL_TARGET_INQUIRY && URL_TARGET_INQUIRY.trim() !== "") {
    showInquiryTab();
  } else {
    showTraineesTab(); // Mặc định vào tab Trainees để xem hồ sơ đào tạo học viên
  }
}

// --- PHẦN LOGIC TRAINEES & EIU GROUPING ---
let cachedTraineesPayload = null;
let currentEiuTypeFilter = "all";

async function loadTraineesData() {
  const container = document.getElementById("traineesTableContainer");
  if (cachedTraineesPayload) {
    renderTraineesView();
  } else if (container) {
    container.innerHTML = `
      <div class="text-center p-4">
        <div class="spinner-border text-primary" role="status"></div>
        <p class="mt-2 text-muted">Đang tải danh sách học viên & lịch sử đào tạo...</p>
      </div>
    `;
  }

  try {
    const res = await apiJson("/api/client/trainees");
    cachedTraineesPayload = res.data || {};
    renderTraineesView();
  } catch (err) {
    if (container && !cachedTraineesPayload) {
      container.innerHTML = `<div class="alert alert-danger">Không thể tải danh sách học viên: ${escapeHTML(err.message)}</div>`;
    }
    if (!cachedTraineesPayload) showAlert(err.message, "Lỗi tải dữ liệu");
  }
}

function setEiuTypeFilter(type) {
  currentEiuTypeFilter = type;
  const btnAll = document.getElementById("btnTypeAll");
  const btnStaff = document.getElementById("btnTypeStaff");
  const btnStudent = document.getElementById("btnTypeStudent");

  if (btnAll) btnAll.className = type === "all" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";
  if (btnStaff) btnStaff.className = type === "Staff" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";
  if (btnStudent) btnStudent.className = type === "Student" ? "btn btn-sm btn-primary fw-bold" : "btn btn-sm btn-outline-primary fw-bold";

  filterTraineesTable();
}

function renderTraineesView() {
  if (!cachedTraineesPayload) return;
  const d = cachedTraineesPayload;
  const summary = d.summary || {};
  const clientInfo = d.clientInfo || {};
  const isEiu = Boolean(clientInfo.isEiu);

  // Update Subtitle & Reporting Scope Indicator
  const subtitle = document.getElementById("traineesSubtitle");
  if (subtitle) {
    const orgLabel = clientInfo.clientNameVn || clientInfo.clientId || "Doanh nghiệp";
    let scopeParts = [];
    if (clientInfo.clientScope) {
      const sc = clientInfo.clientScope;
      if (Array.isArray(sc.departments) && sc.departments.length > 0) {
        scopeParts.push(`Khoa/Đơn vị: <b>${escapeHTML(sc.departments.join(", "))}</b>`);
      }
      const types = Array.isArray(sc.traineeTypes) 
        ? sc.traineeTypes 
        : (sc.traineeType && sc.traineeType.toLowerCase() !== "all" ? [sc.traineeType] : []);
      if (types.length > 0 && types.length < 3) {
        const typeLabels = types.map(t => {
          const low = String(t).toLowerCase();
          if (low === "staff") return "Cán bộ / Giảng viên";
          if (low === "student") return "Sinh viên";
          return "Doanh nghiệp (Industry)";
        });
        scopeParts.push(`Đối tượng: <b>${escapeHTML(typeLabels.join(", "))}</b>`);
      }
    }
    const scopeStr = scopeParts.length > 0 ? ` &nbsp;•&nbsp; <span class="badge bg-primary-subtle text-primary border border-primary-subtle"><i class="fas fa-filter me-1"></i>Phạm vi báo cáo: ${scopeParts.join(" | ")}</span>` : "";
    subtitle.innerHTML = `${escapeHTML(orgLabel)} | Quản lý học viên, tỷ lệ điểm danh & khảo sát${scopeStr}`;
  }

  if (isEiu !== undefined) {
    window.__clientIsEiu = Boolean(isEiu);
    updateClientPortalTitle(Boolean(isEiu));
    try {
      localStorage.setItem("pd_client_ctx", JSON.stringify({ isEiu: Boolean(isEiu), userType: isEiu ? "staff" : "industry" }));
    } catch (_) {}
  }

  // Update KPIs
  document.getElementById("kpiTotalTrainees").innerText = summary.totalTrainees ?? 0;
  document.getElementById("kpiTotalEnrollments").innerText = summary.totalEnrollments ?? 0;
  document.getElementById("kpiAvgAttendance").innerText = (summary.overallAttendancePct ?? 0) + "%";
  document.getElementById("kpiAvgSurvey").innerText = (summary.overallSurveyPct ?? 0) + "%";

  // Setup EIU specific view if applicable
  const eiuSwitcher = document.getElementById("eiuTypeSwitcher");
  const eiuGrid = document.getElementById("eiuSchoolGrid");
  const schoolFilterCol = document.getElementById("schoolFilterCol");
  const schoolSelect = document.getElementById("schoolFilterSelect");

  if (isEiu) {
    eiuSwitcher?.classList.remove("d-none");
    eiuGrid?.classList.remove("d-none");
    schoolFilterCol?.classList.remove("d-none");

    const byType = d.groups?.byType || {};
    document.getElementById("countTypeAll").innerText = summary.totalTrainees || 0;
    document.getElementById("countTypeStaff").innerText = byType.Staff?.count || 0;
    document.getElementById("countTypeStudent").innerText = byType.Student?.count || 0;

    // Render School cards & populate dropdown
    const bySchool = d.groups?.bySchool || {};
    const schoolKeys = Object.keys(bySchool).sort();

    if (schoolSelect) {
      schoolSelect.innerHTML = `<option value="">${t("client.trainees.all_schools")}</option>`;
      schoolKeys.forEach(name => {
        const opt = document.createElement("option");
        opt.value = name;
        opt.textContent = `${name} (${bySchool[name].count})`;
        schoolSelect.appendChild(opt);
      });
    }

    const cardsContainer = document.getElementById("eiuSchoolCardsContainer");
    if (cardsContainer) {
      cardsContainer.innerHTML = schoolKeys.map(key => {
        const s = bySchool[key];
        const attPct = s.totalSlots > 0 ? Math.round((s.checkedSlots / s.totalSlots) * 100) : 0;
        const safeKey = escapeHTML(key).replace(/'/g, "\\'");
        return `
          <div class="col-md-4 col-sm-6">
            <div class="p-2 border rounded bg-white shadow-sm h-100 school-filter-card" data-school="${escapeHTML(key)}" style="cursor:pointer; transition: all 0.2s ease;" onclick="selectSchoolCard('${safeKey}')">
              <div class="fw-bold small text-primary text-truncate">${escapeHTML(s.name)}</div>
              <div class="d-flex justify-content-between align-items-center mt-1 text-muted" style="font-size:11px;">
                <span>👥 <b>${s.count}</b> HV (${s.staffCount} Staff, ${s.studentCount} SV)</span>
                <span class="badge bg-light text-dark border">${attPct}% Check-in</span>
              </div>
            </div>
          </div>
        `;
      }).join("");
    }
  } else {
    eiuSwitcher?.classList.add("d-none");
    eiuGrid?.classList.add("d-none");
    schoolFilterCol?.classList.add("d-none");
  }

  filterTraineesTable();
}

function selectSchoolCard(schoolName) {
  const sel = document.getElementById("schoolFilterSelect");
  if (sel) {
    sel.value = sel.value === schoolName ? "" : schoolName;
    filterTraineesTable();
  }
}

function filterTraineesTable() {
  if (!cachedTraineesPayload) return;
  const trainees = cachedTraineesPayload.trainees || [];
  const isEiu = Boolean(cachedTraineesPayload.clientInfo?.isEiu);

  const search = (document.getElementById("traineeSearchInput")?.value || "").toLowerCase().trim();
  const schoolFilter = (document.getElementById("schoolFilterSelect")?.value || "").trim();
  const attendanceFilter = (document.getElementById("attendanceFilterSelect")?.value || "").trim();

  // Update active highlight on EIU School cards
  document.querySelectorAll(".school-filter-card").forEach(card => {
    const isMatch = Boolean(schoolFilter && card.getAttribute("data-school") === schoolFilter);
    card.classList.toggle("border-primary", isMatch);
    card.classList.toggle("bg-primary-subtle", isMatch);
    card.classList.toggle("shadow", isMatch);
  });

  const filtered = trainees.filter(t => {
    // 1. EIU Type Filter (Staff vs Student)
    if (isEiu && currentEiuTypeFilter !== "all" && t.type !== currentEiuTypeFilter) {
      return false;
    }
    // 2. School Filter
    if (schoolFilter && t.schoolName !== schoolFilter) {
      return false;
    }
    // 3. Attendance Filter
    if (attendanceFilter === "enrolled" && t.totalCourses === 0) return false;
    if (attendanceFilter === "perfect" && (t.attendance.pct === null || t.attendance.pct < 100)) return false;
    if (attendanceFilter === "incomplete" && (t.totalCourses > 0 && t.attendance.pct === 100)) return false;
    // 4. Search Filter
    if (search) {
      const matchName = String(t.fullName || "").toLowerCase().includes(search);
      const matchEmail = String(t.email || "").toLowerCase().includes(search);
      const matchPhone = String(t.phone || "").toLowerCase().includes(search);
      const matchPos = String(t.position || "").toLowerCase().includes(search);
      const matchSchool = String(t.schoolName || "").toLowerCase().includes(search);
      const matchDept = String(t.departmentName || "").toLowerCase().includes(search);
      return matchName || matchEmail || matchPhone || matchPos || matchSchool || matchDept;
    }
    return true;
  });

  let filtEnrollments = 0;
  let filtCheckedSlots = 0;
  let filtTotalSlots = 0;
  let filtSurveysSub = 0;
  let filtSurveysReq = 0;
  filtered.forEach(item => {
    filtEnrollments += Number(item.totalCourses || 0);
    filtCheckedSlots += Number(item.attendance?.checkedSlots || 0);
    filtTotalSlots += Number(item.attendance?.totalSlots || 0);
    filtSurveysSub += Number(item.surveys?.submitted || 0);
    filtSurveysReq += Number(item.surveys?.required || 0);
  });
  const kpiTotalEl = document.getElementById("kpiTotalTrainees");
  const kpiEnrollEl = document.getElementById("kpiTotalEnrollments");
  const kpiAttEl = document.getElementById("kpiAvgAttendance");
  const kpiSurvEl = document.getElementById("kpiAvgSurvey");
  if (kpiTotalEl) kpiTotalEl.innerText = filtered.length;
  if (kpiEnrollEl) kpiEnrollEl.innerText = filtEnrollments;
  if (kpiAttEl) kpiAttEl.innerText = filtTotalSlots > 0 ? `${Math.round((filtCheckedSlots / filtTotalSlots) * 100)}%` : "—";
  if (kpiSurvEl) kpiSurvEl.innerText = filtSurveysReq > 0 ? `${Math.round((filtSurveysSub / filtSurveysReq) * 100)}%` : "—";

  document.getElementById("traineeCountLabel").innerText = `Đang hiển thị: ${filtered.length} / ${trainees.length} học viên`;
  renderTraineesTable(filtered);
}

function renderTraineesTable(list) {
  const container = document.getElementById("traineesTableContainer");
  if (!list || list.length === 0) {
    container.innerHTML = `<div class="alert alert-warning text-center py-4">Không tìm thấy học viên nào phù hợp với bộ lọc hiện tại.</div>`;
    return;
  }

  const isEiu = Boolean(cachedTraineesPayload?.clientInfo?.isEiu);

  let html = `
    <table class="table table-hover align-middle mb-0" style="font-size: 13px;">
      <thead class="table-light">
        <tr>
          <th>${t("client.lbl.trainee_email")}</th>
          ${isEiu ? '<th>Loại (Type)</th><th>Khoa / Phòng ban</th>' : '<th>Chức vụ / Vị trí</th>'}
          <th class="text-center">Số Lớp</th>
          <th>Điểm Danh (Check-in)</th>
          <th>Khảo Sát</th>
          <th class="text-end">Thao tác</th>
        </tr>
      </thead>
      <tbody>
  `;

  list.forEach((t, index) => {
    const att = t.attendance || {};
    const attPct = att.pct !== null ? `${att.pct}%` : "---";
    const attBarClass = att.pct >= 80 ? "bg-success" : att.pct >= 50 ? "bg-warning" : "bg-danger";

    const surv = t.surveys || {};
    const survBadge = surv.required > 0
      ? (surv.submitted >= surv.required
          ? `<span class="badge bg-success-subtle text-success border border-success-subtle"><i class="fas fa-check-circle me-1"></i>${surv.submitted}/${surv.required}</span>`
          : `<span class="badge bg-warning-subtle text-warning border border-warning-subtle"><i class="fas fa-clock me-1"></i>${surv.submitted}/${surv.required}</span>`)
      : `<span class="badge bg-light text-muted border">-</span>`;

    const typeBadge = t.type === "Staff"
      ? '<span class="badge bg-primary-subtle text-primary border border-primary-subtle">👨‍💼 Staff</span>'
      : t.type === "Student"
      ? '<span class="badge bg-info-subtle text-info border border-info-subtle">🎓 Student</span>'
      : '<span class="badge bg-secondary-subtle text-secondary border">Industry</span>';

    html += `
      <tr>
        <td>
          <div class="fw-bold text-dark">${escapeHTML(t.fullName)}</div>
          <div class="text-muted small">${escapeHTML(t.email)}</div>
          ${t.phone ? `<div class="text-muted" style="font-size:11px;"><i class="fas fa-phone-alt me-1"></i>${escapeHTML(t.phone)}</div>` : ''}
        </td>
        ${isEiu ? `
          <td>${typeBadge}</td>
          <td>
            <div class="fw-semibold text-truncate" style="max-width:200px;">${escapeHTML(t.schoolName)}</div>
            <div class="text-muted small text-truncate" style="max-width:200px;">${escapeHTML(t.departmentName || t.position || '')}</div>
          </td>
        ` : `
          <td>
            <div class="fw-semibold">${escapeHTML(t.position || "---")}</div>
            <div class="text-muted small">${escapeHTML(t.departmentName || "")}</div>
          </td>
        `}
        <td class="text-center fw-bold text-primary">${t.totalCourses}</td>
        <td style="min-width: 140px;">
          <div class="d-flex justify-content-between small mb-1">
            <span>${att.checkedSlots || 0}/${att.totalSlots || 0} slots</span>
            <b>${attPct}</b>
          </div>
          <div class="progress" style="height: 6px;">
            <div class="progress-bar ${attBarClass}" role="progressbar" style="width: ${att.pct || 0}%;"></div>
          </div>
        </td>
        <td>${survBadge}</td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-primary fw-bold" onclick="viewTraineeProfileDetails('${escapeHTML(t.email)}')">
            <i class="fas fa-eye me-1"></i> Chi tiết
          </button>
        </td>
      </tr>
    `;
  });

  html += `</tbody></table>`;
  container.innerHTML = html;
}

function viewTraineeProfileDetails(email) {
  if (!cachedTraineesPayload) return;
  const trainee = (cachedTraineesPayload.trainees || []).find(t => t.email.toLowerCase() === email.toLowerCase());
  if (!trainee) return showAlert("Không tìm thấy thông tin học viên.", "Notice");

  document.getElementById("traineeModalTitle").innerHTML = `<i class="fas fa-id-card me-2"></i> Hồ Sơ Đào Tạo: ${escapeHTML(trainee.fullName)}`;

  const body = document.getElementById("traineeModalBody");
  const courses = trainee.courses || [];

  let coursesHtml = "";
  if (courses.length === 0) {
    coursesHtml = `<div class="alert alert-secondary text-center small my-3">Học viên chưa đăng ký hoặc chưa được xếp lớp khóa đào tạo nào.</div>`;
  } else {
    coursesHtml = `
      <div class="table-responsive mt-3">
        <table class="table table-bordered table-sm bg-white" style="font-size:12px;">
          <thead class="table-light">
            <tr>
              <th>${t("client.lbl.course_class")}</th>
              <th>Thời Gian</th>
              <th class="text-center">Điểm Danh</th>
              <th class="text-center">Khảo Sát</th>
              <th class="text-center">Chứng Chỉ</th>
            </tr>
          </thead>
          <tbody>
            ${courses.map(c => `
              <tr>
                <td>
                  <div class="fw-bold">${escapeHTML(c.courseName || c.courseId)}</div>
                  <div class="text-muted small">${escapeHTML(c.sectionName || c.sectionId)}</div>
                </td>
                <td class="text-muted" style="white-space:nowrap;">
                  ${c.learningStart ? escapeHTML(c.learningStart.substring(0, 10)) : "TBD"}
                  ${c.learningEnd ? `<br>đến ${escapeHTML(c.learningEnd.substring(0, 10))}` : ""}
                </td>
                <td class="text-center align-middle">
                  <span class="badge ${c.attendancePct >= 80 ? 'bg-success' : 'bg-warning text-dark'}">
                    ${c.checkedSlots}/${c.totalSlots} (${c.attendancePct !== null ? c.attendancePct + '%' : '---'})
                  </span>
                </td>
                <td class="text-center align-middle">
                  ${c.totalSurveys > 0
                    ? (c.submittedSurveys >= c.totalSurveys ? '<span class="text-success"><i class="fas fa-check-circle"></i> Đã làm</span>' : '<span class="text-warning"><i class="fas fa-clock"></i> Chưa làm</span>')
                    : '<span class="text-muted">-</span>'}
                </td>
                <td class="text-center align-middle">
                  ${safeHttpUrl(c.certificateLink)
                          ? `<a href="${escapeHTML(safeHttpUrl(c.certificateLink))}" target="_blank" rel="noopener noreferrer" class="btn btn-sm py-0 px-2 btn-outline-success"><i class="fas fa-award me-1"></i>Xem</a>`
                          : '<span class="text-muted">Chưa cấp</span>'}
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  body.innerHTML = `
    <div class="card p-3 mb-3 border-0 shadow-sm bg-white rounded-3">
      <div class="row g-2">
        <div class="col-sm-6">
          <div class="text-muted small">Họ và Tên:</div>
          <div class="fw-bold text-dark fs-6">${escapeHTML(trainee.fullName)}</div>
        </div>
        <div class="col-sm-6">
          <div class="text-muted small">Email:</div>
          <div class="fw-semibold text-dark">${escapeHTML(trainee.email)}</div>
        </div>
        <div class="col-sm-6">
          <div class="text-muted small">Số Điện Thoại:</div>
          <div class="text-dark">${escapeHTML(trainee.phone || "---")}</div>
        </div>
        <div class="col-sm-6">
          <div class="text-muted small">${t("client.lbl.dept_school")}</div>
          <div class="text-dark fw-semibold">${escapeHTML(trainee.schoolName || trainee.organizationName || "---")}</div>
        </div>
        <div class="col-sm-6">
          <div class="text-muted small">${t("client.lbl.pos_major")}</div>
          <div class="text-dark">${escapeHTML(trainee.departmentName || trainee.position || "---")}</div>
        </div>
        <div class="col-sm-6">
          <div class="text-muted small">Phân Loại (Type):</div>
          <div class="text-dark">${escapeHTML(trainee.type)}</div>
        </div>
      </div>
    </div>

    <h6 class="fw-bold text-primary mb-2">
      <i class="fas fa-graduation-cap me-1"></i> Các Khóa Đào Tạo Đã Tham Gia (${courses.length})
    </h6>
    ${coursesHtml}
  `;

  new bootstrap.Modal(document.getElementById("traineeProfileModal")).show();
}

function exportTraineesCsv() {
  if (!cachedTraineesPayload || !cachedTraineesPayload.trainees) {
    return showAlert("Chưa có dữ liệu học viên để xuất.", "Notice");
  }

  const trainees = cachedTraineesPayload.trainees;
  const isEiu = Boolean(cachedTraineesPayload.clientInfo?.isEiu);

  const headers = ["Full Name", "Email", "Phone", isEiu ? "Type" : "Position", "School / Organization", "Department", "Enrolled Courses", "Checked-in Slots", "Total Slots", "Attendance %", "Surveys Done"];
  const rows = trainees.map(t => [
    `"${(t.fullName || "").replace(/"/g, '""')}"`,
    `"${(t.email || "").replace(/"/g, '""')}"`,
    `"${(t.phone || "").replace(/"/g, '""')}"`,
    `"${(isEiu ? t.type : t.position || "").replace(/"/g, '""')}"`,
    `"${(t.schoolName || t.organizationName || "").replace(/"/g, '""')}"`,
    `"${(t.departmentName || "").replace(/"/g, '""')}"`,
    t.totalCourses || 0,
    t.attendance?.checkedSlots || 0,
    t.attendance?.totalSlots || 0,
    t.attendance?.pct !== null ? t.attendance.pct + "%" : "0%",
    `${t.surveys?.submitted || 0}/${t.surveys?.required || 0}`
  ]);

  const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Trainees_${cachedTraineesPayload.clientInfo?.clientId || 'List'}_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function loadInquiryData() {
  const container = document.getElementById("inquiryListContainer");
  if (container) {
    container.innerHTML = `
    <div class="d-flex justify-content-center align-items-center p-5">
      <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
      <span class="ms-3 fw-bold text-primary">Loading inquiries...</span>
    </div>
  `;
  }

  try {
    const res = await apiJson(
      "/api/client/inquiries?email=" +
        encodeURIComponent(loggedInEmail || ""),
    );
    const inquiries = Array.isArray(res.data) ? res.data : [];
    currentInquiries = inquiries;
    renderInquiryList(inquiries);

    if (URL_TARGET_INQUIRY && URL_TARGET_INQUIRY.trim() !== "") {
      const target = inquiries.find(
        (i) => String(i["inquiry id"]).trim() === URL_TARGET_INQUIRY,
      );
      if (target) {
        openInquiryDetail(target["inquiry id"]);
      }
    }
  } catch (err) {
    if (container) {
      container.innerHTML = `<div class="alert alert-danger">Error loading inquiries: ${escapeHTML(err.message)}</div>`;
    }
    showAlert(err.message, t("client.err.system_error"));
  }
}

// Hàm hiển thị danh sách Inquiry ra màn hình
function renderInquiryList(inquiries) {
  const container = document.getElementById("inquiryListContainer");
  if (!inquiries || inquiries.length === 0) {
    container.innerHTML = `<div class="alert alert-warning text-center">Bạn hiện chưa có yêu cầu đào tạo nào trong hệ thống.</div>`;
    return;
  }

  let html = "";
  inquiries.forEach((inq) => {
    const id = String(inq["inquiry id"] || "");
    const safeId = escapeHTML(id);
    const safeIdForJs = id
      .replaceAll("\\", "\\\\")
      .replaceAll("'", "\\'");
    const topic = escapeHTML(
      inq["topic interest"] || "Chưa cập nhật chủ đề",
    );
    const bdIncharge = escapeHTML(
      inq["bd incharge"] || "Đang chờ phân công",
    );

    // ---> [PHẦN MỚI THÊM] XỬ LÝ ẢO GIÁC TRẠNG THÁI <---
    let statusRaw = String(inq["inquiry status"]).toUpperCase();

    // Đổi tên hiển thị nếu trong Sheet ghi là CLIENT UPDATED
    let statusDisplayName =
      statusRaw === "CLIENT UPDATED" ? "UPDATED" : statusRaw;

    let statusBadgeClass = "bg-secondary";
    if (statusDisplayName.includes("NEW"))
      statusBadgeClass = "bg-info text-dark";
    if (statusDisplayName.includes("PROGRESS"))
      statusBadgeClass = "bg-primary";
    if (statusDisplayName.includes("UPDATED"))
      statusBadgeClass = "bg-warning text-dark"; // Thêm màu vàng/cam để nổi bật việc đã cập nhật
    if (statusDisplayName.includes("COMPLETED"))
      statusBadgeClass = "bg-success";

    // Thay href bằng style="cursor:pointer;" để tránh bị Google block sandbox
    // HIỂN THỊ TÊN ĐÃ MAPPING ${statusDisplayName}
    html += `
  <a style="cursor:pointer;" onclick="openInquiryDetail('${safeIdForJs}')" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center p-3 mb-2 border rounded shadow-sm">
    <div>
<h6 class="mb-1 fw-bold text-dark">${topic}</h6>
<small class="text-muted">Mã: ${safeId} | BD phụ trách: ${bdIncharge}</small>
    </div>
    <span class="badge ${statusBadgeClass} rounded-pill p-2">${escapeHTML(statusDisplayName)}</span>
  </a>
`;
  });
  container.innerHTML = html;
}

function openInquiryDetail(id) {
  const target = currentInquiries.find(
    (i) => String(i["inquiry id"]).trim() === id,
  );
  if (!target) return;

  const form = document.getElementById("inquiryForm");

  const fieldId = document.getElementById("field_inquiry_id");
  if (fieldId) fieldId.value = target["inquiry id"];

  const badge = document.getElementById("inqStatusBadge");
  if (badge) {
    let currentStatus = String(target["inquiry status"]).toUpperCase();
    // Sửa hiển thị chữ
    badge.textContent =
      currentStatus === "CLIENT UPDATED"
        ? "Updated"
        : target["inquiry status"];
    // Sửa màu
    badge.className =
      currentStatus === "CLIENT UPDATED" ||
      currentStatus.includes("PROGRESS")
        ? "badge bg-warning text-dark fs-6"
        : "badge bg-info text-dark fs-6";
  }

  // Đổ dữ liệu chung, BỎ QUA 'language perfer' và 'venue' để xử lý riêng bên dưới
  Object.keys(target).forEach((key) => {
    const input = form.querySelector(`[name="${key}"]`);
    if (input && key !== "language perfer" && key !== "venue") {
      input.value = target[key];
    }
  });

  // --- 1. Logic riêng cho trường Ngôn ngữ ---
  const langVal = target["language perfer"] || "";
  const langSelect = document.getElementById("languageSelect");
  const langOtherInput = document.getElementById("otherLanguageInput");

  if (langVal === "English" || langVal === "Tiếng Anh") {
    langSelect.value = "Tiếng Anh";
    langOtherInput.style.display = "none";
  } else if (langVal === "Vietnamese" || langVal === "Tiếng Việt") {
    langSelect.value = "Tiếng Việt";
    langOtherInput.style.display = "none";
  } else if (langVal.startsWith("Khác:")) {
    langSelect.value = "Khác";
    langOtherInput.style.display = "block";
    langOtherInput.value = langVal.replace(/^Khác:\s*/i, "");
  } else {
    langSelect.value = langVal; // Trường hợp rỗng hoặc không khớp chuẩn
    langOtherInput.style.display = "none";
  }

  // --- 2. Logic riêng cho trường Địa điểm (Venue) ---
  const venueVal = target["venue"] || "";
  const venueSelect = document.getElementById("venueSelect");
  const venueOtherInput = document.getElementById("otherVenueInput");

  if (
    venueVal === "Eastern International University" ||
    venueVal === "Tại trụ sở doanh nghiệp"
  ) {
    venueSelect.value = venueVal;
    venueOtherInput.style.display = "none";
  } else if (venueVal !== "") {
    // Nếu có dữ liệu nhưng không khớp 2 option mặc định -> Chuyển thành Khác
    venueSelect.value = "Khác";
    venueOtherInput.style.display = "block";
    venueOtherInput.value = venueVal;
  } else {
    // Rỗng (chưa chọn)
    venueSelect.value = "";
    venueOtherInput.style.display = "none";
  }

  showPane("viewInquiryDetail");
}

async function submitInquiryForm(event) {
  event.preventDefault();
  showLoader(true);

  const formData = new FormData(event.target);
  const data = Object.fromEntries(formData.entries());

  // 1. Xử lý logic chuyển đổi ngôn ngữ (Mapping)
  let selectedLang = data["language perfer"];

  if (selectedLang === "Tiếng Anh") {
    data["language perfer"] = "English";
  } else if (selectedLang === "Tiếng Việt") {
    data["language perfer"] = "Vietnamese";
  } else if (selectedLang === "Khác") {
    data["language perfer"] = "Khác: " + data["other_language"];
  }

  delete data["other_language"];

  // 2. Xử lý logic Địa điểm (Venue)
  let selectedVenue = data["venue_select"];
  if (selectedVenue === "Khác") {
    data["venue"] = data["other_venue"];
  } else {
    data["venue"] = selectedVenue;
  }
  delete data["venue_select"];
  delete data["other_venue"];

  data["client representative email"] =
    data["client representative email"] || loggedInEmail;

  // 3. Gửi dữ liệu về Cloudflare API mock
  try {
    await apiJson("/api/client/inquiry/update", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
    showLoader(false);
    showAlert(t("client.msg.update_success"), "Success");
    showInquiryTab();
  } catch (err) {
    showLoader(false);
    showAlert(err.message, t("client.err.error"));
  }
}

function toggleOtherLanguage() {
  const select = document.getElementById("languageSelect");
  const otherInput = document.getElementById("otherLanguageInput");
  if (select.value === "Khác") {
    otherInput.style.display = "block";
    otherInput.required = true;
  } else {
    otherInput.style.display = "none";
    otherInput.required = false;
    otherInput.value = "";
  }
}

function toggleOtherVenue() {
  const select = document.getElementById("venueSelect");
  const otherInput = document.getElementById("otherVenueInput");
  if (select.value === "Khác") {
    otherInput.style.display = "block";
    otherInput.required = true;
  } else {
    otherInput.style.display = "none";
    otherInput.required = false;
    otherInput.value = "";
  }
}

// Kiểm tra session mỗi khi load lại trang
async function bootClientApp() {
  const urlParams = new URLSearchParams(window.location.search);
  const errBanner = document.getElementById("clientLoginError");

  if (urlParams.get("access_denied") === "1" || urlParams.get("error") === "unauthorized") {
    const deniedEmail = urlParams.get("email") || "";
    const msg = `Tài khoản ${deniedEmail ? "<b>" + escapeHTML(deniedEmail) + "</b> " : ""}chưa được cấp quyền truy cập Cổng Doanh nghiệp (Client Portal) hoặc chưa có Hồ sơ Doanh nghiệp trên hệ thống. Vui lòng liên hệ PD Team để được hỗ trợ. / This account is not authorized for Client Portal access.`;
    if (errBanner) {
      errBanner.innerHTML = '<i class="fas fa-exclamation-circle me-2"></i>' + msg;
      errBanner.classList.remove("d-none");
    }
    showAlert(
      `Tài khoản ${deniedEmail ? "(" + deniedEmail + ") " : ""}chưa được cấp quyền truy cập Cổng Doanh nghiệp (Client Portal) hoặc chưa có Hồ sơ Doanh nghiệp trên hệ thống. Vui lòng liên hệ PD Team để được hỗ trợ.\n\nThis account is not authorized for Client Portal access. Please contact the PD Team.`,
      "Access Denied"
    );
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    clearSession();
    document.documentElement.classList.remove("auth-checking");
    showPane("viewLogin");
    return;
  }

  if (urlParams.get("oauth_error")) {
    const oErr = urlParams.get("oauth_error");
    if (errBanner) {
      errBanner.innerText = "Lỗi đăng nhập: " + oErr;
      errBanner.classList.remove("d-none");
    }
    showAlert("Lỗi đăng nhập: " + oErr, "OAuth Error");
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    clearSession();
    document.documentElement.classList.remove("auth-checking");
    showPane("viewLogin");
    return;
  }

  let savedEmail = localStorage.getItem("pdhub_session_email");
  let savedTime = localStorage.getItem("pdhub_session_time");
  let savedToken = localStorage.getItem("pdhub_session_token");
  let savedExpiresAt = localStorage.getItem("pdhub_session_expires_at");

  // Self-healing fallback for OAuth login
  if (!savedToken) {
    const fallbackToken = localStorage.getItem("sessionToken");
    const userRolesJson = localStorage.getItem("userRoles") || "[]";
    let roles = [];
    try { roles = JSON.parse(userRolesJson); } catch (_) {}
    if (fallbackToken && roles.includes("client")) {
      savedToken = fallbackToken;
      savedEmail = localStorage.getItem("clientEmail") || localStorage.getItem("userEmail") || "";
      savedTime = Date.now().toString();
      savedExpiresAt = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
      localStorage.setItem("pdhub_session_token", savedToken);
      localStorage.setItem("pdhub_session_email", savedEmail);
      localStorage.setItem("pdhub_session_time", savedTime);
      localStorage.setItem("pdhub_session_expires_at", savedExpiresAt);
    }
  }

  if (savedEmail && savedTime && savedToken) {
    const now = new Date().getTime();
    const diffHours = (now - parseInt(savedTime)) / (1000 * 60 * 60);
    const isTokenExpired =
      savedExpiresAt && new Date(savedExpiresAt).getTime() <= now;

    if (diffHours < 8 && !isTokenExpired) {
      loggedInEmail = savedEmail;
      document.getElementById("emailInput").value = savedEmail;
      document.documentElement.classList.remove("auth-checking");
      onLoginSuccess();
      return;
    } else {
      clearSession();
    }
  }

  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    const me = await res.json();
    if (me?.authenticated && me.email) {
      const roles = Array.isArray(me.roles) ? me.roles : [];
      if (roles.includes("client") || roles.includes("admin") || roles.includes("super_user")) {
        loggedInEmail = me.email;
        localStorage.setItem("pdhub_session_email", me.email);
        localStorage.setItem("pdhub_session_time", Date.now().toString());
        if (me.expiresAt) localStorage.setItem("pdhub_session_expires_at", me.expiresAt);
        localStorage.setItem("clientEmail", me.email);
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        document.getElementById("emailInput").value = me.email;
        document.documentElement.classList.remove("auth-checking");
        if (window.initUserMenu) window.initUserMenu(me);
        onLoginSuccess();
        return;
      }
      if (errBanner) {
        errBanner.innerHTML = '<i class="fas fa-exclamation-circle me-2"></i>Tài khoản chưa được cấp quyền truy cập Cổng Doanh nghiệp (Client Portal).';
        errBanner.classList.remove("d-none");
      }
      document.documentElement.classList.remove("auth-checking");
      showPane("viewLogin");
      return;
    }
  } catch (_) {}

  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}
if (document.readyState === "complete") {
  bootClientApp();
} else {
  window.addEventListener("load", bootClientApp, { once: true });
}

sendAccessLog({
  page: "client",
  scope: "client",
  emailKeys: ["pdhub_session_email", "clientEmail"]
});
initScrollReveal();

Object.assign(window, {
  showToast,
  handleLoginStep1,
  showPinEntry,
  requestOTP,
  submitPin,
  submitOTP,
  processPinFirst,
  updatePin,
  backToStep1,
  backToStepChoice,
  resendOTP,
  handleFormSubmit,
  showPane,
  logout,
  toggleEditMode,
  escapeHTML,
  showTraineesTab,
  showInquiryTab,
  showCorporateTab,
  showPersonalTab,
  loadTraineesData,
  setEiuTypeFilter,
  selectSchoolCard,
  filterTraineesTable,
  viewTraineeProfileDetails,
  exportTraineesCsv,
  openInquiryDetail,
  submitInquiryForm,
  toggleOtherLanguage,
  toggleOtherVenue
});
