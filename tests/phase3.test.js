// Run in a served browser: import this module and await runTests().
// Optional real reference Files enable the two full-size sample checks.
import { INPUT_SOURCES, RECONCILIATIONS } from "../assets/demo-config.js";
import { createInputState, setInputFile, startValidation, completeValidation } from "../assets/state.js";
import { getReconciliationAvailability } from "../assets/availability.js";
import { createValidationQueue } from "../assets/validation-client.js";

const headers = INPUT_SOURCES.taxpayer.schema.expectedHeaders;
const csv = (names = headers, rows = [["فروش", "00123", "100.00"]], newline = "\n") =>
  [names, ...rows].map(row => row.join(",")).join(newline) + newline;
const file = text => new File([text], "test.csv");
const utf16 = (text, bom = true, bigEndian = false) => {
  const bytes = new Uint8Array(text.length * 2 + (bom ? 2 : 0));
  if (bom) bytes.set(bigEndian ? [0xfe, 0xff] : [0xff, 0xfe]);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16((bom ? 2 : 0) + i * 2, text.charCodeAt(i), !bigEndian);
  return new File([bytes], "test.csv");
};

function validate(input, sourceId = "taxpayer") {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../assets/csv-worker.js", import.meta.url));
    const timer = setTimeout(() => { worker.terminate(); reject(new Error("Worker test timed out")); }, 30000);
    const finish = callback => value => { clearTimeout(timer); worker.terminate(); callback(value); };
    worker.onmessage = finish(event => resolve(event.data));
    worker.onerror = finish(event => { event.preventDefault(); reject(new Error(event.message)); });
    worker.postMessage({ type: "validate", file: input, revision: 1,
      expectedHeaders: INPUT_SOURCES[sourceId].schema.expectedHeaders });
  });
}

export async function runTests({ providerFile, taxpayerFile } = {}) {
  const results = [];
  const assert = (condition, message = "Assertion failed") => { if (!condition) throw new Error(message); };
  const test = async (name, callback) => {
    try { await callback(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: error.message }); }
  };
  const pass = async input => {
    const result = await validate(input);
    assert(result.valid, result.errors?.join("; "));
    return result;
  };
  const fail = async (input, fragment) => {
    const result = await validate(input);
    assert(!result.valid && result.errors.some(message => message.includes(fragment)), JSON.stringify(result));
  };

  await test("UTF-8 without BOM", () => pass(file(csv())));
  await test("UTF-8 with BOM", () => pass(file("\uFEFF" + csv())));
  await test("UTF-16 LE with BOM", () => pass(utf16(csv())));
  await test("UTF-16 LE without BOM, Persian-only header", () => pass(utf16(csv(), false)));
  await test("Provider reference headers in UTF-16 LE", async () => {
    const names = INPUT_SOURCES.provider.schema.expectedHeaders;
    const result = await validate(utf16(csv(names, [names.map(() => "")])) , "provider");
    assert(result.valid && result.cols === 33);
  });
  await test("Header order is ignored", () => pass(file(csv([...headers].reverse()))));
  await test("Quoted headers are accepted", () => pass(file(csv(headers.map(name => '"' + name + '"')))));
  await test("Additional columns succeed with warnings", async () => {
    const result = await pass(file(csv([...headers, "extra"], [["", "", "", "value"]])));
    assert(result.warnings.length === 1 && result.warnings[0].includes("extra"));
  });
  await test("Empty data fields and a row of empty fields are allowed", async () => {
    const result = await pass(file(csv(headers, [["", "00123", ""], ["", "", ""]])));
    assert(result.rows === 2);
  });
  await test("Repeated tax numbers are accepted without warnings", async () => {
    const result = await pass(file(csv(headers, [["معاف", "00123", "0"], ["ماده ۷", "00123", "1"]])));
    assert(result.rows === 2 && result.warnings.length === 0);
  });
  await test("Text-like identifiers, dates, formulas and numeric strings are not validated or converted", () =>
    pass(file(csv(headers, [["=1+1", "000001", "not-a-number"], ["1405/01/01", "000001", "-0.000"]]))));
  await test("LF, CRLF, CR and no final newline", async () => {
    for (const newline of ["\n", "\r\n", "\r"]) await pass(file(csv(headers, undefined, newline)));
    await pass(file(csv().trimEnd()));
  });
  await test("Physical blank lines are ignored", async () => {
    const result = await pass(file("\n" + csv() + "\n  \n"));
    assert(result.rows === 1);
  });
  await test("Quoted delimiters, newlines, and escaped quotes", () =>
    pass(file(headers.join(",") + '\n"فروش,\n""معاف""",00123,100\n')));
  await test("Non-CSV extension", () => fail(new File([csv()], "test.xlsx"), "فرمت"));
  await test("Empty file", () => fail(file(""), "خالی"));
  await test("Header-only file", () => fail(file(headers.join(",")), "ردیف داده"));
  await test("Missing required header", () => fail(file(csv(headers.slice(1))), "ستون موردنیاز"));
  await test("Duplicate header", () => fail(file(csv([...headers, headers[0]])), "تکراری"));
  await test("Blank header", () => fail(file(csv([...headers, " "])), "عنوان ستون خالی"));
  await test("Semicolon delimiter", () => fail(file(csv().replaceAll(",", ";")), "ویرگول"));
  await test("Too few fields", () => fail(file(csv(headers, [["فروش", "A"]])), "تعداد ستون"));
  await test("Too many fields", () => fail(file(csv(headers, [["فروش", "A", "1", "extra"]])), "تعداد ستون"));
  await test("Quoted empty single field is not mistaken for a physical blank line", () =>
    fail(file(headers.join(",") + '\n""\n'), "تعداد ستون"));
  await test("Unterminated quoted field", () => fail(file(headers.join(",") + '\n"unterminated,A,1'), "نقل‌قول"));
  await test("Malformed closing quote", () => fail(file(headers.join(",") + '\n"x"bad,A,1\n'), "نقل‌قول"));
  await test("Invalid UTF-8", () => fail(new File([new Uint8Array([0xff, 0x61])], "bad.csv"), "رمزگذاری"));
  await test("UTF-16 BE is unsupported", () => fail(utf16(csv(), true, true), "رمزگذاری"));
  await test("UTF-32 is unsupported", () => fail(new File([new Uint8Array([255, 254, 0, 0, 65, 0, 0, 0])], "bad.csv"), "رمزگذاری"));
  await test("Truncated UTF-16 LE code unit", () => fail(new File([new Uint8Array([255, 254, 65])], "bad.csv"), "رمزگذاری"));
  await test("Binary content", () => fail(file("a,b,c\n\u0000\u0001\u0002\n"), "متنی CSV"));
  await test("Multibyte character and quoted record span a 1 MB boundary", async () => {
    const prefix = headers.join(",") + '\n"';
    const padding = "x".repeat(1024 * 1024 - 1 - new TextEncoder().encode(prefix).length);
    const result = await pass(file(prefix + padding + 'ف\n""quoted""",A,1\n'));
    assert(result.rows === 1);
  });
  await test("CRLF spans the byte boundary", async () => {
    const prefix = headers.join(",") + "\r\n";
    const padding = "x".repeat(1024 * 1024 - new TextEncoder().encode(prefix).length - 5);
    const result = await pass(file(prefix + padding + ",A,1\r\n"));
    assert(result.rows === 1);
  });
  await test("A late decoding error fails the whole file", () => {
    const text = headers.join(",") + "\n" + "x,A,1\n".repeat(180000);
    return fail(new File([text, new Uint8Array([0xc3])], "bad.csv"), "رمزگذاری");
  });
  await test("Overlong incomplete record fails within the memory guard", () =>
    fail(file(headers.join(",") + '\n"' + "x".repeat(9 * 1024 * 1024)), "طول یک ردیف"));

  const job = (sourceId, revision = 1) => ({ sourceId, revision, file: file(csv()),
    expectedHeaders: INPUT_SOURCES[sourceId].schema.expectedHeaders });
  const successful = revision => ({ type: "result", revision, valid: true, errors: [], warnings: [] });
  function fakeQueue() {
    const workers = [], started = [], finished = [];
    let live = 0, maximumLive = 0;
    const queue = createValidationQueue({
      onStart: value => started.push(value),
      onResult: (value, result) => finished.push({ job: value, result }),
      workerFactory() {
        live++;
        maximumLive = Math.max(maximumLive, live);
        const worker = { postMessage(value) { this.request = value; }, terminate() { live--; } };
        workers.push(worker);
        return worker;
      }
    });
    return { queue, workers, started, finished, maximumLive: () => maximumLive };
  }
  await test("Queue runs one job and releases it before starting the next", () => {
    const q = fakeQueue();
    q.queue.enqueue(job("provider")); q.queue.enqueue(job("taxpayer"));
    assert(q.workers.length === 1 && q.started.length === 1);
    q.workers[0].onmessage({ data: successful(1) });
    assert(q.workers.length === 2 && q.maximumLive() === 1);
    q.workers[1].onmessage({ data: successful(1) });
    assert(q.finished.length === 2);
    q.queue.dispose();
  });
  await test("Replacement cancels the active job and ignores captured late results", () => {
    const q = fakeQueue();
    q.queue.enqueue(job("provider")); q.queue.enqueue(job("taxpayer"));
    const stale = q.workers[0].onmessage;
    q.queue.enqueue(job("provider", 2));
    stale({ data: successful(1) });
    assert(q.finished.length === 0 && q.started[1].sourceId === "taxpayer");
    q.workers[1].onmessage({ data: successful(1) });
    assert(q.started[2].revision === 2 && q.maximumLive() === 1);
    q.queue.dispose();
  });
  await test("Removal cancels queued jobs", () => {
    const q = fakeQueue();
    q.queue.enqueue(job("provider")); q.queue.enqueue(job("taxpayer"));
    q.queue.cancel("taxpayer");
    q.workers[0].onmessage({ data: successful(1) });
    assert(q.workers.length === 1);
    q.queue.dispose();
  });
  await test("Worker errors fail one job and allow the other to run", () => {
    const q = fakeQueue();
    q.queue.enqueue(job("provider")); q.queue.enqueue(job("taxpayer"));
    q.workers[0].onerror({ preventDefault() {} });
    assert(!q.finished[0].result.valid && q.workers.length === 2);
    q.workers[1].onmessageerror();
    assert(!q.finished[1].result.valid);
    q.queue.dispose();
  });
  await test("Worker startup failure returns a Persian diagnostic", () => {
    let result;
    const queue = createValidationQueue({ onStart() {}, onResult(_, value) { result = value; },
      workerFactory() { throw new Error("unavailable"); } });
    queue.enqueue(job("provider"));
    assert(!result.valid && result.errors.length === 1);
  });
  await test("Worker message dispatch failure terminates the worker", () => {
    let result, terminated = false;
    const queue = createValidationQueue({ onStart() {}, onResult(_, value) { result = value; },
      workerFactory() { return { postMessage() { throw new Error("dispatch failed"); },
        terminate() { terminated = true; } }; } });
    queue.enqueue(job("provider"));
    assert(terminated && !result.valid && result.errors.length === 1);
  });
  await test("Invalid CSV outcome does not prevent the next input succeeding", () => {
    const q = fakeQueue();
    q.queue.enqueue(job("provider")); q.queue.enqueue(job("taxpayer"));
    q.workers[0].onmessage({ data: { type: "result", revision: 1,
      valid: false, errors: ["invalid CSV"], warnings: [] } });
    q.workers[1].onmessage({ data: successful(1) });
    assert(!q.finished[0].result.valid && q.finished[1].result.valid && q.maximumLive() === 1);
    q.queue.dispose();
  });
  await test("Malformed worker results fail safely", () => {
    const q = fakeQueue(); q.queue.enqueue(job("provider"));
    q.workers[0].onmessage({ data: { type: "result", revision: 1, valid: true } });
    assert(!q.finished[0].result.valid);
    q.queue.dispose();
  });
  await test("State retains warnings and clears feedback on replacement; stale feedback cannot restore readiness", () => {
    let inputs = createInputState();
    for (const id of ["provider", "taxpayer"]) {
      inputs = setInputFile(inputs, id, file(csv()));
      inputs = startValidation(inputs, id, 1);
      inputs = completeValidation(inputs, id, 1, true, { errors: [], warnings: ["extra column"] });
    }
    const first = RECONCILIATIONS[0];
    assert(getReconciliationAvailability(first, inputs).available);
    assert(inputs.provider.validation.warnings.length === 1);
    inputs = setInputFile(inputs, "provider", file(csv()));
    assert(inputs.provider.validation === null && !getReconciliationAvailability(first, inputs).available);
    assert(completeValidation(inputs, "provider", 1, true, { warnings: ["stale"] }) === inputs);
  });
  if (providerFile) await test("Full provider reference: 103671 rows, 33 columns", async () => {
    const result = await validate(providerFile, "provider");
    assert(result.valid && result.rows === 103671 && result.cols === 33, JSON.stringify(result));
  });
  if (taxpayerFile) await test("Full taxpayer reference: 141988 rows, 3 columns", async () => {
    const result = await validate(taxpayerFile);
    assert(result.valid && result.rows === 141988 && result.cols === 3, JSON.stringify(result));
  });
  return { passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length, results };
}
