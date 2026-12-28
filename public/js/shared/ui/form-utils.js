/**
 * public/js/shared/ui/form-utils.js
 * Layer 1 — Form Validation, Required Markers, Locked Read-Only Fields,
 * Serialization, Delegated data-action Router, and [data-digits-only] Input Guard.
 */

export function markRequiredFields(formEl) {
  if (!formEl) return;
  formEl.querySelectorAll("[required]").forEach((input) => {
    const id = input.getAttribute("id");
    if (!id) return;
    const label = formEl.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (!label || label.querySelector(".pd-required-mark")) return;
    const mark = document.createElement("span");
    mark.className = "pd-required-mark";
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "*";
    label.appendChild(mark);
  });
}

export function setFieldError(formEl, fieldName, message) {
  if (!formEl || !fieldName) return;
  const input = formEl.querySelector(`[name="${CSS.escape(fieldName)}"]`);
  if (!input) return;

  input.classList.add("pd-input-invalid");
  input.setAttribute("aria-invalid", "true");

  const existing = formEl.querySelector(`.pd-field-error[data-for="${CSS.escape(fieldName)}"]`);
  if (existing) {
    existing.textContent = String(message || "");
    return;
  }
  const errEl = document.createElement("div");
  errEl.className = "pd-field-error";
  errEl.setAttribute("data-for", fieldName);
  errEl.setAttribute("role", "alert");
  errEl.textContent = String(message || "");
  input.insertAdjacentElement("afterend", errEl);
}

export function clearFormErrors(formEl) {
  if (!formEl) return;
  formEl.querySelectorAll(".pd-input-invalid").forEach((el) => {
    el.classList.remove("pd-input-invalid");
    el.removeAttribute("aria-invalid");
  });
  formEl.querySelectorAll(".pd-field-error").forEach((el) => el.remove());
}

export function applyReadonlyState(el, { locked = true, reason = "" } = {}) {
  if (!el) return;
  const isButton = el.tagName === "BUTTON";
  if (locked) {
    if (isButton || el.tagName === "SELECT") {
      el.setAttribute("disabled", "disabled");
    } else {
      el.setAttribute("readonly", "readonly");
    }
    el.classList.add("pd-field-locked");
    el.setAttribute("aria-disabled", "true");
    if (reason) el.setAttribute("title", reason);
  } else {
    el.removeAttribute("disabled");
    el.removeAttribute("readonly");
    el.classList.remove("pd-field-locked");
    el.removeAttribute("aria-disabled");
    if (reason) el.removeAttribute("title");
  }
}

export function serializeForm(formEl) {
  const out = {};
  if (!formEl) return out;
  const fd = new FormData(formEl);
  for (const [key, val] of fd.entries()) {
    if (Object.prototype.hasOwnProperty.call(out, key)) {
      if (Array.isArray(out[key])) out[key].push(val);
      else out[key] = [out[key], val];
    } else {
      out[key] = val;
    }
  }
  return out;
}

export function bindDataActions(root = document, handlers = {}) {
  const dispatch = (eventType) => (e) => {
    const attr =
      eventType === "click"
        ? "data-action"
        : `data-action-${eventType}`;
    const el = e.target.closest(`[${attr}]`);
    if (!el || (root !== document && !root.contains(el))) return;
    const actionName = el.getAttribute(attr);
    const fn = actionName ? handlers[actionName] : null;
    if (typeof fn === "function") {
      fn(el, e);
    }
  };

  const events = ["click", "change", "input", "keydown"];
  const listeners = events.map((evt) => {
    const fn = dispatch(evt);
    root.addEventListener(evt, fn);
    return [evt, fn];
  });

  return () => {
    listeners.forEach(([evt, fn]) => root.removeEventListener(evt, fn));
  };
}

export function bindDigitsOnly(root = document) {
  const handler = (e) => {
    const el = e.target;
    if (el && el.matches && el.matches("[data-digits-only]")) {
      const cleaned = String(el.value || "").replace(/[^0-9]/g, "");
      if (el.value !== cleaned) el.value = cleaned;
    }
  };
  root.addEventListener("input", handler);
  return () => root.removeEventListener("input", handler);
}
