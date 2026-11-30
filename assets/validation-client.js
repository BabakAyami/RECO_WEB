import { VALIDATION_CONFIG } from "./validation-config.js";

// Only one live worker exists. Queued jobs hold File references, not file bytes.
export function createValidationQueue({ onStart, onResult,
  workerFactory = () => new Worker(new URL("./csv-worker.js", import.meta.url)) }) {
  let pending = [];
  let active = null;
  const failure = message => ({ valid: false, errors: [message], warnings: [] });

  function release(current) {
    if (current.worker) {
      current.worker.onmessage = null;
      current.worker.onerror = null;
      current.worker.onmessageerror = null;
      current.worker.terminate();
    }
    active = null;
  }

  function finish(current, result) {
    if (active !== current) return;
    release(current);
    try { onResult(current.job, result); }
    finally { pump(); }
  }

  function pump() {
    if (active || !pending.length) return;
    const current = { job: pending.shift(), worker: null };
    active = current;
    try {
      onStart(current.job);
      current.worker = workerFactory();
      current.worker.onmessage = event => {
        if (active !== current) return;
        const result = event.data || {};
        if (result.revision !== current.job.revision) return;
        if (result.type !== "result" || typeof result.valid !== "boolean" ||
            !Array.isArray(result.errors) || !Array.isArray(result.warnings) ||
            !result.errors.every(value => typeof value === "string") ||
            !result.warnings.every(value => typeof value === "string") ||
            (!result.valid && !result.errors.length) || (result.valid && result.errors.length)) {
          finish(current, failure("پاسخ بررسی‌کنندهٔ فایل معتبر نیست. فایل را دوباره انتخاب کنید."));
          return;
        }
        finish(current, result);
      };
      current.worker.onerror = event => {
        event.preventDefault();
        finish(current, failure("بررسی‌کنندهٔ فایل با خطا روبه‌رو شد. فایل را دوباره انتخاب کنید."));
      };
      current.worker.onmessageerror = () => finish(current,
        failure("دریافت نتیجهٔ بررسی انجام نشد. فایل را دوباره انتخاب کنید."));
      current.worker.postMessage({ type: "validate", file: current.job.file,
        sourceId: current.job.sourceId,
        expectedHeaders: current.job.expectedHeaders,
        additionalColumns: current.job.additionalColumns,
        schemaValidationConfig: current.job.schemaValidationConfig || VALIDATION_CONFIG.schema_validation,
        revision: current.job.revision });
    } catch (_) {
      finish(current, failure("اجرای بررسی‌کنندهٔ محلی فایل ممکن نشد. صفحه را از طریق وب‌سایت یا سرور محلی باز کنید و دوباره تلاش کنید."));
    }
  }

  function cancel(sourceId) {
    pending = pending.filter(job => job.sourceId !== sourceId);
    if (active && active.job.sourceId === sourceId) release(active);
    pump();
  }

  return {
    enqueue(job) {
      cancel(job.sourceId);
      pending.push(job);
      pump();
    },
    cancel,
    dispose() {
      pending = [];
      if (active) release(active);
    }
  };
}
