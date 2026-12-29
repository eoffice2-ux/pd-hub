/**
 * public/js/report/main.js
 * Thin bootstrap, callback registration, tab wiring, i18n & data-action delegation for /report.
 * ZERO window.* exports, ZERO inline handlers, ZERO bootstrap JS dependency.
 */

import { initScrollReveal } from "/js/shared/scroll-reveal.js";
import { sendAccessLog } from "/js/shared/access-log.js";
import { applyI18n, onLangChange } from "/js/shared/i18n.js";
import { initTabs } from "/js/shared/ui/tabs.js";
import { bindDataActions, bindDigitsOnly } from "/js/shared/ui/form-utils.js";
import "/js/shared/i18n-report.js";

import { reportState } from "./state.js";
import {
  checkAutoLogin,
  sendOtp,
  showReportPinEntry,
  requestReportOtp,
  resendReportOtp,
  submitReportPin,
  verifyOtp,
  processReportPinFirst,
  updateReportPin,
  toggleReportProfile,
  backToChoice,
  backToEmail,
  loginWithDebugToken
} from "./pin.js";
import {
  loadReportData,
  renderCards,
  filterSections,
  clearReportFilters,
  openClassDetail,
  sortRegTab,
  sortCheckinTab,
  sortFeedbackTab,
  refreshClassDetail,
  applyStaffToolbarPermissions,
  openCheckinQrModal,
  copyCheckinQrLink
} from "./sections-table.js";
import {
  onReportToggleEmail,
  onReportRoundChange,
  logEmailReveal,
  toggleShowAllQuotes,
  renderReportTab,
  loadReportFeedbackSummary,
  renderReportFeedbackDetails
} from "./report-tab.js";
import {
  openStaffRegisterModal,
  onStaffRegEmailInput,
  lookupStaffTraineeProfile,
  initStaffOrgCombobox,
  submitSaveAndRegisterOnBehalf,
  downloadMassRegisterTemplate,
  handleMassRegisterFile,
  onMassRegOrgChange,
  submitMassRegister,
  openRemoveRegModal,
  confirmRemoveReg
} from "./enrollment.js";
import {
  openAssistedCheckinModal,
  populateAssistedCheckinTrainees,
  toggleAllAssistedCheckinRows,
  updateAssistedCheckinSelectedCount,
  submitAssistedCheckin,
  openFeedbackReminderModal,
  toggleAllFeedbackReminderRows,
  updateFeedbackReminderSelectionCount,
  requestFeedbackReminderConfirm,
  cancelFeedbackReminderConfirm,
  confirmSendFeedbackReminder
} from "./checkin-feedback.js";
import {
  openBusinessRolesModal,
  saveBusinessRoles,
  toggleBizClientCompanyBox,
  filterBizDepartments,
  onBizDeptToggle,
  initBizOrgCombobox,
  filterBusinessRoles
} from "./business-roles.js";
import {
  openIpWhitelistModal,
  refreshCurrentPublicIp,
  addCurrentIpToWhitelist,
  addManualIpToWhitelist,
  confirmDeleteIpWhitelist
} from "./ip-whitelist.js";
import { exportModalCsv, printClassReport } from "./export.js";

// Wire cross-module callbacks cleanly (no circular imports)
Object.assign(reportState.callbacks, {
  loadReportData,
  openClassDetail,
  openRemoveRegModal,
  applyStaffToolbarPermissions,
  loadReportFeedbackSummary,
  renderReportTab,
  renderReportFeedbackDetails,
  logEmailReveal
});

applyI18n();
// Preserve active section filters & unsaved inputs across VI <-> EN toggles
onLangChange(() => {
  applyI18n();
});

const actionHandlers = {
  // Top nav & profile
  "open-checkin-qr": () => openCheckinQrModal(),
  "copy-checkin-qr": () => copyCheckinQrLink(),
  "open-business-roles": () => openBusinessRolesModal(),
  "open-ip-whitelist": () => openIpWhitelistModal(),
  "toggle-profile": () => toggleReportProfile(),

  // Local auth & PIN (bindDataActions calls fn(el, e))
  "send-otp": (el) => sendOtp(el),
  "show-pin-entry": () => showReportPinEntry(),
  "request-otp": () => requestReportOtp(),
  "back-to-email": () => backToEmail(),
  "submit-pin": (el) => submitReportPin(el),
  "back-to-choice": () => backToChoice(),
  "verify-otp": (el) => verifyOtp(el),
  "resend-otp": () => resendReportOtp(),
  "debug-login": () => loginWithDebugToken(),
  "process-pin-first": (el) => processReportPinFirst(el),
  "update-pin": (el) => updateReportPin(el),

  // Filters & section cards
  "filter-sections": (el) => filterSections(el.dataset.mode || "all"),
  "render-cards": () => renderCards(),
  "clear-filters": () => clearReportFilters(),
  "open-class-detail": (el) => openClassDetail(el.dataset.sectionId || ""),

  // Class detail modal actions & sorting
  "export-csv": () => exportModalCsv(),
  "refresh-class-detail": (el) => refreshClassDetail(el),
  "sort-reg": (el) => sortRegTab(el.dataset.column || "registeredAt"),
  "sort-checkin": (el) => sortCheckinTab(el.dataset.column || "latestTime"),
  "sort-feedback": (el) => sortFeedbackTab(el.dataset.column || "latestTime"),
  "open-remove-reg": (el) => openRemoveRegModal(el.dataset.removeEmail || "", el.dataset.removeName || ""),
  "confirm-remove-reg": (el) => confirmRemoveReg(el),

  // Report & feedback tab
  "report-round-change": (el) => onReportRoundChange(el.value),
  "report-toggle-email": (el) => onReportToggleEmail(Boolean(el.checked)),
  "print-report": () => printClassReport(),
  "reload-feedback-summary": () => loadReportFeedbackSummary(true),
  "toggle-quotes": (el) => toggleShowAllQuotes(el.dataset.questionId || ""),

  // Enrollment / Staff register / Mass register
  "open-staff-register": () => openStaffRegisterModal(),
  "staff-reg-email-input": () => onStaffRegEmailInput(),
  "staff-lookup": () => lookupStaffTraineeProfile(),
  "staff-save-register": (el) => submitSaveAndRegisterOnBehalf(el),
  "download-mass-template": () => downloadMassRegisterTemplate(),
  "mass-reg-file": (el) => handleMassRegisterFile(el),
  "mass-reg-org": (el) => onMassRegOrgChange(Number(el.dataset.idx), el.value),
  "submit-mass-register": (el) => submitMassRegister(el),

  // Assisted check-in & Feedback reminder
  "open-assisted-checkin": () => openAssistedCheckinModal(),
  "assisted-checkin-slot": () => populateAssistedCheckinTrainees(),
  "assisted-checkin-all": (el) => toggleAllAssistedCheckinRows(Boolean(el.checked)),
  "assisted-checkin-change": () => updateAssistedCheckinSelectedCount(),
  "submit-assisted-checkin": (el) => submitAssistedCheckin(el),
  "open-feedback-reminder": () => openFeedbackReminderModal(),
  "fb-rem-all": (el) => toggleAllFeedbackReminderRows(Boolean(el.checked)),
  "fb-rem-change": () => updateFeedbackReminderSelectionCount(),
  "fb-rem-open-confirm": () => requestFeedbackReminderConfirm(),
  "fb-rem-cancel-confirm": () => cancelFeedbackReminderConfirm(),
  "fb-rem-confirm-send": (el) => confirmSendFeedbackReminder(el),

  // Business roles
  "biz-toggle-client": () => toggleBizClientCompanyBox(),
  "save-biz-roles": (el) => saveBusinessRoles(el),
  "biz-dept-filter": () => filterBizDepartments(),
  "biz-dept-toggle": (el) => onBizDeptToggle(el.value, Boolean(el.checked)),
  "biz-role-search": () => filterBusinessRoles(),

  // IP whitelist
  "ipwl-refresh": (el) => refreshCurrentPublicIp(el),
  "ipwl-quick-add": (el) => addCurrentIpToWhitelist(el),
  "ipwl-manual-add": (el) => addManualIpToWhitelist(el),
  "ipwl-confirm-delete": (el) => confirmDeleteIpWhitelist(el)
};

function bootReportPortal() {
  bindDataActions(document, actionHandlers);
  bindDigitsOnly(document);

  // Wire all 6 tabs via Layer 1 ui/tabs.js (zero bootstrap.Tab dependency)
  initTabs(document, {
    onShow: ({ selector }) => {
      if (selector === "#tabReport") {
        loadReportFeedbackSummary();
      }
    }
  });

  // Enter-to-verify OTP shortcut
  document.getElementById("otpCode")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      const btn = document.querySelector("#stepOtp button.btn-primary");
      if (btn) verifyOtp(btn);
    }
  });

  initStaffOrgCombobox();
  initBizOrgCombobox();
  sendAccessLog({ page: "report", scope: "admin", emailKeys: ["pdhub_report_email"] });
  initScrollReveal();
  checkAutoLogin();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootReportPortal, { once: true });
} else {
  bootReportPortal();
}
