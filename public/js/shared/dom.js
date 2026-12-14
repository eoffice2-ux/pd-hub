/**
 * Shared DOM & XSS sanitization utilities (zero-build ES module).
 */

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function safeHttpUrl(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    const parsed = new URL(raw, window.location.origin);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch (_) {}
  return "";
}

/**
 * Strips dangerous tags, event handlers, and javascript:/data: URIs from rendered markdown HTML.
 */
export function sanitizeMarkdownHtml(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(html || "");
  const blockedTags = ["script", "iframe", "object", "embed", "form", "base", "meta"];
  for (const tag of blockedTags) {
    tpl.content.querySelectorAll(tag).forEach((el) => el.remove());
  }
  tpl.content.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = String(attr.value || "").trim().toLowerCase();
      if (name.startsWith("on")) {
        el.removeAttribute(attr.name);
      } else if ((name === "href" || name === "src" || name === "xlink:href") && (val.startsWith("javascript:") || val.startsWith("vbscript:") || val.startsWith("data:text/html"))) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return tpl.innerHTML;
}

export function setupModalEscape(modalEl, onClose) {
  if (!modalEl || typeof onClose !== "function") return;
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (modalEl.classList.contains("d-none") || modalEl.classList.contains("hidden")) return;
    if (modalEl.classList.contains("open") || modalEl.style.display === "flex" || modalEl.style.display === "block") {
      onClose();
    }
  });
}
