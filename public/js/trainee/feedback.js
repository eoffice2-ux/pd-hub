/**
 * public/js/trainee/feedback.js
 * Section forms modal, dynamic feedback renderer & submission (T-5).
 */

import { formatVnDateTime } from "/js/shared/date-format.js";
import { escapeHtml } from "/js/shared/dom.js";
import { t } from "/js/shared/i18n.js";
import { mountExistingModal } from "/js/shared/ui/modal-engine.js";
import { withGlobalLoading } from "/js/shared/ui/loading-overlay.js";
import { state, callAction, ovGet, showAlert, notifyToast } from "./state.js";

function openFormsModal() {
  const modalEl = document.getElementById("formsModal");
  if (!modalEl) return;
  state.formsModalHandle = mountExistingModal(modalEl, {
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => {
      state.formsModalHandle = null;
    }
  });
}

function openSubmissionModal() {
  const modalEl = document.getElementById("formSubmissionModal");
  if (!modalEl) return;
  const formEl = document.getElementById("dynamicFormContainer");
  if (formEl && !formEl.dataset.pdSubmitBound) {
    formEl.dataset.pdSubmitBound = "1";
    formEl.addEventListener("submit", (e) => {
      e.preventDefault();
      submitDynamicForm();
    });
  }
  state.formSubmissionModalHandle = mountExistingModal(modalEl, {
    closeOnBackdrop: true,
    closeOnEsc: true,
    onClose: () => {
      state.formSubmissionModalHandle = null;
    }
  });
}

export function viewActiveForms(sectionId) {
  const traineeId = state.userEmail;
  state.currentActiveSectionId = sectionId;

  const formsModalBody = document.getElementById("formsModalBody");
  if (formsModalBody) {
    formsModalBody.innerHTML = `
<div class="text-center py-4">
  <div class="spinner-border text-info" role="status"></div>
  <p class="mt-2 text-muted">Checking available forms...</p>
</div>`;
  }

  openFormsModal();

  callAction("getFormsForSection", [sectionId, traineeId], {
    onSuccess: (res) => {
      if (!formsModalBody) return;
      if (!res.success) {
        formsModalBody.innerHTML = `<div class="alert alert-danger">${escapeHtml(res.message || "")}</div>`;
        return;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) {
        formsModalBody.innerHTML = `<div class="alert alert-secondary text-center"><i class="fas fa-info-circle"></i> No forms are currently linked to this section.</div>`;
        return;
      }

      let html = '<div class="list-group">';
      list.forEach((form) => {
        if (ovGet(`pdc_ov_fb_${form.mappingId}`)) form.status = "Completed";

        let badgeClass = "bg-secondary";
        if (form.status === "Active") badgeClass = "bg-success";
        if (form.status === "Completed") badgeClass = "bg-primary";
        if (form.status === "Missed") badgeClass = "bg-danger";
        if (form.status === "In-Active") badgeClass = "bg-warning text-dark";

        const sTime = formatVnDateTime(form.startTime);
        const eTime = formatVnDateTime(form.endTime);

        html += `
      <div class="list-group-item list-group-item-action flex-column align-items-start mb-2 border rounded shadow-sm">
        <div class="d-flex w-100 justify-content-between align-items-center mb-1">
          <h5 class="mb-0 fw-bold text-dark">${escapeHtml(form.title)}</h5>
          <span id="form-badge-${escapeHtml(form.mappingId)}" class="badge ${badgeClass} fs-6">${escapeHtml(form.status)}</span>
        </div>
        <p class="mb-2 text-muted small">${escapeHtml(form.description || "No description provided.")}</p>
        <div class="d-flex justify-content-between align-items-center mt-2">
          <small class="text-secondary"><i class="far fa-clock"></i> ${escapeHtml(sTime)} - ${escapeHtml(eTime)}</small>
          ${
            form.status === "Active"
              ? `<button id="form-btn-${escapeHtml(form.mappingId)}" class="btn btn-sm btn-success px-4" data-action="open-form-renderer" data-form-id="${escapeHtml(form.formId)}" data-mapping-id="${escapeHtml(form.mappingId)}">Fill Form</button>`
              : ""
          }
        </div>
      </div>`;
      });
      html += "</div>";
      formsModalBody.innerHTML = html;
    },
    onFailure: (err) => {
      if (formsModalBody) {
        formsModalBody.innerHTML = `<div class="alert alert-danger">Failed to load forms: ${escapeHtml(err.message)}</div>`;
      }
    }
  });
}

export function openFormRenderer(formId, mappingId) {
  state.currentRenderingFormId = formId;
  state.currentRenderingMappingId = mappingId;

  state.formsModalHandle?.close();

  const formContainer = document.getElementById("dynamicFormContainer");
  if (formContainer) {
    formContainer.innerHTML = `
<div class="text-center py-4">
  <div class="spinner-border text-info" role="status"></div>
  <p class="mt-2 text-muted">Loading questions...</p>
</div>`;
  }

  const submitBtn = document.getElementById("btnSubmitForm");
  if (submitBtn) submitBtn.disabled = true;

  openSubmissionModal();

  callAction("getFormQuestions", [formId, mappingId], {
    onSuccess: (res) => {
      if (!formContainer) return;
      if (!res.success) {
        formContainer.innerHTML = `<div class="alert alert-danger">${escapeHtml(res.message || "")}</div>`;
        return;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) {
        formContainer.innerHTML = `<div class="alert alert-warning">No questions found for this form.</div>`;
        return;
      }

      let html = "";
      list.forEach((q, index) => {
        const requiredAsterisk = q.isRequired ? '<span class="text-danger">*</span>' : "";
        const requiredAttr = q.isRequired ? "required" : "";
        const qId = escapeHtml(q.questionId);

        html += `<div class="mb-4 p-3 border rounded bg-light shadow-sm question-block" data-qid="${qId}" data-type="${escapeHtml(q.type)}" data-required="${q.isRequired}">`;
        html += `<label class="form-label fw-bold text-dark">${index + 1}. ${escapeHtml(q.text)} ${requiredAsterisk}</label>`;

        if (q.type === "short_text") {
          html += `<input type="text" class="form-control" name="${qId}" ${requiredAttr}>`;
        } else if (q.type === "long_text") {
          html += `<textarea class="form-control" name="${qId}" rows="3" ${requiredAttr}></textarea>`;
        } else if (q.type === "radio" && q.options) {
          q.options.split(";").forEach((opt) => {
            const val = opt.trim();
            html += `
          <div class="form-check">
            <input class="form-check-input" type="radio" name="${qId}" value="${escapeHtml(val)}" ${requiredAttr}>
            <label class="form-check-label">${escapeHtml(val)}</label>
          </div>`;
          });
        } else if (q.type === "checkbox" && q.options) {
          q.options.split(";").forEach((opt) => {
            const val = opt.trim();
            if (!val) return;
            html += `
          <div class="form-check mb-2">
            <input class="form-check-input" type="checkbox" name="${qId}" value="${escapeHtml(val)}" style="transform: scale(1.2); margin-right: 10px;">
            <label class="form-check-label fs-6">${escapeHtml(val)}</label>
          </div>`;
          });
        } else if (q.type === "scale" && q.options) {
          const nums = String(q.options || "")
            .split(/[;,]/)
            .map((x) => parseInt(x.trim(), 10))
            .filter((n) => !isNaN(n));
          const min = nums.length ? Math.min(...nums) : 1;
          const max = nums.length ? Math.max(...nums) : 5;

          html += `<div class="d-flex flex-wrap gap-1 mt-2">`;
          for (let i = min; i <= max; i++) {
            html += `
          <div class="form-check form-check-inline mx-1 px-0">
            <input class="d-none" type="radio" name="${qId}" id="${qId}-${i}" value="${i}" ${requiredAttr} data-action-change="update-star" data-qid="${qId}" data-val="${i}" data-min="${min}" data-max="${max}">
            <label class="form-check-label" for="${qId}-${i}" style="cursor: pointer;">
              <i class="fas fa-star fa-2x text-muted" id="star-${qId}-${i}" style="transition: color 0.2s;"></i>
            </label>
          </div>`;
          }
          html += `</div>`;
        } else if (q.type === "nps") {
          html += `<div class="d-flex flex-wrap justify-content-between px-3 py-3 mt-2 bg-light rounded border">`;
          for (let i = 0; i <= 10; i++) {
            html += `
          <div class="form-check form-check-inline d-flex flex-column align-items-center mx-0 mb-2">
            <label class="form-check-label fw-bold mb-2">${i}</label>
            <input class="form-check-input m-0" type="radio" name="${qId}" value="${i}" ${requiredAttr} style="transform: scale(1.4);">
          </div>`;
          }
          html += `</div>`;
          html += `<div class="d-flex justify-content-between px-2 mt-2 small text-muted fw-bold text-uppercase">
                <span>Not at all likely</span>
                <span>Extremely likely</span>
              </div>`;
        } else {
          html += `<p class="text-danger small">Unsupported question type: ${escapeHtml(q.type)}</p>`;
        }

        html += `</div>`;
      });

      formContainer.innerHTML = html;
      if (submitBtn) submitBtn.disabled = false;
    },
    onFailure: (err) => {
      if (formContainer) {
        formContainer.innerHTML = `<div class="alert alert-danger">Failed to load: ${escapeHtml(err.message)}</div>`;
      }
    }
  });
}

export function submitDynamicForm() {
  const btn = document.getElementById("btnSubmitForm");
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner-border spinner-border-sm"></span> Submitting...';
  }

  const formElement = document.getElementById("dynamicFormContainer");
  const questionBlocks = formElement ? formElement.querySelectorAll(".question-block") : [];

  let isValid = true;
  const answers = [];

  questionBlocks.forEach((block) => {
    const qId = block.getAttribute("data-qid");
    const qType = block.getAttribute("data-type");
    const isRequired = block.getAttribute("data-required") === "true";

    let answerVal = "";
    if (qType === "short_text" || qType === "long_text") {
      const input = block.querySelector(`[name="${qId}"]`);
      answerVal = input ? input.value.trim() : "";
    } else if (qType === "radio" || qType === "scale" || qType === "nps") {
      const checked = block.querySelector(`input[name="${qId}"]:checked`);
      answerVal = checked ? checked.value : "";
    } else if (qType === "checkbox") {
      const checkedBoxes = block.querySelectorAll(`input[name="${qId}"]:checked`);
      answerVal = Array.from(checkedBoxes)
        .map((cb) => cb.value)
        .join(", ");
    }

    if (isRequired && answerVal === "") {
      isValid = false;
      block.classList.add("border-danger", "bg-white");
    } else {
      block.classList.remove("border-danger", "bg-white");
    }

    answers.push({ questionId: qId, answer: answerVal });
  });

  if (!isValid) {
    showAlert(t("trainee.err.required_fields"), t("common.warning"));
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = "Submit Feedback";
    }
    return;
  }

  const traineeEmail = state.userEmail || "";
  callAction(
    "saveFormSubmission",
    [state.currentRenderingFormId, state.currentRenderingMappingId, traineeEmail, answers],
    {
      onSuccess: (res) => {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = "Submit Feedback";
        }
        if (!res.success) {
          showAlert(t("common.system_error") + ": " + (res.message || ""), t("common.error"));
          return;
        }

        notifyToast(t("trainee.msg.feedback_success"), "success");
        state.formSubmissionModalHandle?.close();

        const formBadge = document.getElementById(`form-badge-${state.currentRenderingMappingId}`);
        const formBtn = document.getElementById(`form-btn-${state.currentRenderingMappingId}`);
        if (formBadge) {
          formBadge.className = "badge bg-primary fs-6";
          formBadge.innerText = "Completed";
        }
        if (formBtn) formBtn.style.display = "none";

        openFormsModal();

        if (state.currentActiveSectionId) {
          callAction("getFormsForSection", [state.currentActiveSectionId, traineeEmail], {
            onSuccess: () => {},
            onFailure: () => {}
          });
        }
      },
      onFailure: (err) => {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = "Submit Feedback";
        }
        if (err?.code === "PDADMIN_PREVIEW_READONLY") {
          showAlert(err.message || t("trainee.err.pdadmin_readonly"), t("common.notice"));
        } else {
          showAlert(err?.message || t("common.network_error"), t("common.error"));
        }
      }
    }
  );
}

export function updateStarUI(qId, selectedVal, min, max) {
  for (let i = min; i <= max; i++) {
    const starIcon = document.getElementById(`star-${qId}-${i}`);
    if (!starIcon) continue;
    if (i <= selectedVal) {
      starIcon.classList.remove("text-muted");
      starIcon.classList.add("text-warning");
    } else {
      starIcon.classList.remove("text-warning");
      starIcon.classList.add("text-muted");
    }
  }
}
