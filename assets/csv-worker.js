/* Local structural validation only. No reconciliation or value conversion.
   Decode bounded byte chunks and retain only an incomplete CSV record between
   chunks. The queue uses one worker at a time and terminates it after each job. */
"use strict";
let parserReady = true;
try { importScripts("../vendor/papaparse.min.js"); }
catch (_) { parserReady = false; }
try { importScripts("./schema-validator.js"); }
catch (_) { parserReady = false; }

const CHUNK_BYTES = 1024 * 1024;
const MAX_RECORD_CHARS = 8 * 1024 * 1024;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function encodingOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    if (bytes[2] === 0 && bytes[3] === 0) return null; // UTF-32 LE
    return "utf-16le";
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return null;
  if (bytes[0] === 0 && bytes[1] === 0) return null; // UTF-32 BE
  // Support BOM-less UTF-16 LE with ASCII characters in the header.
  const length = Math.min(bytes.length, 8192);
  let even = 0, odd = 0;
  for (let i = 0; i < length; i++) {
    if (bytes[i] === 0) { if (i % 2) odd++; else even++; }
  }
  if (length >= 16 && odd > length * 0.18 && even < length * 0.02) return "utf-16le";
  // Persian-only BOM-less headers have few zero bytes; their high bytes are 06.
  if (bytes.length >= 4 && [0, 6].includes(bytes[1]) && [0, 6].includes(bytes[3])) return "utf-16le";
  return "utf-8"; // Strict decoding rejects unsupported single-byte encodings.
}

async function validateFile(file, expectedHeaders, sourceId, schemaValidationConfig, additionalColumns) {
  const failure = message => ({ valid: false, errors: [message], warnings: [] });
  if (!file || !/\.csv$/i.test(file.name || "")) {
    return failure("فرمت فایل پشتیبانی نمی‌شود. یک فایل با پسوند CSV انتخاب کنید.");
  }
  if (!file.size) return failure("فایل خالی است؛ عنوان ستون‌ها و حداقل یک ردیف داده لازم است.");
  if (!parserReady) return failure("بارگذاری بررسی‌کنندهٔ CSV انجام نشد. لطفاً دوباره تلاش کنید.");
  if (!Array.isArray(expectedHeaders) || !expectedHeaders.length) {
    return failure("ساختار مورد انتظار این ورودی تعریف نشده است.");
  }

  sourceId = sourceId || (expectedHeaders?.length === 33 ? "provider" :
    expectedHeaders?.length === 3 ? "taxpayer" : "accounting");
  schemaValidationConfig = schemaValidationConfig || {
    enabled: true, accounting: true, moadian: true, provider: true
  };
  let encoding, decoder, pending = "", newline = "", header = null;
  let schema = { status: "skipped", enabled: false, valid: null, errors: [], warnings: [] };
  let rows = 0, mismatches = 0;
  const badRows = [], errors = [], warnings = [];
  const addError = message => { if (!errors.includes(message)) errors.push(message); };
  let stage = "read";
  try {
    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      stage = "read";
      const end = Math.min(file.size, offset + CHUNK_BYTES);
      const bytes = new Uint8Array(await file.slice(offset, end).arrayBuffer());
      if (!decoder) {
        encoding = encodingOf(bytes);
        if (!encoding) return failure("رمزگذاری فایل پشتیبانی نمی‌شود؛ از UTF-8 یا UTF-16 LE استفاده کنید.");
        decoder = new TextDecoder(encoding, { fatal: true });
      }
      stage = "decode";
      const decoded = decoder.decode(bytes, { stream: end < file.size });
      if (CONTROL_CHARACTERS.test(decoded)) {
        return failure("محتوای فایل متنی CSV نیست یا دارای نویسه‌های کنترلی نامعتبر است.");
      }
      pending += decoded;
      const final = end === file.size;
      // A CR at a byte boundary may be the beginning of CRLF.
      if (!newline && (/[\r\n]/.test(pending.replace(/\r$/, "")) || final)) {
        newline = Papa.parse(pending, { delimiter: ",", preview: 1 }).meta.linebreak;
      }
      if (!newline) {
        if (pending.length > MAX_RECORD_CHARS) return failure("طول یک ردیف CSV بیش از حد قابل پردازش است (۸ میلیون نویسه).");
        continue;
      }
      stage = "parse";
      let cursor = 0;
      const parser = new Papa.Parser({ delimiter: ",", newline, fastMode: false, step(result) {
        if (result.errors.length) {
          addError("ساختار CSV نامعتبر است؛ نشانه‌های نقل‌قول ناقص یا نادرست هستند.");
          parser.abort();
          return;
        }
        const raw = pending.slice(cursor, result.meta.cursor);
        cursor = result.meta.cursor;
        // Skip physical blank lines only. A quoted empty field is still a record.
        if (!raw.trim()) return;
        if (raw.length > MAX_RECORD_CHARS) {
          addError("طول یک ردیف CSV بیش از حد قابل پردازش است (۸ میلیون نویسه).");
          parser.abort();
          return;
        }
        const row = result.data[0];
        if (!header) {
          header = row;
          schema = self.RECO_SCHEMA_VALIDATOR.validateHeaders({
            sourceId,
            headers: header,
            mandatoryHeaders: expectedHeaders,
            additionalColumns,
            config: { schema_validation: schemaValidationConfig }
          });
          schema.errors.forEach(addError);
          schema.warnings.forEach(message => { if (!warnings.includes(message)) warnings.push(message); });
          if (schema.errors.length) { parser.abort(); return; }
        } else {
          rows++;
          if (row.length !== header.length) {
            mismatches++;
            if (badRows.length < 5) badRows.push(rows);
          }
        }
      }});
      const result = parser.parse(pending, 0, !final);
      if (errors.length) return { valid: false, errors, warnings };
      pending = final ? "" : pending.slice(result.meta.cursor);
      if (pending.length > MAX_RECORD_CHARS) return failure("طول یک ردیف CSV بیش از حد قابل پردازش است (۸ میلیون نویسه).");
    }
  } catch (_) {
    if (stage === "decode") return failure("رمزگذاری فایل نامعتبر یا پشتیبانی‌نشده است؛ از UTF-8 یا UTF-16 LE استفاده کنید.");
    if (stage === "parse") return failure("ساختار CSV نامعتبر است و قابل پردازش نیست.");
    return failure("خواندن فایل انجام نشد. فایل را دوباره انتخاب کنید.");
  }
  if (!header) addError("فایل فاقد عنوان ستون‌ها است.");
  else if (!rows) addError("فایل باید علاوه بر عنوان ستون‌ها حداقل یک ردیف داده داشته باشد.");
  if (mismatches) addError("تعداد ستون‌ها در " + mismatches.toLocaleString("fa-IR") +
    " ردیف با عنوان ستون‌ها یکسان نیست؛ شمارهٔ ردیف داده: " + badRows.join("، ") + ".");
  return { valid: errors.length === 0, errors, warnings, rows,
    cols: header ? header.length : 0, encoding, schema };
}

self.onmessage = async function (event) {
  const message = event.data || {};
  if (message.type !== "validate") return;
  try {
    const result = await validateFile(message.file, message.expectedHeaders, message.sourceId,
      message.schemaValidationConfig, message.additionalColumns);
    self.postMessage({ type: "result", revision: message.revision, ...result });
  } catch (_) {
    self.postMessage({ type: "result", revision: message.revision, valid: false,
      errors: ["بررسی ساختار فایل انجام نشد. لطفاً دوباره تلاش کنید."], warnings: [] });
  }
};
