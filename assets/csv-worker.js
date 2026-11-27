/* ==========================================================================
   Local CSV validator (Web Worker)
   --------------------------------------------------------------------------
   The selected file never leaves the browser. This worker only reads the file,
   validates its encoding and CSV structure, and returns aggregate counts.
   It never returns cell contents, never renders anything and never stores data.

   The whole file is decoded once (so multi-byte characters can never be split
   at chunk boundaries), then Papa Parse receives the decoded string in chunks.
   ========================================================================== */

/* Papa Parse is vendored locally (MIT). No network request is made. */
try {
  importScripts("../vendor/papaparse.min.js");
} catch (err) {
  self.postMessage({ type: "result", ok: false, code: "worker" });
}

const CHUNK_CHARS = 4 * 1024 * 1024; // chunk the decoded string, never raw bytes
const SAMPLE_SIZE = 64 * 1024;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const REPLACEMENT = "\uFFFD";

/**
 * Inspect the beginning of the file and decide how to decode it.
 * Returns { label, name } or { code } on failure.
 */
function detectEncoding(bytes) {
  if (!bytes || bytes.length === 0) {
    return { code: "empty" };
  }

  // Byte order marks.
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { label: "utf-8", name: "utf-8" };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    if (bytes[2] === 0x00 && bytes[3] === 0x00) return { code: "encoding" };
    return { label: "utf-16le", name: "utf-16le" };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { label: "utf-16be", name: "utf-16be" };
  }

  // BOM-less UTF-16 heuristic: ASCII text has many zero high bytes.
  const probeLength = Math.min(bytes.length, 8192);
  let zeroEven = 0;
  let zeroOdd = 0;
  for (let i = 0; i < probeLength; i += 1) {
    if (bytes[i] === 0) {
      if (i % 2 === 0) zeroEven += 1;
      else zeroOdd += 1;
    }
  }
  if (probeLength >= 16) {
    if (zeroOdd > probeLength * 0.18 && zeroEven < probeLength * 0.02) {
      return { label: "utf-16le", name: "utf-16le" };
    }
    if (zeroEven > probeLength * 0.18 && zeroOdd < probeLength * 0.02) {
      return { label: "utf-16be", name: "utf-16be" };
    }
  }

  // NUL bytes in a single-byte text file mean binary content.
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0) return { code: "binary" };
  }

  // Reject data that is dominated by C0/C1 control bytes.
  let controls = 0;
  for (let i = 0; i < probeLength; i += 1) {
    const b = bytes[i];
    if (b < 0x09 || (b > 0x0d && b < 0x20) || b === 0x7f) controls += 1;
  }
  if (controls > Math.max(2, probeLength * 0.004)) {
    return { code: "binary" };
  }

  // Try strict UTF-8. When only a sample is inspected, its last character may
  // be cut in half, so retry after trimming up to three trailing bytes.
  function isValidUtf8(bytes) {
    const mayBeTruncated = bytes.length === SAMPLE_SIZE;
    const maxTrim = mayBeTruncated ? 3 : 0;
    for (let trim = 0; trim <= maxTrim && trim < bytes.length; trim += 1) {
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(
          bytes.subarray(0, bytes.length - trim)
        );
        return true;
      } catch (_) {
        /* try a shorter sample */
      }
    }
    return false;
  }

  if (isValidUtf8(bytes)) {
    return { label: "utf-8", name: "utf-8" };
  }

  // Persian CSV exports are often Windows-1256. Decode and sanity-check it.
  try {
    const decoded = new TextDecoder("windows-1256").decode(bytes);
    let bad = 0;
    for (let i = 0; i < decoded.length; i += 1) {
      const ch = decoded.charCodeAt(i);
      if (ch === 0xfffd || ch < 0x09 || (ch > 0x0d && ch < 0x20) || ch === 0x7f) {
        bad += 1;
      }
    }
    if (bad <= Math.max(2, decoded.length * 0.004)) {
      return { label: "windows-1256", name: "windows-1256" };
    }
  } catch (_) {
    /* unsupported decoder */
  }

  return { code: "encoding" };
}

function postResult(payload) {
  self.postMessage(Object.assign({ type: "result", ok: false }, payload));
}

async function validateFile(file) {
  if (!file || typeof file.size !== "number" || file.size <= 0) {
    postResult({ code: "empty" });
    return;
  }

  let buffer;
  try {
    buffer = await file.arrayBuffer();
  } catch (_) {
    postResult({ code: "read" });
    return;
  }

  if (!buffer || buffer.byteLength === 0) {
    postResult({ code: "empty" });
    return;
  }

  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, SAMPLE_SIZE));
  const encoding = detectEncoding(head);
  if (!encoding.label) {
    postResult({ code: encoding.code || "encoding" });
    return;
  }

  if (typeof Papa === "undefined" || typeof Papa.parse !== "function") {
    postResult({ code: "worker" });
    return;
  }

  // Decode once. strictMode rejects invalid byte sequences for UTF-8/UTF-16.
  let text;
  try {
    text = new TextDecoder(encoding.label, {
      fatal: encoding.label !== "windows-1256"
    }).decode(buffer);
  } catch (_) {
    postResult({ code: "encoding" });
    return;
  }
  buffer = null;

  if (!text || text.trim() === "") {
    postResult({ code: "empty" });
    return;
  }

  let header = null;
  let delimiter = "";
  let dataRows = 0;
  let mismatchedRows = 0;
  let quoteErrors = 0;
  let delimiterError = false;
  let fatalCode = "";
  let finished = false;
  let chunkCount = 0;
  const totalChunks = Math.max(1, Math.ceil(text.length / CHUNK_CHARS));

  function finish() {
    if (finished) return;
    finished = true;

    if (fatalCode) {
      postResult({ code: fatalCode });
      return;
    }
    if (delimiterError || !delimiter || !header || header.length < 2) {
      postResult({ code: "delimiter" });
      return;
    }
    if (quoteErrors > 0) {
      postResult({ code: "quotes" });
      return;
    }
    if (dataRows === 0) {
      postResult({ code: "no-data" });
      return;
    }
    if (mismatchedRows > 0) {
      postResult({ code: "mismatch", rows: mismatchedRows });
      return;
    }

    self.postMessage({
      type: "result",
      ok: true,
      rows: dataRows,
      cols: header.length,
      encoding: encoding.name,
      delimiter
    });
  }

  try {
    Papa.parse(text, {
      delimiter: "",
      newline: "",
      quoteChar: '"',
      escapeChar: '"',
      header: false,
      skipEmptyLines: "greedy",
      chunkSize: CHUNK_CHARS,

      chunk(results, parser) {
        if (finished) {
          parser.abort();
          return;
        }

        chunkCount += 1;
        self.postMessage({
          type: "progress",
          pct: Math.min(99, Math.round((chunkCount / totalChunks) * 100))
        });

        if (results.meta && results.meta.delimiter && !delimiter) {
          delimiter = results.meta.delimiter;
        }

        const errors = results.errors || [];
        for (let i = 0; i < errors.length; i += 1) {
          const type = errors[i] && errors[i].type;
          const code = errors[i] && errors[i].code;
          if (type === "Quotes") quoteErrors += 1;
          if (type === "Delimiter" || code === "UndetectableDelimiter") {
            delimiterError = true;
          }
        }

        let rows = results.data || [];
        if (!header) {
          if (rows.length === 0) return;

          header = rows[0].slice();
          if (header.length > 0 && typeof header[0] === "string") {
            header[0] = header[0].replace(/^\uFEFF/, "");
          }
          const hasLabel = header.some(
            (cell) => String(cell == null ? "" : cell).trim() !== ""
          );
          if (header.length < 2 || !hasLabel) {
            fatalCode = "header";
            finished = true;
            parser.abort();
            postResult({ code: "header" });
            return;
          }
          rows = rows.slice(1);
        }

        // Inspect a bounded sample for binary control characters. The full
        // structure is still validated for every row below.
        const inspect = Math.min(rows.length, 300);
        for (let r = 0; r < inspect; r += 1) {
          const row = rows[r];
          for (let c = 0; c < row.length; c += 1) {
            const cell = row[c];
            if (
              typeof cell === "string" &&
              (CONTROL_RE.test(cell) || cell.indexOf(REPLACEMENT) !== -1)
            ) {
              fatalCode = "binary";
              finished = true;
              parser.abort();
              postResult({ code: "binary" });
              return;
            }
          }
        }

        for (let r = 0; r < rows.length; r += 1) {
          const row = rows[r];
          dataRows += 1;
          if (!Array.isArray(row) || row.length !== header.length) {
            mismatchedRows += 1;
          }
        }
      },

      complete() {
        finish();
      },

      error() {
        if (finished) return;
        finished = true;
        postResult({ code: "read" });
      }
    });
  } catch (_) {
    if (!finished) {
      finished = true;
      postResult({ code: "read" });
    }
  }
}

self.onmessage = function onMessage(event) {
  const data = event.data || {};
  if (data.type !== "validate" || !data.file) return;
  validateFile(data.file).catch(function onFailure() {
    postResult({ code: "read" });
  });
};
