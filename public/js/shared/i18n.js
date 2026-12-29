/**
 * public/js/shared/i18n.js
 * Lightweight, zero-dependency VI / EN i18n engine for PD One-Stop Hub.
 * Default language: "vi", persisted in localStorage under "pd_lang".
 */
const STORAGE_KEY = "pd_lang";
const SUPPORTED_LANGS = new Set(["vi", "en"]);

const SHARED_DICT = {
  vi: {
    "common.home": "Trang chủ",
    "common.profile": "Hồ sơ",
    "common.history": "Lịch sử",
    "common.logout": "Đăng xuất",
    "common.continue": "Tiếp tục",
    "common.back": "Quay lại",
    "common.cancel": "Hủy",
    "common.save": "Lưu",
    "common.close": "Đóng",
    "common.ok": "OK",
    "common.notice": "Thông báo",
    "common.error": "Lỗi",
    "common.warning": "Cảnh báo",
    "common.success": "Thành công",
    "common.system_error": "Lỗi hệ thống",
    "common.network_error": "Lỗi kết nối",
    "common.validation_error": "Lỗi nhập liệu",
    "common.access_denied": "Từ chối truy cập",
    "common.login_failed": "Đăng nhập thất bại",
    "common.oauth_error": "Lỗi đăng nhập",
    "common.auth_error": "Lỗi xác thực",
    "common.load_error": "Lỗi tải dữ liệu",
    "common.session_expired_title": "Hết phiên đăng nhập",
    "common.session_expired": "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
    "common.enter_email": "Vui lòng nhập email của bạn.",
    "common.pin_4_digits": "Mã PIN phải gồm 4 chữ số.",
    "common.otp_6_digits": "Vui lòng nhập mã OTP gồm 6 chữ số.",
    "common.invalid_pin": "Mã PIN không đúng.",
    "common.pin_updated": "Cập nhật mã PIN thành công!",
    "common.update_success": "Cập nhật thành công!",
    "common.update_error": "Lỗi khi cập nhật: ",
    "common.please_wait": "Vui lòng chờ...",
    "common.or": "hoặc",
    "common.change_email": "Đổi email",
    "common.verify_pin": "Xác nhận PIN",
    "common.verify_otp": "Xác nhận OTP",
    "common.use_otp": "Dùng mã Email OTP",
    "common.resend_otp": "Gửi lại OTP",
    "common.sign_in_google": "Đăng nhập với Google",
    "common.sign_in_ms": "Đăng nhập với Microsoft",
    "common.loading": "Đang tải...",
    "common.error_generic": "Đã xảy ra lỗi. Vui lòng thử lại.",
    "header.dept": "Professional Development Hub",
    "footer.org": "Trường Đại học Quốc tế Miền Đông (EIU)<br />Phòng Kết Nối Cộng Đồng (OCE)",
    "footer.contact": "Liên hệ nếu cần hỗ trợ hoặc tư vấn đào tạo.",
    "footer.email": "Email: engagement@eiu.edu.vn",
    "footer.rights": "Bảo lưu mọi quyền.",
    "switcher.navigation": "Điều hướng",
    "switcher.account": "Tài khoản",
    "switcher.home": "Trang chủ",
    "switcher.trainee": "Cổng Học viên",
    "switcher.client": "Cổng Quản lý Doanh nghiệp",
    "switcher.client_industry": "Cổng Quản lý Doanh nghiệp",
    "switcher.client_staff": "Cổng Quản lý Phòng ban",
    "switcher.client_fallback": "Cổng Doanh nghiệp & Phòng ban",
    "switcher.report": "Quản lý Lớp học",
    "switcher.admin": "Quản trị Hệ thống",
    "switcher.profile": "Hồ sơ cá nhân",
    "switcher.security_pin": "Đổi mã PIN / Bảo mật",
    "switcher.history": "Lịch sử học tập",
    "switcher.logout": "Đăng xuất"
  },
  en: {
    "common.home": "Home",
    "common.profile": "Profile",
    "common.history": "History",
    "common.logout": "Logout",
    "common.continue": "Continue",
    "common.back": "Back",
    "common.cancel": "Cancel",
    "common.save": "Save",
    "common.close": "Close",
    "common.ok": "OK",
    "common.notice": "Notice",
    "common.error": "Error",
    "common.warning": "Warning",
    "common.success": "Success",
    "common.system_error": "System Error",
    "common.network_error": "Network Error",
    "common.validation_error": "Validation Error",
    "common.access_denied": "Access Denied",
    "common.login_failed": "Login Failed",
    "common.oauth_error": "OAuth Error",
    "common.auth_error": "Authentication Error",
    "common.load_error": "Load Error",
    "common.session_expired_title": "Session Expired",
    "common.session_expired": "Session expired. Please login again.",
    "common.enter_email": "Please enter your email.",
    "common.pin_4_digits": "PIN must be 4 digits.",
    "common.otp_6_digits": "Please enter the 6-digit OTP code.",
    "common.invalid_pin": "Invalid PIN.",
    "common.pin_updated": "PIN updated successfully!",
    "common.update_success": "Updated successfully!",
    "common.update_error": "Update failed: ",
    "common.please_wait": "Please wait...",
    "common.or": "or",
    "common.change_email": "Change email",
    "common.verify_pin": "Verify PIN",
    "common.verify_otp": "Verify OTP",
    "common.use_otp": "Use Email OTP",
    "common.resend_otp": "Resend OTP",
    "common.sign_in_google": "Sign in with Google",
    "common.sign_in_ms": "Sign in with Microsoft",
    "common.loading": "Loading...",
    "common.error_generic": "An error occurred. Please try again.",
    "header.dept": "Professional Development Hub",
    "footer.org": "Eastern International University<br />Office of Community Engagement",
    "footer.contact": "Contact us for any training inquiries or support.",
    "footer.email": "Email: engagement@eiu.edu.vn",
    "footer.rights": "All rights reserved.",
    "switcher.navigation": "Navigation",
    "switcher.account": "Account",
    "switcher.home": "Home",
    "switcher.trainee": "Trainee Portal",
    "switcher.client": "Client Portal",
    "switcher.client_industry": "Client Portal",
    "switcher.client_staff": "Office Portal",
    "switcher.client_fallback": "Client & Office Portal",
    "switcher.report": "Classroom Management",
    "switcher.admin": "Admin Panel",
    "switcher.profile": "Profile",
    "switcher.security_pin": "Change PIN / Security",
    "switcher.history": "History",
    "switcher.logout": "Logout"
  }
};

const dictionaries = {
  vi: { ...SHARED_DICT.vi },
  en: { ...SHARED_DICT.en }
};

export function getLang() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_LANGS.has(saved)) return saved;
  } catch (_) {}
  return "vi";
}

export function registerTranslations(dict) {
  if (!dict || typeof dict !== "object") return;
  if (dict.vi && typeof dict.vi === "object") {
    Object.assign(dictionaries.vi, dict.vi);
  }
  if (dict.en && typeof dict.en === "object") {
    Object.assign(dictionaries.en, dict.en);
  }
}

export function t(key, params = {}) {
  const lang = getLang();
  const raw =
    dictionaries[lang]?.[key] ??
    dictionaries.vi?.[key] ??
    dictionaries.en?.[key] ??
    key;
  if (!params || typeof params !== "object") return String(raw);
  return String(raw).replace(/\{(\w+)\}/g, (_, k) =>
    params[k] !== undefined && params[k] !== null ? String(params[k]) : `{${k}}`
  );
}

export function applyI18n(root = document) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  const lang = getLang();
  document.documentElement.lang = lang;

  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) el.textContent = t(key);
  });

  root.querySelectorAll("[data-i18n-html]").forEach((el) => {
    const key = el.getAttribute("data-i18n-html");
    if (key) el.innerHTML = t(key);
  });

  root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (key) el.setAttribute("placeholder", t(key));
  });

  root.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (key) el.setAttribute("title", t(key));
  });

  root.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (key) el.setAttribute("aria-label", t(key));
  });

  const toggle = document.getElementById("pdLangToggle");
  if (toggle) {
    toggle.querySelectorAll("[data-lang]").forEach((btn) => {
      const active = btn.getAttribute("data-lang") === lang;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }
}

export function setLang(lang) {
  const next = SUPPORTED_LANGS.has(lang) ? lang : "vi";
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch (_) {}
  applyI18n(document);
  window.dispatchEvent(new CustomEvent("pd:langchange", { detail: { lang: next } }));
  return next;
}

export function onLangChange(cb) {
  if (typeof cb !== "function") return () => {};
  const handler = (e) => cb(e?.detail?.lang || getLang());
  window.addEventListener("pd:langchange", handler);
  return () => window.removeEventListener("pd:langchange", handler);
}

const api = { getLang, setLang, t, registerTranslations, applyI18n, onLangChange };
if (typeof window !== "undefined") {
  window.PDI18n = api;
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => applyI18n(document));
  } else {
    applyI18n(document);
  }
}

export default api;
