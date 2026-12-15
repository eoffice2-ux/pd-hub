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
    "header.dept": "OCE · Phòng Kết Nối Cộng Đồng",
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
    "header.dept": "OCE · Office of Community Engagement",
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
