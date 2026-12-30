/**
 * public/js/client/profile.js
 * Corporate profile summary, edit mode & update flow (C-1).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { state, clientApi, showAlert, showPane } from "./state.js";

export function toggleEditMode(isEdit) {
  const summaryDiv = document.getElementById("profileSummary");
  const formDiv = document.getElementById("profileForm");
  const editBtn = document.getElementById("editBtn");
  const agree = document.getElementById("agreementCheckbox");

  if (isEdit) {
    if (summaryDiv) summaryDiv.style.display = "none";
    if (formDiv) formDiv.style.display = "block";
    if (editBtn) editBtn.style.display = "none";
    if (agree) agree.checked = false;
  } else {
    if (summaryDiv) summaryDiv.style.display = "block";
    if (formDiv) formDiv.style.display = "none";
    if (editBtn) editBtn.style.display = "block";
  }
}

export function renderSummary(profile) {
  const container = document.getElementById("summaryContent");
  if (!container) return;
  const fields = [
    { label: "Tên công ty (VN)", val: profile["client name vn"] },
    { label: "Company Name (EN)", val: profile["client name en"] },
    { label: "Địa chỉ (VN)", val: profile["client address vn"] },
    { label: "Address (EN)", val: profile["client address en"] },
    { label: t("client.lbl.tax_code"), val: profile["tax code"] },
    { label: t("client.lbl.phone"), val: profile["client phone number"] },
    { label: "Người đại diện (VN)", val: profile["representative name vn"] },
    { label: "Full Name (EN)", val: profile["representative name en"] },
    { label: "Chức vụ (VN)", val: profile["representative position vn"] },
    { label: "Position (EN)", val: profile["representative position en"] }
  ];

  container.innerHTML = fields
    .map(
      (f) => `
  <div class="col-md-6 mb-3 border-bottom pb-2">
    <label class="text-muted small d-block mb-1">${f.label}</label>
    <div class="fw-bold text-dark">${escapeHtml(f.val || "---")}</div>
  </div>
`
    )
    .join("");
}

export async function loadProfileData({ silent = false } = {}) {
  const summaryContainer = document.getElementById("summaryContent");
  if (summaryContainer && !silent) {
    summaryContainer.innerHTML = `
    <div class="col-12 text-center p-4">
      <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
      <p class="mt-2 fw-bold text-primary">Loading corporate profile...</p>
    </div>
  `;
  }
  const emailLabel = document.getElementById("profileEmailLabel");
  if (emailLabel) {
    emailLabel.innerHTML = `<span data-i18n="profile.logged_in_as">${escapeHtml(t("profile.logged_in_as"))}</span>: <strong>${escapeHtml(state.loggedInEmail || "")}</strong>`;
  }

  try {
    const res = await clientApi.get(
      "/api/client/profile?email=" + encodeURIComponent(state.loggedInEmail || "")
    );
    const profile = res.data || {};
    renderSummary(profile);

    const form = document.getElementById("profileForm");
    if (form) {
      Object.keys(profile).forEach((key) => {
        const input = form.querySelector(`[name="${key}"]`);
        if (input) input.value = profile[key] || "";
      });
    }

    showPane("viewCorporate");
    toggleEditMode(false);
  } catch (err) {
    if (summaryContainer) {
      summaryContainer.innerHTML = `<div class="col-12 alert alert-danger">Error loading profile: ${escapeHtml(err.message)}</div>`;
    }
    const rawMsg = String(err?.message || "");
    const errorCode = String(err?.code || "");
    const statusCode = Number(err?.status || 0);
    const isProfileNotFound =
      errorCode === "CLIENT_PROFILE_NOT_FOUND" ||
      statusCode === 404 ||
      /client profile not found|no client profile found|no client found/i.test(rawMsg);

    if (isProfileNotFound) {
      showAlert(t("client.err.profile_not_found_detail"), t("client.err.profile_not_found"));
    } else {
      showAlert(
        t("client.err.profile_load_failed") + (rawMsg ? "\n\n" + rawMsg : ""),
        t("client.err.data_error")
      );
    }
  }
}

let isSubmittingProfile = false;

export async function handleProfileFormSubmit(event) {
  event.preventDefault();
  if (isSubmittingProfile) return;
  isSubmittingProfile = true;
  const submitBtn = event.target?.querySelector?.('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;
  const formData = new FormData(event.target);
  const data = Object.fromEntries(formData.entries());
  data["client updater email"] = data["client updater email"] || state.loggedInEmail;

  try {
    await withGlobalLoading(async () => {
      await clientApi.post("/api/client/profile/update", data);
      await loadProfileData({ silent: true });
    }, { message: t("common.saving"), buttonEl: submitBtn });
    showAlert(t("common.update_success"), t("common.success"));
  } catch (err) {
    const title = err?.status === 409
      ? t("common.notice")
      : (err?.status >= 400 && err?.status < 500)
        ? t("client.err.error")
        : t("common.system_error");
    showAlert(t("common.update_error") + err.message, title);
  } finally {
    isSubmittingProfile = false;
    if (submitBtn) submitBtn.disabled = false;
  }
}
