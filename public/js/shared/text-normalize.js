/**
 * public/js/shared/text-normalize.js
 * Layer 1 — Pure JS Vietnamese accent-insensitive text normalization (Node-testable).
 * Mirrors functions/_lib/text-normalize.js 1:1.
 */

export function normalizeVnText(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripOrgNoiseWordsNormalized(str) {
  const norm = normalizeVnText(str);
  if (!norm) return "";
  const stripped = norm
    .replace(/\b(cong ty|cty|tnhh|co phan|cp|mtv|tap doan|truong)\b/g, " ")
    .replace(/\b(company|co|ltd|limited|corp|corporation|inc|group|enterprise)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length >= 2 ? stripped : norm;
}
