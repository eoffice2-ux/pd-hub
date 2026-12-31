/**
 * public/js/shared/ui/policy-consent.js
 * Layer 1 — Platform Policy Viewer, Non-Dismissible Re-Consent Modal & Global Portal Hooks.
 * Handles `pd:open-policy` CustomEvent from portal-switcher.js & `[data-action="open-policy"]` links.
 */

import { escapeHtml } from "../dom.js";
import { t, getLang, onLangChange } from "../i18n.js";
import { formatVnDateTime } from "../date-format.js";
import { createApiClient } from "../api-client.js";
import { BUNDLED_POLICY_DEFAULT, renderSafePolicyMarkdown } from "../policy-content.js";
import { openModal } from "./modal-engine.js";
import { withGlobalLoading } from "./loading-overlay.js";
import { showInlineAlert, clearInlineAlert } from "./toast.js";

let policyHooksBound = false;
let activeConsentModal = null;

export async function fetchActivePolicy(apiClient = createApiClient()) {
  try {
    const res = await apiClient.get("/api/policy/active");
    const d = res?.data;
    if (d && d.version && (d.contentVi || d.contentEn)) {
      return d;
    }
  } catch (_) {}
  return { ...BUNDLED_POLICY_DEFAULT };
}

function getLocalizedPolicy(policy) {
  const lang = getLang();
  const isEn = lang === "en";
  return {
    version: policy?.version || BUNDLED_POLICY_DEFAULT.version,
    title: isEn
      ? (policy?.titleEn || BUNDLED_POLICY_DEFAULT.titleEn)
      : (policy?.titleVi || BUNDLED_POLICY_DEFAULT.titleVi),
    content: isEn
      ? (policy?.contentEn || BUNDLED_POLICY_DEFAULT.contentEn)
      : (policy?.contentVi || BUNDLED_POLICY_DEFAULT.contentVi),
    contactEmail: policy?.contactEmail || BUNDLED_POLICY_DEFAULT.contactEmail
  };
}

function buildAcceptedMetaHtml(policyConsent, currentVersion) {
  if (!policyConsent?.acceptedAt) return "";
  const ver = policyConsent.acceptedVersion || currentVersion || "";
  const fmt = formatVnDateTime(policyConsent.acceptedAt) || String(policyConsent.acceptedAt);
  return `
    <div class="pd-policy-accepted-meta">
      <i class="fas fa-check-circle" aria-hidden="true"></i>
      <span>${escapeHtml(t("policy.accepted_meta", { version: ver, time: fmt }))}</span>
    </div>
  `;
}

/**
 * Opens read-only Policy Viewer Modal (can be closed with X / Esc / backdrop / Close button).
 */
export async function openPolicyViewerModal({ policy = null, policyConsent = null, apiClient = createApiClient() } = {}) {
  const activePolicy = policy || (await fetchActivePolicy(apiClient));
  const loc = getLocalizedPolicy(activePolicy);

  let offLang = null;
  const bodyHtml = `
    <div class="pd-policy-viewer" data-policy-viewer>
      <div class="pd-policy-meta-row">
        <span class="pd-badge pd-badge-neutral pd-policy-ver-badge">${escapeHtml(t("policy.version_label"))} ${escapeHtml(loc.version)}</span>
        <span class="pd-policy-contact-chip">
          <i class="fas fa-envelope" aria-hidden="true"></i>
          <a href="mailto:${escapeHtml(loc.contactEmail)}" class="pd-policy-link">${escapeHtml(loc.contactEmail)}</a>
        </span>
      </div>
      <div data-policy-meta-accepted>${buildAcceptedMetaHtml(policyConsent, loc.version)}</div>
      <div class="pd-policy-scroll" data-policy-scroll tabindex="0">
        ${renderSafePolicyMarkdown(loc.content)}
      </div>
    </div>
  `;

  const handle = openModal({
    title: loc.title,
    size: "lg",
    content: bodyHtml,
    footer: `<button type="button" class="pd-btn pd-btn-outline" data-policy-close>${escapeHtml(t("common.close"))}</button>`,
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => {
      offLang?.();
    }
  });

  handle.el.querySelector("[data-policy-close]")?.addEventListener("click", () => handle.close());

  offLang = onLangChange(() => {
    const next = getLocalizedPolicy(activePolicy);
    const titleEl = handle.el.querySelector(".pd-modal-title");
    if (titleEl) titleEl.textContent = next.title;
    const scrollEl = handle.el.querySelector("[data-policy-scroll]");
    if (scrollEl) scrollEl.innerHTML = renderSafePolicyMarkdown(next.content);
    const accEl = handle.el.querySelector("[data-policy-meta-accepted]");
    if (accEl) accEl.innerHTML = buildAcceptedMetaHtml(policyConsent, next.version);
    const closeBtn = handle.el.querySelector("[data-policy-close]");
    if (closeBtn) closeBtn.textContent = t("common.close");
  });

  return handle;
}

/**
 * Opens NON-DISMISSIBLE mandatory Policy Consent Modal for existing users
 * whose account has not accepted the active policy version.
 */
export async function openMandatoryPolicyConsentModal({
  me = null,
  portal = "trainee",
  apiClient = createApiClient(),
  onAccepted = null
} = {}) {
  if (activeConsentModal) return activeConsentModal;

  const activePolicy = await fetchActivePolicy(apiClient);
  const loc = getLocalizedPolicy(activePolicy);

  let offLang = null;
  const bodyHtml = `
    <div class="pd-policy-consent-wrap" data-policy-consent-modal>
      <p class="pd-policy-intro" data-policy-intro>${escapeHtml(t("policy.consent.intro", { version: loc.version }))}</p>
      <div class="pd-policy-meta-row">
        <span class="pd-badge pd-badge-neutral pd-policy-ver-badge">${escapeHtml(t("policy.version_label"))} ${escapeHtml(loc.version)}</span>
        <span class="pd-policy-contact-chip">
          <i class="fas fa-envelope" aria-hidden="true"></i>
          <a href="mailto:${escapeHtml(loc.contactEmail)}" class="pd-policy-link">${escapeHtml(loc.contactEmail)}</a>
        </span>
      </div>
      <div class="pd-policy-scroll" data-policy-scroll tabindex="0">
        ${renderSafePolicyMarkdown(loc.content)}
      </div>
      <div data-policy-alert hidden></div>
      <label class="pd-policy-check-box">
        <input type="checkbox" data-policy-accept-check />
        <span data-policy-check-label>${escapeHtml(t("policy.checkbox_label", { version: loc.version }))}</span>
      </label>
    </div>
  `;

  const footerHtml = `
    <div class="pd-policy-consent-actions">
      <button type="button" class="pd-btn pd-btn-outline" data-policy-decline>
        <i class="fas fa-sign-out-alt" aria-hidden="true"></i>
        <span data-policy-decline-lbl>${escapeHtml(t("policy.btn.decline_logout"))}</span>
      </button>
      <button type="button" class="pd-btn pd-btn-primary" data-policy-confirm disabled>
        <i class="fas fa-check-circle" aria-hidden="true"></i>
        <span data-policy-confirm-lbl>${escapeHtml(t("policy.btn.confirm_continue"))}</span>
      </button>
    </div>
  `;

  const handle = openModal({
    title: loc.title,
    size: "lg",
    content: bodyHtml,
    footer: footerHtml,
    closeOnBackdrop: false,
    closeOnEsc: false,
    onClose: () => {
      offLang?.();
      activeConsentModal = null;
    }
  });
  activeConsentModal = handle;

  // Defensive: ensure close button cannot exist even if modal-engine ignores showCloseButton
  handle.el.querySelector(".pd-modal-close")?.remove();

  const chk = handle.el.querySelector("[data-policy-accept-check]");
  const confirmBtn = handle.el.querySelector("[data-policy-confirm]");
  const declineBtn = handle.el.querySelector("[data-policy-decline]");
  const alertEl = handle.el.querySelector("[data-policy-alert]");

  chk?.addEventListener("change", () => {
    if (confirmBtn) confirmBtn.disabled = !chk.checked;
    clearInlineAlert(alertEl);
  });

  declineBtn?.addEventListener("click", () => {
    if (typeof window !== "undefined" && typeof window.clearMultiPortalSession === "function") {
      window.clearMultiPortalSession();
    }
    window.location.replace("/");
  });

  confirmBtn?.addEventListener("click", async () => {
    if (!chk?.checked) {
      if (alertEl) alertEl.hidden = false;
      showInlineAlert(alertEl, t("policy.err.consent_required"), "warning");
      return;
    }
    confirmBtn.disabled = true;
    clearInlineAlert(alertEl);
    try {
      const res = await withGlobalLoading(
        () => apiClient.post("/api/policy/accept", {
          accepted: true,
          policyAccepted: true,
          policyVersion: activePolicy.version,
          portal
        }),
        { message: t("common.saving"), buttonEl: confirmBtn }
      );
      if (me && res?.data) {
        me.policyConsent = res.data;
        me.gateMode = "ready";
      }
      handle.close();
      if (typeof onAccepted === "function") onAccepted(res?.data || null);
    } catch (err) {
      confirmBtn.disabled = !chk.checked;
      if (alertEl) alertEl.hidden = false;
      showInlineAlert(alertEl, err?.message || t("common.error_generic"), "danger");
    }
  });

  offLang = onLangChange(() => {
    const next = getLocalizedPolicy(activePolicy);
    const titleEl = handle.el.querySelector(".pd-modal-title");
    if (titleEl) titleEl.textContent = next.title;
    const introEl = handle.el.querySelector("[data-policy-intro]");
    if (introEl) introEl.textContent = t("policy.consent.intro", { version: next.version });
    const scrollEl = handle.el.querySelector("[data-policy-scroll]");
    if (scrollEl) scrollEl.innerHTML = renderSafePolicyMarkdown(next.content);
    const chkLbl = handle.el.querySelector("[data-policy-check-label]");
    if (chkLbl) chkLbl.textContent = t("policy.checkbox_label", { version: next.version });
    const decLbl = handle.el.querySelector("[data-policy-decline-lbl]");
    if (decLbl) decLbl.textContent = t("policy.btn.decline_logout");
    const conLbl = handle.el.querySelector("[data-policy-confirm-lbl]");
    if (conLbl) conLbl.textContent = t("policy.btn.confirm_continue");
  });

  return handle;
}

/**
 * Binds global `pd:open-policy` CustomEvent (from portal-switcher.js) & `[data-action="open-policy"]` links.
 */
export function initPolicyPortalHooks({ apiClient = createApiClient(), getPolicyConsent = null } = {}) {
  if (policyHooksBound || typeof window === "undefined") return;
  policyHooksBound = true;

  window.addEventListener("pd:open-policy", (e) => {
    const consent = e?.detail?.policyConsent || (typeof getPolicyConsent === "function" ? getPolicyConsent() : null);
    openPolicyViewerModal({ policyConsent: consent, apiClient });
  });

  document.addEventListener("click", (e) => {
    const trigger = e.target?.closest?.('[data-action="open-policy"]');
    if (!trigger) return;
    e.preventDefault();
    const consent = typeof getPolicyConsent === "function" ? getPolicyConsent() : null;
    openPolicyViewerModal({ policyConsent: consent, apiClient });
  });
}
