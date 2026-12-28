/**
 * public/js/shared/ui/tabs.js
 * Layer 1 — Lightweight replacement for bootstrap.Tab (~45 lines).
 * Supports [data-pd-tab] and [data-bs-toggle="tab"] buttons.
 */

const TAB_SELECTOR = '[data-pd-tab], [data-bs-toggle="tab"]';

export function showTab(btnOrSelector, { onShow = null } = {}) {
  const btn =
    typeof btnOrSelector === "string"
      ? document.querySelector(btnOrSelector)
      : btnOrSelector;
  if (!btn) return false;

  const targetSel = btn.getAttribute("data-pd-target") || btn.getAttribute("data-bs-target") || btn.getAttribute("href");
  if (!targetSel || !targetSel.startsWith("#")) return false;
  const targetPane = document.querySelector(targetSel);
  if (!targetPane) return false;

  const tabList = btn.closest('[role="tablist"], .nav-tabs, .pd-tabs') || document;
  tabList.querySelectorAll(TAB_SELECTOR).forEach((t) => {
    const active = t === btn;
    t.classList.toggle("active", active);
    t.setAttribute("aria-selected", String(active));
  });

  const paneContainer = targetPane.parentElement;
  if (paneContainer) {
    Array.from(paneContainer.children).forEach((pane) => {
      const active = pane === targetPane;
      pane.classList.toggle("active", active);
      pane.classList.toggle("show", active);
      pane.hidden = !active;
    });
  }

  btn.dispatchEvent(
    new CustomEvent("pd:tab:shown", {
      bubbles: true,
      detail: { tab: btn, target: targetPane, selector: targetSel }
    })
  );
  if (typeof onShow === "function") {
    onShow({ tab: btn, target: targetPane, selector: targetSel });
  }
  return true;
}

export function initTabs(root = document, { onShow = null } = {}) {
  const handler = (e) => {
    const btn = e.target.closest(TAB_SELECTOR);
    if (!btn || !root.contains(btn)) return;
    e.preventDefault();
    showTab(btn, { onShow });
  };
  root.addEventListener("click", handler);
  return () => root.removeEventListener("click", handler);
}
