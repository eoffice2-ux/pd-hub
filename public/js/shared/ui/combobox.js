/**
 * public/js/shared/ui/combobox.js
 * Layer 1 — WAI-ARIA Searchable Select / Combobox.
 * Uses viewport-anchored portal dropdown mounted on <body> so lists are
 * never clipped by `overflow-y: auto` inside #appModalRoot modals or drawers.
 * Dynamically sets z-index = activeDialogZ + 2 (capped < --z-loading: 1090).
 */

import { escapeHtml } from "../dom.js";
import { normalizeVnText } from "../text-normalize.js";
import { getTopModalZIndex } from "./modal-engine.js";

/**
 * Shared bilingual organization combobox option renderer.
 * Displays primary name in active UI language + muted secondary language when distinct.
 */
export function renderBilingualOrgOption(item, idx, { lang = "vi", showId = false, badgeHtml = "" } = {}) {
  const vn = String(item?.name_vn || item?.nameVn || item?.company_name_vn || "").trim();
  const en = String(item?.name_gb || item?.nameEn || item?.name_en || item?.company_name_en || "").trim();
  const fallback = String(item?.label || item?.name || item?.company_name || "").trim();
  const id = String(item?.id || item?.company_id || item?.cid || "").trim();
  const primary = lang === "en" ? (en || vn || fallback || id) : (vn || en || fallback || id);
  const alt = lang === "en" ? vn : en;
  const showAlt = Boolean(alt && normalizeVnText(alt) !== normalizeVnText(primary));
  const idRow = showId && id ? `<div class="pd-combobox-option-sub">${escapeHtml(id)}</div>` : "";
  return `<li class="pd-combobox-option pd-combobox-option--bilingual" role="option" data-idx="${idx}" aria-selected="false">
    <div class="pd-combobox-option-main"><span>${escapeHtml(primary)}</span>${badgeHtml || ""}</div>
    ${showAlt ? `<div class="pd-combobox-option-sub-lang">${escapeHtml(alt)}</div>` : ""}
    ${idRow}
  </li>`;
}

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
    loadingText = "Searching...",
    minQueryLength = 0,
    debounceMs = 200,
    renderOption = null,
    footerAction = null,
    onNoExactMatch = null,
    onSelect = null
  } = options;

  const listId = `pdComboboxList_${++comboSeq}`;
  let currentValue = initialValue ?? "";
  let currentLabel = initialLabel || (initialValue ? String(initialValue) : "");
  let currentOptions = Array.isArray(items) ? [...items] : [];
  let lastWarning = "";
  let activeIndex = -1;
  let isOpen = false;
  let vvAttached = false;
  let debounceTimer = null;
  let querySeq = 0;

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
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvWidth = vv ? vv.width : window.innerWidth;
    const vvBottom = vvTop + vvHeight;
    const margin = 8;
    const gap = 4;

    const spaceBelow = Math.max(0, vvBottom - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - vvTop - gap - margin);
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;

    const inModal = isInsideModal();
    menuEl.classList.toggle("pd-combobox-menu--modal", inModal);
    if (inModal) {
      const ancestorModal = inputEl.closest(".modal.show, .pd-modal--open");
      const ancestorZ = ancestorModal
        ? Number.parseInt(getComputedStyle(ancestorModal).zIndex, 10) || 0
        : 0;
      const activeDialogZ = Math.max(getTopModalZIndex() || 0, ancestorZ || 1055);
      menuEl.style.zIndex = String(Math.min(1089, activeDialogZ + 2));
    } else {
      menuEl.style.zIndex = "";
    }

    const maxMenuWidth = Math.max(120, vvWidth - margin * 2);
    const width = Math.min(maxMenuWidth, Math.max(180, rect.width));
    const clampedLeft = Math.max(
      vvLeft + margin,
      Math.min(rect.left, vvLeft + vvWidth - margin - width)
    );
    menuEl.style.left = `${Math.round(clampedLeft)}px`;
    menuEl.style.width = `${Math.round(width)}px`;

    const avail = openUp ? spaceAbove : spaceBelow;
    const maxH = Math.min(260, Math.max(48, Math.floor(avail)));
    menuEl.style.maxHeight = `${maxH}px`;
    menuEl.style.bottom = "auto";

    if (openUp) {
      const menuH = Math.min(maxH, menuEl.scrollHeight || maxH);
      menuEl.style.top = `${Math.round(Math.max(vvTop + margin, rect.top - gap - menuH))}px`;
    } else {
      menuEl.style.top = `${Math.round(Math.max(vvTop + margin, rect.bottom + gap))}px`;
    }
  }

  function renderMenu(list, query = "", warning = "") {
    currentOptions = Array.isArray(list) ? list : [];
    lastWarning = String(warning || "");
    activeIndex = -1;

    const parts = [];
    if (lastWarning) {
      parts.push(`<li class="pd-combobox-empty" style="color:var(--status-warning-fg)">${escapeHtml(lastWarning)}</li>`);
    }

    if (currentOptions.length === 0) {
      parts.push(`<li class="pd-combobox-empty">${escapeHtml(emptyText)}</li>`);
    } else {
      currentOptions.forEach((item, idx) => {
        if (typeof renderOption === "function") {
          parts.push(renderOption(item, idx));
          return;
        }
        const label = String(item?.[labelKey] ?? item?.[valueKey] ?? "");
        const val = String(item?.[valueKey] ?? "");
        const sub = secondaryKey ? String(item?.[secondaryKey] ?? "") : val !== label ? val : "";
        parts.push(`
          <li class="pd-combobox-option" role="option" data-idx="${idx}" aria-selected="false">
            <span>${escapeHtml(label)}</span>
            ${sub ? `<span class="pd-combobox-option-sub">${escapeHtml(sub)}</span>` : ""}
          </li>
        `);
      });
    }

    const q = String(query || "").trim();
    if (q && typeof footerAction === "function") {
      const footerHtml = footerAction(q, currentOptions);
      if (footerHtml) parts.push(footerHtml);
    } else if (q && typeof onNoExactMatch === "function") {
      const qNorm = normalizeVnText(q);
      const hasExact = currentOptions.some(
        (it) => normalizeVnText(it?.[labelKey] ?? "") === qNorm
      );
      if (!hasExact) {
        parts.push(`<li class="pd-combobox-option" role="option" data-footer-action="1">${escapeHtml(q)}</li>`);
      }
    }

    menuEl.innerHTML = parts.join("");
    positionMenu();
  }

  function attachViewportListeners() {
    if (vvAttached || !window.visualViewport) return;
    window.visualViewport.addEventListener("resize", onScrollOrResize);
    window.visualViewport.addEventListener("scroll", onScrollOrResize);
    vvAttached = true;
  }

  function detachViewportListeners() {
    if (!vvAttached || !window.visualViewport) return;
    window.visualViewport.removeEventListener("resize", onScrollOrResize);
    window.visualViewport.removeEventListener("scroll", onScrollOrResize);
    vvAttached = false;
  }

  function openMenu() {
    if (isOpen) {
      positionMenu();
      return;
    }
    isOpen = true;
    menuEl.hidden = false;
    inputEl.setAttribute("aria-expanded", "true");
    attachViewportListeners();
    positionMenu();
  }

  function closeMenu() {
    ++querySeq;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    detachViewportListeners();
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
    const seq = ++querySeq;
    const q = String(query || "").trim();
    if (q.length < minQueryLength) {
      closeMenu();
      return;
    }
    if (typeof fetchItems === "function") {
      currentOptions = [];
      activeIndex = -1;
      menuEl.innerHTML = `<li class="pd-combobox-empty">${escapeHtml(loadingText)}</li>`;
      positionMenu();
      const res = await fetchItems(q);
      if (seq !== querySeq || !isOpen) return;
      if (Array.isArray(res)) {
        renderMenu(res, q);
      } else if (res && typeof res === "object") {
        renderMenu(res.items || [], q, res.warning || "");
      } else {
        renderMenu([], q);
      }
      return;
    }
    const qLower = q.toLowerCase();
    const filtered = !qLower
      ? items
      : items.filter((it) => {
          const l = String(it?.[labelKey] ?? "").toLowerCase();
          const v = String(it?.[valueKey] ?? "").toLowerCase();
          const s = secondaryKey ? String(it?.[secondaryKey] ?? "").toLowerCase() : "";
          return l.includes(qLower) || v.includes(qLower) || s.includes(qLower);
        });
    renderMenu(filtered, q);
  }

  const onInput = () => {
    if (allowOtherValues) {
      currentValue = inputEl.value;
      currentLabel = inputEl.value;
    }
    const trimmed = String(inputEl.value || "").trim();
    if (trimmed.length < minQueryLength) {
      closeMenu();
      return;
    }
    if (typeof fetchItems === "function") {
      ++querySeq;
      currentOptions = [];
      activeIndex = -1;
      menuEl.innerHTML = `<li class="pd-combobox-empty">${escapeHtml(loadingText)}</li>`;
    }
    openMenu();
    if (debounceTimer) clearTimeout(debounceTimer);
    const seqAtSchedule = querySeq;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runQuery(inputEl.value).catch(() => {
        if (seqAtSchedule === querySeq && isOpen) renderMenu([], inputEl.value);
      });
    }, fetchItems ? debounceMs : 0);
  };

  const onFocus = () => {
    if (String(inputEl.value || "").trim().length < minQueryLength) return;
    openMenu();
    runQuery(inputEl.value).catch(() => {
      if (isOpen) renderMenu([], inputEl.value);
    });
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
      const opts = menuEl.querySelectorAll(".pd-combobox-option");
      const activeEl = opts[activeIndex];
      if (!activeEl) return;
      const rawIdx = activeEl.getAttribute("data-idx");
      if (rawIdx !== null) {
        const idx = Number(rawIdx);
        if (Number.isInteger(idx) && currentOptions[idx]) {
          selectOption(currentOptions[idx]);
        }
        return;
      }
      if (typeof onNoExactMatch === "function") {
        closeMenu();
        onNoExactMatch(inputEl.value.trim(), currentOptions);
        return;
      }
      activeEl.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    } else if (e.key === "Escape") {
      if (isOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
      }
    }
  };

  const onMenuMouseDown = (e) => {
    const footerEl = e.target.closest("[data-footer-action]");
    if (footerEl && typeof onNoExactMatch === "function") {
      e.preventDefault();
      closeMenu();
      onNoExactMatch(inputEl.value.trim(), currentOptions);
      return;
    }
    const opt = e.target.closest(".pd-combobox-option");
    if (!opt) return;
    e.preventDefault();
    const rawIdx = opt.getAttribute("data-idx");
    if (rawIdx === null) return;
    const idx = Number(rawIdx);
    if (Number.isInteger(idx) && currentOptions[idx]) {
      selectOption(currentOptions[idx]);
    }
  };

  const onBlur = () => {
    closeMenu();
    if (!allowOtherValues && inputEl.value !== currentLabel) {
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
    getLastResults: () => [...currentOptions],
    getLastWarning: () => lastWarning,
    close: closeMenu,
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
      detachViewportListeners();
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
