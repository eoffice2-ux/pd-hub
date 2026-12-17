import { escapeHtml, sanitizeMarkdownHtml, setupModalEscape } from "/js/shared/dom.js";
import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { t, applyI18n, onLangChange } from "/js/shared/i18n.js";
import "/js/shared/i18n-admin.js";

applyI18n();

const ADMIN_TOKEN_KEY = "pdhub_admin_token";
const ADMIN_EXP_KEY = "pdhub_admin_exp";
const ADMIN_EMAIL_KEY = "pdhub_admin_email";
const ADMIN_DEBUG_TOKEN_KEY = "pdhub_admin_debug_token";
let lastStatus = null;

function getAdminDebugToken() {
  try {
    return String(sessionStorage.getItem(ADMIN_DEBUG_TOKEN_KEY) || "").trim();
  } catch (_) {
    return "";
  }
}
function setAdminDebugToken(val) {
  const clean = String(val || "").trim();
  try {
    if (clean) sessionStorage.setItem(ADMIN_DEBUG_TOKEN_KEY, clean);
    else sessionStorage.removeItem(ADMIN_DEBUG_TOKEN_KEY);
  } catch (_) {}
}
function clearAdminDebugToken() {
  try {
    sessionStorage.removeItem(ADMIN_DEBUG_TOKEN_KEY);
  } catch (_) {}
}

function getAdminToken() {
  let token = localStorage.getItem(ADMIN_TOKEN_KEY) || "";
  let exp = Date.parse(localStorage.getItem(ADMIN_EXP_KEY) || "");

  // Self-healing fallback: if legacy key missing/expired but OAuth session token exists
  if (!token || !exp || exp <= Date.now()) {
    const fallbackToken = localStorage.getItem("adminSessionToken") || localStorage.getItem("sessionToken") || "";
    const userRolesJson = localStorage.getItem("userRoles") || "[]";
    let roles = [];
    try { roles = JSON.parse(userRolesJson); } catch (_) {}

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
function setAdminSession(data) {
  localStorage.setItem(ADMIN_TOKEN_KEY, data.token || "");
  localStorage.setItem(ADMIN_EXP_KEY, data.expiresAt || "");
  localStorage.setItem(ADMIN_EMAIL_KEY, data.email || "");
  localStorage.setItem("pdhub_admin_role", data.role || "admin");
  if (window.syncMultiPortalSession) {
    try { window.syncMultiPortalSession(data); } catch (_) {}
  }
}
function clearAdminSession() {
  clearAdminDebugToken();
  if (window.clearMultiPortalSession) {
    try { window.clearMultiPortalSession(); } catch (_) {}
  }
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  localStorage.removeItem(ADMIN_EXP_KEY);
  localStorage.removeItem(ADMIN_EMAIL_KEY);
  localStorage.removeItem("pdhub_admin_role");
}
function logoutAdmin() {
  clearAdminSession();
  location.reload();
}
function setReportSession(data) {
  localStorage.setItem("pdhub_report_token", data.token || "");
  localStorage.setItem("pdhub_report_exp", data.expiresAt || "");
  localStorage.setItem("pdhub_report_email", data.email || "");
  localStorage.setItem(
    "pdhub_report_role",
    data.role || "report_viewer",
  );
}
async function boot() {
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("debug") === "1") {
    const dbg = document.getElementById("debugTokenContainer");
    if (dbg) dbg.classList.remove("hidden");
  }

  if (urlParams.get("access_denied") === "1" || urlParams.get("error") === "unauthorized") {
    const deniedEmail = urlParams.get("email") || "";
    showLogin(
      `Access Denied: Tài khoản ${deniedEmail ? "(" + deniedEmail + ") " : ""}chưa được cấp quyền Quản trị viên (Admin). Vui lòng liên hệ Super User để được phân quyền.`,
      "bad"
    );
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  if (urlParams.get("oauth_error")) {
    showLogin("Lỗi đăng nhập: " + urlParams.get("oauth_error"), "bad");
    try {
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (_) {}
    document.documentElement.classList.remove("auth-checking");
    return;
  }

  try {
    const res = await fetch("/api/auth/me", { credentials: "same-origin" });
    const me = await res.json();
    if (me?.authenticated && me.email) {
      if (me.canAccessAdmin) {
        const roles = Array.isArray(me.roles) ? me.roles : [];
        localStorage.setItem("pdhub_admin_email", me.email);
        localStorage.setItem("pdhub_admin_role", roles.includes("super_user") ? "super_user" : "admin");
        localStorage.setItem("userEmail", me.email);
        localStorage.setItem("userRoles", JSON.stringify(roles));
        document.documentElement.classList.remove("auth-checking");
        if (window.initUserMenu) window.initUserMenu(me);
        openAdmin();
        loadStatus(false);
        loadRoles();
        return;
      }
      document.documentElement.classList.remove("auth-checking");
      showLogin(
        `Access Denied: Tài khoản (${me.email}) chưa được cấp quyền Quản trị viên (Admin).`,
        "bad"
      );
      return;
    }
  } catch (_) {}

  localStorage.removeItem(ADMIN_TOKEN_KEY);
  if (urlParams.get("local_login") === "1" || urlParams.get("debug") === "1") {
    document.documentElement.classList.remove("auth-checking");
    return;
  }
  window.location.replace("/?next=" + encodeURIComponent(window.location.pathname + window.location.search));
}
async function sendAdminOtp(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  if (!email) return showLogin("Please enter an admin email.", "warn");
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Checking...";
  try {
    const checkRes = await api(
      "/api/auth/access-type?email=" +
        encodeURIComponent(email) +
        "&portal=admin",
    );
    const data = checkRes.data || {};
    if (data.hasPin) {
      document.getElementById("adminStepEmail").classList.add("hidden");
      document
        .getElementById("adminStepChoice")
        .classList.remove("hidden");
      showLogin("Please choose your login method.", "ok");
    } else {
      await requestAdminOtp(email, btn, old);
    }
  } catch (err) {
    showLogin(err.message || "Access Denied.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

function showAdminPinEntry() {
  document.getElementById("adminStepChoice").classList.add("hidden");
  document.getElementById("adminStepPin").classList.remove("hidden");
}

async function requestAdminOtp(email, btn, originalText) {
  email =
    email ||
    document.getElementById("adminEmail").value.trim().toLowerCase();
  if (!btn) btn = document.querySelector("#adminStepChoice button.light");
  if (!originalText && btn) originalText = btn.innerText;

  if (btn) {
    btn.disabled = true;
    btn.innerText = "Sending...";
  }
  try {
    await api("/api/admin/auth/send-otp", {
      method: "POST",
      body: { email },
    });
    document.getElementById("adminStepEmail").classList.add("hidden");
    document.getElementById("adminStepChoice").classList.add("hidden");
    document.getElementById("adminStepOtp").classList.remove("hidden");
    showLogin("Admin OTP sent. Please check your email.", "ok");
    startAdminOtpTimer();
  } catch (err) {
    showLogin(err.message || "Unable to send admin OTP.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = originalText;
    }
  }
}

async function submitAdminPin(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  const pin = document.getElementById("adminPin").value.trim();
  if (!/^\d{4}$/.test(pin))
    return showLogin("Please enter the 4-digit PIN.", "warn");
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Verifying...";
  try {
    const json = await api("/api/auth/verify-pin", {
      method: "POST",
      body: { email, pin, portal: "admin" },
    });
    const data = json.data || {};
    if (!data.ok) {
      showLogin("Invalid PIN.", "bad");
      return;
    }
    if (data.role === "report_viewer" || data.role === "pdadmin") {
      setReportSession(data);
      clearAdminSession();
      showLogin("You have Report access. Redirecting to Report Dashboard...", "ok");
      setTimeout(() => { window.location.href = "/report.html"; }, 800);
      return;
    }
    setAdminSession(data);
    openAdmin();
    await loadStatus(false);
    await loadRoles();
  } catch (err) {
    showLogin(err.message || "Invalid PIN.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

async function verifyAdminOtp(btn) {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  const otp = document.getElementById("adminOtp").value.trim();
  if (!/^\d{6}$/.test(otp))
    return showLogin("Please enter the 6-digit OTP.", "warn");
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Verifying...";
  try {
    const json = await api("/api/admin/auth/verify-otp", {
      method: "POST",
      body: { email, otp },
    });
    const data = json.data || {};

    if (data.role === "report_viewer" || data.role === "pdadmin") {
      setReportSession(data);
    } else {
      setAdminSession(data);
    }

    if (!data.hasPin) {
      document.getElementById("setupPinModal").classList.remove("hidden");
    } else {
      finalizeAdminLogin(data);
    }
  } catch (err) {
    showLogin(err.message || "Invalid or expired admin OTP.", "bad");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

function finalizeAdminLogin(data) {
  if (data.role === "report_viewer" || data.role === "pdadmin") {
    showLogin("You have Report access. Redirecting to Report Dashboard...", "ok");
    setTimeout(() => { window.location.href = "/report.html"; }, 800);
  } else {
    openAdmin();
    loadStatus(false);
    loadRoles();
  }
}

async function processAdminPinFirst(btn) {
  const pin = document.getElementById("newPinInput").value.trim();
  const confirmPin = document.getElementById("confirmNewPinInput").value.trim();
  const msgEl = document.getElementById("setupPinMsg");
  msgEl.className = "empty bad";
  msgEl.classList.remove("hidden");

  if (!/^\d{4}$/.test(pin)) {
    msgEl.innerText = "Mã PIN phải gồm đúng 4 chữ số.";
    return;
  }
  if (pin !== confirmPin) {
    msgEl.innerText = "Mã xác nhận PIN không khớp.";
    return;
  }

  const token =
    getAdminToken() || localStorage.getItem("pdhub_report_token");
  if (!token) {
    msgEl.innerText = "Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.";
    return;
  }

  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";
  try {
    await api("/api/auth/set-pin", {
      method: "POST",
      headers: { Authorization: "Bearer " + token },
      body: { pin },
    });
    document.getElementById("setupPinModal").classList.add("hidden");
    const role =
      localStorage.getItem("pdhub_admin_role") ||
      localStorage.getItem("pdhub_report_role");
    finalizeAdminLogin({ role });
  } catch (err) {
    msgEl.innerText = "Lỗi cài đặt PIN: " + err.message;
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

async function updateAdminPin(btn) {
  const pin = document.getElementById("changePinInput").value.trim();
  const confirmPin = document.getElementById("confirmChangePinInput").value.trim();
  const msgEl = document.getElementById("changePinMsg");
  msgEl.className = "empty bad";
  msgEl.classList.remove("hidden");

  if (!/^\d{4}$/.test(pin)) {
    msgEl.innerText = "Mã PIN phải gồm đúng 4 chữ số.";
    return;
  }
  if (pin !== confirmPin) {
    msgEl.innerText = "Mã xác nhận PIN không khớp.";
    return;
  }

  const token = getAdminToken();
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";
  try {
    await api("/api/auth/set-pin", {
      method: "POST",
      headers: token ? { Authorization: "Bearer " + token } : {},
      body: { pin },
    });
    msgEl.className = "empty ok";
    msgEl.innerText = "Cập nhật mã PIN thành công!";
    document.getElementById("changePinInput").value = "";
    document.getElementById("confirmChangePinInput").value = "";
  } catch (err) {
    msgEl.innerText = "Lỗi cập nhật PIN: " + err.message;
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

function backToChoice() {
  document.getElementById("adminStepPin").classList.add("hidden");
  document.getElementById("adminStepOtp").classList.add("hidden");
  document.getElementById("adminStepChoice").classList.remove("hidden");
}

function backToEmail() {
  document.getElementById("adminStepChoice").classList.add("hidden");
  document.getElementById("adminStepPin").classList.add("hidden");
  document.getElementById("adminStepOtp").classList.add("hidden");
  document.getElementById("adminStepEmail").classList.remove("hidden");
}

function openAdmin() {
  document.getElementById("loginCard").classList.add("hidden");
  document.getElementById("adminApp").classList.remove("hidden");
  const pBtn = document.getElementById("profileBtn");
  if (pBtn) pBtn.classList.remove("hidden");
}

let lastAdminTab = "status";
function toggleAdminProfile() {
  const btn = document.getElementById("profileBtn");
  const panel = document.getElementById("panelProfile");
  const isProfileActive = panel && panel.classList.contains("active");
  if (isProfileActive) {
    showTab(lastAdminTab || "status");
    if (btn)
      btn.innerHTML = `<i class="fas fa-user-cog me-2"></i><span data-i18n="common.profile">${escapeHtml(t("common.profile"))}</span>`;
  } else {
    showTab("profile");
    if (btn)
      btn.innerHTML =
        `<i class="fas fa-arrow-left me-2"></i><span data-i18n="admin.profile.back_to_admin">${escapeHtml(t("admin.profile.back_to_admin"))}</span>`;
  }
}
async function canRecoverAdminCookie(hadBearer) {
  if (!hadBearer) return false;
  try {
    const meRes = await fetch("/api/auth/me", { credentials: "same-origin" });
    const me = await meRes.json().catch(() => ({}));
    if (me?.authenticated && me.canAccessAdmin) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      return true;
    }
  } catch (_) {}
  return false;
}

async function loadStatus(deep, useDebug, retriedCookie = false) {
  window.lastStatusIsDeep = !!deep;
  try {
    showMessage("Loading admin status...", "");
    const headers = {};
    let sentBearer = false;
    if (useDebug) {
      const token = document.getElementById("debugToken").value.trim();
      if (!token)
        return showLogin(
          "Please enter DEBUG_TOKEN for emergency access.",
          "warn",
        );
      setAdminDebugToken(token);
      headers["x-debug-token"] = token;
    } else {
      const debugToken = getAdminDebugToken();
      if (debugToken) headers["x-debug-token"] = debugToken;
      if (!retriedCookie) {
        const token = getAdminToken();
        if (token) {
          headers.Authorization = "Bearer " + token;
          sentBearer = true;
        }
      }
    }
    const res = await fetch(
      "/api/admin/status" + (deep ? "?deep=1" : ""),
      { headers, credentials: "same-origin" },
    );
    if (res.status === 401 && useDebug) {
      clearAdminDebugToken();
    }
    if (res.status === 401 && !useDebug) {
      if (!retriedCookie && await canRecoverAdminCookie(sentBearer)) {
        return loadStatus(deep, useDebug, true);
      }
      showLogin("Admin session expired. Please login again.", "warn");
      return logoutAdmin();
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success)
      throw new Error(json.error || "Status check failed.");
    lastStatus = json;
    render(json);
    const genDate = new Date(json.generatedAt);
    const timeLabel = !isNaN(genDate.getTime()) 
      ? genDate.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) + " ICT" 
      : new Date().toLocaleString();
    showMessage("Status loaded at " + timeLabel + (deep ? " (Deep check)" : " (Quick check)"), "ok");
    const notice = document.getElementById("logsEmptyNotice");
    if (notice) notice.classList.add("hidden");
    if (useDebug) openAdmin();
  } catch (err) {
    showMessage("Unable to load admin status: " + err.message, "bad");
  }
}
async function api(url, options = {}) {
  const init = {
    method: options.method || "GET",
    credentials: "same-origin",
    headers: {
      "content-type": "application/json",
      ...(options.headers || {}),
    },
  };
  if (options.body) init.body = JSON.stringify(options.body);
  const res = await fetch(url, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success)
    throw new Error(json.error || json.message || "Request failed.");
  return json;
}
function showLogin(text, cls) {
  const el = document.getElementById("loginMessage");
  el.className = "empty " + (cls || "");
  el.innerText = text;
}
function showMessage(text, cls) {
  const el = document.getElementById("message");
  el.className = "empty " + (cls || "");
  el.innerText = text;
}
function showTab(name) {
  document.title =
    "PD Hub Admin · " + name.charAt(0).toUpperCase() + name.slice(1);
  if (name !== "profile") {
    lastAdminTab = name;
    const pBtn = document.getElementById("profileBtn");
    if (pBtn)
      pBtn.innerHTML = `<i class="fas fa-user-cog me-2"></i><span data-i18n="common.profile">${escapeHtml(t("common.profile"))}</span>`;
  }
  for (const n of [
    "status",
    "roles",
    "oauth",
    "docs",
    "logs",
    "versions",
    "pendingOrgs",
    "rbac",
    "profile",
  ]) {
    const panel = document.getElementById("panel" + cap(n));
    const tab = document.getElementById("tab" + cap(n));
    if (panel) panel.classList.toggle("active", n === name);
    if (tab) tab.classList.toggle("active", n === name);
  }
  if (name === "oauth") loadOAuthSettings();
  if (name === "roles") loadRoles();
  if (name === "logs") {
    const notice = document.getElementById("logsEmptyNotice");
    if (notice) notice.classList.toggle("hidden", !!lastStatus);
  }
  if (name === "versions") {
    loadChangelog();
  }
  if (name === "pendingOrgs") {
    loadPendingOrgs();
  }
  if (name === "rbac") {
    loadRbacPolicy();
  }
  if (name === "docs") {
    if (!docCache[currentDoc]) {
      switchDoc(
        currentDoc,
        document.querySelector(".dev-nav-item.active") ||
          document.getElementById("btnDocOverview"),
      );
    }
  }

  if (name === "profile") {
    document.getElementById("profileEmail").innerText =
      localStorage.getItem("pdhub_admin_email") || "N/A";
    document.getElementById("profileRole").innerText =
      localStorage.getItem("pdhub_admin_role") || "admin";
  }
}

const _loadedAssets = new Map();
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
let _mermaidInitialized = false;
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
    window.mermaid.initialize({
      startOnLoad: false,
      theme: "neutral",
      securityLevel: "strict"
    });
    _mermaidInitialized = true;
  }
}

let changelogLoaded = false;
async function loadChangelog(force) {
  await ensureDocsAssets({ withMermaid: false }).catch(() => {});
  if (changelogLoaded && !force) return;
  const el = document.getElementById("changelogBody");
  if (!el) return;
  el.innerHTML = '<div class="empty">Loading version history...</div>';
  try {
    const res = await fetch("/docs/CHANGELOG.md?t=" + Date.now());
    if (!res.ok) throw new Error("Changelog not found (HTTP " + res.status + ")");
    const md = await res.text();
    if (typeof marked !== "undefined") {
      el.innerHTML = sanitizeMarkdownHtml(marked.parse(md));
    } else {
      el.innerHTML = "<pre>" + escapeHtml(md) + "</pre>";
    }
    if (typeof Prism !== "undefined") {
      el.querySelectorAll("pre code").forEach((b) => Prism.highlightElement(b));
    }
    changelogLoaded = true;
  } catch (err) {
    el.innerHTML = '<div class="empty bad"><p>Unable to load changelog: ' + escapeHtml(err.message) + '</p></div>';
  }
}

let currentDoc = "OVERVIEW.md";
const docCache = {};

async function switchDoc(filename, btn) {
  if (btn) {
    document
      .querySelectorAll(".dev-nav-item")
      .forEach((b) => b.classList.remove("active"));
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

  if (docLoading) docLoading.classList.remove("hidden");
  docBody.style.opacity = "0.3";
  try {
    const res = await fetch("/docs/" + filename);
    if (!res.ok)
      throw new Error(
        res.status === 404
          ? "Document not found / Tài liệu chưa khả dụng (" + filename + ")"
          : "Failed to load " + filename + " (HTTP " + res.status + ")"
      );
    const md = await res.text();
    docCache[filename] = md;
    await renderMarkdown(md);
  } catch (err) {
    docBody.innerHTML =
      '<div class="empty bad">' +
      "<h3>Error Loading Documentation</h3>" +
      "<p>" +
      escapeHtml(err.message) +
      "</p>" +
      "<button onclick=\"switchDoc('" +
      filename +
      '\', null)" style="margin-top:10px;">Retry</button>' +
      "</div>";
  } finally {
    if (docLoading) docLoading.classList.add("hidden");
    docBody.style.opacity = "1";
  }
}

async function renderMarkdown(rawMd) {
  const docBody = document.getElementById("docBody");
  if (!docBody) return;
  await ensureDocsAssets({ withMermaid: true }).catch(() => {});

  if (typeof marked !== "undefined") {
    docBody.innerHTML = sanitizeMarkdownHtml(marked.parse(rawMd));
  } else {
    docBody.innerHTML = "<pre>" + escapeHtml(rawMd) + "</pre>";
  }

  // Syntax highlighting with Prism
  if (typeof Prism !== "undefined") {
    docBody.querySelectorAll("pre code").forEach((block) => {
      Prism.highlightElement(block);
    });
  }

  // Mermaid diagrams rendering
  if (typeof mermaid !== "undefined") {
    const mermaidCodeBlocks = docBody.querySelectorAll(
      "pre code.language-mermaid",
    );
    mermaidCodeBlocks.forEach((codeEl) => {
      const preEl = codeEl.parentElement;
      const mermaidDiv = document.createElement("div");
      mermaidDiv.className = "mermaid";
      mermaidDiv.textContent = codeEl.textContent;
      preEl.replaceWith(mermaidDiv);
    });

    try {
      await mermaid.run({
        querySelector: ".mermaid",
      });
    } catch (mermaidErr) {
      console.warn("Mermaid rendering note:", mermaidErr);
    }
  }
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
window.eiuDepartmentsList = [
  { id: "BBS", name: "Becamex Business School" },
  { id: "SET", name: "School of Engineering & Technology" },
  { id: "SNS", name: "School of Nursing" },
  { id: "CIT", name: "Center for Innovation & Technology" },
  { id: "SHS", name: "School of Health Sciences" },
  { id: "FLC", name: "Foreign Language Center" },
  { id: "Office", name: "Phòng ban chức năng (Offices)" }
];

function renderDepartmentCheckboxes(containerId, selectedDepts = []) {
  const container = document.getElementById(containerId);
  if (!container) return;
  const selSet = new Set((selectedDepts || []).map(d => String(d || "").toLowerCase().trim()));
  container.innerHTML = (window.eiuDepartmentsList || []).map(d => {
    const cleanName = escapeHtml(d.name || d.id);
    const isChecked = selSet.has(String(d.id || "").toLowerCase().trim()) || selSet.has(String(d.name || "").toLowerCase().trim());
    return `
      <label class="dept-pill-checkbox">
        <input type="checkbox" value="${cleanName}" data-dept-id="${escapeHtml(d.id || '')}" ${isChecked ? "checked" : ""}>
        <span>${cleanName}</span>
      </label>
    `;
  }).join("");
}

function resolveDeptDisplayName(val) {
  if (!val) return "";
  const clean = String(val).toLowerCase().trim();
  const found = (window.eiuDepartmentsList || []).find(d => 
    String(d.id || "").toLowerCase().trim() === clean || 
    String(d.name || "").toLowerCase().trim() === clean
  );
  return found ? (found.name || found.id) : val;
}

function getSelectedTypes(prefix = "roleType") {
  const types = [];
  if (document.getElementById(prefix + "Industry")?.checked) types.push("Industry");
  if (document.getElementById(prefix + "Staff")?.checked) types.push("Staff");
  if (document.getElementById(prefix + "Student")?.checked) types.push("Student");
  return types;
}

function setSelectedTypes(prefix = "roleType", typesArray = ["Industry", "Staff", "Student"]) {
  const set = new Set((typesArray || []).map(t => String(t || "").toLowerCase().trim()));
  if (set.has("all")) {
    set.add("industry");
    set.add("staff");
    set.add("student");
  }
  const chkInd = document.getElementById(prefix + "Industry");
  const chkStaff = document.getElementById(prefix + "Staff");
  const chkStud = document.getElementById(prefix + "Student");
  if (chkInd) chkInd.checked = set.has("industry");
  if (chkStaff) chkStaff.checked = set.has("staff");
  if (chkStud) chkStud.checked = set.has("student");
}

function checkRoleEiuDepartmentVisibility(prefix = "") {
  const compInput = document.getElementById(prefix ? "modalRoleClientCompany" : "roleClientCompany");
  const deptsBox = document.getElementById(prefix ? "modalRoleClientDeptsBox" : "roleClientDeptsBox");
  const staffWrap = document.getElementById(prefix ? "modalRoleTypeStaffWrapper" : "roleTypeStaffWrapper");
  const studWrap = document.getElementById(prefix ? "modalRoleTypeStudentWrapper" : "roleTypeStudentWrapper");
  const typePrefix = prefix ? "modalRoleType" : "roleType";

  const cid = (compInput?.dataset?.companyId || compInput?.value || "").trim().toUpperCase();
  const isEiu = cid === "EIU" || cid.includes("EASTERN") || cid.includes("MIỀN ĐÔNG");

  if (isEiu) {
    if (deptsBox) deptsBox.classList.remove("hidden");
    if (staffWrap) staffWrap.style.display = "";
    if (studWrap) studWrap.style.display = "";
  } else {
    if (deptsBox) deptsBox.classList.add("hidden");
    if (staffWrap) staffWrap.style.display = "none";
    if (studWrap) studWrap.style.display = "none";
    // Default to Industry checked, uncheck staff/student
    const chkInd = document.getElementById(typePrefix + "Industry");
    const chkStaff = document.getElementById(typePrefix + "Staff");
    const chkStud = document.getElementById(typePrefix + "Student");
    if (chkInd) chkInd.checked = true;
    if (chkStaff) chkStaff.checked = false;
    if (chkStud) chkStud.checked = false;
    // Uncheck all departments when not EIU
    toggleAllDepts(prefix ? "modalRoleClientDeptsContainer" : "roleClientDeptsContainer", false);
  }
}

function toggleAllDepts(containerId, checkAll) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.querySelectorAll('input[type="checkbox"]').forEach(chk => chk.checked = checkAll);
}

function getSelectedDepts(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return [];
  const checked = [];
  container.querySelectorAll('input[type="checkbox"]:checked').forEach(chk => {
    if (chk.value) checked.push(chk.value.trim());
  });
  return checked;
}

function renderMatrixRow(r, i) {
  const roles = r.roles || [r.role];
  const isClient = roles.includes("client");
  const cid = r.companyId || (r.email.endsWith("@eiu.edu.vn") ? "EIU" : "");
  const displayName = r.companyName || (cid.toUpperCase() === "EIU" ? "Eastern International University" : cid);

  // 1. Company Column (Title/Name prioritized)
  let compHtml = '<span class="muted small">-</span>';
  if (isClient) {
    if (!cid && !r.companyName) {
      compHtml = '<span class="badge bg-light text-muted border">Unassigned</span>';
    } else if (cid.toUpperCase() === "EIU" || displayName.includes("Eastern International")) {
      compHtml = '<span class="badge bg-primary-subtle text-primary border border-primary-subtle font-monospace"><i class="fas fa-university me-1"></i>Eastern International University</span>';
    } else {
      compHtml = `<span class="badge bg-info-subtle text-dark border"><i class="fas fa-building me-1"></i>${escapeHtml(displayName)}</span>`;
    }
  }

  // 2. Department(s) Column (Resolved to human-readable names)
  let deptHtml = '<span class="muted small">-</span>';
  if (isClient) {
    const depts = r.clientScope?.departments;
    if (Array.isArray(depts) && depts.length > 0) {
      deptHtml = depts.map(d => `<span class="badge bg-secondary me-1" style="font-size:10.5px;">${escapeHtml(resolveDeptDisplayName(d))}</span>`).join("");
    } else if (cid.toUpperCase() === "EIU") {
      deptHtml = '<span class="badge bg-light text-muted border">Tất cả Khoa (All)</span>';
    } else {
      deptHtml = '<span class="badge bg-light text-muted border">Toàn tổ chức</span>';
    }
  }

  // 3. Type (Industry / Staff / Student) Column
  let typeHtml = '<span class="muted small">-</span>';
  if (isClient) {
    const types = Array.isArray(r.clientScope?.traineeTypes) 
      ? r.clientScope.traineeTypes 
      : (r.clientScope?.traineeType && r.clientScope.traineeType.toLowerCase() !== "all" 
          ? [r.clientScope.traineeType] 
          : ["Industry", "Staff", "Student"]);

    const badges = [];
    if (types.some(t => String(t).toLowerCase() === "industry")) {
      badges.push('<span class="badge bg-secondary-subtle text-dark border me-1"><i class="fas fa-industry me-1"></i>Industry</span>');
    }
    if (types.some(t => String(t).toLowerCase() === "staff")) {
      badges.push('<span class="badge bg-success-subtle text-success border border-success-subtle me-1"><i class="fas fa-user-tie me-1"></i>Staff</span>');
    }
    if (types.some(t => String(t).toLowerCase() === "student")) {
      badges.push('<span class="badge bg-info-subtle text-primary border border-primary-subtle me-1"><i class="fas fa-graduation-cap me-1"></i>Student</span>');
    }
    typeHtml = badges.length > 0 ? badges.join("") : '<span class="badge bg-light text-muted border">All</span>';
  }

  const safeJsonRoles = escapeHtml(JSON.stringify(roles));
  const safeJsonScope = escapeHtml(JSON.stringify(r.clientScope || null));
  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  const isSelfRow = String(r.email || "").trim().toLowerCase() === currentAdminEmail;

  return `
    <tr style="border-bottom:1px solid #f1f5f9;">
      <td style="text-align:center; font-weight:600; color:#64748b;">${i + 1}</td>
      <td><b>${escapeHtml(r.email)}</b></td>
      <td>${renderRoleBadges(roles)}</td>
      <td style="border-left:1px solid #eff6ff; background:rgba(239,246,255,0.2);">${compHtml}</td>
      <td style="background:rgba(239,246,255,0.2);">${deptHtml}</td>
      <td style="border-right:1px solid #eff6ff; background:rgba(239,246,255,0.2);">${typeHtml}</td>
      <td class="muted small">${escapeHtml(r.assignedBy || "-")}</td>
      <td class="muted small">${escapeHtml(r.assignedAt ? r.assignedAt.slice(0, 16).replace('T', ' ') : "-")}</td>
      <td style="text-align:right; white-space:nowrap;">
        <button class="secondary btn-edit-user-role" style="display:inline-flex; align-items:center; gap:5px; padding:4px 9px; font-size:11px; margin-right:4px;"
          data-email="${escapeHtml(r.email)}"
          data-roles="${safeJsonRoles}"
          data-company-id="${escapeHtml(r.companyId || "")}"
          data-client-scope="${safeJsonScope}"
          data-company-name="${escapeHtml(r.companyName || "")}">
          <i class="fas fa-edit"></i><span>Edit</span>
        </button>
        <button class="danger btn-remove-user-role" style="display:inline-flex; align-items:center; gap:5px; padding:4px 9px; font-size:11px;"
          data-email="${escapeHtml(r.email)}"
          ${isSelfRow ? 'disabled title="Cannot delete your own admin role"' : ""}>
          <i class="fas fa-trash"></i><span>Delete</span>
        </button>
      </td>
    </tr>
  `;
}

async function loadRoles() {
  const token = getAdminToken();
  try {
    const json = await apiBearerGet("/api/admin/roles", token);
    const list = json.data || [];
    if (json.departments && json.departments.length > 0) {
      window.eiuDepartmentsList = json.departments;
    }
    renderDepartmentCheckboxes("roleClientDeptsContainer", []);
    const el = document.getElementById("rolesList");
    if (list.length === 0) {
      el.innerHTML = '<div class="empty muted">Chưa có phân quyền nào được cài đặt.</div>';
      return;
    }
    el.innerHTML = `
      <div style="overflow-x:auto;">
        <table class="role-matrix-table">
          <thead>
            <tr style="background:#f8fafc; border-bottom:1px solid #e2e8f0;">
              <th rowspan="2" style="width:40px; text-align:center;">#</th>
              <th rowspan="2">User (Email)</th>
              <th rowspan="2">Roles</th>
              <th colspan="3" style="text-align:center; background:#eff6ff; color:#1e40af; border-left:1px solid #bfdbfe; border-right:1px solid #bfdbfe; font-weight:700;">
                <i class="fas fa-chart-pie me-1"></i> Client Reporting Scope <span style="font-size:10px; font-weight:normal; color:#475569; display:block;">(Dùng cấu hình dữ liệu báo cáo trang /client)</span>
              </th>
              <th rowspan="2">Assigned by</th>
              <th rowspan="2">Time</th>
              <th rowspan="2" style="text-align:right;">Actions</th>
            </tr>
            <tr style="background:#f1f5f9; border-bottom:2px solid #cbd5e1;">
              <th style="font-size:11px; color:#475569; border-left:1px solid #bfdbfe;">Company</th>
              <th style="font-size:11px; color:#475569;">Department(s)</th>
              <th style="font-size:11px; color:#475569; border-right:1px solid #bfdbfe;">Type (Staff / Student)</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((r, i) => renderMatrixRow(r, i)).join("")}
          </tbody>
        </table>
      </div>
    `;
  } catch (err) {
    document.getElementById("rolesList").innerHTML =
      `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

function renderRoleBadges(roles) {
  if (!Array.isArray(roles)) roles = [roles];
  return roles.map(r => {
    const clean = String(r || "").toLowerCase().trim();
    if (clean === "super_user") return '<span class="pill" style="background:#fee2e2;color:#991b1b;border:1px solid rgba(185,28,28,0.3);font-weight:700;">⚡ super_user</span>';
    if (clean === "admin") return '<span class="pill" style="background:#f0f4ff;color:var(--c-navy);border:1px solid rgba(0,48,135,0.2);">🛡️ admin</span>';
    if (clean === "pdadmin") return '<span class="pill" style="background:#fef3c7;color:#92400e;">📋 PDAdmin</span>';
    if (clean === "report_viewer") return '<span class="pill" style="background:#d1fae5;color:#065f46;">📊 report_viewer</span>';
    if (clean === "client") return '<span class="pill" style="background:#e0f2fe;color:#0369a1;">🏢 client</span>';
    if (clean === "trainee") return '<span class="pill" style="background:#f1f5f9;color:#475569;">🎓 trainee</span>';
    return `<span class="pill">${escapeHtml(clean)}</span>`;
  }).join(" ");
}

function toggleClientOrgField(isClientChecked) {
  const box = document.getElementById("clientOrgConfigBox");
  if (!box) return;
  if (isClientChecked) {
    box.classList.remove("hidden");
    const email = (document.getElementById("roleEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("roleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setRoleCompanyQuick("EIU", "Eastern International University");
    } else {
      checkRoleEiuDepartmentVisibility("");
    }
    renderDepartmentCheckboxes("roleClientDeptsContainer", []);
  } else {
    box.classList.add("hidden");
  }
}

function setRoleCompanyQuick(cid, cname) {
  const input = document.getElementById("roleClientCompany");
  if (input) {
    input.value = cname || cid;
    input.dataset.companyId = cid || "";
    input.dataset.companyName = cname || "";
  }
  const prev = document.getElementById("roleClientCompanyPreview");
  if (prev) {
    if (cname) {
      prev.innerText = `Đã chọn: ${cname}`;
      prev.classList.remove("hidden");
    } else if (cid) {
      prev.innerText = `Đã chọn: ${cid}`;
      prev.classList.remove("hidden");
    } else {
      prev.classList.add("hidden");
    }
  }
  const resBox = document.getElementById("roleClientCompanyResults");
  if (resBox) resBox.style.display = "none";
  checkRoleEiuDepartmentVisibility("");
}

let roleClientCompSearchTimer = null;
function searchRoleClientCompanyDebounced(query) {
  clearTimeout(roleClientCompSearchTimer);
  const compInput = document.getElementById("roleClientCompany");
  if (compInput) {
    compInput.dataset.companyId = "";
    compInput.dataset.companyName = "";
  }
  const resultsEl = document.getElementById("roleClientCompanyResults");
  if (!resultsEl) return;
  checkRoleEiuDepartmentVisibility("");
  if (!query || query.trim().length < 2) {
    resultsEl.style.display = "none";
    return;
  }

  roleClientCompSearchTimer = setTimeout(async () => {
    const token = getAdminToken();
    try {
      resultsEl.innerHTML = '<div style="padding:6px 10px; font-size:11px; color:#64748b;"><i class="fas fa-spinner fa-spin me-1"></i>Searching companies...</div>';
      resultsEl.style.display = "block";

      const res = await apiBearerGet(`/api/admin/pending-orgs?search_oce=${encodeURIComponent(query.trim())}`, token);
      const items = res.data || [];
      if (items.length === 0) {
        resultsEl.innerHTML = '<div style="padding:6px 10px; font-size:11px; color:#64748b;">No matching companies.</div>';
        return;
      }

      resultsEl.innerHTML = items.map(c => {
        const compName = c.company_name_vn || c.company_name_en || c.company_id;
        return `
        <div class="role-company-option" style="padding: 6px 10px; border-bottom: 1px solid #f1f5f9; cursor: pointer; font-size: 11px;"
             onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'"
             data-company-id="${escapeHtml(c.company_id)}" data-company-name="${escapeHtml(compName)}">
          <b style="font-size:12px;">${escapeHtml(compName)}</b>
        </div>
      `;}).join("");
    } catch (e) {
      resultsEl.innerHTML = `<div style="padding:6px 10px; font-size:11px; color:#dc2626;">Error: ${escapeHtml(e.message)}</div>`;
    }
  }, 250);
}

function openEditUserModal(email, roles, companyId, clientScope, companyName) {
  const modal = document.getElementById("editUserRoleModal");
  if (!modal) return;

  document.getElementById("modalUserEmail").value = email;
  document.getElementById("modalUserEmailBadge").innerHTML = `<i class="fas fa-user me-2 text-primary"></i>User: <b class="font-monospace text-primary">${escapeHtml(email)}</b>`;

  const set = new Set((roles || []).map(r => String(r).toLowerCase().trim()));
  document.getElementById("modalChkRoleTrainee").checked = set.has("trainee");
  const isClient = set.has("client");
  document.getElementById("modalChkRoleClient").checked = isClient;
  document.getElementById("modalChkRoleReport").checked = set.has("report_viewer");
  if (document.getElementById("modalChkRolePdadmin")) document.getElementById("modalChkRolePdadmin").checked = set.has("pdadmin");
  document.getElementById("modalChkRoleAdmin").checked = set.has("admin");
  document.getElementById("modalChkRoleSuper").checked = set.has("super_user");

  const compInput = document.getElementById("modalRoleClientCompany");
  const prev = document.getElementById("modalRoleClientCompanyPreview");
  if (isClient) {
    const cid = companyId || (email.endsWith("@eiu.edu.vn") ? "EIU" : "");
    const cname = companyName || (cid === "EIU" ? "Eastern International University" : cid);
    if (compInput) {
      compInput.value = cname || "";
      compInput.dataset.companyId = cid || "";
      compInput.dataset.companyName = cname || "";
    }
    if (prev) {
      if (cname) {
        prev.innerText = `Đã chọn: ${cname}`;
        prev.classList.remove("hidden");
      } else if (cid) {
        prev.innerText = `Đã chọn: ${cid}`;
        prev.classList.remove("hidden");
      } else {
        prev.classList.add("hidden");
      }
    }
  } else {
    if (compInput) {
      compInput.value = "";
      compInput.dataset.companyId = "";
      compInput.dataset.companyName = "";
    }
    if (prev) prev.classList.add("hidden");
  }

  toggleModalClientOrg(isClient);
  if (isClient) {
    const types = clientScope?.traineeTypes || (clientScope?.traineeType ? [clientScope.traineeType] : ["Industry", "Staff", "Student"]);
    setSelectedTypes("modalRoleType", types);
    renderDepartmentCheckboxes("modalRoleClientDeptsContainer", clientScope?.departments || []);
    checkRoleEiuDepartmentVisibility("modal");
  }

  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  const isSelfEdit = String(email || "").trim().toLowerCase() === currentAdminEmail;
  const msg = document.getElementById("modalRoleMsg");
  if (msg) {
    if (isSelfEdit) {
      msg.className = "empty warn";
      msg.innerText = "Note: You cannot remove your own admin/super_user privileges.";
      msg.classList.remove("hidden");
    } else {
      msg.className = "empty hidden";
      msg.innerText = "";
    }
  }

  modal.style.display = "flex";
}

function closeEditUserModal() {
  const modal = document.getElementById("editUserRoleModal");
  if (modal) {
    modal.style.display = "none";
  }
}

function toggleModalClientOrg(isClientChecked) {
  const box = document.getElementById("modalClientOrgConfigBox");
  if (!box) return;
  if (isClientChecked) {
    box.classList.remove("hidden");
    const email = (document.getElementById("modalUserEmail")?.value || "").trim().toLowerCase();
    const compInput = document.getElementById("modalRoleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setModalRoleCompanyQuick("EIU", "Eastern International University");
    } else {
      checkRoleEiuDepartmentVisibility("modal");
    }
    renderDepartmentCheckboxes("modalRoleClientDeptsContainer", []);
  } else {
    box.classList.add("hidden");
  }
}

function setModalRoleCompanyQuick(cid, cname) {
  const input = document.getElementById("modalRoleClientCompany");
  if (input) {
    input.value = cname || cid;
    input.dataset.companyId = cid || "";
    input.dataset.companyName = cname || "";
  }
  const prev = document.getElementById("modalRoleClientCompanyPreview");
  if (prev) {
    if (cname) {
      prev.innerText = `Đã chọn: ${cname}`;
      prev.classList.remove("hidden");
    } else if (cid) {
      prev.innerText = `Đã chọn: ${cid}`;
      prev.classList.remove("hidden");
    } else {
      prev.classList.add("hidden");
    }
  }
  const resBox = document.getElementById("modalRoleClientCompanyResults");
  if (resBox) resBox.style.display = "none";
  checkRoleEiuDepartmentVisibility("modal");
}

let modalRoleClientCompSearchTimer = null;
function searchModalRoleClientCompanyDebounced(query) {
  clearTimeout(modalRoleClientCompSearchTimer);
  const compInput = document.getElementById("modalRoleClientCompany");
  if (compInput) {
    compInput.dataset.companyId = "";
    compInput.dataset.companyName = "";
  }
  const resultsEl = document.getElementById("modalRoleClientCompanyResults");
  if (!resultsEl) return;
  checkRoleEiuDepartmentVisibility("modal");
  if (!query || query.trim().length < 2) {
    resultsEl.style.display = "none";
    return;
  }

  modalRoleClientCompSearchTimer = setTimeout(async () => {
    const token = getAdminToken();
    try {
      resultsEl.innerHTML = '<div style="padding:6px 10px; font-size:11px; color:#64748b;"><i class="fas fa-spinner fa-spin me-1"></i>Searching companies...</div>';
      resultsEl.style.display = "block";

      const res = await apiBearerGet(`/api/admin/pending-orgs?search_oce=${encodeURIComponent(query.trim())}`, token);
      const items = res.data || [];
      if (items.length === 0) {
        resultsEl.innerHTML = '<div style="padding:6px 10px; font-size:11px; color:#64748b;">No matching companies.</div>';
        return;
      }

      resultsEl.innerHTML = items.map(c => {
        const compName = c.company_name_vn || c.company_name_en || c.company_id;
        return `
        <div class="modal-role-company-option" style="padding: 6px 10px; border-bottom: 1px solid #f1f5f9; cursor: pointer; font-size: 11px;"
             onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'"
             data-company-id="${escapeHtml(c.company_id)}" data-company-name="${escapeHtml(compName)}">
          <b style="font-size:12px;">${escapeHtml(compName)}</b>
        </div>
      `;}).join("");
    } catch (e) {
      resultsEl.innerHTML = `<div style="padding:6px 10px; font-size:11px; color:#dc2626;">Error: ${escapeHtml(e.message)}</div>`;
    }
  }, 250);
}

async function saveModalUserRoles(btn) {
  const email = (document.getElementById("modalUserEmail")?.value || "").trim().toLowerCase();
  const msg = document.getElementById("modalRoleMsg");

  const selectedRoles = [];
  if (document.getElementById("modalChkRoleTrainee")?.checked) selectedRoles.push("trainee");
  if (document.getElementById("modalChkRoleClient")?.checked) selectedRoles.push("client");
  if (document.getElementById("modalChkRoleReport")?.checked) selectedRoles.push("report_viewer");
  if (document.getElementById("modalChkRolePdadmin")?.checked) selectedRoles.push("pdadmin");
  if (document.getElementById("modalChkRoleAdmin")?.checked) selectedRoles.push("admin");
  if (document.getElementById("modalChkRoleSuper")?.checked) selectedRoles.push("super_user");

  if (!email || !email.includes("@")) {
    msg.className = "empty warn";
    msg.innerText = "Email không hợp lệ.";
    msg.classList.remove("hidden");
    return;
  }

  if (selectedRoles.length === 0) {
    msg.className = "empty warn";
    msg.innerText = "Chọn ít nhất 1 vai trò.";
    msg.classList.remove("hidden");
    return;
  }

  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  if (email === currentAdminEmail && !selectedRoles.includes("admin") && !selectedRoles.includes("super_user")) {
    msg.className = "empty bad";
    msg.innerText = "Cannot remove or downgrade your own admin/super_user role.";
    msg.classList.remove("hidden");
    return;
  }

  let companyId = "";
  let companyName = "";
  let clientScope = null;

  if (selectedRoles.includes("client")) {
    const compInput = document.getElementById("modalRoleClientCompany");
    companyId = (compInput?.dataset?.companyId || compInput?.value || "").trim();
    companyName = (compInput?.dataset?.companyName || compInput?.value || "").trim();
    if (!companyId && email.endsWith("@eiu.edu.vn")) {
      companyId = "EIU";
      companyName = "Eastern International University";
    }
    const selectedTypes = getSelectedTypes("modalRoleType");
    const depts = getSelectedDepts("modalRoleClientDeptsContainer");

    if (companyId.toUpperCase() === "EIU" || companyName.includes("Eastern International")) {
      companyId = "EIU";
      companyName = "Eastern International University";
      clientScope = { traineeTypes: selectedTypes, traineeType: selectedTypes.length === 1 ? selectedTypes[0] : "all", departments: depts };
    } else {
      clientScope = { traineeTypes: selectedTypes.length > 0 ? selectedTypes : ["Industry"], traineeType: "Industry", departments: [] };
    }
  }

  const token = getAdminToken();
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";
  try {
    await apiBearerPost("/api/admin/roles", token, {
      email,
      roles: selectedRoles,
      companyId,
      companyName,
      clientScope
    });
    closeEditUserModal();
    loadRoles();
    const mainMsg = document.getElementById("roleAssignMsg");
    if (mainMsg) {
      mainMsg.className = "empty ok";
      mainMsg.innerText = `✓ Đã cập nhật thành công cho ${email}: [${selectedRoles.join(", ")}]`;
      mainMsg.classList.remove("hidden");
    }
  } catch (err) {
    msg.className = "empty bad";
    msg.innerText = err.message;
    msg.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

function checkRoleEmailDomain(input) {
  const email = (input.value || "").trim().toLowerCase();
  const warnEl = document.getElementById("roleEmailWarn");
  if (!warnEl) return;
  if (email.includes("@") && !email.endsWith("@eiu.edu.vn")) {
    warnEl.classList.remove("hidden");
  } else {
    warnEl.classList.add("hidden");
  }

  const chkClient = document.getElementById("chkRoleClient");
  if (chkClient?.checked) {
    const compInput = document.getElementById("roleClientCompany");
    if (email.endsWith("@eiu.edu.vn") && compInput && !compInput.value) {
      setRoleCompanyQuick("EIU", "Eastern International University");
    }
  }
}

async function assignRoles(btn) {
  const email = document.getElementById("roleEmail").value.trim().toLowerCase();
  const msg = document.getElementById("roleAssignMsg");

  const selectedRoles = [];
  if (document.getElementById("chkRoleTrainee")?.checked) selectedRoles.push("trainee");
  if (document.getElementById("chkRoleClient")?.checked) selectedRoles.push("client");
  if (document.getElementById("chkRoleReport")?.checked) selectedRoles.push("report_viewer");
  if (document.getElementById("chkRolePdadmin")?.checked) selectedRoles.push("pdadmin");
  if (document.getElementById("chkRoleAdmin")?.checked) selectedRoles.push("admin");
  if (document.getElementById("chkRoleSuper")?.checked) selectedRoles.push("super_user");

  if (!email || !email.includes("@")) {
    msg.className = "empty warn";
    msg.innerText = "Vui lòng nhập email hợp lệ.";
    msg.classList.remove("hidden");
    return;
  }

  if (selectedRoles.length === 0) {
    msg.className = "empty warn";
    msg.innerText = "Chọn ít nhất 1 vai trò.";
    msg.classList.remove("hidden");
    return;
  }

  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  if (email === currentAdminEmail && !selectedRoles.includes("admin") && !selectedRoles.includes("super_user")) {
    msg.className = "empty bad";
    msg.innerText = "Cannot remove or downgrade your own admin/super_user role.";
    msg.classList.remove("hidden");
    return;
  }

  let companyId = "";
  let companyName = "";
  let clientScope = null;

  if (selectedRoles.includes("client")) {
    const compInput = document.getElementById("roleClientCompany");
    companyId = (compInput?.dataset?.companyId || compInput?.value || "").trim();
    companyName = (compInput?.dataset?.companyName || compInput?.value || "").trim();
    if (!companyId && email.endsWith("@eiu.edu.vn")) {
      companyId = "EIU";
      companyName = "Eastern International University";
    }
    const selectedTypes = getSelectedTypes("roleType");
    const depts = getSelectedDepts("roleClientDeptsContainer");

    if (companyId.toUpperCase() === "EIU" || companyName.includes("Eastern International")) {
      companyId = "EIU";
      companyName = "Eastern International University";
      clientScope = { traineeTypes: selectedTypes, traineeType: selectedTypes.length === 1 ? selectedTypes[0] : "all", departments: depts };
    } else {
      clientScope = { traineeTypes: selectedTypes.length > 0 ? selectedTypes : ["Industry"], traineeType: "Industry", departments: [] };
    }
  }

  const token = getAdminToken();
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";
  try {
    const json = await apiBearerPost("/api/admin/roles", token, {
      email,
      roles: selectedRoles,
      companyId,
      companyName,
      clientScope
    });
    msg.className = "empty ok";
    msg.innerText = `✓ Phân quyền thành công: ${email} → [${selectedRoles.join(", ")}]${companyId ? ` (Org: ${companyId})` : ''}`;
    msg.classList.remove("hidden");
    loadRoles();
  } catch (err) {
    msg.className = "empty bad";
    msg.innerText = err.message;
    msg.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}

function copyUri(text, btn) {
  if (!navigator?.clipboard) return;
  navigator.clipboard.writeText(text);
  const originalHtml = btn.innerHTML;
  btn.classList.add("copied");
  btn.innerHTML = '<i class="fas fa-check me-1"></i>Copied!';
  setTimeout(() => {
    btn.classList.remove("copied");
    btn.innerHTML = originalHtml;
  }, 1600);
}

async function loadOAuthSettings() {
  const DEFAULT_GOOGLE_ID = "41484975128-tl3pd0s0njmrsob8msa83g94qt4mmanp.apps.googleusercontent.com";
  const DEFAULT_MS_ID = "8be420ab-0c92-48b9-bff7-efad4b537a64";

  // Pre-fill immediately with known defaults
  if (!document.getElementById("googleClientId").value) {
    document.getElementById("googleClientId").value = DEFAULT_GOOGLE_ID;
  }
  if (!document.getElementById("msClientId").value) {
    document.getElementById("msClientId").value = DEFAULT_MS_ID;
  }

  const token = getAdminToken();

  try {
    const json = await apiBearerGet("/api/admin/oauth-settings", token);
    const d = json.data || {};
    if (d.google) {
      document.getElementById("googleClientId").value = d.google.clientId || DEFAULT_GOOGLE_ID;
      document.getElementById("googleClientSecret").placeholder = d.google.clientSecretMasked || "••••••••";
      const gStatus = document.getElementById("googleOauthStatus");
      if (gStatus) {
        if (d.google.isConfigured) {
          gStatus.className = "badge bg-success";
          gStatus.innerHTML = '<i class="fas fa-check-circle me-1"></i>Active';
        } else if (d.google.clientId && !d.google.hasSecret) {
          gStatus.className = "badge bg-warning text-dark";
          gStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Secret Required';
        } else {
          gStatus.className = "badge bg-secondary";
          gStatus.innerHTML = '<i class="fas fa-circle-notch me-1"></i>Not Set';
        }
      }
    }
    if (d.microsoft) {
      document.getElementById("msClientId").value = d.microsoft.clientId || DEFAULT_MS_ID;
      document.getElementById("msClientSecret").placeholder = d.microsoft.clientSecretMasked || "••••••••";
      const msStatus = document.getElementById("msOauthStatus");
      if (msStatus) {
        if (d.microsoft.isConfigured) {
          msStatus.className = "badge bg-success";
          msStatus.innerHTML = '<i class="fas fa-check-circle me-1"></i>Active';
        } else if (d.microsoft.clientId && !d.microsoft.hasSecret) {
          msStatus.className = "badge bg-warning text-dark";
          msStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Secret Required';
        } else {
          msStatus.className = "badge bg-secondary";
          msStatus.innerHTML = '<i class="fas fa-circle-notch me-1"></i>Not Set';
        }
      }
    }
  } catch (err) {
    console.warn("loadOAuthSettings note:", err.message);
    const gStatus = document.getElementById("googleOauthStatus");
    if (gStatus) { gStatus.className = "badge bg-warning text-dark"; gStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Restricted / Unavailable'; }
    const msStatus = document.getElementById("msOauthStatus");
    if (msStatus) { msStatus.className = "badge bg-warning text-dark"; msStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Restricted / Unavailable'; }
  }
}

async function saveOAuthSettings(btn) {
  const token = getAdminToken();
  const msg = document.getElementById("oauthSaveMsg");
  const googleClientId = (document.getElementById("googleClientId")?.value || "").trim();
  const googleClientSecret = (document.getElementById("googleClientSecret")?.value || "").trim();
  const msClientId = (document.getElementById("msClientId")?.value || "").trim();
  const msClientSecret = (document.getElementById("msClientSecret")?.value || "").trim();

  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Saving...";
  try {
    const payload = { googleClientId, msClientId };
    if (googleClientSecret && !googleClientSecret.includes("••••")) {
      payload.googleClientSecret = googleClientSecret;
    }
    if (msClientSecret && !msClientSecret.includes("••••")) {
      payload.msClientSecret = msClientSecret;
    }
    const res = await apiBearerPost("/api/admin/oauth-settings", token, payload);
    msg.className = "empty ok";
    msg.innerText = "✓ OAuth settings saved successfully in database.";
    msg.classList.remove("hidden");
    loadOAuthSettings();
  } catch (err) {
    msg.className = "empty bad";
    msg.innerText = "Failed to save: " + err.message;
    msg.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}
function removeRole(email, btn) {
  if (btn.getAttribute("data-confirm") !== "true") {
    btn.setAttribute("data-confirm", "true");
    btn.innerText = "Confirm?";
    btn.style.background = "#be123c";
    setTimeout(() => {
      if (btn && btn.getAttribute("data-confirm") === "true") {
        btn.removeAttribute("data-confirm");
        btn.innerText = "Delete";
        btn.style.background = "";
      }
    }, 4000);
    return;
  }
  doRemoveRole(email, btn);
}
async function doRemoveRole(email, btn) {
  const currentAdminEmail = (localStorage.getItem("pdhub_admin_email") || "").trim().toLowerCase();
  if (String(email || "").trim().toLowerCase() === currentAdminEmail) {
    const mainMsg = document.getElementById("roleAssignMsg");
    if (mainMsg) {
      mainMsg.className = "empty bad";
      mainMsg.innerText = "Cannot delete your own admin role.";
      mainMsg.classList.remove("hidden");
    }
    return;
  }
  const token = getAdminToken();
  const old = btn.innerText;
  btn.disabled = true;
  btn.innerText = "...";
  try {
    await apiBearerDelete("/api/admin/roles", token, { email });
    loadRoles();
  } catch (err) {
    const mainMsg = document.getElementById("roleAssignMsg");
    if (mainMsg) {
      mainMsg.className = "empty bad";
      mainMsg.innerText = "Lỗi: " + err.message;
      mainMsg.classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.innerText = old;
  }
}
async function apiBearerRequest(url, method, token, body, retriedCookie = false) {
  const headers = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  const effectiveToken = retriedCookie ? "" : token;
  if (effectiveToken) headers.Authorization = "Bearer " + effectiveToken;
  const debugToken = getAdminDebugToken();
  if (debugToken) headers["x-debug-token"] = debugToken;
  const res = await fetch(url, {
    method,
    headers,
    credentials: "same-origin",
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  if (res.status === 401) {
    if (!retriedCookie && await canRecoverAdminCookie(Boolean(effectiveToken))) {
      return apiBearerRequest(url, method, "", body, true);
    }
    showLogin("Admin session expired. Please login again.", "warn");
    return logoutAdmin();
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success)
    throw new Error(json.error || "Request failed");
  return json;
}
async function apiBearerGet(url, token) {
  return apiBearerRequest(url, "GET", token);
}
async function apiBearerPost(url, token, body) {
  return apiBearerRequest(url, "POST", token, body);
}
async function apiBearerDelete(url, token, body) {
  return apiBearerRequest(url, "DELETE", token, body);
}
function render(data) {
  const summary = data.summary || {};
  const c = data.components || {};
  const genDate = new Date(data.generatedAt);
  const vnTimeStr = !isNaN(genDate.getTime())
    ? genDate.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) + " ICT"
    : (data.generatedAt || "unknown");
  const isStale = !isNaN(genDate.getTime()) && (Date.now() - genDate.getTime() > 15 * 60 * 1000);
  const checkTypeLabel = window.lastStatusIsDeep ? t("admin.status.mode_deep") : t("admin.status.mode_quick");

  const sumEl = document.getElementById("summary");
  if (sumEl) {
    sumEl.innerHTML = [
      metric(
        t("admin.status.overall"),
        summary.overall || "unknown",
        statusClass(summary.overall),
      ),
      metric(
        t("admin.status.otp_mode"),
        summary.otp || "unknown",
        summary.otp === "email" ? "ok" : "warn",
      ),
      metric(
        t("admin.status.gas1"),
        c.otp?.gas1Present ? t("admin.common.configured") : t("admin.common.not_configured"),
        c.otp?.gas1Present ? "ok" : "warn",
      ),
      metric(
        t("admin.status.gas2"),
        c.otp?.gas2Present ? t("admin.common.configured") : t("admin.common.not_configured"),
        c.otp?.gas2Present ? "ok" : "warn",
      ),
      metric(
        t("admin.status.brevo"),
        c.otp?.brevoApiKeyPresent ? t("admin.common.configured") : t("admin.common.not_configured"),
        c.otp?.brevoApiKeyPresent ? "ok" : "warn",
      ),
      metric(
        t("admin.status.keepalive"),
        c.otp?.keepaliveConfigured ? t("admin.common.configured") : t("admin.common.not_configured"),
        c.otp?.keepaliveConfigured ? "ok" : "warn",
      ),
      metric(
        t("admin.status.psql_tables"),
        String(summary.activePsqlTables ?? 0),
        "ok",
      ),
      metric(
        t("admin.status.gsheet_tables"),
        String(summary.activeGsheetTables ?? 0),
        "ok",
      ),
      metric(
        t("admin.status.access_24h"),
        summary.userAccessLast24h == null ? "—" : String(summary.userAccessLast24h),
        summary.userAccessLast24h == null ? "warn" : "ok",
      ),
      metric(
        t("admin.status.otp_sent_24h"),
        summary.otpEmailSentLast24h == null ? "—" : String(summary.otpEmailSentLast24h),
        summary.otpEmailSentLast24h == null ? "warn" : "ok",
      ),
      metric(
        t("admin.status.otp_verify_24h"),
        summary.otpVerifyLast24h == null ? "—" : String(summary.otpVerifyLast24h),
        summary.otpVerifyLast24h == null ? "warn" : "ok",
      ),
      metric(t("admin.status.auth_method"), data.environment?.authMethod || "unknown", "ok"),
      metric(t("admin.status.check_mode"), checkTypeLabel, "ok"),
      metric(t("admin.status.generated_ict"), vnTimeStr + (isStale ? " ⚠️ Stale" : ""), isStale ? "warn" : ""),
    ].join("");
  }

  const detEl = document.getElementById("details");
  if (detEl) {
    const cards = [
      component(t("admin.status.card_gsheets"), c.googleSheets),
      component(t("admin.status.card_otp"), c.otp),
      component(t("admin.status.card_postgres"), c.postgres),
      component(t("admin.status.card_sources"), c.sources),
    ];
    if (data.deepChecks) {
      cards.unshift(component(t("admin.status.card_deep"), data.deepChecks));
    }
    detEl.innerHTML = cards.join("");
  }
  renderTables(data.tables || []);
  renderLogs(data.logs || data.components?.logs || {});
  renderEmailOtpLogs(data.emailOtpLogs || []);
  const rawEl = document.getElementById("raw");
  if (rawEl) {
    rawEl.innerHTML =
      "<h2>Raw JSON</h2><pre>" +
      escapeHtml(JSON.stringify(data, null, 2)) +
      "</pre>";
  }
}
function metric(label, value, cls) {
  return `<div class="metric"><div class="label">${escapeHtml(label)}</div><div class="value ${cls || ""}">${escapeHtml(value)}</div></div>`;
}
function component(title, obj) {
  if (!obj || typeof obj !== "object") {
    return `<div class="card"><h2>${escapeHtml(title)}</h2><pre>${escapeHtml(JSON.stringify(obj || {}, null, 2))}</pre></div>`;
  }
  const entries = Object.entries(obj);
  const checklistHtml = entries.map(([key, val]) => {
    let badge = '';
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
      const label = val.length === 0 ? "None" : (val.length <= 5 ? val.map(v => escapeHtml(String(v))).join(", ") : `${val.length} items`);
      badge = `<span class="pill" style="background:#f8fafc;color:#475569;padding:3px 8px;border-radius:12px;font-size:12px;max-width:60%;text-align:right;">${label}</span>`;
    } else if (typeof val === "object" && "ok" in val) {
      const okBadge = val.ok === true
        ? `<span class="pill" style="background:#ecfdf5;color:#047857;padding:3px 8px;border-radius:12px;font-size:12px;">OK${val.durationMs != null ? ` (${val.durationMs}ms)` : ""}</span>`
        : val.skipped
          ? `<span class="pill" style="background:#f1f5f9;color:#64748b;padding:3px 8px;border-radius:12px;font-size:12px;">Skipped</span>`
          : `<span class="pill" style="background:#fff1f2;color:#be123c;padding:3px 8px;border-radius:12px;font-size:12px;">Failed: ${escapeHtml(val.error || "error")}</span>`;
      badge = okBadge;
    } else {
      badge = `<span class="pill" style="background:#f8fafc;color:#475569;padding:3px 8px;border-radius:12px;font-size:12px;">[Object]</span>`;
    }
    return `<div style="display:flex; justify-content:space-between; align-items:center; padding:6px 0; border-bottom:1px solid rgba(0,0,0,0.05); font-size:13px;">
      <span style="font-weight:500;">${escapeHtml(key)}</span>
      ${badge}
    </div>`;
  }).join("");

  return `<div class="card">
    <h2>${escapeHtml(title)}</h2>
    <div style="margin: 10px 0;">${checklistHtml}</div>
    <details style="margin-top:8px;">
      <summary class="small muted" style="cursor:pointer;"><b>View raw JSON</b></summary>
      <pre style="margin-top:6px; font-size:11px;">${escapeHtml(JSON.stringify(obj, null, 2))}</pre>
    </details>
  </div>`;
}
let cachedRecentLogs = [];
function renderLogs(logs) {
  const sum = logs.summary || {};
  const d1 = sum.last24h || {};
  const d7 = sum.last7d || {};
  const logSummaryEl = document.getElementById("logSummary");
  if (logSummaryEl) {
    logSummaryEl.innerHTML = [
      metric(
        "Log rows",
        String(logs.totalRows ?? 0),
        logs.configured === false ? "warn" : "ok",
      ),
      metric("Access 24h", String(d1.userAccess ?? 0), "ok"),
      metric("Trainee Login 24h", String(d1.traineeLoginOk ?? 0), "ok"),
      metric("Client Login 24h", String(d1.clientLoginOk ?? 0), "ok"),
      metric("Admin Login 24h", String(d1.adminLoginOk ?? 0), "ok"),
      metric("Course Reg 24h", String(d1.courseRegistered ?? 0), "ok"),
      metric("Check-in 24h", String(d1.checkinOk ?? 0), "ok"),
      metric("OTP sent 24h", String(d1.otpSendOk ?? 0), "ok"),
      metric(
        "OTP sent fail 24h",
        String(d1.otpSendFailed ?? 0),
        (d1.otpSendFailed || 0) > 0 ? "warn" : "ok",
      ),
      metric("OTP verified 24h", String(d1.otpVerifyOk ?? 0), "ok"),
    ].join("");
  }
  const pages = sum.byPageLast7d || [];
  const logPagesEl = document.getElementById("logPages");
  if (logPagesEl) {
    logPagesEl.innerHTML = pages.length
      ? renderSmallTable(
          ["Page", "Count"],
          pages.map((p) => [p.name, p.count]),
        )
      : '<div class="empty">No page access logged yet.</div>';
  }
  
  cachedRecentLogs = logs.recent || [];
  filterAndRenderRecentLogs();
}

function filterAndRenderRecentLogs() {
  const scopeFilter = (document.getElementById("logScopeFilter")?.value || "").toLowerCase().trim();
  const search = (document.getElementById("logSearchInput")?.value || "").toLowerCase().trim();

  let filtered = cachedRecentLogs;
  if (scopeFilter) {
    filtered = filtered.filter((r) => {
      const sc = String(r.scope || "").toLowerCase();
      return sc === scopeFilter || (scopeFilter === "system" && (sc === "system" || sc === "portal" || sc === "report"));
    });
  }
  if (search) {
    filtered = filtered.filter((r) => {
      return (
        String(r.email || "").toLowerCase().includes(search) ||
        String(r.event || "").toLowerCase().includes(search) ||
        String(r.detail || "").toLowerCase().includes(search) ||
        String(r.ip || "").toLowerCase().includes(search) ||
        String(r.path || "").toLowerCase().includes(search)
      );
    });
  }

  const container = document.getElementById("logRecent");
  if (!container) return;
  if (!filtered.length) {
    container.innerHTML = '<div class="empty">No matching operational logs found.</div>';
    return;
  }

  const headers = ["Time (ICT)", "Event Group", "Event", "Email", "Status", "IP", "Provider", "Detail"];
  const rows = filtered.slice(0, 50).map((r) => {
    const emailHtml = r.email ? escapeHtml(r.email) : '<span style="color:#94a3b8; font-style:italic;">(Guest/System)</span>';
    const scopeBadge = `<span class="pill" style="background:#f1f5f9; color:#475569; padding:2px 8px; border-radius:12px; font-size:11px; font-weight:600;">${escapeHtml(r.scope || 'general')}</span>`;
    const statusBadge = boolish(r.success)
      ? '<span style="color:#16a34a; font-weight:600; font-size:12px;">OK</span>'
      : '<span style="color:#dc2626; font-weight:600; font-size:12px;">FAIL</span>';
    const ipVal = r.ip ? `<span style="font-family:monospace; font-size:11px;">${escapeHtml(r.ip)}</span>` : '<span style="color:#cbd5e1;">-</span>';
    const providerVal = r.provider ? escapeHtml(r.provider) : '<span style="color:#cbd5e1;">-</span>';
    
    let detailFormatted = escapeHtml(r.detail || "");
    if (detailFormatted.length > 80) {
      detailFormatted = `<span title="${escapeHtml(r.detail)}" style="cursor:help;">${detailFormatted.slice(0, 80)}...</span>`;
    }

    return [
      `<span style="white-space:nowrap; font-size:12px;">${formatTime(r.timestamp)}</span>`,
      scopeBadge,
      `<b>${escapeHtml(r.event)}</b>`,
      emailHtml,
      statusBadge,
      ipVal,
      providerVal,
      `<span style="font-size:12px; word-break:break-word;">${detailFormatted}</span>`
    ];
  });

  container.innerHTML = `<table><thead><tr>${headers.map(h => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function renderEmailOtpLogs(logs) {
  const logEmailOtpEl = document.getElementById("logEmailOtp");
  if (!logEmailOtpEl) return;
  logEmailOtpEl.innerHTML =
    logs && logs.length
      ? renderSmallTable(
          ["Time (ICT)", "App", "Email", "OTP", "Service", "Status", "Detail"],
          logs
            .slice(0, 30)
            .map((r) => [
              formatTime(r.timestamp),
              r.app,
              r.user_email,
              r.otp ? "••••••" : "-",
              r.sending_service,
              r.status,
              r.detail,
            ]),
        )
      : '<div class="empty">No recent email OTP logs yet.</div>';
}
function renderSmallTable(headers, rows) {
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function formatTime(value) {
  const d = new Date(value);
  return Number.isFinite(d.getTime())
    ? d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour12: false })
    : String(value || "");
}
function boolish(v) {
  if (typeof v === "boolean") return v;
  return ["true", "1", "yes", "ok", "success"].includes(
    String(v ?? "").trim().toLowerCase(),
  );
}

function renderTables(tables) {
  const tablesEl = document.getElementById("tables");
  if (!tablesEl) return;
  const rows = tables
    .map(
      (t) =>
        `<tr><td><b>${escapeHtml(t.tableKey)}</b></td><td>${escapeHtml(t.source)}</td><td>${escapeHtml(t.gsheetName || "—")}</td><td>${escapeHtml(t.psqlName || "—")}</td></tr>`,
    )
    .join("");
  tablesEl.innerHTML =
    `<h2>${escapeHtml(t("admin.status.table_sources"))}</h2><div style="overflow-x:auto;"><table><thead><tr><th>Key</th><th>Source</th><th>GSheet</th><th>PSQL</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function statusClass(v) {
  return v === "ok" ? "ok" : v === "degraded" ? "warn" : "bad";
}


let adminOtpTimer;
function startAdminOtpTimer(sec = 60) {
  const btn = document.getElementById("adminResendOtpBtn");
  if (!btn) return;
  clearInterval(adminOtpTimer);
  btn.disabled = true;
  let t = sec;
  btn.innerText = `Resend OTP in ${t}s`;
  adminOtpTimer = setInterval(() => {
    t--;
    if (t <= 0) {
      clearInterval(adminOtpTimer);
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    } else {
      btn.innerText = `Resend OTP in ${t}s`;
    }
  }, 1000);
}
function resendAdminOtp() {
  const email = document
    .getElementById("adminEmail")
    .value.trim()
    .toLowerCase();
  if (!email) return showLogin("Please enter an admin email.", "warn");
  const btn = document.getElementById("adminResendOtpBtn");
  btn.disabled = true;
  btn.innerText = "Sending...";
  api("/api/admin/auth/send-otp", { method: "POST", body: { email } })
    .then(() => {
      showLogin("OTP resent. Check your email.", "ok");
      startAdminOtpTimer();
    })
    .catch((err) => {
      showLogin(err.message || "Failed to resend OTP.", "bad");
      btn.disabled = false;
      btn.innerText = "Resend OTP";
    });
}

// ---- Pending Orgs & Batch Reassign Tab ----
let currentPendingView = "pending"; // 'pending' | 'all_trainees'
let pendingOrgsSort  = "created_at";
let pendingOrgsOrder = "desc";
let cachedPendingOrgsRows = [];
let cachedUsedTraineeOrgs = [];

function switchPendingOrgsView(view) {
  currentPendingView = view;
  const btnQueue = document.getElementById("btnViewPendingQueue");
  const btnAll = document.getElementById("btnViewAllTraineeOrgs");
  const searchBox = document.getElementById("usedOrgSearchBox");
  const sortBar = document.getElementById("pendingOrgsSortBar");

  if (view === "pending") {
    if (btnQueue) { btnQueue.className = "primary"; }
    if (btnAll) { btnAll.className = "light"; }
    if (searchBox) { searchBox.classList.add("hidden"); }
    if (sortBar) { sortBar.classList.remove("hidden"); }
    loadPendingOrgs();
  } else {
    if (btnQueue) { btnQueue.className = "light"; }
    if (btnAll) { btnAll.className = "primary"; }
    if (searchBox) { searchBox.classList.remove("hidden"); }
    if (sortBar) { sortBar.classList.add("hidden"); }
    loadAllUsedTraineeOrgs();
  }
}

function refreshCurrentPendingView() {
  if (currentPendingView === "pending") {
    loadPendingOrgs();
  } else {
    loadAllUsedTraineeOrgs();
  }
}

function setPendingOrgsSort(col) {
  if (pendingOrgsSort === col) {
    pendingOrgsOrder = pendingOrgsOrder === "asc" ? "desc" : "asc";
  } else {
    pendingOrgsSort  = col;
    pendingOrgsOrder = col === "created_at" ? "desc" : "asc";
  }
  if (currentPendingView === "pending") {
    loadPendingOrgs();
  }
}

let traineeUsedOrgSearchTimer = null;
function debounceTraineeUsedOrgSearch() {
  clearTimeout(traineeUsedOrgSearchTimer);
  traineeUsedOrgSearchTimer = setTimeout(() => {
    loadAllUsedTraineeOrgs();
  }, 300);
}

async function loadAllUsedTraineeOrgs() {
  const token = getAdminToken();

  const tableEl   = document.getElementById("pendingOrgsTable");
  const summaryEl = document.getElementById("pendingOrgsSummary");
  if (tableEl) tableEl.innerHTML = '<div class="empty muted">Loading all organizations used by trainees...</div>';

  const q = (document.getElementById("traineeUsedOrgSearchInput")?.value || "").trim();
  try {
    const url = `/api/admin/pending-orgs?view=trainee_orgs&search=${encodeURIComponent(q)}`;
    const json = await apiBearerGet(url, token);
    const rows = json.data || [];
    cachedUsedTraineeOrgs = rows;

    const totalUniqueOrgs = rows.length;
    const totalTrainees = rows.reduce((sum, r) => sum + (r.traineeCount || 0), 0);
    const pendingCount = rows.filter(r => r.isPendingOrg).length;
    const officialCount = rows.filter(r => r.isOfficialOce).length;
    const customCount = rows.filter(r => !r.isPendingOrg && !r.isOfficialOce).length;

    if (summaryEl) {
      summaryEl.innerHTML = [
        metric("Unique Org IDs Used", String(totalUniqueOrgs), "ok"),
        metric("Total Trainees Mapped", String(totalTrainees), "ok"),
        metric("Official OCE", String(officialCount), "ok"),
        metric("Unverified / Pending (pd_*)", String(pendingCount), pendingCount > 0 ? "warn" : ""),
        metric("Custom / Raw Orgs", String(customCount), customCount > 0 ? "bad" : ""),
      ].join("");
    }

    if (!rows.length) {
      tableEl.innerHTML = '<div class="empty ok"><i class="fas fa-check-circle me-1"></i>No organizations found matching search.</div>';
      return;
    }

    const headerCells = [
      `<th># Organization ID</th>`,
      `<th>Organization Name (trainee profile)</th>`,
      `<th>Type / OCE Status</th>`,
      `<th>How Many & Who (Trainees)</th>`,
      `<th>Action</th>`,
    ].join("");

    const bodyRows = rows.map((r, i) => {
      let statusPill = "";
      if (r.isOfficialOce) {
        statusPill = `<span class="badge bg-success"><i class="fas fa-check me-1"></i>Official OCE (${escapeHtml(r.oceId)})</span>`;
      } else if (r.isPendingOrg) {
        statusPill = `<span class="badge bg-warning text-dark"><i class="fas fa-clock me-1"></i>Pending pd_* (${escapeHtml(r.pendingStatus || 'pending')})</span>`;
      } else {
        statusPill = `<span class="badge bg-danger"><i class="fas fa-exclamation-triangle me-1"></i>Custom / Non-OCE</span>`;
      }

      const traineesCount = r.traineeCount || 0;
      const traineesList = r.trainees || [];
      const previewNames = traineesList.slice(0, 2).map(t => escapeHtml(t.fullName)).join(", ") + (traineesCount > 2 ? ` +${traineesCount - 2}` : "");

      return `<tr>
        <td><code class="small fw-bold">${escapeHtml(r.orgId)}</code></td>
        <td><b>${escapeHtml(r.orgName)}</b></td>
        <td>${statusPill}</td>
        <td>
          <span class="badge ${traineesCount > 0 ? 'bg-primary' : 'bg-secondary'}" style="cursor:pointer;" onclick="openBatchReassignModal(${i}, 'used_org')">
            👥 ${traineesCount} trainee(s)
          </span>
          <span class="muted small" style="margin-left:6px; font-size:11px;">${previewNames}</span>
        </td>
        <td>
          <button class="primary" style="padding: 4px 10px; font-size: 11px; border-radius: 4px;" onclick="openBatchReassignModal(${i}, 'used_org')">
            <i class="fas fa-exchange-alt me-1"></i>Reassign / Fix
          </button>
        </td>
      </tr>`;
    }).join("");

    tableEl.innerHTML = `<table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>`;
  } catch (err) {
    if (tableEl) tableEl.innerHTML = `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

async function loadPendingOrgs() {
  const token = getAdminToken();

  const tableEl   = document.getElementById("pendingOrgsTable");
  const summaryEl = document.getElementById("pendingOrgsSummary");
  if (tableEl) tableEl.innerHTML = '<div class="empty muted">Loading...</div>';

  // Update sort button visual state
  for (const col of ["name", "created_at", "status"]) {
    const btn = document.getElementById("sortPendingOrgs_" + col);
    if (!btn) continue;
    const isActive = col === pendingOrgsSort;
    btn.style.background = isActive ? "linear-gradient(135deg, var(--c-navy), var(--c-deep-navy))" : "";
    btn.style.color = isActive ? "#fff" : "";
    btn.title = isActive ? (pendingOrgsOrder === "asc" ? "? Ascending" : "? Descending") : "";
  }

  try {
    const url = `/api/admin/pending-orgs?sort=${encodeURIComponent(pendingOrgsSort)}&order=${encodeURIComponent(pendingOrgsOrder)}`;
    const json = await apiBearerGet(url, token);
    const rows = json.data || [];
    cachedPendingOrgsRows = rows;

    // Summary metrics
    const total      = rows.length;
    const oceUpdated = rows.filter(r => r.resolved_status === "OCE List Updated").length;
    const unverified = rows.filter(r => r.resolved_status === "Unverified").length;
    const verified   = rows.filter(r => r.resolved_status === "Verified").length;
    const removed    = rows.filter(r => r.resolved_status === "Removed").length;
    const totalTraineesUsingPending = rows.reduce((sum, r) => sum + (r.trainee_count || 0), 0);

    if (summaryEl) {
      summaryEl.innerHTML = [
        metric("Total pending orgs", String(total),      "ok"),
        metric("Trainees Waiting",   String(totalTraineesUsingPending), totalTraineesUsingPending > 0 ? "warn" : "ok"),
        metric("OCE List Updated",   String(oceUpdated), oceUpdated > 0 ? "ok" : ""),
        metric("Unverified",         String(unverified), unverified > 0 ? "warn" : ""),
        metric("Verified",           String(verified),   "ok"),
        metric("Removed",            String(removed),    removed > 0 ? "bad" : ""),
      ].join("");
    }

    if (!rows.length) {
      tableEl.innerHTML = '<div class="empty ok"><i class="fas fa-check-circle me-1"></i>No pending organizations submitted yet.</div>';
      return;
    }

    const arrowFor = (col) => pendingOrgsSort === col ? (pendingOrgsOrder === "asc" ? " ▲" : " ▼") : "";

    const headerCells = [
      `<th style="cursor:pointer" onclick="setPendingOrgsSort('name')">#&nbsp; Company VN${arrowFor("name")}</th>`,
      `<th>Company EN</th>`,
      `<th>PD ID</th>`,
      `<th>Trainees (How Many & Who)</th>`,
      `<th>Submitted by</th>`,
      `<th style="cursor:pointer" onclick="setPendingOrgsSort('created_at')">Date Submitted${arrowFor("created_at")}</th>`,
      `<th style="cursor:pointer" onclick="setPendingOrgsSort('status')">Status${arrowFor("status")}</th>`,
      `<th>Action</th>`,
    ].join("");

    const bodyRows = rows.map((r, i) => {
      const statusBadge = renderPendingOrgStatus(r.resolved_status);
      let actionHtml = "";
      if (r.resolved_status === "OCE List Updated") {
        actionHtml = `<span class="badge bg-light text-muted" title="Linked to OCE list"><i class="fas fa-lock me-1"></i>Locked</span>`;
      } else {
        actionHtml = `
          <div style="display:flex; gap:4px;">
            <button class="primary" style="padding: 3px 8px; font-size: 11px; border-radius: 4px;" onclick="openBatchReassignModal(${i}, 'pending')" title="Reassign all trainees to official company">
              <i class="fas fa-exchange-alt me-1"></i>Reassign (${r.trainee_count || 0})
            </button>
            <button class="light btn-edit-pending-org" style="padding: 3px 8px; font-size: 11px; border-radius: 4px;"
              data-pd-id="${escapeHtml(r.pd_id)}"
              data-name-vn="${escapeHtml(r.name || "")}"
              data-name-en="${escapeHtml(r.name_en || "")}"
              data-status="${escapeHtml(r.status || "pending")}">
              <i class="fas fa-edit me-1"></i>Edit
            </button>
          </div>
        `;
      }

      const traineesCount = r.trainee_count || 0;
      const traineesList = r.trainees || [];
      const previewNames = traineesList.slice(0, 2).map(t => escapeHtml(t.fullName)).join(", ") + (traineesCount > 2 ? ` +${traineesCount - 2}` : "");

      return `<tr>
        <td><b>${i + 1}</b>&nbsp; ${escapeHtml(r.name)}</td>
        <td>${escapeHtml(r.name_en || "-")}</td>
        <td><code class="small">${escapeHtml(r.pd_id)}</code></td>
        <td>
          <span class="badge ${traineesCount > 0 ? 'bg-primary' : 'bg-secondary'}" style="cursor:pointer;" onclick="openBatchReassignModal(${i}, 'pending')">
            👥 ${traineesCount} trainee(s)
          </span>
          <span class="muted small" style="margin-left:6px; font-size:11px;">${previewNames}</span>
        </td>
        <td class="muted small">${escapeHtml(r.submitted_by || "-")}</td>
        <td class="muted small">${formatTime(r.created_at)}</td>
        <td>${statusBadge}</td>
        <td>${actionHtml}</td>
      </tr>`;
    }).join("");

    tableEl.innerHTML = `<table>
      <thead><tr>${headerCells}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>`;

  } catch (err) {
    if (tableEl) tableEl.innerHTML = `<div class="empty bad">${escapeHtml(err.message)}</div>`;
  }
}

// --- BATCH REASSIGNMENT LOGIC ---
let activeReassignContext = null;

function openBatchReassignModal(index, sourceView) {
  let rowData = null;
  if (sourceView === "pending") {
    rowData = cachedPendingOrgsRows[index];
    if (!rowData) return;
    activeReassignContext = {
      sourceOrgId: rowData.pd_id,
      sourceOrgName: rowData.name,
      pendingPdId: rowData.pd_id,
      trainees: rowData.trainees || []
    };
  } else {
    rowData = cachedUsedTraineeOrgs[index];
    if (!rowData) return;
    activeReassignContext = {
      sourceOrgId: rowData.orgId,
      sourceOrgName: rowData.orgName,
      pendingPdId: rowData.isPendingOrg ? rowData.orgId : "",
      trainees: rowData.trainees || []
    };
  }

  document.getElementById("reassignSourceOrgId").innerText = activeReassignContext.sourceOrgId;
  document.getElementById("reassignSourceOrgName").innerText = activeReassignContext.sourceOrgName;
  document.getElementById("reassignSourceTraineeCount").innerText = `${activeReassignContext.trainees.length} Trainees`;

  // Render trainee list with checkboxes
  const listEl = document.getElementById("reassignTraineesList");
  if (activeReassignContext.trainees.length === 0) {
    listEl.innerHTML = `<div class="text-muted p-2 small">Không có học viên nào đang liên kết với mã công ty này.</div>`;
  } else {
    listEl.innerHTML = activeReassignContext.trainees.map((t, idx) => `
      <div style="display:flex; justify-content:space-between; align-items:center; padding: 4px 6px; border-bottom: 1px solid #f1f5f9; font-size:12px;">
        <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
          <input type="checkbox" class="chk-reassign-trainee" value="${escapeHtml(t.email)}" checked onchange="updateReassignSelectedCount()" />
          <b>${escapeHtml(t.fullName)}</b> (${escapeHtml(t.email)})
        </label>
        <span class="muted small">${escapeHtml(t.position || t.phone || "")}</span>
      </div>
    `).join("");
  }

  document.getElementById("reassignSelectAllTrainees").checked = true;
  updateReassignSelectedCount();
  clearSelectedTargetCompany();

  const errEl = document.getElementById("batchReassignError");
  if (errEl) { errEl.innerText = ""; errEl.classList.add("hidden"); }

  document.getElementById("batchReassignOrgModal").classList.remove("hidden");
}

function closeBatchReassignModal() {
  document.getElementById("batchReassignOrgModal").classList.add("hidden");
  activeReassignContext = null;
}

function toggleSelectAllReassignTrainees(checked) {
  document.querySelectorAll(".chk-reassign-trainee").forEach(chk => {
    chk.checked = checked;
  });
  updateReassignSelectedCount();
}

function updateReassignSelectedCount() {
  const count = document.querySelectorAll(".chk-reassign-trainee:checked").length;
  document.getElementById("reassignSelectedCount").innerText = count;
}

let searchTargetCompanyTimer = null;
function searchTargetCompanyDebounced(query) {
  clearTimeout(searchTargetCompanyTimer);
  const resultsEl = document.getElementById("targetCompanySearchResults");
  if (!query || query.trim().length < 2) {
    resultsEl.style.display = "none";
    return;
  }

  searchTargetCompanyTimer = setTimeout(async () => {
    const token = getAdminToken();
    try {
      resultsEl.innerHTML = '<div style="padding:8px; font-size:12px; color:#64748b;"><i class="fas fa-spinner fa-spin me-1"></i>Searching official OCE list...</div>';
      resultsEl.style.display = "block";

      const res = await apiBearerGet(`/api/admin/pending-orgs?search_oce=${encodeURIComponent(query.trim())}`, token);
      const items = res.data || [];
      if (items.length === 0) {
        resultsEl.innerHTML = '<div style="padding:8px; font-size:12px; color:#64748b;">No matching official companies found.</div>';
        return;
      }

      resultsEl.innerHTML = items.map(c => `
        <div class="target-company-option" style="padding: 8px 10px; border-bottom: 1px solid #f1f5f9; cursor: pointer; font-size: 12px;"
             onmouseover="this.style.background='#f8fafc'" onmouseout="this.style.background='#fff'"
             data-company-id="${escapeHtml(c.company_id)}" data-company-name="${escapeHtml(c.company_name_vn || c.company_name_en || c.company_id)}">
          <div style="font-weight:600; color:#003087;">[${escapeHtml(c.company_id)}] ${escapeHtml(c.company_name_vn)}</div>
          ${c.company_name_en ? `<div style="font-size:11px; color:#64748b;">${escapeHtml(c.company_name_en)}</div>` : ''}
          ${c.tax_code ? `<div style="font-size:11px; color:#94a3b8;">Tax code: ${escapeHtml(c.tax_code)}</div>` : ''}
        </div>
      `).join("");
    } catch (e) {
      resultsEl.innerHTML = `<div style="padding:8px; font-size:12px; color:#dc2626;">Error: ${escapeHtml(e.message)}</div>`;
    }
  }, 250);
}

function selectTargetCompany(companyId, companyName) {
  document.getElementById("selectedTargetCompanyIdHidden").value = companyId;
  document.getElementById("selectedTargetCompanyNameHidden").value = companyName;

  document.getElementById("selectedTargetCompanyId").innerText = companyId;
  document.getElementById("selectedTargetCompanyName").innerText = companyName;

  document.getElementById("selectedTargetCompanyDisplay").classList.remove("hidden");
  document.getElementById("targetCompanySearchResults").style.display = "none";
  document.getElementById("targetCompanySearchInput").value = "";
}

function clearSelectedTargetCompany() {
  document.getElementById("selectedTargetCompanyIdHidden").value = "";
  document.getElementById("selectedTargetCompanyNameHidden").value = "";
  document.getElementById("selectedTargetCompanyDisplay").classList.add("hidden");
  document.getElementById("targetCompanySearchInput").value = "";
  document.getElementById("targetCompanySearchResults").style.display = "none";
}

async function executeBatchReassignment() {
  if (!activeReassignContext) return;
  const targetCompanyId = document.getElementById("selectedTargetCompanyIdHidden").value.trim();
  const targetCompanyName = document.getElementById("selectedTargetCompanyNameHidden").value.trim();
  const errEl = document.getElementById("batchReassignError");

  if (!targetCompanyId) {
    errEl.innerText = "Vui lòng tìm và chọn một công ty chính thức từ danh sách OCE.";
    errEl.classList.remove("hidden");
    return;
  }

  const selectedEmails = [];
  document.querySelectorAll(".chk-reassign-trainee:checked").forEach(chk => {
    selectedEmails.push(chk.value);
  });

  if (selectedEmails.length === 0) {
    errEl.innerText = "Vui lòng chọn ít nhất 1 học viên để cập nhật.";
    errEl.classList.remove("hidden");
    return;
  }

  const token = getAdminToken();

  const btn = document.getElementById("btnExecuteBatchReassign");
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i> Đang cập nhật...';

  try {
    const payload = {
      action: "batch_reassign",
      sourceOrgId: activeReassignContext.sourceOrgId,
      sourceOrgName: activeReassignContext.sourceOrgName,
      traineeEmails: selectedEmails,
      targetCompanyId,
      targetCompanyName,
      pendingPdId: activeReassignContext.pendingPdId
    };

    const res = await apiBearerPost("/api/admin/pending-orgs", token, payload);
    closeBatchReassignModal();
    showMessage(res.message || "Cập nhật thành công!", "ok");

    if (currentPendingView === "pending") {
      loadPendingOrgs();
    } else {
      loadAllUsedTraineeOrgs();
    }
  } catch (err) {
    errEl.innerText = err.message || String(err);
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-check-circle me-1"></i> Cập Nhật Hàng Loạt / Batch Update';
  }
}

function renderPendingOrgStatus(status) {
  if (status === "OCE List Updated") {
    return '<span class="badge bg-success"><i class="fas fa-check-circle me-1"></i>OCE List Updated</span>';
  }
  if (status === "Verified") {
    return '<span class="badge bg-primary"><i class="fas fa-shield-alt me-1"></i>Verified</span>';
  }
  if (status === "Unverified" || status === "pending") {
    return '<span class="badge bg-warning">Unverified</span>';
  }
  if (status === "Removed" || status === "removed") {
    return '<span class="badge bg-danger"><i class="fas fa-times-circle me-1"></i>Removed</span>';
  }
  return `<span class="badge bg-secondary">${escapeHtml(status)}</span>`;
}

function openEditPendingOrg(pdId, nameVn, nameEn, status) {
  document.getElementById("editPendingOrgId").value = pdId;
  document.getElementById("editPendingOrgIdDisplay").value = pdId;
  document.getElementById("editPendingOrgNameVn").value = nameVn || "";
  document.getElementById("editPendingOrgNameEn").value = nameEn || "";

  let normalizedStatus = (status || "pending").toLowerCase();
  if (normalizedStatus === "unverified") normalizedStatus = "pending";
  document.getElementById("editPendingOrgStatus").value = normalizedStatus;

  const errEl = document.getElementById("editPendingOrgError");
  if (errEl) {
    errEl.innerText = "";
    errEl.style.display = "none";
  }
  document.getElementById("editPendingOrgModal").classList.remove("hidden");
}

function closeEditPendingOrg() {
  document.getElementById("editPendingOrgModal").classList.add("hidden");
}

async function submitEditPendingOrg() {
  const token = getAdminToken();

  const pd_id = document.getElementById("editPendingOrgId").value.trim();
  const name = document.getElementById("editPendingOrgNameVn").value.trim();
  const name_en = document.getElementById("editPendingOrgNameEn").value.trim();
  const status = document.getElementById("editPendingOrgStatus").value;
  const errEl = document.getElementById("editPendingOrgError");
  const btn = document.getElementById("savePendingOrgBtn");

  if (!name) {
    if (errEl) {
      errEl.innerText = "Company VN cannot be empty.";
      errEl.style.display = "block";
    }
    return;
  }

  btn.disabled = true;
  btn.innerText = "Saving...";

  try {
    await apiBearerPost("/api/admin/pending-orgs", token, { pd_id, name, name_en, status });
    closeEditPendingOrg();
    await loadPendingOrgs();
  } catch (err) {
    if (errEl) {
      errEl.innerText = err.message || String(err);
      errEl.style.display = "block";
    }
  } finally {
    btn.disabled = false;
    btn.innerText = "Save Changes";
  }
}
// ---- End Pending Orgs Tab ----

// ---- RBAC Permissions Tab ----
const RBAC_CAPABILITY_LABELS = [
  { key: "classroom_view_export", i18nKey: "admin.rbac.cap_view_export" },
  { key: "classroom_profile_register", i18nKey: "admin.rbac.cap_profile_register" },
  { key: "classroom_checkin_reminder", i18nKey: "admin.rbac.cap_checkin_reminder" },
  { key: "assign_business_roles", i18nKey: "admin.rbac.cap_assign_roles" },
];

async function loadRbacPolicy() {
  const tbody = document.getElementById("rbacMatrixBody");
  const msg = document.getElementById("rbacStatusMsg");
  if (!tbody) return;
  if (msg) msg.classList.add("hidden");

  try {
    const token = getAdminToken();
    const debugToken = getAdminDebugToken();
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    if (debugToken) headers["x-debug-token"] = debugToken;
    const res = await fetch("/api/admin/rbac", {
      credentials: "same-origin",
      headers,
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to load RBAC policy.");

    const policy = json.data?.policy || {};
    tbody.innerHTML = RBAC_CAPABILITY_LABELS.map((cap) => {
      const cells = ["pdadmin", "report_viewer", "client"].map((role) => {
        const checked = policy[role]?.[cap.key] === true ? "checked" : "";
        return `<td style="padding: 10px 12px; text-align: center;">
          <input type="checkbox" class="rbac-toggle" data-role="${role}" data-key="${cap.key}" ${checked} aria-label="${role} ${cap.key}" />
        </td>`;
      }).join("");

      return `<tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px;">
          <div style="font-weight: 600; color: #0f172a;">${escapeHtml(t(cap.i18nKey))}</div>
          <div class="small muted"><code>${escapeHtml(cap.key)}</code></div>
        </td>
        <td style="padding: 10px 12px; text-align: center;">
          <span class="pill" style="background:#dcfce7;color:#166534;">${escapeHtml(t("admin.rbac.always_on"))}</span>
        </td>
        ${cells}
      </tr>`;
    }).join("");
  } catch (err) {
    if (msg) {
      msg.className = "empty bad";
      msg.innerText = err?.message || String(err);
      msg.classList.remove("hidden");
    }
  }
}

async function saveRbacPolicyAdmin(btn) {
  const msg = document.getElementById("rbacStatusMsg");
  const toggles = document.querySelectorAll(".rbac-toggle");
  const policy = { pdadmin: {}, report_viewer: {}, client: {} };
  toggles.forEach((el) => {
    const role = el.dataset.role;
    const key = el.dataset.key;
    if (role && key && policy[role]) {
      policy[role][key] = Boolean(el.checked);
    }
  });

  if (btn) btn.disabled = true;
  try {
    const token = getAdminToken();
    const debugToken = getAdminDebugToken();
    const res = await fetch("/api/admin/rbac", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(debugToken ? { "x-debug-token": debugToken } : {}),
      },
      body: JSON.stringify({ policy }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json?.error || "Failed to save RBAC policy.");
    if (msg) {
      msg.className = "empty ok";
      msg.innerText = "RBAC policy saved successfully.";
      msg.classList.remove("hidden");
    }
  } catch (err) {
    if (msg) {
      msg.className = "empty bad";
      msg.innerText = err?.message || String(err);
      msg.classList.remove("hidden");
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}
// ---- End RBAC Permissions Tab ----

function startAdminApp() {
  boot();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", startAdminApp, { once: true });
} else {
  startAdminApp();
}

setupModalEscape(document.getElementById("editUserRoleModal"), closeEditUserModal);
setupModalEscape(document.getElementById("batchReassignOrgModal"), closeBatchReassignModal);
setupModalEscape(document.getElementById("editPendingOrgModal"), closeEditPendingOrg);
setupModalEscape(document.getElementById("setupPinModal"), () => {
  document.getElementById("setupPinModal")?.classList.add("hidden");
});

// Delegated click handlers (ADM-15: avoids broken inline onclick apostrophe escaping)
document.getElementById("rolesList")?.addEventListener("click", (e) => {
  const editBtn = e.target.closest(".btn-edit-user-role");
  if (editBtn) {
    let roles = [];
    let scope = null;
    try { roles = JSON.parse(editBtn.dataset.roles || "[]"); } catch (_) {}
    try { scope = JSON.parse(editBtn.dataset.clientScope || "null"); } catch (_) {}
    openEditUserModal(
      editBtn.dataset.email || "",
      roles,
      editBtn.dataset.companyId || "",
      scope,
      editBtn.dataset.companyName || ""
    );
    return;
  }
  const delBtn = e.target.closest(".btn-remove-user-role");
  if (delBtn && !delBtn.disabled) {
    removeRole(delBtn.dataset.email || "", delBtn);
  }
});
document.getElementById("roleClientCompanyResults")?.addEventListener("click", (e) => {
  const opt = e.target.closest(".role-company-option");
  if (opt) setRoleCompanyQuick(opt.dataset.companyId || "", opt.dataset.companyName || "");
});
document.getElementById("modalRoleClientCompanyResults")?.addEventListener("click", (e) => {
  const opt = e.target.closest(".modal-role-company-option");
  if (opt) setModalRoleCompanyQuick(opt.dataset.companyId || "", opt.dataset.companyName || "");
});
document.getElementById("pendingOrgsTable")?.addEventListener("click", (e) => {
  const editBtn = e.target.closest(".btn-edit-pending-org");
  if (editBtn) {
    openEditPendingOrg(
      editBtn.dataset.pdId || "",
      editBtn.dataset.nameVn || "",
      editBtn.dataset.nameEn || "",
      editBtn.dataset.status || "pending"
    );
  }
});
document.getElementById("targetCompanySearchResults")?.addEventListener("click", (e) => {
  const opt = e.target.closest(".target-company-option");
  if (opt) selectTargetCompany(opt.dataset.companyId || "", opt.dataset.companyName || "");
});
sendAccessLog({ page: "admin", scope: "admin", emailKeys: ["pdhub_admin_email"] });
initScrollReveal();
onLangChange(() => {
  if (lastStatus) render(lastStatus);
  if (document.getElementById("panelRbac")?.classList.contains("active")) {
    loadRbacPolicy();
  }
});

Object.assign(window, {
  logoutAdmin,
  boot,
  sendAdminOtp,
  showAdminPinEntry,
  requestAdminOtp,
  submitAdminPin,
  verifyAdminOtp,
  processAdminPinFirst,
  updateAdminPin,
  backToChoice,
  backToEmail,
  openAdmin,
  toggleAdminProfile,
  loadStatus,
  showTab,
  loadChangelog,
  switchDoc,
  toggleAllDepts,
  loadRoles,
  toggleClientOrgField,
  setRoleCompanyQuick,
  searchRoleClientCompanyDebounced,
  openEditUserModal,
  closeEditUserModal,
  toggleModalClientOrg,
  setModalRoleCompanyQuick,
  searchModalRoleClientCompanyDebounced,
  saveModalUserRoles,
  checkRoleEmailDomain,
  assignRoles,
  copyUri,
  loadOAuthSettings,
  saveOAuthSettings,
  removeRole,
  filterAndRenderRecentLogs,
  escapeHtml,
  resendAdminOtp,
  switchPendingOrgsView,
  setPendingOrgsSort,
  debounceTraineeUsedOrgSearch,
  loadPendingOrgs,
  refreshCurrentPendingView,
  loadRbacPolicy,
  saveRbacPolicyAdmin,
  openBatchReassignModal,
  closeBatchReassignModal,
  toggleSelectAllReassignTrainees,
  updateReassignSelectedCount,
  searchTargetCompanyDebounced,
  selectTargetCompany,
  clearSelectedTargetCompany,
  executeBatchReassignment,
  openEditPendingOrg,
  closeEditPendingOrg,
  submitEditPendingOrg
});
