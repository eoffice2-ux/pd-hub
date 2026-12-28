/**
 * public/js/shared/ui/combobox.js
 * Layer 1 — WAI-ARIA Searchable Select / Combobox.
 * Uses viewport-anchored portal dropdown mounted on <body> so lists are
 * never clipped by `overflow-y: auto` inside #appModalRoot modals or drawers.
 */

import { escapeHtml } from "../dom.js";

let comboSeq = 0;

export function createCombobox(inputEl, options = {}) {
  if (!inputEl) return null;

  const {
    items = [],
    fetchItems = null,
    labelKey = "label",
    valueKey = "value",
    secondaryKey = "",
    allowOtherValues = false,
    initialValue = "",
    initialLabel = "",
    placeholder = "",
    emptyText = "No matches found",
    debounceMs = 200,
    onSelect = null
  } = options;

  const listId = `pdComboboxList_${++comboSeq}`;
  let currentValue = initialValue ?? "";
  let currentLabel = initialLabel || (initialValue ? String(initialValue) : "");
  let currentOptions = Array.isArray(items) ? [...items] : [];
  let activeIndex = -1;
  let isOpen = false;
  let debounceTimer = null;

  if (placeholder) inputEl.setAttribute("placeholder", placeholder);
  inputEl.setAttribute("role", "combobox");
  inputEl.setAttribute("aria-autocomplete", "list");
  inputEl.setAttribute("aria-expanded", "false");
  inputEl.setAttribute("aria-controls", listId);
  if (currentLabel) inputEl.value = currentLabel;

  const menuEl = document.createElement("ul");
  menuEl.id = listId;
  menuEl.className = "pd-combobox-menu";
  menuEl.setAttribute("role", "listbox");
  menuEl.hidden = true;
  document.body.appendChild(menuEl);

  function isInsideModal() {
    return Boolean(inputEl.closest("#appModalRoot, .modal, .pd-modal, .pd-drawer"));
  }

  function positionMenu() {
    if (!isOpen) return;
    const rect = inputEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const openUp = spaceBelow < 160 && rect.top > spaceBelow;

    menuEl.classList.toggle("pd-combobox-menu--modal", isInsideModal());
    menuEl.style.left = `${Math.max(8, rect.left)}px`;
    menuEl.style.width = `${Math.max(180, rect.width)}px`;

    if (openUp) {
      menuEl.style.top = "auto";
      menuEl.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 4)}px`;
      menuEl.style.maxHeight = `${Math.min(260, rect.top - 16)}px`;
    } else {
      menuEl.style.bottom = "auto";
      menuEl.style.top = `${rect.bottom + 4}px`;
      menuEl.style.maxHeight = `${Math.min(260, Math.max(120, spaceBelow))}px`;
    }
  }

  function renderMenu(list) {
    currentOptions = Array.isArray(list) ? list : [];
    activeIndex = -1;

    if (currentOptions.length === 0) {
      menuEl.innerHTML = `<li class="pd-combobox-empty">${escapeHtml(emptyText)}</li>`;
    } else {
      menuEl.innerHTML = currentOptions
        .map((item, idx) => {
          const label = String(item?.[labelKey] ?? item?.[valueKey] ?? "");
          const val = String(item?.[valueKey] ?? "");
          const sub = secondaryKey ? String(item?.[secondaryKey] ?? "") : val !== label ? val : "";
          return `
            <li class="pd-combobox-option" role="option" data-idx="${idx}" aria-selected="false">
              <span>${escapeHtml(label)}</span>
              ${sub ? `<span class="pd-combobox-option-sub">${escapeHtml(sub)}</span>` : ""}
            </li>
          `;
        })
        .join("");
    }
    positionMenu();
  }

  function openMenu() {
    if (isOpen) {
      positionMenu();
      return;
    }
    isOpen = true;
    menuEl.hidden = false;
    inputEl.setAttribute("aria-expanded", "true");
    positionMenu();
  }

  function closeMenu() {
    if (!isOpen) return;
    isOpen = false;
    menuEl.hidden = true;
    activeIndex = -1;
    inputEl.setAttribute("aria-expanded", "false");
  }

  function selectOption(item) {
    if (!item) return;
    currentValue = item[valueKey] ?? "";
    currentLabel = String(item[labelKey] ?? currentValue ?? "");
    inputEl.value = currentLabel;
    closeMenu();
    if (typeof onSelect === "function") onSelect(currentValue, item);
  }

  function highlightIndex(nextIdx) {
    const opts = menuEl.querySelectorAll(".pd-combobox-option");
    if (opts.length === 0) return;
    activeIndex = (nextIdx + opts.length) % opts.length;
    opts.forEach((el, i) => {
      const selected = i === activeIndex;
      el.setAttribute("aria-selected", String(selected));
      if (selected) el.scrollIntoView({ block: "nearest" });
    });
  }

  async function runQuery(query) {
    const q = String(query || "").trim().toLowerCase();
    if (typeof fetchItems === "function") {
      const results = await fetchItems(query);
      renderMenu(results || []);
      return;
    }
    const filtered = !q
      ? items
      : items.filter((it) => {
          const l = String(it?.[labelKey] ?? "").toLowerCase();
          const v = String(it?.[valueKey] ?? "").toLowerCase();
          const s = secondaryKey ? String(it?.[secondaryKey] ?? "").toLowerCase() : "";
          return l.includes(q) || v.includes(q) || s.includes(q);
        });
    renderMenu(filtered);
  }

  const onInput = () => {
    openMenu();
    if (allowOtherValues) {
      currentValue = inputEl.value;
      currentLabel = inputEl.value;
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      runQuery(inputEl.value).catch(() => renderMenu([]));
    }, fetchItems ? debounceMs : 0);
  };

  const onFocus = () => {
    openMenu();
    runQuery(inputEl.value).catch(() => renderMenu([]));
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) openMenu();
      highlightIndex(activeIndex + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) openMenu();
      highlightIndex(activeIndex - 1);
    } else if (e.key === "Enter" && isOpen && activeIndex >= 0) {
      e.preventDefault();
      selectOption(currentOptions[activeIndex]);
    } else if (e.key === "Escape") {
      closeMenu();
    }
  };

  const onMenuMouseDown = (e) => {
    // Prevent input blur before selection fires
    const opt = e.target.closest(".pd-combobox-option");
    if (!opt) return;
    e.preventDefault();
    const idx = Number(opt.getAttribute("data-idx"));
    if (Number.isInteger(idx) && currentOptions[idx]) {
      selectOption(currentOptions[idx]);
    }
  };

  const onBlur = () => {
    closeMenu();
    if (!allowOtherValues && inputEl.value !== currentLabel) {
      // Preserve legacy/selected value instead of silently clearing
      inputEl.value = currentLabel;
    }
  };

  const onScrollOrResize = () => {
    if (isOpen) positionMenu();
  };

  inputEl.addEventListener("input", onInput);
  inputEl.addEventListener("focus", onFocus);
  inputEl.addEventListener("keydown", onKeyDown);
  inputEl.addEventListener("blur", onBlur);
  menuEl.addEventListener("mousedown", onMenuMouseDown);
  window.addEventListener("scroll", onScrollOrResize, true);
  window.addEventListener("resize", onScrollOrResize);

  return {
    getValue: () => currentValue,
    getLabel: () => currentLabel,
    setValue: (val, label) => {
      currentValue = val ?? "";
      if (label !== undefined) {
        currentLabel = String(label);
      } else {
        const match = items.find((it) => String(it?.[valueKey]) === String(currentValue));
        currentLabel = match ? String(match[labelKey] ?? currentValue) : String(currentValue || "");
      }
      inputEl.value = currentLabel;
    },
    destroy: () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      inputEl.removeEventListener("input", onInput);
      inputEl.removeEventListener("focus", onFocus);
      inputEl.removeEventListener("keydown", onKeyDown);
      inputEl.removeEventListener("blur", onBlur);
      menuEl.removeEventListener("mousedown", onMenuMouseDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      menuEl.remove();
    }
  };
}
