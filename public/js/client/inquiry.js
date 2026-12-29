/**
 * public/js/client/inquiry.js
 * Training inquiry list, deep-link, detail editor & update flow (C-2).
 */

import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import {
  state,
  consumeTargetInquiry,
  clientApi,
  showLoader,
  showAlert,
  showPane
} from "./state.js";

let isSubmittingInquiry = false;

export function renderInquiryList(inquiries) {
  const container = document.getElementById("inquiryListContainer");
  if (!container) return;
  if (!inquiries || inquiries.length === 0) {
    container.innerHTML = `<div class="alert alert-warning text-center">Bạn hiện chưa có yêu cầu đào tạo nào trong hệ thống.</div>`;
    return;
  }

  container.innerHTML = inquiries
    .map((inq) => {
      const id = String(inq["inquiry id"] || "");
      const safeId = escapeHtml(id);
      const topic = escapeHtml(inq["topic interest"] || "Chưa cập nhật chủ đề");
      const bdIncharge = escapeHtml(inq["bd incharge"] || "Đang chờ phân công");
      const statusRaw = String(inq["inquiry status"] || "").toUpperCase();
      const statusDisplayName = statusRaw === "CLIENT UPDATED" ? "UPDATED" : statusRaw;

      let statusBadgeClass = "bg-secondary";
      if (statusDisplayName.includes("NEW")) statusBadgeClass = "bg-info text-dark";
      if (statusDisplayName.includes("PROGRESS")) statusBadgeClass = "bg-primary";
      if (statusDisplayName.includes("UPDATED")) statusBadgeClass = "bg-warning text-dark";
      if (statusDisplayName.includes("COMPLETED")) statusBadgeClass = "bg-success";

      return `
  <a role="button" tabindex="0" style="cursor:pointer;" data-action="open-inquiry" data-inquiry-id="${safeId}" class="list-group-item list-group-item-action d-flex justify-content-between align-items-center p-3 mb-2 border rounded shadow-sm">
    <div>
      <h6 class="mb-1 fw-bold text-dark">${topic}</h6>
      <small class="text-muted">Mã: ${safeId} | BD phụ trách: ${bdIncharge}</small>
    </div>
    <span class="badge ${statusBadgeClass} rounded-pill p-2">${escapeHtml(statusDisplayName)}</span>
  </a>
`;
    })
    .join("");
}

export async function loadInquiryData() {
  const container = document.getElementById("inquiryListContainer");
  if (container) {
    container.innerHTML = `
    <div class="d-flex justify-content-center align-items-center p-5">
      <div class="spinner-border text-primary" role="status" style="width: 2.5rem; height: 2.5rem;"></div>
      <span class="ms-3 fw-bold text-primary">Loading inquiries...</span>
    </div>
  `;
  }

  try {
    const res = await clientApi.get(
      "/api/client/inquiries?email=" + encodeURIComponent(state.loggedInEmail || "")
    );
    const inquiries = Array.isArray(res.data) ? res.data : [];
    state.currentInquiries = inquiries;
    renderInquiryList(inquiries);

    const targetId = consumeTargetInquiry();
    if (targetId) {
      const target = inquiries.find(
        (i) => String(i["inquiry id"]).trim() === targetId
      );
      if (target) openInquiryDetail(target["inquiry id"]);
    }
  } catch (err) {
    if (container) {
      container.innerHTML = `<div class="alert alert-danger">Error loading inquiries: ${escapeHtml(err.message)}</div>`;
    }
    showAlert(err.message, t("client.err.system_error"));
  }
}

export function openInquiryDetail(id) {
  const target = state.currentInquiries.find(
    (i) => String(i["inquiry id"]).trim() === String(id || "").trim()
  );
  if (!target) return;

  const form = document.getElementById("inquiryForm");
  const fieldId = document.getElementById("field_inquiry_id");
  if (fieldId) fieldId.value = target["inquiry id"];

  const badge = document.getElementById("inqStatusBadge");
  if (badge) {
    const currentStatus = String(target["inquiry status"] || "").toUpperCase();
    badge.textContent = currentStatus === "CLIENT UPDATED" ? "Updated" : target["inquiry status"];
    badge.className =
      currentStatus === "CLIENT UPDATED" || currentStatus.includes("PROGRESS")
        ? "badge bg-warning text-dark fs-6"
        : "badge bg-info text-dark fs-6";
  }

  if (form) {
    Object.keys(target).forEach((key) => {
      const input = form.querySelector(`[name="${key}"]`);
      if (input && key !== "language perfer" && key !== "venue") {
        input.value = target[key];
      }
    });
  }

  const langVal = target["language perfer"] || "";
  const langSelect = document.getElementById("languageSelect");
  const langOtherInput = document.getElementById("otherLanguageInput");
  if (langSelect && langOtherInput) {
    if (langVal === "English" || langVal === "Tiếng Anh") {
      langSelect.value = "Tiếng Anh";
      langOtherInput.style.display = "none";
    } else if (langVal === "Vietnamese" || langVal === "Tiếng Việt") {
      langSelect.value = "Tiếng Việt";
      langOtherInput.style.display = "none";
    } else if (langVal.startsWith("Khác:")) {
      langSelect.value = "Khác";
      langOtherInput.style.display = "block";
      langOtherInput.value = langVal.replace(/^Khác:\s*/i, "");
    } else {
      langSelect.value = langVal;
      langOtherInput.style.display = "none";
    }
  }

  const venueVal = target["venue"] || "";
  const venueSelect = document.getElementById("venueSelect");
  const venueOtherInput = document.getElementById("otherVenueInput");
  if (venueSelect && venueOtherInput) {
    if (venueVal === "Eastern International University" || venueVal === "Tại trụ sở doanh nghiệp") {
      venueSelect.value = venueVal;
      venueOtherInput.style.display = "none";
    } else if (venueVal !== "") {
      venueSelect.value = "Khác";
      venueOtherInput.style.display = "block";
      venueOtherInput.value = venueVal;
    } else {
      venueSelect.value = "";
      venueOtherInput.style.display = "none";
    }
  }

  showPane("viewInquiryDetail");
}

export async function submitInquiryForm(event, onSuccess) {
  event.preventDefault();
  if (isSubmittingInquiry) return;
  isSubmittingInquiry = true;
  const submitBtn = event.target?.querySelector?.('button[type="submit"]');
  if (submitBtn) submitBtn.disabled = true;
  showLoader(true);

  const formData = new FormData(event.target);
  const data = Object.fromEntries(formData.entries());

  const selectedLang = data["language perfer"];
  if (selectedLang === "Tiếng Anh") data["language perfer"] = "English";
  else if (selectedLang === "Tiếng Việt") data["language perfer"] = "Vietnamese";
  else if (selectedLang === "Khác") data["language perfer"] = "Khác: " + data["other_language"];
  delete data["other_language"];

  const selectedVenue = data["venue_select"];
  data["venue"] = selectedVenue === "Khác" ? data["other_venue"] : selectedVenue;
  delete data["venue_select"];
  delete data["other_venue"];

  data["client representative email"] = data["client representative email"] || state.loggedInEmail;

  try {
    await clientApi.post("/api/client/inquiry/update", data);
    showLoader(false);
    showAlert(t("client.msg.update_success"), t("common.success"));
    if (typeof onSuccess === "function") onSuccess();
  } catch (err) {
    showLoader(false);
    // Keep user on form with unsaved edits intact on 400/409
    showAlert(err.message, t("client.err.error"));
  } finally {
    isSubmittingInquiry = false;
    if (submitBtn) submitBtn.disabled = false;
  }
}

export function toggleOtherLanguage() {
  const select = document.getElementById("languageSelect");
  const otherInput = document.getElementById("otherLanguageInput");
  if (!select || !otherInput) return;
  if (select.value === "Khác") {
    otherInput.style.display = "block";
    otherInput.required = true;
  } else {
    otherInput.style.display = "none";
    otherInput.required = false;
    otherInput.value = "";
  }
}

export function toggleOtherVenue() {
  const select = document.getElementById("venueSelect");
  const otherInput = document.getElementById("otherVenueInput");
  if (!select || !otherInput) return;
  if (select.value === "Khác") {
    otherInput.style.display = "block";
    otherInput.required = true;
  } else {
    otherInput.style.display = "none";
    otherInput.required = false;
    otherInput.value = "";
  }
}
