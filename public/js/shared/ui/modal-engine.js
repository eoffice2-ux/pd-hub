/**
 * public/js/shared/ui/modal-engine.js
 * Layer 1 — Zero-dependency Modal & Slide-Over Drawer Engine.
 * Always mounts into a single global #appModalRoot directly under <body>.
 * Supports stack-depth z-index math (capped below --z-loading: 1090) and
 * mountExistingModal(el) for large static HTML forms (hides on close, never removes).
 */

import { escapeHtml } from "../dom.js";

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

const BASE_BACKDROP_Z = 1060;
const BASE_DIALOG_Z = 1065;
const MAX_BACKDROP_Z = 1086;
const MAX_DIALOG_Z = 1088;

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

export function getTopModalZIndex() {
  if (modalStack.length === 0) return 0;
  return modalStack[modalStack.length - 1].dialogZ || BASE_DIALOG_Z;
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

  if (entry.isMountedExisting) {
    const el = entry.dialogEl;
    el.classList.remove("show", "open", "pd-modal--open");
    el.classList.add("hidden");
    el.style.display = "none";
    el.setAttribute("aria-hidden", "true");
    if (entry.originalParent && el.parentElement !== entry.originalParent) {
      const refNode =
        entry.originalNextSibling && entry.originalNextSibling.parentElement === entry.originalParent
          ? entry.originalNextSibling
          : null;
      entry.originalParent.insertBefore(el, refNode);
    }
    entry.backdropEl.remove();
  } else {
    entry.backdropEl.remove();
  }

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
  const depth = modalStack.length;
  const backdropZ = Math.min(MAX_BACKDROP_Z, BASE_BACKDROP_Z + depth * 10);
  const dialogZ = Math.min(MAX_DIALOG_Z, BASE_DIALOG_Z + depth * 10);
  const titleId = `pdModalTitle_${++modalSeq}`;
  const previousFocus = document.activeElement;

  const backdropEl = document.createElement("div");
  backdropEl.className = [
    "pd-modal-backdrop",
    variant === "drawer" ? "pd-modal-backdrop--drawer" : "",
    depth > 0 ? "pd-modal-backdrop--stacked" : ""
  ]
    .filter(Boolean)
    .join(" ");
  backdropEl.style.zIndex = String(backdropZ);

  const dialogEl = document.createElement("div");
  dialogEl.className = [
    variant === "drawer" ? "pd-drawer" : `pd-modal pd-modal--${size}`,
    depth > 0 ? "pd-modal--stacked" : ""
  ]
    .filter(Boolean)
    .join(" ");
  dialogEl.style.zIndex = String(dialogZ);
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

  const entry = { backdropEl, dialogEl, dialogZ, closeOnEsc, onClose, previousFocus, isMountedExisting: false };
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

export function mountExistingModal(
  el,
  { closeOnBackdrop = true, closeOnEsc = true, onOpen = null, onClose = null } = {}
) {
  if (!el) return null;
  bindGlobalEsc();
  const root = ensureModalRoot();

  const existing = modalStack.find((item) => item.dialogEl === el);
  if (existing) {
    return { el, close: () => closeModalEntry(existing) };
  }

  const depth = modalStack.length;
  const backdropZ = Math.min(MAX_BACKDROP_Z, BASE_BACKDROP_Z + depth * 10);
  const dialogZ = Math.min(MAX_DIALOG_Z, BASE_DIALOG_Z + depth * 10);
  const previousFocus = document.activeElement;
  const originalParent = el.parentElement;
  const originalNextSibling = el.nextSibling;

  const backdropEl = document.createElement("div");
  backdropEl.className = [
    "pd-modal-backdrop",
    depth > 0 ? "pd-modal-backdrop--stacked" : ""
  ]
    .filter(Boolean)
    .join(" ");
  backdropEl.style.zIndex = String(backdropZ);

  el.classList.remove("hidden", "d-none");
  el.classList.add("show", "pd-modal--open");
  el.style.display = "flex";
  el.style.zIndex = String(dialogZ);
  el.removeAttribute("aria-hidden");
  el.setAttribute("aria-modal", "true");

  backdropEl.appendChild(el);
  root.appendChild(backdropEl);

  const entry = {
    backdropEl,
    dialogEl: el,
    dialogZ,
    closeOnEsc,
    onClose,
    previousFocus,
    isMountedExisting: true,
    originalParent,
    originalNextSibling
  };
  modalStack.push(entry);
  syncScrollLock();

  const close = () => closeModalEntry(entry);

  if (!el.dataset.pdCloseBound) {
    el.dataset.pdCloseBound = "1";
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-modal-close], [data-bs-dismiss='modal']")) {
        e.preventDefault();
        closeTopModal();
      }
    });
  }

  if (closeOnBackdrop) {
    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl || e.target === el) close();
    });
  }

  if (typeof onOpen === "function") onOpen(el);

  const firstFocusable = el.querySelector(FOCUSABLE_SELECTOR);
  if (firstFocusable && typeof firstFocusable.focus === "function") {
    firstFocusable.focus();
  }

  return { el, close };
}

export function openModal(opts = {}) {
  return createOverlay({ ...opts, variant: "modal" });
}

export function openDrawer(opts = {}) {
  return createOverlay({ ...opts, variant: "drawer" });
}

export function closeModalByElement(el) {
  if (!el) return false;
  const entry = modalStack.find((item) => item.dialogEl === el);
  if (!entry) return false;
  closeModalEntry(entry);
  return true;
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
