/**
 * public/js/shared/ui/combobox.js
 * Layer 1 — WAI-ARIA Searchable Select / Combobox.
 * Uses viewport-anchored portal dropdown mounted on <body> so lists are
 * never clipped by `overflow-y: auto` inside #appModalRoot modals or drawers.
 * Dynamically sets z-index = activeDialogZ + 2 (capped < --z-loading: 1090).
 */

import { escapeHtml } from "../dom.js";
import { t } from "../i18n.js";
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
  const autoBadge = !badgeHtml && item?.source === "pd_verified"
    ? `<span class="pd-org-source-badge">${escapeHtml(t("org.badge_pd_verified"))}</span>`
    : badgeHtml || "";
  return `<li class="pd-combobox-option pd-combobox-option--bilingual" role="option" data-idx="${idx}" aria-selected="false">
    <div class="pd-combobox-option-main"><span>${escapeHtml(primary)}</span>${autoBadge}</div>
    ${showAlt ? `<div class="pd-combobox-option-sub-lang">${escapeHtml(alt)}</div>` : ""}
    ${idRow}
  </li>`;
}

/**
 * Pure geometry helper enforcing strict No-Overlap with inputRect under visualViewport.
 * Never clamps top downward across [inputRect.top, inputRect.bottom]; caps maxHeight strictly to avail.
 */
export function computeMenuPosition(inputRect, viewport = {}, menuContentHeight = 0, opts = {}) {
  const vvTop = Number.isFinite(viewport?.vvTop) ? viewport.vvTop : 0;
  const vvLeft = Number.isFinite(viewport?.vvLeft) ? viewport.vvLeft : 0;
  const vvHeight = Number.isFinite(viewport?.vvHeight) ? viewport.vvHeight : 800;
  const vvWidth = Number.isFinite(viewport?.vvWidth) ? viewport.vvWidth : 375;
  const vvBottom = vvTop + vvHeight;

  const margin = opts.margin ?? 8;
  const gap = opts.gap ?? 4;
  const maxCap = opts.maxCap ?? 260;
  const preferBelowThreshold = opts.preferBelowThreshold ?? 140;

  const rectTop = Number(inputRect?.top ?? 0);
  const rectBottom = Number(inputRect?.bottom ?? rectTop);
  const rectLeft = Number(inputRect?.left ?? margin);
  const rectWidth = Number(inputRect?.width ?? 180);

  const spaceBelow = Math.max(0, Math.floor(vvBottom - margin - (rectBottom + gap)));
  const spaceAbove = Math.max(0, Math.floor((rectTop - gap) - (vvTop + margin)));
  const openUp = spaceBelow < preferBelowThreshold && spaceAbove > spaceBelow;

  const avail = openUp ? spaceAbove : spaceBelow;
  const maxHeight = Math.min(maxCap, avail);
  const rawContent = Math.max(0, Math.ceil(Number(menuContentHeight) || 0));
  const renderedH = Math.min(maxHeight, rawContent > 0 ? rawContent : maxHeight);

  const maxMenuWidth = Math.max(120, vvWidth - margin * 2);
  const width = Math.round(Math.min(maxMenuWidth, Math.max(180, rectWidth)));
  const left = Math.round(
    Math.max(vvLeft + margin, Math.min(rectLeft, vvLeft + vvWidth - margin - width))
  );

  // Strict No-Overlap: never force top downward across inputRect when space above is tight
  const top = openUp
    ? Math.round(rectTop - gap - renderedH)
    : Math.round(rectBottom + gap);

  return {
    top,
    left,
    width,
    maxHeight,
    openUp,
    hidden: maxHeight < 24
  };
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
  let repositionTimers = [];
  let querySeq = 0;

  if (placeholder) inputEl.setAttribute("placeholder", placeholder);
  inputEl.setAttribute("role", "combobox");
  inputEl.setAttribute("aria-autocomplete", "list");
  inputEl.setAttribute("aria-expanded", "false");
  inputEl.setAttribute("aria-controls", listId);
  if (currentLabel) inputEl.value = currentLabel;

  // DOM-anchor menu inside a position:relative wrapper around inputEl
  // so iOS WebKit visualViewport shifts can never detach or overlap the menu.
  const existingWrap = inputEl.parentElement?.classList?.contains("pd-combobox-wrap")
    ? inputEl.parentElement
    : null;
  let createdWrap = false;
  let wrapEl = existingWrap;
  if (!wrapEl && inputEl.parentNode) {
    wrapEl = document.createElement("div");
    wrapEl.className = "pd-combobox-wrap";
    inputEl.parentNode.insertBefore(wrapEl, inputEl);
    wrapEl.appendChild(inputEl);
    createdWrap = true;
  }

  const menuEl = document.createElement("ul");
  menuEl.id = listId;
  menuEl.className = "pd-combobox-menu";
  menuEl.setAttribute("role", "listbox");
  menuEl.hidden = true;
  if (wrapEl) {
    wrapEl.appendChild(menuEl);
  } else {
    document.body.appendChild(menuEl);
  }

  function isInsideModal() {
    return Boolean(inputEl.closest("#appModalRoot, .modal, .pd-modal, .pd-drawer"));
  }

  function findClippingAncestor(el) {
    let node = el.parentElement;
    while (node && node !== document.body && node !== document.documentElement) {
      if (node.classList?.contains("pd-combobox-wrap")) {
        node = node.parentElement;
        continue;
      }
      const oy = getComputedStyle(node).overflowY;
      if ((oy === "auto" || oy === "scroll" || oy === "hidden" || oy === "clip") && node.clientHeight > 0) {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  function clearRepositionTimers() {
    while (repositionTimers.length > 0) {
      clearTimeout(repositionTimers.pop());
    }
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

    let effectiveTop = vvTop;
    let effectiveBottom = vvBottom;
    const inModal = isInsideModal();
    if (inModal) {
      const clipEl = findClippingAncestor(inputEl);
      if (clipEl) {
        const cr = clipEl.getBoundingClientRect();
        effectiveTop = Math.max(vvTop, cr.top);
        effectiveBottom = Math.min(vvBottom, cr.bottom);
      }
    }

    const viewport = {
      vvTop: effectiveTop,
      vvLeft,
      vvHeight: Math.max(0, effectiveBottom - effectiveTop),
      vvWidth
    };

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

    const contentH = menuEl.scrollHeight ? menuEl.scrollHeight + 2 : 0;
    const pos = computeMenuPosition(rect, viewport, contentH);
    menuEl.classList.toggle("pd-combobox-menu--up", pos.openUp);
    menuEl.style.left = "0";
    menuEl.style.right = "0";
    menuEl.style.width = "100%";
    menuEl.style.top = pos.openUp ? "auto" : "calc(100% + 4px)";
    menuEl.style.bottom = pos.openUp ? "calc(100% + 4px)" : "auto";
    if (pos.hidden) {
      menuEl.style.maxHeight = "0px";
      menuEl.style.visibility = "hidden";
    } else {
      menuEl.style.maxHeight = `${Math.max(40, pos.maxHeight)}px`;
      menuEl.style.visibility = "";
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
    clearRepositionTimers();
    detachViewportListeners();
    if (!isOpen) return;
    isOpen = false;
    menuEl.hidden = true;
    menuEl.style.visibility = "";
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
    const vv = window.visualViewport;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvBottom = vvTop + vvHeight;
    const isMobile = window.innerWidth <= 768 || (vv && vv.height < 650);
    if (isMobile) {
      const rect = inputEl.getBoundingClientRect();
      if (rect.top > vvTop + vvHeight * 0.45 || vvBottom - rect.bottom < 200) {
        try { inputEl.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" }); } catch (_) {}
      }
      clearRepositionTimers();
      [150, 350].forEach((ms) => {
        repositionTimers.push(setTimeout(() => {
          if (isOpen) positionMenu();
        }, ms));
      });
    }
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
      clearRepositionTimers();
      detachViewportListeners();
      inputEl.removeEventListener("input", onInput);
      inputEl.removeEventListener("focus", onFocus);
      inputEl.removeEventListener("keydown", onKeyDown);
      inputEl.removeEventListener("blur", onBlur);
      menuEl.removeEventListener("mousedown", onMenuMouseDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
      menuEl.remove();
      if (createdWrap && wrapEl && wrapEl.parentNode) {
        wrapEl.parentNode.insertBefore(inputEl, wrapEl);
        wrapEl.remove();
      }
    }
  };
}
