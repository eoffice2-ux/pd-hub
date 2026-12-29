import { getRbacPolicy, resolveUserPermissions, VALID_ROLES } from "./auth/rbac-service.js";
import { ALLOWED_PORTAL_IDS } from "./auth/portal-registry.js";
import { getUserRoles } from "./user-roles.js";

const DEFAULT_SESSION_TTL_SECONDS = 8 * 60 * 60;
const ADMIN_SCOPE = "admin";

export function normalizeEmail(value) {
  return String(value || "").toLowerCase().replace(/\s/g, "").trim();
}

export const NO_STORE_HEADERS = {
  "cache-control": "no-store, no-cache, must-revalidate, max-age=0",
  "pragma": "no-cache",
  "expires": "0",
  "cdn-cache-control": "no-store",
  "cloudflare-cdn-cache-control": "no-store"
};

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json;charset=UTF-8",
      ...NO_STORE_HEADERS,
      "x-content-type-options": "nosniff",
      ...extraHeaders
    }
  });
}

export function jsonResponseCacheable(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json;charset=UTF-8",
      "cache-control": "private, max-age=15",
      "vary": "Authorization, Cookie",
      "x-content-type-options": "nosniff",
      ...extraHeaders
    }
  });
}


export function timingSafeEqual(a, b) {
  const strA = String(a ?? "");
  const strB = String(b ?? "");
  const bytesA = new TextEncoder().encode(strA);
  const bytesB = new TextEncoder().encode(strB);
  const maxLen = Math.max(bytesA.length, bytesB.length);
  let diff = bytesA.length ^ bytesB.length;
  for (let i = 0; i < maxLen; i++) {
    const ba = i < bytesA.length ? bytesA[i] : 0;
    const bb = i < bytesB.length ? bytesB[i] : 0;
    diff |= ba ^ bb;
  }
  return maxLen > 0 && diff === 0;
}

export function extractClientIpMeta(request) {
  const headers = request?.headers;
  const candidates = [
    ["cf-connecting-ip", headers?.get("cf-connecting-ip")],
    ["cf-connecting-ipv6", headers?.get("cf-connecting-ipv6")],
    ["true-client-ip", headers?.get("true-client-ip")],
    ["x-forwarded-for", headers?.get("x-forwarded-for")?.split(",")[0]]
  ];
  for (const [source, raw] of candidates) {
    const ip = String(raw || "").trim().slice(0, 120);
    if (ip) return { ip, source };
  }
  return { ip: "", source: "none" };
}

export function extractClientIp(request) {
  return extractClientIpMeta(request).ip;
}

export function requireDebugToken(request, env = {}) {
  const expected = String(env.DEBUG_TOKEN || "").trim();
  if (!expected) {
    return {
      ok: false,
      configured: false,
      response: jsonResponse({
        success: false,
        error: "Debug access disabled."
      }, 403)
    };
  }
  const provided = String(
    request.headers.get("x-debug-token") ||
    request.headers.get("x-pd-debug-token") ||
    ""
  ).trim();

  if (!provided || !timingSafeEqual(provided, expected)) {
    return {
      ok: false,
      configured: true,
      response: jsonResponse({
        success: false,
        error: "Unauthorized debug request."
      }, 401)
    };
  }

  return { ok: true, configured: true };
}

export async function readJson(request) {
  try {
    const data = await request.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return { ok: false, error: "Invalid payload. Expected a JSON object." };
    }
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: "Invalid JSON body." };
  }
}

const ALLOWED_TOKEN_SCOPES = Array.from(new Set([...VALID_ROLES, ...ALLOWED_PORTAL_IDS, "hub"]));

export function sanitizeNextPath(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^\/(?!\/)[^\x00-\x1f\x7f\\<>"'`]*$/.test(val)) return val;
  return "";
}

export function buildSessionCookieHeader(token, request, ttlSeconds = DEFAULT_SESSION_TTL_SECONDS) {
  let isHttps = true;
  try {
    if (request?.url) isHttps = new URL(request.url).protocol === "https:";
  } catch (_) {}
  const secureFlag = isHttps ? "; Secure" : "";
  const maxAge = Math.max(0, Number(ttlSeconds || DEFAULT_SESSION_TTL_SECONDS));
  return `pd_session=${encodeURIComponent(String(token || ""))}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secureFlag}`;
}

export async function issueSessionToken(email, env = {}, scope = "client", extraRoles = []) {
  const cleanEmail = normalizeEmail(email);
  const requestedScope = String(scope || "client").toLowerCase().trim();
  if (!ALLOWED_TOKEN_SCOPES.includes(requestedScope)) {
    throw new Error(`Invalid session scope: ${requestedScope}`);
  }
  const safeScope = requestedScope;
  const now = Math.floor(Date.now() / 1000);
  const ttl = Number(env.SESSION_TTL_SECONDS || DEFAULT_SESSION_TTL_SECONDS);

  const rolesSet = new Set(Array.isArray(extraRoles) ? extraRoles.map(r => String(r).toLowerCase().trim()) : []);
  rolesSet.add(safeScope);
  if (rolesSet.has("super_user")) rolesSet.add("admin");

  const payload = {
    v: 2,
    email: cleanEmail,
    scope: safeScope,
    roles: Array.from(rolesSet),
    iat: now,
    exp: now + ttl
  };

  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = await sign(encodedPayload, env);

  return {
    token: `v1.${encodedPayload}.${signature}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    expiresInSeconds: ttl,
    session: payload
  };
}

export async function requireSessionScope(request, env = {}, allowedScopes = ["client"]) {
  const authHeader = request.headers.get("authorization") || "";
  let token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  // Also support reading from cookie for web pages
  if (!token) {
    const cookieHeader = request.headers.get("cookie") || "";
    const match = cookieHeader.match(/pd_session=([^;]+)/);
    if (match) token = decodeURIComponent(match[1].trim());
  }

  if (!token) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        error: "Unauthorized. Missing Bearer session token."
      }, 401)
    };
  }

  const verified = await verifySessionToken(token, env);
  if (!verified.ok) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        error: verified.error || "Unauthorized. Invalid session token."
      }, 401)
    };
  }

  const allowed = new Set(allowedScopes || []);
  const rawRoles = Array.isArray(verified.session.roles) ? verified.session.roles : [verified.session.scope];
  const userRoles = new Set(rawRoles.map(r => String(r || "").toLowerCase().trim()).filter(r => r && r !== "all"));

  // If user has super_user or admin, also grant client scope so portal switching works cleanly
  if (userRoles.has("super_user")) {
    userRoles.add("admin");
    userRoles.add("report_viewer");
    userRoles.add("client");
  } else if (userRoles.has("admin")) {
    userRoles.add("report_viewer");
    userRoles.add("client");
  }

  // Check if any user role overlaps with allowed scopes
  const hasAccess = [...allowed].some(sc => userRoles.has(sc) || (verified.session.scope !== "all" && verified.session.scope === sc));

  if (!hasAccess) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        error: "Forbidden. Invalid session scope."
      }, 403)
    };
  }

  return { ok: true, session: verified.session };
}

export async function requireClientSession(request, env = {}) {
  return requireSessionScope(request, env, ["client"]);
}

export async function requireTraineeSession(request, env = {}) {
  return requireSessionScope(request, env, ["trainee"]);
}

export async function requireAdminSession(request, env = {}) {
  return requireSessionScope(request, env, [ADMIN_SCOPE]);
}

export async function requireReportSession(request, env = {}) {
  return requireSessionScope(request, env, ["report_viewer", "pdadmin", ADMIN_SCOPE, "super_user"]);
}

export async function requirePermission(request, env = {}, permKey) {
  const auth = await requireSessionScope(request, env, [
    "trainee",
    "client",
    "report_viewer",
    "pdadmin",
    ADMIN_SCOPE,
    "super_user",
    "hub"
  ]);
  if (!auth.ok) return auth;

  const email = normalizeEmail(auth.session?.email || "");
  const isEnvAdmin = isAdminEmail(email, env);
  let roles = [];
  try {
    roles = await getUserRoles(env, email);
  } catch (_) {
    roles = Array.isArray(auth.session?.roles) ? auth.session.roles : [];
  }
  const policy = await getRbacPolicy(env);
  const permissions = resolveUserPermissions(roles, policy, isEnvAdmin);

  if (!permissions[permKey]) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        error: `Forbidden. Missing required permission: ${permKey}`
      }, 403)
    };
  }

  return {
    ok: true,
    session: auth.session,
    email,
    roles,
    permissions,
    isEnvAdmin
  };
}

export function getAdminEmails(env = {}) {
  return String(env.ADMIN_EMAILS || env.ADMIN_EMAIL || "")
    .split(/[;,\n]/)
    .map(normalizeEmail)
    .filter(Boolean);
}

export function isAdminEmail(email, env = {}) {
  const clean = normalizeEmail(email);
  if (!clean) return false;
  const allowed = getAdminEmails(env);
  return allowed.includes(clean);
}

export async function requireAdminOrDebug(request, env = {}) {
  const debugAuth = requireDebugToken(request, env);
  if (debugAuth.ok && debugAuth.configured) {
    return { ok: true, method: "debug-token" };
  }

  const adminAuth = await requireAdminSession(request, env);
  if (adminAuth.ok) {
    const sessionRoles = Array.isArray(adminAuth.session.roles) ? adminAuth.session.roles : [adminAuth.session.scope];
    const hasAdminRole = sessionRoles.includes("super_user") ||
                         sessionRoles.includes("admin") ||
                         isAdminEmail(adminAuth.session.email, env);

    if (!hasAdminRole) {
      return {
        ok: false,
        response: jsonResponse({ success: false, error: "Forbidden. Admin role required." }, 403)
      };
    }
    return { ok: true, method: "admin-session", session: adminAuth.session };
  }

  if (env.DEBUG_TOKEN) return debugAuth;
  return adminAuth;
}

export function assertEmailAllowed(requestedEmail, sessionEmail) {
  const requested = normalizeEmail(requestedEmail);
  const session = normalizeEmail(sessionEmail);

  if (!requested) return { ok: true, email: session };
  if (requested !== session) {
    return {
      ok: false,
      response: jsonResponse({
        success: false,
        error: "Forbidden. Requested email does not match the authenticated session."
      }, 403)
    };
  }
  return { ok: true, email: session };
}

export async function verifySessionToken(token, env = {}) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "v1") {
    return { ok: false, error: "Unauthorized. Malformed session token." };
  }

  const encodedPayload = parts[1];
  const providedSignature = parts[2];
  let expectedSignature;
  try {
    expectedSignature = await sign(encodedPayload, env);
  } catch (err) {
    return { ok: false, error: err?.message || "Server session verification error." };
  }

  if (!timingSafeEqual(providedSignature, expectedSignature)) {
    return { ok: false, error: "Unauthorized. Invalid session signature." };
  }

  let session;
  try {
    session = JSON.parse(base64UrlDecode(encodedPayload));
  } catch (err) {
    return { ok: false, error: "Unauthorized. Invalid session payload." };
  }

  const now = Math.floor(Date.now() / 1000);
  if (!session.email || !session.exp || session.exp < now) {
    return { ok: false, error: "Unauthorized. Session expired." };
  }

  return { ok: true, session };
}

export async function isPdadminPreviewOnly(auth, env = {}) {
  const email = normalizeEmail(auth?.session?.email || auth?.email || "");
  if (!email) return false;
  if (isAdminEmail(email, env)) return false;

  let roles = [];
  try {
    roles = await getUserRoles(env, email);
  } catch (_) {
    roles = Array.isArray(auth?.session?.roles) ? auth.session.roles : [];
  }
  const normalized = roles.map((r) => String(r || "").toLowerCase().trim());
  const isAdmin = normalized.includes("admin") || normalized.includes("super_user");
  return normalized.includes("pdadmin") && !isAdmin;
}

export function pdadminPreviewReadonlyResponse() {
  return jsonResponse({
    success: false,
    code: "PDADMIN_PREVIEW_READONLY",
    error: "Cannot save changes: PDAdmin preview mode is read-only."
  }, 403);
}

export async function signHmacPayload(payloadObj, env = {}, ttlSeconds = 600) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { ...payloadObj, iat: now, exp: now + ttlSeconds };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = await sign(encodedPayload, env);
  return `${encodedPayload}.${signature}`;
}

export async function verifyHmacPayload(tokenStr, env = {}) {
  const parts = String(tokenStr || "").split(".");
  if (parts.length !== 2) return { ok: false, error: "Malformed signed payload." };
  const [encodedPayload, providedSig] = parts;
  let expectedSig;
  try {
    expectedSig = await sign(encodedPayload, env);
  } catch (err) {
    return { ok: false, error: err?.message || "Signature verification error." };
  }
  if (!timingSafeEqual(providedSig, expectedSig)) {
    return { ok: false, error: "Invalid payload signature." };
  }
  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp && payload.exp < now) {
      return { ok: false, error: "Signed payload expired." };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false, error: "Invalid payload JSON." };
  }
}

async function sign(value, env = {}) {
  const configuredSecret = String(env.API_SESSION_SECRET || "").trim();
  const isExplicitMock = String(env.DB_MODE || "").toLowerCase() === "mock" && !env.HYPERDRIVE;
  const secret = configuredSecret || (isExplicitMock ? "pd-onestop-dev-secret-change-me" : "");
  if (!secret) {
    throw new Error("Server misconfiguration: API_SESSION_SECRET is required.");
  }
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return arrayBufferToBase64Url(signature);
}

function base64UrlEncode(value) {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function arrayBufferToBase64Url(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
