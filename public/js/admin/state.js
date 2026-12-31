/**
 * public/js/admin/state.js
 * Shared admin portal state, token/session helpers, unified Layer 1 API client & UI helpers.
 */

import { createApiClient } from "/js/shared/api-client.js";
import { t } from "/js/shared/i18n.js";
import { showToast as layerToast } from "/js/shared/ui/toast.js";

export const ADMIN_TOKEN_KEY = "pdhub_admin_token";
export const ADMIN_EXP_KEY = "pdhub_admin_exp";
export const ADMIN_EMAIL_KEY = "pdhub_admin_email";
export const ADMIN_DEBUG_TOKEN_KEY = "pdhub_admin_debug_token";

export const state = {
  lastStatus: null,
  lastStatusIsDeep: false,
  lastAdminTab: "status",
  cachedRecentLogs: [],
  cachedRolesList: null,
  currentPendingView: "pending",
  pendingOrgsSort: "created_at",
  pendingOrgsOrder: "desc",
  cachedPendingOrgsRows: [],
  cachedUsedTraineeOrgs: [],
  activeReassignContext: null,
  eiuDepartmentsList: [
    { id: "BBS", name: "Becamex Business School" },
    { id: "SET", name: "School of Engineering & Technology" },
    { id: "SNS", name: "School of Nursing" },
    { id: "CIT", name: "Center for Innovation & Technology" },
    { id: "SHS", name: "School of Health Sciences" },
    { id: "FLC", name: "Foreign Language Center" },
    { id: "Office", name: "Phòng ban chức năng (Offices)" }
  ],
  editRoleModalHandle: null,
  batchReassignModalHandle: null,
  editPendingOrgModalHandle: null,
  setupPinModalHandle: null
};

export function getAdminDebugToken() {
  try {
    return String(sessionStorage.getItem(ADMIN_DEBUG_TOKEN_KEY) || "").trim();
  } catch (_) {
    return "";
  }
}

export function setAdminDebugToken(val) {
  const clean = String(val || "").trim();
  try {
    if (clean) sessionStorage.setItem(ADMIN_DEBUG_TOKEN_KEY, clean);
    else sessionStorage.removeItem(ADMIN_DEBUG_TOKEN_KEY);
  } catch (_) {}
}

export function clearAdminDebugToken() {
  try {
    sessionStorage.removeItem(ADMIN_DEBUG_TOKEN_KEY);
  } catch (_) {}
}

export function getAdminToken() {
  let token = localStorage.getItem(ADMIN_TOKEN_KEY) || "";
  const exp = Date.parse(localStorage.getItem(ADMIN_EXP_KEY) || "");

  if (!token || !exp || exp <= Date.now()) {
    const fallbackToken =
      localStorage.getItem("adminSessionToken") || localStorage.getItem("sessionToken") || "";
    const userRolesJson = localStorage.getItem("userRoles") || "[]";
    let roles = [];
    try {
      roles = JSON.parse(userRolesJson);
    } catch (_) {}

    if (fallbackToken && (roles.includes("admin") || roles.includes("super_user"))) {
      token = fallbackToken;
      const email = localStorage.getItem("adminEmail") || localStorage.getItem("userEmail") || "";
      const expIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
      setAdminSession({
        token,
        expiresAt: expIso,
        email,
        role: roles.includes("super_user") ? "super_user" : "admin"
      });
      return token;
    }
    return "";
  }
  return token;
}

export function setAdminSession(data) {
  localStorage.setItem(ADMIN_TOKEN_KEY, data.token || "");
  localStorage.setItem(ADMIN_EXP_KEY, data.expiresAt || "");
  localStorage.setItem(ADMIN_EMAIL_KEY, data.email || "");
  localStorage.setItem("pdhub_admin_role", data.role || "admin");
  if (window.syncMultiPortalSession) {
    try {
      window.syncMultiPortalSession(data);
    } catch (_) {}
  }
}

export function clearAdminSession() {
  clearAdminDebugToken();
  if (window.clearMultiPortalSession) {
    try {
      window.clearMultiPortalSession();
    } catch (_) {}
  }
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_EXP_KEY);
  localStorage.removeItem(ADMIN_EMAIL_KEY);
  localStorage.removeItem("pdhub_admin_role");
}

export function logoutAdmin() {
  clearAdminSession();
  location.reload();
}

export function setReportSession(data) {
  localStorage.setItem("pdhub_report_token", data.token || "");
  localStorage.setItem("pdhub_report_exp", data.expiresAt || "");
  localStorage.setItem("pdhub_report_email", data.email || "");
  localStorage.setItem("pdhub_report_role", data.role || "report_viewer");
}

export function showLogin(text, cls) {
  document.getElementById("adminShellNav")?.classList.add("hidden");
  document.getElementById("adminApp")?.classList.add("hidden");
  document.getElementById("loginCard")?.classList.remove("hidden");
  document.documentElement.classList.remove("auth-checking");
  const el = document.getElementById("loginMessage");
  if (!el) return;
  el.className = "empty " + (cls || "");
  el.innerText = text;
}

export function showMessage(text, cls) {
  const el = document.getElementById("message");
  if (!el) return;
  el.removeAttribute("data-i18n");
  el.className = "empty " + (cls || "");
  el.innerText = text;
}

export function notifyToast(msg, type = "info") {
  const variant =
    type === "error" || type === "bad"
      ? "danger"
      : type === "warn" || type === "warning"
        ? "warning"
        : type === "ok" || type === "success"
          ? "success"
          : "info";
  layerToast(String(msg || ""), { type: variant, durationMs: 3200 });
}

export function cap(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

export function boolish(v) {
  if (typeof v === "boolean") return v;
  return ["true", "1", "yes", "ok", "success"].includes(String(v ?? "").trim().toLowerCase());
}

export function statusClass(v) {
  return v === "ok" ? "ok" : v === "degraded" ? "warn" : "bad";
}

export function copyUri(text, btn) {
  if (!navigator?.clipboard) return;
  navigator.clipboard.writeText(text);
  if (!btn) return;
  const originalHtml = btn.innerHTML;
  btn.classList.add("copied");
  btn.innerHTML = '<i class="fas fa-check me-1"></i>Copied!';
  setTimeout(() => {
    btn.classList.remove("copied");
    btn.innerHTML = originalHtml;
  }, 1600);
}

export const adminApi = createApiClient({
  getToken: getAdminToken,
  clearToken: () => localStorage.removeItem(ADMIN_TOKEN_KEY),
  checkSuccess: true,
  onUnauthorized: () => {
    showLogin(t("admin.err.session_expired") || "Admin session expired. Please login again.", "warn");
    logoutAdmin();
  },
  mapError: (err) => {
    const payloadMsg = err?.payload?.error || err?.payload?.message;
    if (payloadMsg && payloadMsg !== err.message) {
      const next = new Error(payloadMsg);
      next.status = err.status;
      next.code = err.code;
      next.payload = err.payload;
      return next;
    }
    return err;
  }
});

export function adminRequest(url, options = {}) {
  const debugToken = getAdminDebugToken();
  const headers = {
    ...(options.headers || {}),
    ...(debugToken && !options.headers?.["x-debug-token"]
      ? { "x-debug-token": debugToken }
      : {})
  };
  return adminApi.request(url, {
    ...options,
    headers,
    cache: options.cache || "no-store"
  });
}

export function apiGet(url, opts = {}) {
  return adminRequest(url, { method: "GET", ...opts });
}

export function apiPost(url, body, opts = {}) {
  return adminRequest(url, { method: "POST", body, ...opts });
}

export function apiDelete(url, body, opts = {}) {
  return adminRequest(url, { method: "DELETE", body, ...opts });
}
