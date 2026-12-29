/**
 * functions/_lib/text-normalize.js
 * Shared backend Vietnamese accent-insensitive normalization (pure JS + Postgres translate/normalize NFC).
 * Zero DB extensions required (Postgres 13+).
 */

export const VN_ACCENTED_FROM = "àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ";
export const VN_ACCENTED_TO   = "aaaaaaaaaaaaaaaaaeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyyd";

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

export function stripOrgNoiseWords(str) {
  const norm = normalizeVnText(str);
  if (!norm) return "";
  const stripped = norm
    .replace(/\b(cong ty|cty|tnhh|co phan|cp|mtv|tap doan|truong)\b/g, " ")
    .replace(/\b(company|co|ltd|limited|corp|corporation|inc|group|enterprise)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length >= 2 ? stripped : norm;
}

export function tokenizeSearchQuery(str, maxTokens = 6) {
  const stripped = stripOrgNoiseWords(str);
  const parts = stripped.split(/\s+/).filter(Boolean);
  const meaningful = parts.filter((t) => t.length >= 2);
  const chosen = meaningful.length > 0 ? meaningful : parts;
  return Array.from(new Set(chosen)).slice(0, maxTokens);
}

/**
 * Pure Postgres SQL expression normalizing Vietnamese diacritics (NFC-safe, handles iOS/macOS NFD).
 */
export function sqlNormalizeVn(expr) {
  return `translate(normalize(lower(COALESCE(${expr}::text, '')), NFC), '${VN_ACCENTED_FROM}', '${VN_ACCENTED_TO}')`;
}
