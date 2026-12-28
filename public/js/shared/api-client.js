/**
 * public/js/shared/api-client.js
 * Layer 1 — Unified Fetch / API Client with per-portal factory,
 * 401 cookie recovery, 409 conflict metadata, and success:false handling.
 * Preserves HTTP 200 { success: true, data: { ok: false } } for PIN verify.
 */

export class ApiError extends Error {
  constructor(message, { status = 0, code = "", payload = null } = {}) {
    super(message || `Request failed (${status})`);
    this.name = "ApiError";
    this.status = status;
    this.code = code || "";
    this.payload = payload;
    this.isUnauthorized = status === 401;
    this.isForbidden = status === 403;
    this.isNotFound = status === 404;
    this.isConflict = status === 409;
  }
}

async function tryCookieRecovery() {
  try {
    const res = await fetch("/api/auth/me", {
      credentials: "same-origin",
      cache: "no-store"
    });
    if (!res.ok) return false;
    const json = await res.json().catch(() => null);
    return Boolean(json?.authenticated && json?.email);
  } catch (_) {
    return false;
  }
}

export async function apiRequest(path, options = {}) {
  const {
    method = "GET",
    body,
    headers = {},
    timeoutMs = 30000,
    signal,
    retryAuth = true,
    checkSuccess = true,
    getToken = null,
    clearToken = null,
    onUnauthorized = null,
    onConflict = null,
    mapError = null,
    _retried = false
  } = options;

  const controller = !signal && timeoutMs > 0 ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  const finalHeaders = { ...headers };
  const hasAuthHeader = Object.keys(finalHeaders).some((k) => k.toLowerCase() === "authorization");
  if (!hasAuthHeader && !_retried && typeof getToken === "function") {
    try {
      const token = getToken();
      if (token) finalHeaders["Authorization"] = `Bearer ${token}`;
    } catch (_) {}
  }

  let finalBody = body;
  if (body !== undefined && body !== null && !(body instanceof FormData) && typeof body === "object") {
    if (!Object.keys(finalHeaders).some((k) => k.toLowerCase() === "content-type")) {
      finalHeaders["content-type"] = "application/json";
    }
    finalBody = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: finalHeaders,
      body: finalBody,
      signal: signal || controller?.signal
    });
  } finally {
    if (timer) clearTimeout(timer);
  }

  const contentType = response.headers.get("content-type") || "";
  const isJson = contentType.includes("application/json");
  const payload = isJson
    ? await response.json().catch(() => null)
    : await response.text().catch(() => "");

  if (response.status === 401 && retryAuth && !_retried) {
    const recovered = await tryCookieRecovery();
    if (recovered) {
      return apiRequest(path, { ...options, _retried: true });
    }
    if (typeof clearToken === "function") {
      try { clearToken(); } catch (_) {}
    }
  }

  const isEnvelopeFailure =
    checkSuccess && payload && typeof payload === "object" && payload.success === false;

  if (!response.ok || isEnvelopeFailure) {
    const msg =
      (payload && typeof payload === "object" && (payload.error || payload.message)) ||
      `HTTP ${response.status}`;
    const code = (payload && typeof payload === "object" && payload.code) || "";
    let err = new ApiError(msg, { status: response.status, code, payload });

    if (typeof mapError === "function") {
      err = mapError(err) || err;
    }
    if (err.isUnauthorized && typeof onUnauthorized === "function") {
      onUnauthorized(err);
    }
    if (err.isConflict && typeof onConflict === "function") {
      onConflict(err);
    }
    throw err;
  }

  return payload;
}

export function createApiClient(defaults = {}) {
  const request = (path, opts = {}) => apiRequest(path, { ...defaults, ...opts });
  return {
    request,
    get: (path, opts) => request(path, { ...opts, method: "GET" }),
    post: (path, body, opts) => request(path, { ...opts, method: "POST", body }),
    put: (path, body, opts) => request(path, { ...opts, method: "PUT", body }),
    patch: (path, body, opts) => request(path, { ...opts, method: "PATCH", body }),
    delete: (path, opts) => request(path, { ...opts, method: "DELETE" })
  };
}

export const apiGet = (path, opts) => apiRequest(path, { ...opts, method: "GET" });
export const apiPost = (path, body, opts) => apiRequest(path, { ...opts, method: "POST", body });
export const apiPut = (path, body, opts) => apiRequest(path, { ...opts, method: "PUT", body });
export const apiPatch = (path, body, opts) => apiRequest(path, { ...opts, method: "PATCH", body });
export const apiDelete = (path, opts) => apiRequest(path, { ...opts, method: "DELETE" });
