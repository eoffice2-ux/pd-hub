/**
 * public/js/admin/status-logs.js
 * System status dashboard, audit log filtering, GMT+7 formatting & docs/changelog viewer.
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml, sanitizeMarkdownHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import {
  state,
  setAdminDebugToken,
  clearAdminDebugToken,
  apiGet,
  showLogin,
  showMessage,
  boolish,
  statusClass
} from "./state.js";

let openAdminRef = null;
export function configureStatusCallbacks({ openAdmin }) {
  openAdminRef = openAdmin;
}

export function formatTime(value) {
  if (!value) return "";
  const formatted = formatVnDateTime(value);
  return formatted || String(value || "");
}

export function metric(label, value, cls) {
  return `<div class="metric"><div class="label">${escapeHtml(label)}</div><div class="value ${cls || ""}">${escapeHtml(value)}</div></div>`;
}

export function renderSmallTable(headers, rows) {
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

function component(title, obj) {
  if (!obj || typeof obj !== "object") {
    return `<div class="card"><h2>${escapeHtml(title)}</h2><pre>${escapeHtml(JSON.stringify(obj || {}, null, 2))}</pre></div>`;
  }
  const checklistHtml = Object.entries(obj)
    .map(([key, val]) => {
      let badge = "";
      if (typeof val === "boolean") {
        badge = val
          ? '<span class="pill" style="background:#ecfdf5;color:#047857;padding:3px 8px;border-radius:12px;font-size:12px;"><i class="fas fa-check-circle me-1"></i>Active</span>'
          : '<span class="pill" style="background:#fff1f2;color:#be123c;padding:3px 8px;border-radius:12px;font-size:12px;"><i class="fas fa-times-circle me-1"></i>Disabled</span>';
      } else if (typeof val === "number" || typeof val === "string") {
        const strVal = String(val).trim();
        badge = strVal
          ? `<span class="pill" style="background:#f1f5f9;color:#334155;padding:3px 8px;border-radius:12px;font-size:12px;">${escapeHtml(strVal)}</span>`
          : '<span class="pill" style="background:#f1f5f9;color:#94a3b8;padding:3px 8px;border-radius:12px;font-size:12px;">None</span>';
      } else if (val === null || val === undefined) {
        badge = '<span class="pill" style="background:#f1f5f9;color:#94a3b8;padding:3px 8px;border-radius:12px;font-size:12px;">None</span>';
      } else if (Array.isArray(val)) {
        const label =
          val.length === 0
            ? "None"
            : val.length <= 5
              ? val.map((v) => escapeHtml(String(v))).join(", ")
              : `${val.length} items`;
        badge = `<span class="pill" style="background:#f8fafc;color:#475569;padding:3px 8px;border-radius:12px;font-size:12px;max-width:60%;text-align:right;">${label}</span>`;
      } else if (typeof val === "object" && "ok" in val) {
        badge =
          val.ok === true
            ? `<span class="pill" style="background:#ecfdf5;color:#047857;padding:3px 8px;border-radius:12px;font-size:12px;">OK${val.durationMs != null ? ` (${val.durationMs}ms)` : ""}</span>`
            : val.skipped
              ? `<span class="pill" style="background:#f1f5f9;color:#64748b;padding:3px 8px;border-radius:12px;font-size:12px;">Skipped</span>`
              : `<span class="pill" style="background:#fff1f2;color:#be123c;padding:3px 8px;border-radius:12px;font-size:12px;">Failed: ${escapeHtml(val.error || "error")}</span>`;
      } else {
        badge = '<span class="pill" style="background:#f8fafc;color:#475569;padding:3px 8px;border-radius:12px;font-size:12px;">[Object]</span>';
      }
      return `<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid rgba(0,0,0,0.05); font-size:13px;"><span style="font-weight:500;">${escapeHtml(key)}</span>${badge}</div>`;
    })
    .join("");

  return `<div class="card"><h2>${escapeHtml(title)}</h2><div style="margin:10px 0;">${checklistHtml}</div><details style="margin-top:8px;"><summary class="small muted" style="cursor:pointer;"><b>View raw JSON</b></summary><pre style="margin-top:6px; font-size:11px;">${escapeHtml(JSON.stringify(obj, null, 2))}</pre></details></div>`;
}

export async function loadStatus(deep, useDebug) {
  state.lastStatusIsDeep = Boolean(deep);
  try {
    showMessage(t("admin.status.loading_msg"), "");
    const headers = {};
    if (useDebug) {
      const token = (document.getElementById("debugToken")?.value || "").trim();
      if (!token) return showLogin("Please enter DEBUG_TOKEN for emergency access.", "warn");
      setAdminDebugToken(token);
      headers["x-debug-token"] = token;
    }
    const json = await apiGet("/api/admin/status" + (deep ? "?deep=1" : ""), { headers });
    state.lastStatus = json;
    render(json);
    const timeLabel = formatTime(json.generatedAt || new Date().toISOString()) + " ICT";
    state.lastStatusMeta = { time: timeLabel, deep: Boolean(deep) };
    const modeLabel = deep ? t("admin.status.mode_deep") : t("admin.status.mode_quick");
    showMessage(t("admin.status.loaded_msg", { time: timeLabel, mode: modeLabel }), "ok");
    document.getElementById("logsEmptyNotice")?.classList.add("hidden");
    if (useDebug && typeof openAdminRef === "function") openAdminRef();
  } catch (err) {
    if (useDebug && err?.status === 401) clearAdminDebugToken();
    state.lastStatusMeta = null;
    showMessage(t("admin.status.load_error", { error: err.message }), "bad");
  }
}

export function render(data) {
  const summary = data.summary || {};
  const c = data.components || {};
  const genDate = new Date(data.generatedAt);
  const vnTimeStr = !isNaN(genDate.getTime())
    ? formatTime(data.generatedAt) + " ICT"
    : data.generatedAt || "unknown";
  const isStale = !isNaN(genDate.getTime()) && Date.now() - genDate.getTime() > 15 * 60 * 1000;
  const checkTypeLabel = state.lastStatusIsDeep
    ? t("admin.status.mode_deep")
    : t("admin.status.mode_quick");

  const sumEl = document.getElementById("summary");
  if (sumEl) {
    sumEl.innerHTML = [
      metric(t("admin.status.overall"), summary.overall || "unknown", statusClass(summary.overall)),
      metric(t("admin.status.otp_mode"), summary.otp || "unknown", summary.otp === "email" ? "ok" : "warn"),
      metric(t("admin.status.gas1"), c.otp?.gas1Present ? t("admin.common.configured") : t("admin.common.not_configured"), c.otp?.gas1Present ? "ok" : "warn"),
      metric(t("admin.status.gas2"), c.otp?.gas2Present ? t("admin.common.configured") : t("admin.common.not_configured"), c.otp?.gas2Present ? "ok" : "warn"),
      metric(t("admin.status.brevo"), c.otp?.brevoApiKeyPresent ? t("admin.common.configured") : t("admin.common.not_configured"), c.otp?.brevoApiKeyPresent ? "ok" : "warn"),
      metric(t("admin.status.keepalive"), c.otp?.keepaliveConfigured ? t("admin.common.configured") : t("admin.common.not_configured"), c.otp?.keepaliveConfigured ? "ok" : "warn"),
      metric(t("admin.status.psql_tables"), String(summary.activePsqlTables ?? 0), "ok"),
      metric(t("admin.status.gsheet_tables"), String(summary.activeGsheetTables ?? 0), "ok"),
      metric(t("admin.status.access_24h"), summary.userAccessLast24h == null ? "—" : String(summary.userAccessLast24h), summary.userAccessLast24h == null ? "warn" : "ok"),
      metric(t("admin.status.otp_sent_24h"), summary.otpEmailSentLast24h == null ? "—" : String(summary.otpEmailSentLast24h), summary.otpEmailSentLast24h == null ? "warn" : "ok"),
      metric(t("admin.status.otp_verify_24h"), summary.otpVerifyLast24h == null ? "—" : String(summary.otpVerifyLast24h), summary.otpVerifyLast24h == null ? "warn" : "ok"),
      metric(t("admin.status.auth_method"), data.environment?.authMethod || "unknown", "ok"),
      metric(t("admin.status.check_mode"), checkTypeLabel, "ok"),
      metric(t("admin.status.generated_ict"), vnTimeStr + (isStale ? " ⚠️ Stale" : ""), isStale ? "warn" : "")
    ].join("");
  }

  const detEl = document.getElementById("details");
  if (detEl) {
    const cards = [
      component(t("admin.status.card_gsheets"), c.googleSheets),
      component(t("admin.status.card_otp"), c.otp),
      component(t("admin.status.card_postgres"), c.postgres),
      component(t("admin.status.card_sources"), c.sources)
    ];
    if (data.deepChecks) cards.unshift(component(t("admin.status.card_deep"), data.deepChecks));
    detEl.innerHTML = cards.join("");
  }

  renderTables(data.tables || []);
  renderLogs(data.logs || data.components?.logs || {});
  renderEmailOtpLogs(data.emailOtpLogs || []);
  const rawEl = document.getElementById("raw");
  if (rawEl) {
    rawEl.innerHTML = "<h2>Raw JSON</h2><pre>" + escapeHtml(JSON.stringify(data, null, 2)) + "</pre>";
  }
}

export function renderLogs(logs) {
  const sum = logs.summary || {};
  const d1 = sum.last24h || {};
  const logSummaryEl = document.getElementById("logSummary");
  if (logSummaryEl) {
    logSummaryEl.innerHTML = [
      metric("Log rows", String(logs.totalRows ?? 0), logs.configured === false ? "warn" : "ok"),
      metric("Access 24h", String(d1.userAccess ?? 0), "ok"),
      metric("Trainee Login 24h", String(d1.traineeLoginOk ?? 0), "ok"),
      metric("Client Login 24h", String(d1.clientLoginOk ?? 0), "ok"),
      metric("Admin Login 24h", String(d1.adminLoginOk ?? 0), "ok"),
      metric("Course Reg 24h", String(d1.courseRegistered ?? 0), "ok"),
      metric("Check-in 24h", String(d1.checkinOk ?? 0), "ok"),
      metric("OTP sent 24h", String(d1.otpSendOk ?? 0), "ok"),
      metric("OTP sent fail 24h", String(d1.otpSendFailed ?? 0), (d1.otpSendFailed || 0) > 0 ? "warn" : "ok"),
      metric("OTP verified 24h", String(d1.otpVerifyOk ?? 0), "ok")
    ].join("");
  }
  const pages = sum.byPageLast7d || [];
  const logPagesEl = document.getElementById("logPages");
  if (logPagesEl) {
    logPagesEl.innerHTML = pages.length
      ? renderSmallTable(["Page", "Count"], pages.map((p) => [p.name, p.count]))
      : '<div class="empty">No page access logged yet.</div>';
  }
  state.cachedRecentLogs = logs.recent || [];
  filterAndRenderRecentLogs();
}

export function filterAndRenderRecentLogs() {
  const scopeFilter = (document.getElementById("logScopeFilter")?.value || "").toLowerCase().trim();
  const search = (document.getElementById("logSearchInput")?.value || "").toLowerCase().trim();

  let filtered = state.cachedRecentLogs;
  if (scopeFilter) {
    filtered = filtered.filter((r) => {
      const sc = String(r.scope || "").toLowerCase();
      return sc === scopeFilter || (scopeFilter === "system" && ["system", "portal", "report"].includes(sc));
    });
  }
  if (search) {
    filtered = filtered.filter((r) =>
      [r.email, r.event, r.detail, r.ip, r.path].some((v) =>
        String(v || "").toLowerCase().includes(search)
      )
    );
  }

  const container = document.getElementById("logRecent");
  if (!container) return;
  if (!filtered.length) {
    container.innerHTML = '<div class="empty">No matching operational logs found.</div>';
    return;
  }

  const headers = ["Time (ICT)", "Event Group", "Event", "Email", "Status", "IP", "Provider", "Detail"];
  const rows = filtered.slice(0, 50).map((r) => {
    const emailHtml = r.email ? escapeHtml(r.email) : '<span style="color:#94a3b8;font-style:italic;">(Guest/System)</span>';
    const scopeBadge = `<span class="pill" style="background:#f1f5f9;color:#475569;padding:2px 8px;border-radius:12px;font-size:11px;font-weight:600;">${escapeHtml(r.scope || "general")}</span>`;
    const statusBadge = boolish(r.success)
      ? '<span style="color:#16a34a;font-weight:600;font-size:12px;">OK</span>'
      : '<span style="color:#dc2626;font-weight:600;font-size:12px;">FAIL</span>';
    const ipVal = r.ip ? `<span style="font-family:monospace;font-size:11px;">${escapeHtml(r.ip)}</span>` : '<span style="color:#cbd5e1;">-</span>';
    const providerVal = r.provider ? escapeHtml(r.provider) : '<span style="color:#cbd5e1;">-</span>';
    let detailFormatted = escapeHtml(r.detail || "");
    if (detailFormatted.length > 80) {
      detailFormatted = `<span title="${escapeHtml(r.detail)}" style="cursor:help;">${detailFormatted.slice(0, 80)}...</span>`;
    }
    return [
      `<span style="white-space:nowrap;font-size:12px;">${escapeHtml(formatTime(r.timestamp))}</span>`,
      scopeBadge,
      `<b>${escapeHtml(r.event)}</b>`,
      emailHtml,
      statusBadge,
      ipVal,
      providerVal,
      `<span style="font-size:12px;word-break:break-word;">${detailFormatted}</span>`
    ];
  });

  container.innerHTML = `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}

export function renderEmailOtpLogs(logs) {
  const el = document.getElementById("logEmailOtp");
  if (!el) return;
  el.innerHTML =
    logs && logs.length
      ? renderSmallTable(
          ["Time (ICT)", "App", "Email", "OTP", "Service", "Status", "Detail"],
          logs.slice(0, 30).map((r) => [
            formatTime(r.timestamp),
            r.app,
            r.user_email,
            r.otp ? "••••••" : "-",
            r.sending_service,
            r.status,
            r.detail
          ])
        )
      : '<div class="empty">No recent email OTP logs yet.</div>';
}

export function renderTables(tables) {
  const tablesEl = document.getElementById("tables");
  if (!tablesEl) return;
  const rows = tables
    .map(
      (item) =>
        `<tr><td><b>${escapeHtml(item.tableKey)}</b></td><td>${escapeHtml(item.source)}</td><td>${escapeHtml(item.gsheetName || "—")}</td><td>${escapeHtml(item.psqlName || "—")}</td></tr>`
    )
    .join("");
  tablesEl.innerHTML = `<h2>${escapeHtml(t("admin.status.table_sources"))}</h2><div style="overflow-x:auto;"><table><thead><tr><th>Key</th><th>Source</th><th>GSheet</th><th>PSQL</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

// --- Docs & Changelog Viewer ---
const _loadedAssets = new Map();
let _mermaidInitialized = false;
let changelogLoaded = false;
export let currentDoc = "OVERVIEW.md";
export const docCache = {};

function loadExternalCss(href) {
  if (_loadedAssets.has(href)) return _loadedAssets.get(href);
  const promise = new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });
  _loadedAssets.set(href, promise);
  return promise;
}

function loadExternalScript(src) {
  if (_loadedAssets.has(src)) return _loadedAssets.get(src);
  const promise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load script: " + src));
    document.head.appendChild(s);
  });
  _loadedAssets.set(src, promise);
  return promise;
}

async function ensureDocsAssets({ withMermaid = false } = {}) {
  loadExternalCss("https://cdn.jsdelivr.net/npm/prismjs@1.29.0/themes/prism-tomorrow.min.css");
  const baseTasks = [];
  if (typeof window.marked === "undefined") {
    baseTasks.push(loadExternalScript("https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js"));
  }
  if (typeof window.Prism === "undefined") {
    baseTasks.push(
      loadExternalScript("https://cdn.jsdelivr.net/npm/prismjs@1.29.0/prism.min.js").then(() =>
        Promise.all([
          loadExternalScript("https://cdn.jsdelivr.net/npm/prismjs@1.29.0/components/prism-json.min.js"),
          loadExternalScript("https://cdn.jsdelivr.net/npm/prismjs@1.29.0/components/prism-bash.min.js")
        ])
      )
    );
  }
  if (withMermaid && typeof window.mermaid === "undefined") {
    baseTasks.push(loadExternalScript("https://cdn.jsdelivr.net/npm/mermaid@10.9.1/dist/mermaid.min.js"));
  }
  await Promise.all(baseTasks);
  if (withMermaid && typeof window.mermaid !== "undefined" && !_mermaidInitialized) {
    window.mermaid.initialize({ startOnLoad: false, theme: "neutral", securityLevel: "strict" });
    _mermaidInitialized = true;
  }
}

export async function loadChangelog(force) {
  await ensureDocsAssets({ withMermaid: false }).catch(() => {});
  if (changelogLoaded && !force) return;
  const el = document.getElementById("changelogBody");
  if (!el) return;
  el.innerHTML = '<div class="empty">Loading version history...</div>';
  try {
    const res = await fetch("/docs/CHANGELOG.md?t=" + Date.now());
    if (!res.ok) throw new Error("Changelog not found (HTTP " + res.status + ")");
    const md = await res.text();
    el.innerHTML =
      typeof window.marked !== "undefined"
        ? sanitizeMarkdownHtml(window.marked.parse(md))
        : "<pre>" + escapeHtml(md) + "</pre>";
    if (typeof window.Prism !== "undefined") {
      el.querySelectorAll("pre code").forEach((b) => window.Prism.highlightElement(b));
    }
    changelogLoaded = true;
  } catch (err) {
    el.innerHTML = `<div class="empty bad"><p>Unable to load changelog: ${escapeHtml(err.message)}</p></div>`;
  }
}

export async function switchDoc(filename, btn) {
  if (btn) {
    document.querySelectorAll(".dev-nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
  }
  currentDoc = filename;
  const docBody = document.getElementById("docBody");
  const docLoading = document.getElementById("docLoading");
  if (!docBody) return;

  if (docCache[filename]) {
    await renderMarkdown(docCache[filename]);
    return;
  }

  docLoading?.classList.remove("hidden");
  docBody.style.opacity = "0.3";
  try {
    const res = await fetch("/docs/" + filename);
    if (!res.ok) {
      throw new Error(
        res.status === 404
          ? "Document not found / Tài liệu chưa khả dụng (" + filename + ")"
          : "Failed to load " + filename + " (HTTP " + res.status + ")"
      );
    }
    const md = await res.text();
    docCache[filename] = md;
    await renderMarkdown(md);
  } catch (err) {
    docBody.innerHTML = `<div class="empty bad"><h3>Error Loading Documentation</h3><p>${escapeHtml(err.message)}</p><button type="button" data-action="switch-doc" data-doc="${escapeHtml(filename)}" style="margin-top:10px;">Retry</button></div>`;
  } finally {
    docLoading?.classList.add("hidden");
    docBody.style.opacity = "1";
  }
}

async function renderMarkdown(rawMd) {
  const docBody = document.getElementById("docBody");
  if (!docBody) return;
  await ensureDocsAssets({ withMermaid: true }).catch(() => {});

  docBody.innerHTML =
    typeof window.marked !== "undefined"
      ? sanitizeMarkdownHtml(window.marked.parse(rawMd))
      : "<pre>" + escapeHtml(rawMd) + "</pre>";

  if (typeof window.Prism !== "undefined") {
    docBody.querySelectorAll("pre code").forEach((block) => window.Prism.highlightElement(block));
  }
  if (typeof window.mermaid !== "undefined") {
    docBody.querySelectorAll("pre code.language-mermaid").forEach((codeEl) => {
      const mermaidDiv = document.createElement("div");
      mermaidDiv.className = "mermaid";
      mermaidDiv.textContent = codeEl.textContent;
      codeEl.parentElement.replaceWith(mermaidDiv);
    });
    try {
      await window.mermaid.run({ querySelector: ".mermaid" });
    } catch (mermaidErr) {
      console.warn("Mermaid rendering note:", mermaidErr);
    }
  }
}
