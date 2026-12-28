/**
 * public/js/shared/date-format.js
 * Layer 1 — Pure JS GMT+7 (Asia/Ho_Chi_Minh), ISO <-> MM/DD/YYYY & VND formatters.
 * Zero DOM dependencies (safe to import in Node unit tests).
 */

export const VN_TIMEZONE = "Asia/Ho_Chi_Minh";

export function parseSafeDate(val) {
  if (!val) return null;
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val;
  }
  if (typeof val === "number") {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const str = String(val).trim();
  if (!str) return null;

  // Date-only ISO string YYYY-MM-DD -> pin to midday UTC+7 to avoid timezone date shifts
  const isoDateOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoDateOnly) {
    const d = new Date(`${isoDateOnly[1]}-${isoDateOnly[2]}-${isoDateOnly[3]}T12:00:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // US date MM/DD/YYYY
  const usDate = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (usDate) {
    const mm = usDate[1].padStart(2, "0");
    const dd = usDate[2].padStart(2, "0");
    const d = new Date(`${usDate[3]}-${mm}-${dd}T12:00:00+07:00`);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(str);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatVnDate(val, fallback = "") {
  const d = parseSafeDate(val);
  if (!d) return fallback;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  }).format(d);
}

export function formatVnDateTime(val, fallback = "") {
  const d = parseSafeDate(val);
  if (!d) return fallback;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: VN_TIMEZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.day}/${map.month}/${map.year} ${map.hour}:${map.minute}`;
}

export function usToIsoDate(mmddyyyy) {
  const m = String(mmddyyyy || "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const month = Number(m[1]);
  const day = Number(m[2]);
  const year = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return "";
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isoToUsDate(yyyymmdd) {
  const m = String(yyyymmdd || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return "";
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return "";
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return "";
  }
  return `${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}/${String(year).padStart(4, "0")}`;
}

export function formatVnd(amount, { fallback = "0 ₫" } = {}) {
  const num = Number(amount);
  if (amount === null || amount === undefined || amount === "" || !Number.isFinite(num)) {
    return fallback;
  }
  return new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0
  }).format(num);
}
