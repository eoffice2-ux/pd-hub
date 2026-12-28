/**
 * public/js/shared/ui/modal-engine.js
 * Layer 1 — Zero-dependency Modal & Slide-Over Drawer Engine.
 * Always mounts into a single global #appModalRoot directly under <body>.
 */

import { escapeHtml } from "../dom.js";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const modalStack = [];
let globalEscBound = false;
let modalSeq = 0;

function ensureModalRoot() {
  let root = document.getElementById("appModalRoot");
  if (!root) {
    root = document.createElement("div");
    root.id = "appModalRoot";
    document.body.appendChild(root);
  } else if (root.parentElement !== document.body) {
    document.body.appendChild(root);
  }
  return root;
}

function syncScrollLock() {
  if (modalStack.length > 0) {
    document.body.classList.add("pd-scroll-locked");
  } else {
    document.body.classList.remove("pd-scroll-locked");
  }
}

function bindGlobalEsc() {
  if (globalEscBound) return;
  globalEscBound = true;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalStack.length > 0) {
      const top = modalStack[modalStack.length - 1];
      if (top.closeOnEsc) {
        e.preventDefault();
        closeModalEntry(top);
      }
      return;
    }

    if (e.key === "Tab" && modalStack.length > 0) {
      const top = modalStack[modalStack.length - 1];
      const focusables = Array.from(top.dialogEl.querySelectorAll(FOCUSABLE_SELECTOR));
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}

function closeModalEntry(entry) {
  const idx = modalStack.indexOf(entry);
  if (idx === -1) return;
  modalStack.splice(idx, 1);
  entry.backdropEl.remove();
  syncScrollLock();
  if (typeof entry.onClose === "function") entry.onClose();
  if (entry.previousFocus && typeof entry.previousFocus.focus === "function") {
    try {
      entry.previousFocus.focus();
    } catch (_) {}
  }
}

function createOverlay({
  title = "",
  content = "",
  footer = "",
  variant = "modal",
  size = "md",
  closeOnBackdrop = true,
  closeOnEsc = true,
  onClose = null,
  ariaLabel = ""
} = {}) {
  bindGlobalEsc();
  const root = ensureModalRoot();
  const isStacked = modalStack.length > 0;
  const titleId = `pdModalTitle_${++modalSeq}`;
  const previousFocus = document.activeElement;

  const backdropEl = document.createElement("div");
  backdropEl.className = [
    "pd-modal-backdrop",
    variant === "drawer" ? "pd-modal-backdrop--drawer" : "",
    isStacked ? "pd-modal-backdrop--stacked" : ""
  ]
    .filter(Boolean)
    .join(" ");

  const dialogEl = document.createElement("div");
  dialogEl.className = [
    variant === "drawer" ? "pd-drawer" : `pd-modal pd-modal--${size}`,
    isStacked ? "pd-modal--stacked" : ""
  ]
    .filter(Boolean)
    .join(" ");
  dialogEl.setAttribute("role", "dialog");
  dialogEl.setAttribute("aria-modal", "true");
  if (title) {
    dialogEl.setAttribute("aria-labelledby", titleId);
  } else if (ariaLabel) {
    dialogEl.setAttribute("aria-label", ariaLabel);
  }

  const headerEl = document.createElement("div");
  headerEl.className = "pd-modal-header";
  headerEl.innerHTML = `
    <h2 class="pd-modal-title" id="${titleId}">${escapeHtml(title)}</h2>
    <button type="button" class="pd-modal-close" aria-label="Close">&times;</button>
  `;

  const bodyEl = document.createElement("div");
  bodyEl.className = "pd-modal-body";
  if (content instanceof Node) {
    bodyEl.appendChild(content);
  } else {
    bodyEl.innerHTML = String(content || "");
  }

  dialogEl.appendChild(headerEl);
  dialogEl.appendChild(bodyEl);

  let footerEl = null;
  if (footer) {
    footerEl = document.createElement("div");
    footerEl.className = "pd-modal-footer";
    if (footer instanceof Node) {
      footerEl.appendChild(footer);
    } else {
      footerEl.innerHTML = String(footer);
    }
    dialogEl.appendChild(footerEl);
  }

  backdropEl.appendChild(dialogEl);
  root.appendChild(backdropEl);

  const entry = { backdropEl, dialogEl, closeOnEsc, onClose, previousFocus };
  modalStack.push(entry);
  syncScrollLock();

  const close = () => closeModalEntry(entry);

  headerEl.querySelector(".pd-modal-close")?.addEventListener("click", close);
  if (closeOnBackdrop) {
    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl) close();
    });
  }

  const firstFocusable = dialogEl.querySelector(FOCUSABLE_SELECTOR);
  if (firstFocusable && typeof firstFocusable.focus === "function") {
    firstFocusable.focus();
  }

  return { el: dialogEl, bodyEl, footerEl, close };
}

export function openModal(opts = {}) {
  return createOverlay({ ...opts, variant: "modal" });
}

export function openDrawer(opts = {}) {
  return createOverlay({ ...opts, variant: "drawer" });
}

export function closeTopModal() {
  if (modalStack.length === 0) return;
  closeModalEntry(modalStack[modalStack.length - 1]);
}

export function closeAllModals() {
  while (modalStack.length > 0) {
    closeModalEntry(modalStack[modalStack.length - 1]);
  }
}

export function getOpenModalCount() {
  return modalStack.length;
}

export function confirmDialog({
  title = "Confirm Action",
  message = "Are you sure?",
  confirmText = "Confirm",
  cancelText = "Cancel",
  tone = "danger"
} = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const footer = document.createElement("div");
    footer.style.display = "flex";
    footer.style.gap = "8px";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "pd-btn pd-btn-outline";
    cancelBtn.textContent = cancelText;

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = tone === "danger" ? "pd-btn pd-btn-danger" : "pd-btn pd-btn-primary";
    confirmBtn.textContent = confirmText;

    footer.appendChild(cancelBtn);
    footer.appendChild(confirmBtn);

    const handle = openModal({
      title,
      content: `<p style="margin:0">${escapeHtml(message)}</p>`,
      footer,
      size: "sm",
      onClose: () => finish(false)
    });

    cancelBtn.addEventListener("click", () => {
      finish(false);
      handle.close();
    });
    confirmBtn.addEventListener("click", () => {
      finish(true);
      handle.close();
    });
  });
}
