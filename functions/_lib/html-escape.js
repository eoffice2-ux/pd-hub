/**
 * functions/_lib/html-escape.js
 * Shared pure-ESM HTML escaping helper for server-side email & OAuth templates.
 */

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  }[ch]));
}
