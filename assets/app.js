/* ==========================================================================
   مغایرت‌سنج مالی — local-only upload and dashboard presentation
   --------------------------------------------------------------------------
   Security notes:
   - CSV files are read only by a local Web Worker.
   - Nothing is sent over the network, stored in Web Storage or cookies.
   - Cell contents are never inserted into the DOM.
   - The dashboard is shown in a sandboxed iframe.
   ========================================================================== */

"use strict";

(function () {
  const COUNTDOWN_MS = 60 * 1000;
  const MAX_BYTES = 250 * 1000 * 1000;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 70;
  const HOME_TITLE = "مغایرت‌سنج مالی | بررسی و نمایش گزارش‌های مالی";
  const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
  const numberFormat = new Intl.NumberFormat("fa-IR");
  const sizeFormat = new Intl.NumberFormat("fa-IR", { maximumFractionDigits: 1 });

  const ERRORS = {
    format:
      "فقط فایل‌هایی با پسوند CSV پذیرفته می‌شوند. فایل‌های Excel، PDF، JSON و سایر قالب‌ها پشتیبانی نمی‌شوند.",
    empty:
      "فایل انتخاب‌شده خالی است. یک فایل CSV حاوی عنوان ستون‌ها و حداقل یک ردیف داده انتخاب کنید.",
    tooLarge:
      "حجم فایل بیش از ۲۵۰ مگابایت است. لطفاً فایل کوچک‌تری انتخاب کنید.",
    binary:
      "محتوای فایل معتبر نیست؛ این فایل یک فایل متنی CSV نیست. فایل‌های باینری، Excel و PDF پذیرفته نمی‌شوند.",
    encoding:
      "رمزگذاری فایل پشتیبانی نمی‌شود. فایل را با رمزگذاری UTF-8، UTF-16 یا Windows-1256 ذخیره کنید.",
    delimiter:
      "ساختار CSV قابل تشخیص نیست. فایل باید با ویرگول، نقطه‌ویرگول، تب یا خط عمودی جداشده باشد.",
    header:
      "ردیف اول باید عنوان ستون‌ها باشد و فایل باید حداقل دو ستون داشته باشد.",
    noData:
      "فایل CSV هیچ ردیف داده‌ای ندارد. فایل باید علاوه بر ردیف عنوان، حداقل یک ردیف داده داشته باشد.",
    quotes:
      "نشانه‌های نقل‌قول در فایل ناقص یا نامعتبر است. فایل را دوباره از منبع اصلی ذخیره کنید.",
    read:
      "خواندن فایل با خطا روبه‌رو شد. لطفاً فایل را دوباره انتخاب کنید.",
    worker:
      "مرورگر نتوانست بررسی‌کنندهٔ محلی فایل را اجرا کند. صفحه را از طریق نسخهٔ منتشرشده یا یک سرور محلی باز کنید.",
    single: "فقط یک فایل را انتخاب یا رها کنید.",
    timeout:
      "بررسی فایل بیش از حد طول کشید. فایل را دوباره انتخاب کنید یا از فایل کوچک‌تری استفاده کنید.",
    generic:
      "بررسی فایل انجام نشد. لطفاً از معتبر بودن فایل CSV مطمئن شوید و دوباره تلاش کنید."
  };

  const KIND_LABELS = {
    invoice: "صورتحساب",
    card: "خروجی کارپوشه",
    taxpayer: "سامانه مودیان"
  };

  // Dashboard sources loaded after each option's final submit button is pressed.
  const INVOICE_DASHBOARD_SOURCE = "AN_ACC_RECO.html";
  const DASHBOARD_SOURCE = "AN_TAX_RECO.html";

  const ENCODING_LABELS = {
    "utf-8": "UTF-8",
    "utf-16le": "UTF-16 LE",
    "utf-16be": "UTF-16 BE",
    "windows-1256": "Windows-1256"
  };

  const DELIMITER_LABELS = {
    ",": "ویرگول",
    ";": "نقطه‌ویرگول",
    "\t": "تب",
    "|": "خط عمودی",
    "\u001e": "جداکنندهٔ ردیف",
    "\u001f": "جداکنندهٔ واحد"
  };

  const CHECK_ICON =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m20 6-11 11-5-5"></path></svg>';
  const SPINNER_ICON = '<span class="spinner"></span>';
  const EMPTY_ICON = '<span class="stage-empty"></span>';

  const state = {
    view: "home",
    meta: null,
    endAt: 0,
    startedAt: 0,
    timer: 0,
    guard: 0,
    lastSecs: -1,
    stage3: false,
    lastKind: "invoice",
    workers: { invoice: null, card: null, taxpayer: null },
    timeouts: { invoice: 0, card: 0, taxpayer: 0 },
    files: { invoice: null, card: null, taxpayer: null }
  };

  const dom = {};

  function faNumber(value) {
    return numberFormat.format(Number(value) || 0);
  }

  function faDigits(value) {
    return String(value).replace(/[0-9]/g, function (digit) {
      return FA_DIGITS[Number(digit)];
    });
  }

  function formatSize(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1000) return faNumber(value) + " بایت";
    if (value < 1000 * 1000) return sizeFormat.format(value / 1000) + " کیلوبایت";
    return sizeFormat.format(value / 1000 / 1000) + " مگابایت";
  }

  function encodingLabel(key) {
    return ENCODING_LABELS[key] || "نامشخص";
  }

  function delimiterLabel(key) {
    return DELIMITER_LABELS[key] || "نامشخص";
  }

  function summary(meta) {
    const parts = [
      faNumber(meta.rows) + " ردیف",
      faNumber(meta.cols) + " ستون",
      formatSize(meta.size),
      "رمزگذاری " + encodingLabel(meta.encoding)
    ];
    if (meta.delimiter) parts.push("جداکننده " + delimiterLabel(meta.delimiter));
    return parts.join(" · ");
  }

  function prefersReducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function elementsFor(kind) {
    const prefix = kind;
    return {
      card: document.getElementById(kind === "invoice" ? "invoice-card" : prefix + "-box"),
      drop: document.getElementById(prefix + "-drop"),
      pick: document.getElementById(prefix + "-pick"),
      input: document.getElementById(prefix + "-input"),
      state: document.getElementById(prefix + "-state"),
      name: document.getElementById(prefix + "-name"),
      size: document.getElementById(prefix + "-size"),
      status: document.getElementById(prefix + "-status"),
      progress: document.getElementById(prefix + "-progress"),
      progressBar: document.getElementById(prefix + "-progress-bar"),
      progressText: document.getElementById(prefix + "-progress-text"),
      error: document.getElementById(prefix + "-error"),
      errorText: document.getElementById(prefix + "-error-text")
    };
  }

  function cacheDom() {
    dom.homeView = document.getElementById("homeView");
    dom.loadingView = document.getElementById("loadingView");
    dom.dashboardView = document.getElementById("dashboardView");
    dom.loadingCard = document.querySelector(".loading-card");
    dom.loadingFileName = document.getElementById("loadingFileName");
    dom.loadingFileMeta = document.getElementById("loadingFileMeta");
    dom.countdownValue = document.getElementById("countdownValue");
    dom.ringProgress = document.getElementById("ringProgress");
    dom.countdownBar = document.getElementById("countdownBar");
    dom.stage1 = document.getElementById("stage1");
    dom.stage2 = document.getElementById("stage2");
    dom.stage3 = document.getElementById("stage3");
    dom.stage2State = document.getElementById("stage2State");
    dom.stage3State = document.getElementById("stage3State");
    dom.cancelLoading = document.getElementById("cancelLoading");
    dom.dashFileName = document.getElementById("dashFileName");
    dom.dashFileMeta = document.getElementById("dashFileMeta");
    dom.dashboardFrame = document.getElementById("dashboardFrame");
    dom.invoiceSubmit = document.getElementById("invoice-submit");
    dom.invoiceSubmitHint = document.getElementById("invoice-submit-hint");
    dom.taxSubmit = document.getElementById("tax-submit");
    dom.taxSubmitHint = document.getElementById("tax-submit-hint");
    dom.backHome = document.getElementById("backHome");
    dom.chooseAnother = document.getElementById("chooseAnother");
    dom.ui = { invoice: elementsFor("invoice"), card: elementsFor("card"), taxpayer: elementsFor("taxpayer") };
  }

  function setDocumentTitle(text) {
    document.title = text;
  }

  function scrollTop() {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }

  function clearError(kind) {
    const ui = dom.ui[kind];
    ui.error.hidden = true;
    ui.errorText.textContent = "";
    ui.card.classList.remove("has-error");
  }

  function showError(kind, message) {
    const ui = dom.ui[kind];
    ui.errorText.textContent = message;
    ui.error.hidden = false;
    ui.card.classList.add("has-error");
  }

  function setStatus(kind, className, text) {
    const ui = dom.ui[kind];
    ui.status.className = "status" + (className ? " " + className : "");
    ui.status.textContent = text;
  }

  function showSelectedFile(kind, file) {
    const ui = dom.ui[kind];
    ui.state.hidden = false;
    ui.name.textContent = file.name || "فایل بدون نام";
    ui.size.textContent = formatSize(file.size);
  }

  function setProgress(kind, pct) {
    const ui = dom.ui[kind];
    const value = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
    ui.progress.hidden = false;
    ui.progressBar.style.width = value + "%";
    ui.progress.setAttribute("aria-valuenow", String(value));
    ui.progressText.textContent = "پیشرفت بررسی: " + faNumber(value) + " درصد";
  }

  function cleanupWorker(kind) {
    const worker = state.workers[kind];
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      state.workers[kind] = null;
    }
    if (state.timeouts[kind]) {
      clearTimeout(state.timeouts[kind]);
      state.timeouts[kind] = 0;
    }
  }

  function resetCard(kind) {
    cleanupWorker(kind);
    const ui = dom.ui[kind];
    clearError(kind);
    ui.state.hidden = true;
    ui.name.textContent = "";
    ui.size.textContent = "";
    setStatus(kind, "", "");
    ui.progress.hidden = true;
    ui.progressBar.style.width = "0%";
    ui.progress.setAttribute("aria-valuenow", "0");
    ui.progressText.textContent = "";
    ui.pick.disabled = false;
    ui.pick.removeAttribute("aria-busy");
    ui.card.classList.remove("is-dragover");
    if (ui.input) ui.input.value = "";
  }

  function failValidation(kind, message) {
    cleanupWorker(kind);
    const ui = dom.ui[kind];
    ui.pick.disabled = false;
    ui.pick.removeAttribute("aria-busy");
    ui.progress.hidden = true;
    setStatus(kind, "err", "نامعتبر");
    showError(kind, message);
  }

  function errorMessage(code, payload) {
    if (code === "mismatch") {
      const count = payload && payload.rows ? faNumber(payload.rows) : "چند";
      return (
        "تعداد ستون‌ها در " +
        count +
        " ردیف با ردیف عنوان یکسان نیست. فایل CSV باید در همهٔ ردیف‌ها تعداد ستون یکسان داشته باشد."
      );
    }
    return ERRORS[code] || ERRORS.generic;
  }

  function beginValidation(kind, file) {
    const ui = dom.ui[kind];
    resetCard(kind);
    state.files[kind] = null;
    updateInvoiceSubmitState();
    updateTaxSubmitState();

    if (!file) return;
    state.lastKind = kind;
    showSelectedFile(kind, file);

    if (!/\.csv$/i.test(file.name || "")) {
      setStatus(kind, "err", "نامعتبر");
      showError(kind, ERRORS.format);
      return;
    }

    if (!file.size) {
      setStatus(kind, "err", "نامعتبر");
      showError(kind, ERRORS.empty);
      return;
    }

    if (file.size > MAX_BYTES) {
      setStatus(kind, "err", "نامعتبر");
      showError(kind, ERRORS.tooLarge);
      return;
    }

    state.files[kind] = file;
    setStatus(kind, "ok", "معتبر");
    clearError(kind);

    // Ensure the largest uploaded file always corresponds to option 1 (invoice).
    ensureLargestInOption1();

    // Each option has its own final submit button; uploading a valid file only
    // activates the button and never leaves the upload page on its own.
    updateInvoiceSubmitState();
    updateTaxSubmitState();
  }

  function ensureLargestInOption1() {
    // A swap needs a file in option 1 to exchange with; otherwise leave the
    // single uploaded file in its own slot.
    if (!state.files["invoice"]) return;

    const kinds = ["invoice", "card", "taxpayer"];
    let maxKind = "invoice";
    kinds.forEach(function (k) {
      const f = state.files[k];
      if (f && f.size > state.files[maxKind].size) {
        maxKind = k;
      }
    });
    if (maxKind === "invoice") return;

    // Swap: move the largest file to option 1 (invoice), and option 1's file to maxKind.
    const temp = state.files["invoice"];
    state.files["invoice"] = state.files[maxKind];
    state.files[maxKind] = temp;

    renderSlot("invoice");
    renderSlot(maxKind);
  }

  function renderSlot(kind) {
    const ui = dom.ui[kind];
    const file = state.files[kind];
    if (file) {
      showSelectedFile(kind, file);
      setStatus(kind, "ok", "معتبر");
      clearError(kind);
    } else {
      ui.state.hidden = true;
      ui.name.textContent = "";
      ui.size.textContent = "";
      setStatus(kind, "", "");
      clearError(kind);
    }
  }

  function updateInvoiceSubmitState() {
    if (!dom.invoiceSubmit) return;
    const ready = !!state.files.invoice;
    dom.invoiceSubmit.disabled = !ready;
    if (dom.invoiceSubmitHint) {
      dom.invoiceSubmitHint.textContent = ready
        ? "فایل آماده است؛ برای نمایش خروجی نهایی کلیک کنید."
        : "پس از آپلود فایل فعال می‌شود.";
    }
  }

  function updateTaxSubmitState() {
    if (!dom.taxSubmit) return;
    const ready = !!(state.files.card && state.files.taxpayer);
    dom.taxSubmit.disabled = !ready;
    if (dom.taxSubmitHint) {
      dom.taxSubmitHint.textContent = ready
        ? "هر دو فایل آماده است؛ برای نمایش خروجی ترکیبی کلیک کنید."
        : "پس از آپلود هر دو فایل فعال می‌شود.";
    }
  }

  function showInvoiceDashboard(file) {
    if (!file) return;
    showOutput(INVOICE_DASHBOARD_SOURCE, {
      kind: "invoice",
      name: file.name || "فایل بدون نام",
      size: file.size,
      summary: formatSize(file.size)
    });
  }

  function showCombinedDashboard() {
    const cardFile = state.files.card;
    const taxpayerFile = state.files.taxpayer;
    if (!cardFile || !taxpayerFile) return;

    const totalSize = cardFile.size + taxpayerFile.size;
    showOutput(DASHBOARD_SOURCE, {
      kind: "combined",
      name: [cardFile.name || "فایل بدون نام", taxpayerFile.name || "فایل بدون نام"].join(" · "),
      size: totalSize,
      summary: formatSize(totalSize)
    });
  }

  function showOutput(source, meta) {
    state.meta = meta;
    dom.dashFileName.textContent = meta.name;
    dom.dashFileMeta.textContent = meta.summary || formatSize(meta.size);
    dom.dashboardFrame.src = source;

    showView("dashboard");
    setDocumentTitle("داشبورد مغایرت‌سنج | مغایرت‌سنج مالی");
    scrollTop();

    try {
      history.pushState({ app: "dashboard" }, "", location.href);
    } catch (_) {
      /* History is optional. */
    }

    window.requestAnimationFrame(function () {
      dom.dashFileName.focus({ preventScroll: true });
    });
  }

  function bindCard(kind) {
    const ui = dom.ui[kind];

    ui.pick.addEventListener("click", function () {
      if (ui.pick.disabled) return;
      ui.input.click();
    });

    ui.input.addEventListener("change", function () {
      const file = ui.input.files && ui.input.files[0];
      ui.input.value = "";
      if (file) beginValidation(kind, file);
    });

    ["dragenter", "dragover"].forEach(function (eventName) {
      ui.card.addEventListener(eventName, function (event) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        ui.card.classList.add("is-dragover");
      });
    });

    ui.card.addEventListener("dragleave", function (event) {
      if (!event.relatedTarget || !ui.card.contains(event.relatedTarget)) {
        ui.card.classList.remove("is-dragover");
      }
    });

    ui.card.addEventListener("drop", function (event) {
      event.preventDefault();
      ui.card.classList.remove("is-dragover");
      const files = event.dataTransfer && event.dataTransfer.files;
      if (!files || !files.length) return;
      if (files.length > 1) {
        resetCard(kind);
        state.files[kind] = null;
        showSelectedFile(kind, files[0]);
        setStatus(kind, "err", "نامعتبر");
        showError(kind, ERRORS.single);
        return;
      }
      beginValidation(kind, files[0]);
    });
  }

  function setStageState(element, stage) {
    const dot = element.querySelector(".stage-dot");
    element.classList.toggle("done", stage === "done");
    element.classList.toggle("active", stage === "active");
    if (!dot) return;
    if (stage === "done") dot.innerHTML = CHECK_ICON;
    else if (stage === "active") dot.innerHTML = SPINNER_ICON;
    else dot.innerHTML = EMPTY_ICON;
  }

  function resetStages() {
    setStageState(dom.stage1, "done");
    setStageState(dom.stage2, "active");
    setStageState(dom.stage3, "");
    dom.stage2State.textContent = "در حال انجام";
    dom.stage3State.textContent = "در انتظار";
    state.stage3 = false;
  }

  function updateStages(elapsed) {
    if (!state.stage3 && elapsed >= 45 * 1000) {
      state.stage3 = true;
      setStageState(dom.stage2, "done");
      dom.stage2State.textContent = "انجام شد";
      setStageState(dom.stage3, "active");
      dom.stage3State.textContent = "در حال باز کردن";
    }
  }

  function updateCountdown(remaining) {
    const seconds = Math.ceil(remaining / 1000);
    if (seconds !== state.lastSecs) {
      state.lastSecs = seconds;
      dom.countdownValue.textContent = faDigits(String(Math.max(0, seconds)).padStart(2, "0"));
      const ring = dom.ringProgress.parentNode.parentNode;
      if (ring && ring.setAttribute) {
        ring.setAttribute(
          "aria-label",
          "زمان باقی‌مانده تا نمایش داشبورد: " + faNumber(Math.max(0, seconds)) + " ثانیه"
        );
      }
    }

    const elapsed = Math.min(COUNTDOWN_MS, Math.max(0, COUNTDOWN_MS - remaining));
    const fraction = elapsed / COUNTDOWN_MS;
    dom.ringProgress.style.strokeDashoffset = String(
      RING_CIRCUMFERENCE * (remaining / COUNTDOWN_MS)
    );
    dom.countdownBar.style.width = (fraction * 100).toFixed(2) + "%";
    updateStages(elapsed);
  }

  function monotonicNow() {
    return window.performance && typeof window.performance.now === "function"
      ? window.performance.now()
      : Date.now();
  }

  function stopTimers() {
    if (state.timer) {
      window.clearInterval(state.timer);
      state.timer = 0;
    }
    if (state.guard) {
      window.clearTimeout(state.guard);
      state.guard = 0;
    }
  }

  function tick() {
    if (state.view !== "loading" || !state.meta) return;
    const remaining = Math.max(0, state.endAt - monotonicNow());
    updateCountdown(remaining);
    if (remaining <= 0) finishCountdown();
  }

  function showView(name) {
    state.view = name;
    dom.homeView.hidden = name !== "home";
    dom.loadingView.hidden = name !== "loading";
    dom.dashboardView.hidden = name !== "dashboard";
    document.body.classList.toggle("view-loading", name === "loading");
    document.body.classList.toggle("view-dashboard", name === "dashboard");
  }

  function startCountdown(meta) {
    cancelCountdown();
    state.meta = meta;
    state.lastKind = meta.kind;
    state.endAt = monotonicNow() + COUNTDOWN_MS;
    state.startedAt = monotonicNow();
    state.lastSecs = -1;

    dom.loadingFileName.textContent = meta.name;
    dom.loadingFileMeta.textContent = summary(meta);
    resetStages();

    showView("loading");
    setDocumentTitle("در حال آماده‌سازی داشبورد | مغایرت‌سنج مالی");
    dom.loadingView.setAttribute("tabindex", "-1");
    scrollTop();
    updateCountdown(COUNTDOWN_MS);
    state.timer = window.setInterval(tick, 250);
    state.guard = window.setTimeout(finishCountdown, COUNTDOWN_MS + 50);

    window.requestAnimationFrame(function () {
      if (state.view === "loading") {
        dom.loadingView.focus({ preventScroll: true });
      }
    });
  }

  function finishCountdown() {
    if (state.view !== "loading") return;
    stopTimers();
    showDashboard();
  }

  function showDashboard(meta) {
    const target = meta || state.meta;
    if (!target) {
      goHome({ updateHistory: true });
      return;
    }
    state.meta = target;

    dom.dashFileName.textContent = target.name;
    dom.dashFileMeta.textContent = target.summary || formatSize(target.size);
    dom.dashboardFrame.src = DASHBOARD_SOURCE;

    showView("dashboard");
    setDocumentTitle("داشبورد مغایرت‌سنج | مغایرت‌سنج مالی");
    scrollTop();

    try {
      history.pushState({ app: "dashboard" }, "", location.href);
    } catch (_) {
      /* History is optional. */
    }

    window.requestAnimationFrame(function () {
      dom.dashFileName.focus({ preventScroll: true });
    });
  }

  function cancelCountdown() {
    stopTimers();
    state.meta = null;
    state.lastSecs = -1;
    state.stage3 = false;
  }

  function goHome(options) {
    const opts = options || {};
    const requestedKind = opts.focusKind || state.lastKind || "invoice";
    const focusKind = dom.ui[requestedKind] ? requestedKind : "invoice";

    cancelCountdown();
    cleanupWorker("invoice");
    cleanupWorker("card");
    cleanupWorker("taxpayer");

    dom.dashboardFrame.src = "about:blank";
    showView("home");
    resetCard("invoice");
    resetCard("card");
    resetCard("taxpayer");
    state.files = { invoice: null, card: null, taxpayer: null };
    updateInvoiceSubmitState();
    updateTaxSubmitState();
    setDocumentTitle(HOME_TITLE);
    scrollTop();

    if (opts.updateHistory !== false) {
      try {
        history.replaceState({ app: "home" }, "", location.pathname + location.search);
      } catch (_) {
        /* History is optional. */
      }
    }

    if (opts.focusUpload) {
      window.requestAnimationFrame(function () {
        const upload = document.getElementById("upload");
        if (upload) {
          upload.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "start"
          });
        }
        const pick = dom.ui[focusKind] ? dom.ui[focusKind].pick : null;
        if (pick) {
          pick.focus({ preventScroll: true });
        }
      });
    }
  }

  function initHistory() {
    try {
      if (history.state && history.state.app === "dashboard") {
        history.replaceState({ app: "home" }, "", location.pathname + location.search);
      }
    } catch (_) {
      /* History is optional. */
    }
  }

  function bindGlobalEvents() {
    if (dom.invoiceSubmit) {
      dom.invoiceSubmit.addEventListener("click", function () {
        if (dom.invoiceSubmit.disabled) return;
        if (!state.files.invoice) return;
        showInvoiceDashboard(state.files.invoice);
      });
    }

    if (dom.taxSubmit) {
      dom.taxSubmit.addEventListener("click", function () {
        if (dom.taxSubmit.disabled) return;
        if (!state.files.card || !state.files.taxpayer) return;
        showCombinedDashboard();
      });
    }

    dom.cancelLoading.addEventListener("click", function () {
      const kind = state.meta ? state.meta.kind : state.lastKind;
      goHome({ updateHistory: true, focusUpload: true, focusKind: kind });
    });

    dom.backHome.addEventListener("click", function () {
      goHome({ updateHistory: true, focusUpload: false });
    });

    dom.chooseAnother.addEventListener("click", function () {
      const kind = state.meta ? state.meta.kind : state.lastKind;
      goHome({ updateHistory: true, focusUpload: true, focusKind: kind });
    });

    document.querySelectorAll("[data-home-link]").forEach(function (link) {
      link.addEventListener("click", function (event) {
        event.preventDefault();
        if (state.view === "home") {
          window.scrollTo({
            top: 0,
            behavior: prefersReducedMotion() ? "auto" : "smooth"
          });
        } else {
          goHome({ updateHistory: true, focusUpload: false });
        }
      });
    });

    document.addEventListener("click", function (event) {
      const link = event.target && event.target.closest
        ? event.target.closest('a[href^="#"]')
        : null;
      if (!link) return;
      const href = link.getAttribute("href");
      if (!href || href === "#") return;
      const target = document.querySelector(href);
      if (!target) return;

      if (state.view !== "home") {
        event.preventDefault();
        goHome({ updateHistory: true, focusUpload: false });
        window.requestAnimationFrame(function () {
          target.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "start"
          });
          try {
            history.replaceState({ app: "home" }, "", href);
          } catch (_) {
            /* History is optional. */
          }
        });
      }
    });

    window.addEventListener("popstate", function (event) {
      const nextState = event.state;
      if (state.view === "dashboard") {
        if (!nextState || nextState.app !== "dashboard") {
          goHome({ updateHistory: false, focusUpload: false });
        }
        return;
      }
      if (nextState && nextState.app === "dashboard") {
        try {
          history.replaceState({ app: "home" }, "", location.pathname + location.search);
        } catch (_) {
          /* History is optional. */
        }
      }
    });

    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && state.view === "loading") {
        tick();
      }
    });

    document.addEventListener("dragover", function (event) {
      event.preventDefault();
    });

    document.addEventListener("drop", function (event) {
      event.preventDefault();
    });

    window.addEventListener("pagehide", function () {
      cleanupWorker("invoice");
      cleanupWorker("card");
      cleanupWorker("taxpayer");
      stopTimers();
    });
  }

  function init() {
    cacheDom();
    bindCard("invoice");
    bindCard("card");
    bindCard("taxpayer");
    bindGlobalEvents();
    initHistory();
    setDocumentTitle(HOME_TITLE);
    updateInvoiceSubmitState();
    updateTaxSubmitState();
    // The countdown must not be restorable from a URL or stored state.
    showView("home");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
