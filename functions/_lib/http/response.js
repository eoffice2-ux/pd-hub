/**
 * functions/_lib/http/response.js
 * Layer 1 — Canonical JSON Response Helpers (always NO_STORE + nosniff).
 */

import {
  NO_STORE_HEADERS,
  jsonResponse,
  jsonResponseCacheable
} from "../security.js";

export { NO_STORE_HEADERS, jsonResponse, jsonResponseCacheable };

export function ok(data = null, extra = {}) {
  return jsonResponse({ success: true, data, ...extra }, 200);
}

export function created(data = null, extra = {}) {
  return jsonResponse({ success: true, data, ...extra }, 201);
}

export function fail(error, status = 400, code = "", extra = {}) {
  const body = { success: false, error: String(error || "Request failed") };
  if (code) body.code = String(code);
  return jsonResponse({ ...body, ...extra }, status);
}

export const badRequest = (error, code = "BAD_REQUEST") => fail(error, 400, code);
export const unauthorized = (error = "Unauthorized", code = "UNAUTHORIZED") => fail(error, 401, code);
export const forbidden = (error = "Forbidden", code = "FORBIDDEN") => fail(error, 403, code);
export const notFound = (error = "Not found", code = "NOT_FOUND") => fail(error, 404, code);

export function conflict(error = "Resource conflict", current = null, code = "CONFLICT") {
  const extra = current !== null && current !== undefined ? { current } : {};
  return fail(error, 409, code, extra);
}

export const serverError = (error = "Internal server error", code = "INTERNAL_ERROR") => fail(error, 500, code);
