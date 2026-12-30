/**
 * public/js/report/state.js
 * Shared state store, callback registry, session helpers, Layer 1 API client & utils for /report.
 */

import { createApiClient } from "/js/shared/api-client.js";
import { showToast as layerToast } from "/js/shared/ui/toast.js";
import { showGlobalLoading, hideGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { t } from "/js/shared/i18n.js";
import { escapeHtml } from "/js/shared/dom.js";

export const REPORT_TOKEN_KEY = "pdhub_report_token";
export const REPORT_EXP_KEY = "pdhub_report_exp";
export const REPORT_EMAIL_KEY = "pdhub_report_email";
export const REPORT_ROLE_KEY = "pdhub_report_role";

export const reportState = {
  allSectionsData: [],
  currentFilter: "all",
  currentModalSection: null,
  currentTrainees: [],
  currentSlots: [],
  currentMappings: [],
  currentFeedbackSummary: null,
  currentSessionLoggedReveals: new Set(),
  reportExpandedQuotes: new Set(),
  regSort: { column: "registeredAt", asc: false },
  checkinSort: { column: "latestTime", asc: false },
  feedbackSort: { column: "latestTime", asc: false },
  livePermissions: {
    classroom_view_export: true,
    classroom_profile_register: false,
    classroom_checkin_reminder: false,
    assign_business_roles: false
  },
  // Cross-module callback registry populated by main.js (prevents circular imports)
  callbacks: {
    enterReportShell: async () => {},
    syncShellNav: () => {},
    loadReportData: async () => {},
    openClassDetail: () => {},
    openRemoveRegModal: () => {},
    applyStaffToolbarPermissions: () => {},
    loadReportFeedbackSummary: async () => {},
    renderReportTab: () => {},
    renderReportFeedbackDetails: () => {},
    logEmailReveal: () => {}
  }
};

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

export function logoutReport() {
  clearReportSession();
  location.reload();
}

export function canManageIpWhitelist() {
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

export function notifyToast(msg, type = "info") {
  const variant =
    type === "error" || type === "danger" || type === "bad"
      ? "danger"
      : type === "warn" || type === "warning"
        ? "warning"
        : type === "ok" || type === "success"
          ? "success"
          : "info";
  layerToast(String(msg || ""), { type: variant, durationMs: 3200 });
}

export function showLoader(show, text = "") {
  const legacy = document.getElementById("loadingOverlay");
  if (legacy) legacy.classList.add("hidden");
  if (show) showGlobalLoading(text || t("common.processing"));
  else hideGlobalLoading();
}

export function showLoginMsg(text, cls = "") {
  const el = document.getElementById("loginMessage");
  if (!el) return;
  el.className = "empty mt-4 " + cls;
  el.innerText = text;
}

export function showPane(id) {
  const isLogin = id === "loginCard";
  const isClasses = id === "classes" || id === "reportApp";
  const isRoles = id === "roles" || id === "viewReportRoles";
  const isWifi = id === "wifi" || id === "viewReportWifi";
  const isProfile = id === "profile" || id === "viewReportProfile" || id === "reportProfile";

  document.getElementById("loginCard")?.classList.toggle("hidden", !isLogin);
  document.getElementById("reportShellNav")?.classList.toggle("hidden", isLogin);
  document.getElementById("reportApp")?.classList.toggle("hidden", !isClasses);
  document.getElementById("viewReportRoles")?.classList.toggle("hidden", !isRoles);
  document.getElementById("viewReportWifi")?.classList.toggle("hidden", !isWifi);
  document.getElementById("viewReportProfile")?.classList.toggle("hidden", !isProfile);
}

export function showStaffModalMsg(id, msg, type = "danger") {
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

export function getTraineeDisplayName(tr) {
  let name = String(tr?.name || "").trim();
  if (!name || name === "Học viên") {
    name = tr?.email ? tr.email.split("@")[0] : "Học viên";
  }
  return name;
}

export function getSortIcon(column, sortState) {
  if (sortState.column !== column) {
    return `<i class="fas fa-sort ms-1 text-muted" style="font-size: 0.8rem;"></i>`;
  }
  return sortState.asc
    ? `<i class="fas fa-sort-up ms-1 text-primary" style="font-size: 0.8rem;"></i>`
    : `<i class="fas fa-sort-down ms-1 text-primary" style="font-size: 0.8rem;"></i>`;
}

export function parseDate(dateStr) {
  const raw = String(dateStr || "").trim();
  if (!raw || /^(tbd|n\/a|none|null|-|chưa xếp lịch)$/i.test(raw)) return 0;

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

  const ms = Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function formatTimestampDisplay(raw) {
  if (!raw || raw === "N/A") return raw || "";
  const str = String(raw).trim();
  if (!str) return "";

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

export const escapeHTML = escapeHtml;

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
