/**
 * public/js/admin/oauth-settings.js
 * Google / Microsoft OAuth configuration loader and saver (A-5).
 */

import { t } from "/js/shared/i18n.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { apiGet, apiPost, notifyToast } from "./state.js";

const DEFAULT_GOOGLE_ID =
  "41484975128-tl3pd0s0njmrsob8msa83g94qt4mmanp.apps.googleusercontent.com";
const DEFAULT_MS_ID = "8be420ab-0c92-48b9-bff7-efad4b537a64";

export async function loadOAuthSettings() {
  const gInput = document.getElementById("googleClientId");
  const mInput = document.getElementById("msClientId");
  if (gInput && !gInput.value) gInput.value = DEFAULT_GOOGLE_ID;
  if (mInput && !mInput.value) mInput.value = DEFAULT_MS_ID;

  try {
    const json = await apiGet("/api/admin/oauth-settings");
    const d = json.data || {};
    if (d.google) {
      if (gInput) gInput.value = d.google.clientId || DEFAULT_GOOGLE_ID;
      const gSecret = document.getElementById("googleClientSecret");
      if (gSecret) gSecret.placeholder = d.google.clientSecretMasked || "••••••••";
      const gStatus = document.getElementById("googleOauthStatus");
      if (gStatus) {
        if (d.google.isConfigured) {
          gStatus.className = "badge bg-success";
          gStatus.innerHTML = '<i class="fas fa-check-circle me-1"></i>Active';
        } else if (d.google.clientId && !d.google.hasSecret) {
          gStatus.className = "badge bg-warning text-dark";
          gStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Secret Required';
        } else {
          gStatus.className = "badge bg-secondary";
          gStatus.innerHTML = '<i class="fas fa-circle-notch me-1"></i>Not Set';
        }
      }
    }
    if (d.microsoft) {
      if (mInput) mInput.value = d.microsoft.clientId || DEFAULT_MS_ID;
      const mSecret = document.getElementById("msClientSecret");
      if (mSecret) mSecret.placeholder = d.microsoft.clientSecretMasked || "••••••••";
      const msStatus = document.getElementById("msOauthStatus");
      if (msStatus) {
        if (d.microsoft.isConfigured) {
          msStatus.className = "badge bg-success";
          msStatus.innerHTML = '<i class="fas fa-check-circle me-1"></i>Active';
        } else if (d.microsoft.clientId && !d.microsoft.hasSecret) {
          msStatus.className = "badge bg-warning text-dark";
          msStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Secret Required';
        } else {
          msStatus.className = "badge bg-secondary";
          msStatus.innerHTML = '<i class="fas fa-circle-notch me-1"></i>Not Set';
        }
      }
    }
  } catch (err) {
    console.warn("loadOAuthSettings note:", err.message);
    const gStatus = document.getElementById("googleOauthStatus");
    if (gStatus) {
      gStatus.className = "badge bg-warning text-dark";
      gStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Restricted / Unavailable';
    }
    const msStatus = document.getElementById("msOauthStatus");
    if (msStatus) {
      msStatus.className = "badge bg-warning text-dark";
      msStatus.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Restricted / Unavailable';
    }
  }
}

export async function saveOAuthSettings(btn) {
  const msg = document.getElementById("oauthSaveMsg");
  const googleClientId = (document.getElementById("googleClientId")?.value || "").trim();
  const googleClientSecret = (document.getElementById("googleClientSecret")?.value || "").trim();
  const msClientId = (document.getElementById("msClientId")?.value || "").trim();
  const msClientSecret = (document.getElementById("msClientSecret")?.value || "").trim();

  const old = btn ? btn.innerText : "";
  if (btn) {
    btn.disabled = true;
    btn.innerText = "Saving...";
  }
  try {
    await withGlobalLoading(async () => {
      const payload = { googleClientId, msClientId };
      if (googleClientSecret && !googleClientSecret.includes("••••")) {
        payload.googleClientSecret = googleClientSecret;
      }
      if (msClientSecret && !msClientSecret.includes("••••")) {
        payload.msClientSecret = msClientSecret;
      }
      await apiPost("/api/admin/oauth-settings", payload);
      await loadOAuthSettings();
    }, { message: t("common.saving"), buttonEl: btn });
    if (msg) {
      msg.className = "empty ok";
      msg.innerText = "✓ OAuth settings saved successfully in database.";
      msg.classList.remove("hidden");
    }
    notifyToast("OAuth settings saved.", "ok");
  } catch (err) {
    if (msg) {
      msg.className = "empty bad";
      msg.innerText = "Failed to save: " + err.message;
      msg.classList.remove("hidden");
    }
    notifyToast(err.message || "Failed to save OAuth settings.", "bad");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerText = old;
    }
  }
}
