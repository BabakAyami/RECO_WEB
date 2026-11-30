import { INPUT_SOURCES, RECONCILIATIONS } from "./demo-config.js";
import { createInputState, setInputFile, startValidation, completeValidation, INPUT_STATUS } from "./state.js";
import { getReconciliationAvailability } from "./availability.js";
import { createValidationQueue } from "./validation-client.js";
import { createDashboardViewer } from "./dashboard-view.js";

// Local structural validation only; uploaded data never reaches a dashboard.
let inputs = createInputState();
const sourceCards = new Map();
const sourceTemplate = document.getElementById("sourceTemplate");
const sourceContainer = document.getElementById("sourceInputs");
const dashboardViewer = createDashboardViewer();
const validationQueue = createValidationQueue({
  onStart(job) {
    inputs = startValidation(inputs, job.sourceId, job.revision);
    renderSource(job.sourceId);
  },
  onResult(job, result) {
    inputs = completeValidation(inputs, job.sourceId, job.revision, result.valid, result);
    renderSource(job.sourceId);
    renderReconciliations();
  }
});

function renderMessages(list, messages) {
  const prefix = list.hasAttribute("data-warnings") ? "هشدار: " : "خطا: ";
  list.replaceChildren(...messages.map(message => {
    const item = document.createElement("li");
    item.textContent = prefix + message;
    return item;
  }));
  list.hidden = messages.length === 0;
}

function renderSource(sourceId) {
  const source = INPUT_SOURCES[sourceId];
  const input = inputs[sourceId];
  const card = sourceCards.get(sourceId);
  card.dataset.status = input.status;
  card.querySelector("[data-filename]").textContent = input.file
    ? input.file.name : "فایلی انتخاب نشده است.";
  card.querySelector("[data-remove]").hidden = !input.file;
  card.querySelector("[data-pick]").textContent = input.file ? "تغییر فایل CSV" : "انتخاب فایل CSV";
  const busy = input.status === INPUT_STATUS.SELECTED || input.status === INPUT_STATUS.VALIDATING;
  const valid = input.status === INPUT_STATUS.VALID;
  const invalid = input.status === INPUT_STATUS.INVALID;
  card.querySelector("[data-loading]").hidden = !busy;
  const indicator = card.querySelector("[data-status-icon]");
  indicator.hidden = !valid && !invalid;
  indicator.textContent = valid ? "✓" : "!";
  card.querySelector("[data-status]").dataset.kind = valid ? "success" : invalid ? "error" : "pending";
  card.querySelector("[data-status-message]").textContent = !source.schema
    ? "به‌زودی — قالب فایل هنوز تعریف نشده است."
    : busy ? "در حال بررسی ساختار فایل..."
      : valid ? "فایل معتبر است"
        : invalid ? "ساختار فایل نامعتبر است" : "هنوز فایلی انتخاب نشده است.";
  card.querySelector("[data-queue-note]").hidden = input.status !== INPUT_STATUS.SELECTED;
  renderMessages(card.querySelector("[data-errors]"), input.validation?.errors || []);
  renderMessages(card.querySelector("[data-warnings]"), input.validation?.warnings || []);
}

function renderReconciliations() {
  RECONCILIATIONS.forEach(option => {
    const card = document.getElementById(option.id);
    const availability = getReconciliationAvailability(option, inputs);
    card.dataset.available = String(availability.available);
    card.classList.toggle("is-ready", availability.available);
    card.querySelector("[data-reconciliation-status]").textContent = !option.implemented
      ? "به‌زودی — این گزینه هنوز پیاده‌سازی نشده است."
      : availability.available
        ? "فایل‌های مورد نیاز آماده‌اند؛ می‌توانید داشبورد نمونه با داده‌های از پیش تعبیه‌شده را ببینید."
        : "در انتظار اعتبارسنجی موفق هر دو فایل مورد نیاز؛ داشبورد نمونه هنوز در دسترس نیست.";
    card.querySelector("button").disabled = !availability.available;
    if (dashboardViewer.activeId === option.id && !availability.available) {
      dashboardViewer.close();
    }
  });
}

Object.values(INPUT_SOURCES).forEach(source => {
  const card = sourceTemplate.content.firstElementChild.cloneNode(true);
  const title = card.querySelector("h3");
  const picker = card.querySelector("[data-pick]");
  const fileInput = card.querySelector('input[type="file"]');
  const remove = card.querySelector("[data-remove]");
  const status = card.querySelector("[data-status]");
  const configured = source.schema !== null;

  card.id = source.id + "-card";
  card.dataset.source = source.id;
  title.id = source.id + "-title";
  title.textContent = source.displayName;
  card.setAttribute("aria-labelledby", title.id);
  status.id = source.id + "-status";
  fileInput.id = source.id + "-input";
  fileInput.setAttribute("aria-label", "انتخاب فایل CSV — " + source.displayName);
  picker.setAttribute("aria-label", "انتخاب یا تغییر فایل CSV — " + source.displayName);
  picker.setAttribute("aria-describedby", status.id);
  remove.setAttribute("aria-label", "حذف فایل — " + source.displayName);
  picker.disabled = !configured;
  fileInput.disabled = !configured;
  card.classList.toggle("is-unavailable", !configured);
  card.querySelector("[data-coming-soon]").hidden = configured;

  const comparison = RECONCILIATIONS.find(option =>
    option.implemented && option.requiredSources.includes(source.id));
  const association = card.querySelector("[data-association]");
  association.hidden = !comparison;
  if (comparison) {
    association.href = "#" + comparison.id;
    card.classList.add("comparison-input");
  }

  picker.addEventListener("click", () => {
    if (configured) fileInput.click();
  });
  fileInput.addEventListener("change", () => {
    const selected = fileInput.files && fileInput.files[0];
    if (!configured || !selected) return;
    inputs = setInputFile(inputs, source.id, selected);
    fileInput.value = ""; // Same-file reselection works; cancel retains state.
    renderSource(source.id);
    renderReconciliations();
    validationQueue.enqueue({ sourceId: source.id, file: selected,
      revision: inputs[source.id].revision,
      expectedHeaders: source.schema.expectedHeaders,
      additionalColumns: source.schema.additionalColumns });
  });
  remove.addEventListener("click", () => {
    inputs = setInputFile(inputs, source.id, null);
    validationQueue.cancel(source.id);
    fileInput.value = "";
    renderSource(source.id);
    renderReconciliations();
    picker.focus();
  });

  sourceCards.set(source.id, card);
  sourceContainer.append(card);
  renderSource(source.id);
});

RECONCILIATIONS.forEach(option => {
  const card = document.getElementById(option.id);
  const button = card.querySelector("button");
  button.addEventListener("click", () => {
    // Recheck current state at activation, rather than trusting the button's appearance.
    if (!getReconciliationAvailability(option, inputs).available) return;
    dashboardViewer.open(option, card.querySelector("h3").textContent, button);
  });
  const dependencies = card.querySelector("[data-required-sources]");
  option.requiredSources.forEach(sourceId => {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = "#" + sourceId + "-card";
    link.textContent = INPUT_SOURCES[sourceId].displayName;
    item.append(link);
    dependencies.append(item);
  });
});
renderReconciliations();
