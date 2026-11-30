/* Independent header/schema validation. Loaded by the page and CSV worker. */
(function (root) {
  "use strict";

  const sourceKeys = Object.freeze({
    accounting: "accounting",
    taxpayer: "moadian",
    provider: "provider"
  });

  function isEnabled(sourceId, config) {
    const settings = config && config.schema_validation;
    const key = sourceKeys[sourceId];
    return Boolean(settings && key && settings.enabled === true && settings[key] === true);
  }

  function validateHeaders({ sourceId, headers, mandatoryHeaders, additionalColumns = "warn", config }) {
    const enabled = isEnabled(sourceId, config);
    if (!enabled) {
      return { status: "skipped", enabled: false, valid: null, errors: [], warnings: [] };
    }

    const errors = [];
    const warnings = [];
    const actual = Array.isArray(headers) ? headers : [];
    const required = Array.isArray(mandatoryHeaders) ? mandatoryHeaders : [];
    const addError = message => { if (!errors.includes(message)) errors.push(message); };

    if (actual.length < 2) {
      addError("جداکنندهٔ فایل باید ویرگول باشد؛ ساختار ستون‌های CSV قابل تشخیص نیست.");
    }
    if (actual.some(name => typeof name !== "string" || name.trim() === "")) {
      addError("فایل دارای عنوان ستون خالی است.");
    }
    if (new Set(actual).size !== actual.length) {
      addError("فایل دارای ستون‌های تکراری است.");
    }

    const actualSet = new Set(actual);
    required.forEach(name => {
      if (!actualSet.has(name)) addError("ستون موردنیاز «" + name + "» وجود ندارد.");
    });

    const requiredSet = new Set(required);
    const extras = actual.filter(name => !requiredSet.has(name));
    if (extras.length && additionalColumns === "warn") {
      warnings.push("فایل دارای ستون‌های اضافی است: " + extras.join("، "));
    }

    return { status: errors.length ? "invalid" : "valid", enabled: true,
      valid: errors.length === 0, errors, warnings };
  }

  root.RECO_SCHEMA_VALIDATOR = Object.freeze({
    isEnabled,
    validateHeaders
  });
}(typeof self === "undefined" ? globalThis : self));
