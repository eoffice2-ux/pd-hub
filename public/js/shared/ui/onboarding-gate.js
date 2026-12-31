/**
 * public/js/shared/ui/onboarding-gate.js
 * Layer 1 — Global Access Gate across ALL 5 portals (/, /trainee/, /client/, /report, /admin/).
 *
 * Strictly preserves `window.location.pathname + window.location.search + window.location.hash`
 * so deep-links (?action=checkin, ?action=feedback&sectionId=..., ?inquiry=..., ?view=..., ?next=...)
 * resume in-place with ZERO `?view=profile` overwrite and ZERO `location.reload()`.
 */

import { escapeHtml } from "../dom.js";
import { t } from "../i18n.js";
import { createApiClient } from "../api-client.js";
import { clearSessionCache } from "../auth-session.js";
import { openModal } from "./modal-engine.js";
import { mountUnifiedProfileView } from "./unified-profile.js";
import { openMandatoryPolicyConsentModal } from "./policy-consent.js";
import { showToast } from "./toast.js";

/**
 * Dynamic Layer 1 org disambiguation modal usable on ALL 5 portals
 * (does not depend on `/trainee/` static `#orgDisambiguationModal`).
 */
export async function openSharedOrgDisambiguationModal(rawName, items = [], { selectOrg, registerPendingOrg } = {}) {
  const candidates = (Array.isArray(items) ? items : []).filter((it) => it && it.name).slice(0, 3);
  let selected = null;

  const candCards = candidates
    .map((cand, idx) => {
      const isOfficial = cand.source === "official" || !String(cand.id || "").startsWith("pd_");
      const badge = isOfficial ? t("policy.org.badge_official") : t("policy.org.badge_pd");
      return `
        <button type="button" class="pd-disambig-card" data-disambig-idx="${idx}" data-org-id="${escapeHtml(cand.id || "")}" data-org-name="${escapeHtml(cand.name || "")}" data-is-new="false">
          <div class="pd-disambig-title">${escapeHtml(cand.name || "")}</div>
          <span class="pd-badge pd-badge-neutral">${escapeHtml(badge)}</span>
        </button>
      `;
    })
    .join("");

  const bodyHtml = `
    <div class="pd-disambig-body">
      <p class="small text-muted mb-3">${escapeHtml(t("onboarding.disambig.desc", { name: rawName }))}</p>
      <div class="pd-disambig-list">
        ${candCards}
        <button type="button" class="pd-disambig-card pd-disambig-card--new" data-org-id="NEW" data-org-name="${escapeHtml(rawName)}" data-is-new="true">
          <div class="pd-disambig-title"><i class="fas fa-plus-circle me-1" aria-hidden="true"></i>${escapeHtml(t("onboarding.disambig.new_title"))}</div>
          <span class="small text-muted">${escapeHtml(t("onboarding.disambig.new_desc", { name: rawName }))}</span>
        </button>
      </div>
    </div>
  `;

  const footerHtml = `
    <button type="button" class="pd-btn pd-btn-outline" data-disambig-cancel>${escapeHtml(t("profile.btn.cancel"))}</button>
    <button type="button" class="pd-btn pd-btn-primary" data-disambig-confirm disabled>${escapeHtml(t("onboarding.disambig.confirm"))}</button>
  `;

  const handle = openModal({
    title: t("onboarding.disambig.title"),
    size: "md",
    content: bodyHtml,
    footer: footerHtml,
    closeOnBackdrop: true,
    closeOnEsc: true
  });

  const confirmBtn = handle.el.querySelector("[data-disambig-confirm]");
  const cards = handle.el.querySelectorAll(".pd-disambig-card");
  cards.forEach((card) => {
    card.addEventListener("click", () => {
      cards.forEach((c) => c.classList.remove("is-selected"));
      card.classList.add("is-selected");
      selected = {
        id: card.getAttribute("data-org-id") || "",
        name: card.getAttribute("data-org-name") || "",
        isNew: card.getAttribute("data-is-new") === "true"
      };
      if (confirmBtn) confirmBtn.disabled = false;
    });
  });

  handle.el.querySelector("[data-disambig-cancel]")?.addEventListener("click", () => handle.close());
  confirmBtn?.addEventListener("click", async () => {
    if (!selected) return;
    confirmBtn.disabled = true;
    try {
      if (selected.isNew && typeof registerPendingOrg === "function") {
        await registerPendingOrg(selected.name);
      } else if (typeof selectOrg === "function") {
        selectOrg(selected.name, selected.id);
      }
      handle.close();
    } catch (err) {
      confirmBtn.disabled = false;
      showToast(err?.message || t("common.error_generic"), { type: "danger" });
    }
  });
}

function buildOnboardingNoticeHtml(isStaffPreRegistered) {
  const titleKey = isStaffPreRegistered ? "onboarding.prereg.title" : "onboarding.new.title";
  const descKey = isStaffPreRegistered ? "onboarding.prereg.desc" : "onboarding.new.desc";
  return `
    <div class="pd-inline-alert pd-inline-alert--info" role="status" style="margin-bottom:16px;">
      <div class="d-flex gap-3 align-items-start">
        <i class="fas fa-user-check fa-lg flex-shrink-0 mt-1" aria-hidden="true"></i>
        <div>
          <strong class="d-block mb-1" data-i18n="${escapeHtml(titleKey)}">${escapeHtml(t(titleKey))}</strong>
          <span data-i18n="${escapeHtml(descKey)}">${escapeHtml(t(descKey))}</span>
        </div>
      </div>
    </div>
  `;
}

/**
 * Runs the global onboarding / policy consent gate BEFORE mounting portal shell or bindPortalHistory().
 * Calls `onReady(savedProfileOrNull)` when the user is clear to proceed to their destination URL.
 */
export async function runGlobalAccessGate(
  me,
  {
    portal = "hub",
    apiClient = createApiClient(),
    mountHostEl = null,
    hideWhileActiveEls = [],
    shouldRestoreOnReady = null,
    onReady = null
  } = {}
) {
  const proceed = (data = null) => {
    if (typeof onReady === "function") onReady(data);
  };

  if (!me?.authenticated || !me.gateMode || me.gateMode === "ready") {
    proceed(null);
    return { gated: false, mode: "ready" };
  }

  // Case 1: Existing user with complete self-confirmed profile, only missing latest policy consent
  if (me.gateMode === "policy" && me.policyConsent?.required === true) {
    const prevDisplay = hideWhileActiveEls.map((el) => ({
      el,
      hadHidden: el?.classList?.contains("hidden"),
      hadDNone: el?.classList?.contains("d-none"),
      prevInlineDisplay: el?.style?.display || ""
    }));
    hideWhileActiveEls.forEach((el) => {
      if (!el) return;
      el.classList.add("hidden", "d-none");
      el.style.display = "none";
    });
    await openMandatoryPolicyConsentModal({
      me,
      portal,
      apiClient,
      onAccepted: () => {
        const restore = typeof shouldRestoreOnReady === "function" ? shouldRestoreOnReady() !== false : true;
        if (restore) {
          prevDisplay.forEach(({ el, hadHidden, hadDNone, prevInlineDisplay }) => {
            if (!el) return;
            if (!hadHidden) el.classList.remove("hidden");
            if (!hadDNone) el.classList.remove("d-none");
            el.style.display = prevInlineDisplay;
          });
        } else {
          document.documentElement.classList.add("auth-checking");
        }
        clearSessionCache();
        proceed(null);
      }
    });
    document.documentElement.classList.remove("auth-checking");
    return { gated: true, mode: "policy" };
  }

  // Case 2: New user OR incomplete profile OR PD pre-registered unconfirmed profile
  if (me.gateMode === "onboarding" && mountHostEl) {
    const originalUrl = window.location.href;
    const prevDisplay = hideWhileActiveEls.map((el) => ({
      el,
      hadHidden: el?.classList?.contains("hidden"),
      hadDNone: el?.classList?.contains("d-none"),
      prevInlineDisplay: el?.style?.display || ""
    }));
    hideWhileActiveEls.forEach((el) => {
      if (!el) return;
      el.classList.add("hidden", "d-none");
      el.style.display = "none";
    });

    mountHostEl.classList.remove("hidden", "d-none");
    mountHostEl.innerHTML = `<section class="pd-onboarding-host" data-onboarding-host></section>`;
    document.documentElement.classList.remove("auth-checking");
    const hostInner = mountHostEl.querySelector("[data-onboarding-host]");

    const onPopState = () => {
      try {
        window.history.pushState(window.history.state, "", originalUrl);
      } catch (_) {}
      showToast(t("onboarding.guard_back"), { type: "warning" });
    };
    window.addEventListener("popstate", onPopState);

    let profileData = {
      email: me.email,
      isNew: Boolean(me.profileStatus?.isNew),
      isStaffPreRegistered: Boolean(me.profileStatus?.isStaffPreRegistered),
      policyConsent: me.policyConsent || null
    };
    try {
      const res = await apiClient.get("/api/profile");
      if (res?.data) profileData = { ...profileData, ...res.data };
    } catch (_) {}

    const handle = mountUnifiedProfileView(hostInner, {
      apiClient,
      profileEndpoint: "/api/profile",
      initialData: profileData,
      skipAutoLoad: true,
      enableEiuAcademicFields: true,
      requireOrgSelection: true,
      requirePolicyConsent: true,
      portalName: portal,
      hidePinSection: true,
      forceEditMode: true,
      titleKey: "onboarding.page_title",
      noticeHtml: buildOnboardingNoticeHtml(Boolean(me.profileStatus?.isStaffPreRegistered)),
      onOrgDisambiguation: async (rawName, items, helpers) => {
        await openSharedOrgDisambiguationModal(rawName, items, helpers);
      },
      onProfileUpdated: (savedData) => {
        window.removeEventListener("popstate", onPopState);
        handle?.destroy?.();
        mountHostEl.innerHTML = "";
        mountHostEl.classList.add("hidden", "d-none");
        const restore = typeof shouldRestoreOnReady === "function" ? shouldRestoreOnReady() !== false : true;
        if (restore) {
          prevDisplay.forEach(({ el, hadHidden, hadDNone, prevInlineDisplay }) => {
            if (!el) return;
            if (!hadHidden) el.classList.remove("hidden");
            if (!hadDNone) el.classList.remove("d-none");
            el.style.display = prevInlineDisplay;
          });
        } else {
          document.documentElement.classList.add("auth-checking");
        }
        clearSessionCache();
        me.gateMode = "ready";
        if (me.profileStatus) me.profileStatus.needsProfileOnboarding = false;
        if (me.policyConsent) me.policyConsent.required = false;
        proceed(savedData);
      }
    });

    return { gated: true, mode: "onboarding", handle };
  }

  proceed(null);
  return { gated: false, mode: "ready" };
}
