/**
 * functions/_lib/http/validation.js
 * Layer 1 — Unified Request Validation & Optimistic Locking Helper.
 */

import { normalizeEmail, readJson } from "../security.js";

export async function readJsonBody(request) {
  try {
    const data = await readJson(request);
    if (data && typeof data === "object") {
      return { ok: true, data };
    }
    return { ok: false, error: "Invalid JSON body." };
  } catch (_) {
    return { ok: false, error: "Malformed JSON body." };
  }
}

export function requireString(val, field = "field", { min = 1, max = 500, trim = true } = {}) {
  const str = trim ? String(val ?? "").trim() : String(val ?? "");
  if (str.length < min) {
    return { ok: false, error: `${field} is required${min > 1 ? ` (min ${min} chars)` : ""}.` };
  }
  if (str.length > max) {
    return { ok: false, error: `${field} exceeds max length of ${max}.` };
  }
  return { ok: true, value: str };
}

export function requireEmail(val, field = "email") {
  const email = normalizeEmail(val);
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: `Invalid ${field} address.` };
  }
  return { ok: true, value: email };
}

export function requireIsoDate(val, field = "date") {
  const str = String(val ?? "").trim();
  const m = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    return { ok: false, error: `${field} must be YYYY-MM-DD.` };
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return { ok: false, error: `${field} is not a valid calendar date.` };
  }
  return { ok: true, value: str };
}

export function requireEnum(val, allowed = [], field = "value") {
  const str = String(val ?? "").trim();
  if (!Array.isArray(allowed) || !allowed.includes(str)) {
    return { ok: false, error: `Invalid ${field}. Allowed: ${allowed.join(", ")}.` };
  }
  return { ok: true, value: str };
}

export function assertVersionMatch(expectedUpdatedAt, currentUpdatedAt, field = "updated_at") {
  if (expectedUpdatedAt === undefined || expectedUpdatedAt === null || expectedUpdatedAt === "") {
    return { ok: true };
  }
  const expectedMs = Date.parse(String(expectedUpdatedAt));
  const currentMs = Date.parse(String(currentUpdatedAt ?? ""));
  if (Number.isNaN(expectedMs) || Number.isNaN(currentMs)) {
    const matches = String(expectedUpdatedAt).trim() === String(currentUpdatedAt ?? "").trim();
    if (matches) return { ok: true };
  } else if (expectedMs === currentMs) {
    return { ok: true };
  }
  return {
    ok: false,
    status: 409,
    code: "OPTIMISTIC_LOCK_CONFLICT",
    error: `Record was modified by another user (${field} mismatch). Please refresh and try again.`
  };
}
