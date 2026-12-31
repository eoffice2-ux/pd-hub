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
    "switcher.logout": "Đăng xuất",
    "shell.nav_aria": "Điều hướng cổng thông tin",
    "profile.title": "Hồ sơ cá nhân",
    "profile.subtitle": "Cập nhật thông tin cá nhân và thiết lập bảo mật tài khoản.",
    "profile.logged_in_as": "Đăng nhập với tài khoản",
    "profile.section.account": "Tài khoản và Phân quyền",
    "profile.section.personal": "Thông tin cá nhân",
    "profile.section.security": "Bảo mật mã PIN",
    "profile.rbac_readonly_note": "Vai trò và phạm vi truy cập do quản trị viên cấp. Việc sửa thông tin cá nhân không thay đổi quyền truy cập dữ liệu của bạn.",
    "profile.service_account_notice": "Đây là tài khoản chức năng dùng chung. Tính năng đổi mã PIN cá nhân đã được tắt để đảm bảo an toàn.",
    "profile.field.email": "Email đăng nhập",
    "profile.field.roles": "Vai trò được cấp",
    "profile.field.scope": "Phạm vi truy cập",
    "profile.field.full_name": "Họ và tên",
    "profile.field.gender": "Giới tính",
    "profile.field.gender_placeholder": "Chọn giới tính...",
    "profile.field.gender_male": "Nam",
    "profile.field.gender_female": "Nữ",
    "profile.field.gender_other": "Khác",
    "profile.field.phone": "Số điện thoại",
    "profile.field.organization": "Tổ chức, Công ty",
    "profile.field.org_placeholder": "Nhập tên tổ chức để tìm kiếm...",
    "profile.field.position": "Chức vụ",
    "profile.field.department": "Phòng ban, Bộ phận",
    "profile.field.eiu_school": "Khoa hoặc Phòng ban EIU",
    "profile.field.eiu_school_placeholder": "Chọn Khoa hoặc Phòng ban...",
    "profile.field.eiu_program": "Ngành học hoặc Bộ phận",
    "profile.field.eiu_program_placeholder": "Chọn Ngành học hoặc Bộ phận...",
    "profile.field.new_pin": "Mã PIN mới (4 chữ số)",
    "profile.field.new_pin_placeholder": "Nhập 4 chữ số",
    "profile.btn.edit": "Chỉnh sửa",
    "profile.btn.save_changes": "Lưu thay đổi",
    "profile.btn.saving": "Đang lưu...",
    "profile.btn.cancel": "Hủy",
    "profile.btn.change_pin": "Đổi mã PIN",
    "profile.btn.retry": "Tải lại",
    "profile.msg.saved": "Đã lưu thông tin hồ sơ.",
    "profile.msg.pin_saved": "Đã cập nhật mã PIN mới.",
    "profile.msg.load_failed": "Không thể tải hồ sơ cá nhân. Vui lòng thử lại.",
    "profile.msg.org_searching": "Đang tìm kiếm...",
    "profile.msg.org_empty": "Không tìm thấy tổ chức phù hợp.",
    "profile.msg.use_custom_org": "Dùng tên này:",
    "profile.role.super_user": "Quản trị cấp cao",
    "profile.role.admin": "Quản trị viên",
    "profile.role.pdadmin": "Quản lý đào tạo",
    "profile.role.report_viewer": "Xem báo cáo",
    "profile.role.client": "Đại diện doanh nghiệp",
    "profile.role.trainee": "Học viên",
    "version.updating": "Đang cập nhật phiên bản mới...",
    "version.banner_title": "Đã có phiên bản mới",
    "version.banner_desc": "Lưu thay đổi rồi tải lại trang để dùng bản cập nhật mới nhất.",
    "version.btn_reload": "Tải lại ngay",
    "version.btn_dismiss": "Để sau",
    "org.badge_pd_verified": "Đã xác minh PD",
    "common.saving": "Đang lưu...",
    "common.processing": "Đang xử lý...",
    "common.updating_data": "Đang cập nhật dữ liệu...",
    "footer.policy": "Điều khoản & Chính sách",
    "switcher.policy": "Điều khoản & Chính sách",
    "profile.err.full_name_required": "Vui lòng nhập họ và tên.",
    "profile.err.gender_required": "Vui lòng chọn giới tính.",
    "profile.err.phone_invalid": "Số điện thoại chỉ gồm 8 đến 15 chữ số.",
    "profile.err.position_required": "Vui lòng nhập chức vụ.",
    "profile.err.org_required": "Vui lòng tìm và chọn tổ chức từ danh sách gợi ý.",
    "profile.err.school_required": "Vui lòng chọn khoa hoặc đơn vị EIU.",
    "profile.err.department_required": "Vui lòng chọn ngành hoặc chuyên ngành.",
    "profile.field.phone_optional": "Không bắt buộc",
    "policy.version_label": "Phiên bản",
    "policy.view_link": "Xem chính sách",
    "policy.accepted_meta": "Đã đồng ý phiên bản {version} lúc {time}",
    "policy.checkbox_label": "Tôi đã đọc và đồng ý với Điều khoản Sử dụng và Chính sách Bảo vệ Dữ liệu Cá nhân ({version}).",
    "policy.err.consent_required": "Vui lòng đọc và đánh dấu đồng ý với chính sách để tiếp tục.",
    "policy.consent.intro": "Nền tảng vừa cập nhật chính sách phiên bản {version}. Vui lòng đọc và xác nhận để tiếp tục sử dụng.",
    "policy.btn.confirm_continue": "Xác nhận và tiếp tục",
    "policy.btn.decline_logout": "Từ chối và đăng xuất",
    "policy.profile_label": "Chính sách nền tảng",
    "policy.profile_pending": "Chưa xác nhận phiên bản hiện hành",
    "policy.profile_service_exempt": "Tài khoản hệ thống (Miễn xác nhận)",
    "policy.org.badge_official": "Hệ thống OCE",
    "policy.org.badge_pd": "Đã xác minh PD",
    "onboarding.page_title": "Hoàn tất hồ sơ cá nhân",
    "onboarding.new.title": "Chào mừng đến với PD One-Stop Hub",
    "onboarding.new.desc": "Vui lòng điền các thông tin bắt buộc và đồng ý chính sách để kích hoạt tài khoản.",
    "onboarding.prereg.title": "Xác nhận hồ sơ đã khởi tạo",
    "onboarding.prereg.desc": "Nhóm đào tạo đã khởi tạo sẵn thông tin cho bạn. Vui lòng kiểm tra, bổ sung và đồng ý chính sách để tiếp tục.",
    "onboarding.guard_back": "Vui lòng hoàn tất hồ sơ và đồng ý chính sách trước khi rời trang này.",
    "onboarding.disambig.title": "Xác nhận đơn vị công tác",
    "onboarding.disambig.desc": "Chúng tôi tìm thấy các đơn vị gần giống với \"{name}\". Vui lòng chọn đúng đơn vị của bạn hoặc đăng ký tên mới.",
    "onboarding.disambig.new_title": "Không thuộc các đơn vị trên",
    "onboarding.disambig.new_desc": "Đăng ký tên mới: \"{name}\"",
    "onboarding.disambig.confirm": "Xác nhận lựa chọn"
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
    "switcher.logout": "Logout",
    "shell.nav_aria": "Portal navigation",
    "profile.title": "Personal Profile",
    "profile.subtitle": "Manage your personal details and account security settings.",
    "profile.logged_in_as": "Signed in as",
    "profile.section.account": "Account and Access Scope",
    "profile.section.personal": "Personal Information",
    "profile.section.security": "PIN Security",
    "profile.rbac_readonly_note": "Roles and access scope are managed by administrators. Updating your personal profile does not alter your data access scope.",
    "profile.service_account_notice": "This is a shared functional service account. Personal PIN changes are disabled for security.",
    "profile.field.email": "Account Email",
    "profile.field.roles": "Assigned Roles",
    "profile.field.scope": "Access Scope",
    "profile.field.full_name": "Full Name",
    "profile.field.gender": "Gender",
    "profile.field.gender_placeholder": "Select gender...",
    "profile.field.gender_male": "Male",
    "profile.field.gender_female": "Female",
    "profile.field.gender_other": "Other",
    "profile.field.phone": "Phone Number",
    "profile.field.organization": "Organization",
    "profile.field.org_placeholder": "Type organization name to search...",
    "profile.field.position": "Position",
    "profile.field.department": "Department",
    "profile.field.eiu_school": "EIU School or Office",
    "profile.field.eiu_school_placeholder": "Select School or Office...",
    "profile.field.eiu_program": "Major or Unit",
    "profile.field.eiu_program_placeholder": "Select Major or Unit...",
    "profile.field.new_pin": "New 4-Digit PIN",
    "profile.field.new_pin_placeholder": "Enter 4 digits",
    "profile.btn.edit": "Edit",
    "profile.btn.save_changes": "Save Changes",
    "profile.btn.saving": "Saving...",
    "profile.btn.cancel": "Cancel",
    "profile.btn.change_pin": "Change PIN",
    "profile.btn.retry": "Retry",
    "profile.msg.saved": "Profile saved successfully.",
    "profile.msg.pin_saved": "PIN updated successfully.",
    "profile.msg.load_failed": "Unable to load profile. Please try again.",
    "profile.msg.org_searching": "Searching...",
    "profile.msg.org_empty": "No matching organizations found.",
    "profile.msg.use_custom_org": "Use this name:",
    "profile.role.super_user": "Super Admin",
    "profile.role.admin": "Administrator",
    "profile.role.pdadmin": "PD Manager",
    "profile.role.report_viewer": "Report Viewer",
    "profile.role.client": "Client Representative",
    "profile.role.trainee": "Trainee",
    "version.updating": "Updating to the latest version...",
    "version.banner_title": "New version available",
    "version.banner_desc": "Save your changes and reload to use the latest update.",
    "version.btn_reload": "Reload now",
    "version.btn_dismiss": "Later",
    "org.badge_pd_verified": "PD Verified",
    "common.saving": "Saving...",
    "common.processing": "Processing...",
    "common.updating_data": "Updating data...",
    "footer.policy": "Terms & Policy",
    "switcher.policy": "Terms & Policy",
    "profile.err.full_name_required": "Please enter your full name.",
    "profile.err.gender_required": "Please select your gender.",
    "profile.err.phone_invalid": "Phone number must contain 8 to 15 digits.",
    "profile.err.position_required": "Please enter your position.",
    "profile.err.org_required": "Please search and select an organization from the list.",
    "profile.err.school_required": "Please select your EIU school or office.",
    "profile.err.department_required": "Please select your major or program.",
    "profile.field.phone_optional": "Optional",
    "policy.version_label": "Version",
    "policy.view_link": "View policy",
    "policy.accepted_meta": "Accepted version {version} at {time}",
    "policy.checkbox_label": "I have read and agree to the Terms of Use and Personal Data Protection Policy ({version}).",
    "policy.err.consent_required": "Please read and check the policy consent box to continue.",
    "policy.consent.intro": "The platform policy has been updated to version {version}. Please review and confirm to continue.",
    "policy.btn.confirm_continue": "Confirm and continue",
    "policy.btn.decline_logout": "Decline and sign out",
    "policy.profile_label": "Platform Policy",
    "policy.profile_pending": "Current version not yet accepted",
    "policy.profile_service_exempt": "Service account (Exempt)",
    "policy.org.badge_official": "OCE Official",
    "policy.org.badge_pd": "PD Verified",
    "onboarding.page_title": "Complete Your Profile",
    "onboarding.new.title": "Welcome to PD One-Stop Hub",
    "onboarding.new.desc": "Please fill in the required fields and accept the policy to activate your account.",
    "onboarding.prereg.title": "Confirm Your Pre-Registered Profile",
    "onboarding.prereg.desc": "The training team pre-filled your profile. Please review, complete any missing details, and accept the policy to continue.",
    "onboarding.guard_back": "Please complete your profile and accept the policy before leaving this page.",
    "onboarding.disambig.title": "Confirm Your Organization",
    "onboarding.disambig.desc": "We found organizations similar to \"{name}\". Select your organization or register it as a new entry.",
    "onboarding.disambig.new_title": "None of the above",
    "onboarding.disambig.new_desc": "Register new name: \"{name}\"",
    "onboarding.disambig.confirm": "Confirm selection"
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
