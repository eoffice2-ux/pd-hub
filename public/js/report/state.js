/**
 * public/js/report/state.js
 * Shared state, session helpers, Layer 1 API client & toast helper for /report.
 */

import { createApiClient } from "/js/shared/api-client.js";
import { showToast as layerToast } from "/js/shared/ui/toast.js";

export const REPORT_TOKEN_KEY = "pdhub_report_token";
export const REPORT_EXP_KEY = "pdhub_report_exp";
export const REPORT_EMAIL_KEY = "pdhub_report_email";
export const REPORT_ROLE_KEY = "pdhub_report_role";

export function getReportToken() {
  let token =
    localStorage.getItem(REPORT_TOKEN_KEY) || sessionStorage.getItem(REPORT_TOKEN_KEY) || "";
  const expStr =
    localStorage.getItem(REPORT_EXP_KEY) || sessionStorage.getItem(REPORT_EXP_KEY) || "";
  const exp = Date.parse(expStr);

  if (!token || !exp || exp <= Date.now()) {
    const fallbackToken =
      localStorage.getItem("sessionToken") || localStorage.getItem("adminSessionToken") || "";
    const userRolesJson = localStorage.getItem("userRoles") || "[]";
    let roles = [];
    try {
      roles = JSON.parse(userRolesJson);
    } catch (_) {}

    if (
      fallbackToken &&
      (roles.includes("report_viewer") ||
        roles.includes("pdadmin") ||
        roles.includes("admin") ||
        roles.includes("super_user"))
    ) {
      token = fallbackToken;
      const email = localStorage.getItem("userEmail") || localStorage.getItem("adminEmail") || "";
      const expIso = new Date(Date.now() + 8 * 3600 * 1000).toISOString();
      setReportSession({
        token,
        expiresAt: expIso,
        email,
        role: roles.includes("super_user")
          ? "super_user"
          : roles.includes("admin")
            ? "admin"
            : roles.includes("pdadmin")
              ? "pdadmin"
              : "report_viewer"
      });
      return token;
    }
    return "";
  }
  return token;
}

export function setReportSession(data) {
  localStorage.setItem(REPORT_TOKEN_KEY, data.token || "");
  localStorage.setItem(REPORT_EXP_KEY, data.expiresAt || "");
  localStorage.setItem(REPORT_EMAIL_KEY, data.email || "");
  localStorage.setItem(REPORT_ROLE_KEY, data.role || "report_viewer");
  if (window.syncMultiPortalSession) {
    try {
      window.syncMultiPortalSession(data);
    } catch (_) {}
  }
}

export function clearReportSession() {
  if (window.clearMultiPortalSession) {
    try {
      window.clearMultiPortalSession();
    } catch (_) {}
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

export function notifyToast(msg, type = "info") {
  const variant =
    type === "error" || type === "danger" || type === "bad"
      ? "danger"
      : type === "warn" || type === "warning"
        ? "warning"
        : type === "ok" || type === "success"
          ? "success"
          : "info";
  layerToast(String(msg || ""), { type: variant, duration: 3200 });
}

export const reportApi = createApiClient({
  getToken: getReportToken,
  clearToken: () => localStorage.removeItem(REPORT_TOKEN_KEY),
  checkSuccess: true,
  onUnauthorized: () => {
    clearReportSession();
    window.location.replace(
      "/?next=" + encodeURIComponent(window.location.pathname + window.location.search)
    );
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

export function reportGet(url, opts = {}) {
  return reportApi.get(url, opts);
}

export function reportPost(url, body, opts = {}) {
  return reportApi.post(url, body, opts);
}

export function reportDelete(url, body, opts = {}) {
  return reportApi.request(url, { method: "DELETE", body, ...opts });
}
