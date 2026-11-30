// Run on the website in a browser: await (await import('./tests/phase4.test.js')).runTests().
// Exercises the actual upload UI, validation worker, availability gate, and iframe shell.
import { INPUT_SOURCES, RECONCILIATIONS } from "../assets/demo-config.js";

export async function runTests() {
  const results = [];
  const assert = (condition, message = "Assertion failed") => { if (!condition) throw new Error(message); };
  const test = async (name, callback) => {
    try { await callback(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: error.message }); }
  };
  const find = selector => document.querySelector(selector);
  const button = find("#provider-taxpayer button");
  const view = find("#dashboardView");
  const frame = find("#dashboardFrame");
  const option = RECONCILIATIONS.find(item => item.id === "provider-taxpayer");
  const until = condition => new Promise((resolve, reject) => {
    if (condition()) { resolve(); return; }
    const observer = new MutationObserver(() => {
      if (condition()) { observer.disconnect(); clearTimeout(timer); resolve(); }
    });
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error("UI test timed out")); }, 30000);
    observer.observe(document.body, { attributes: true, childList: true, subtree: true, characterData: true });
  });
  const select = (id, valid = true) => {
    const names = INPUT_SOURCES[id].schema?.expectedHeaders || ["undefined-schema"];
    const content = valid ? names.join(",") + "\n" + names.map(() => "").join(",") + "\n" : "incorrect\nvalue\n";
    const transfer = new DataTransfer();
    transfer.items.add(new File([content], id + ".csv", { type: "text/csv" }));
    const input = find("#" + id + "-input");
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const settled = (id, status = "valid") => until(() => find("#" + id + "-card").dataset.status === status);
  const remove = id => find("#" + id + "-card [data-remove]").click();
  const open = () => { button.click(); assert(!view.hidden); };
  const closed = () => assert(view.hidden && !frame.hasAttribute("src") && !find("#homeView").hidden);

  find("#dashboardBack").click();
  remove("provider");
  remove("taxpayer");

  await test("Missing inputs block dashboard without loading it", () => {
    assert(button.disabled); closed();
  });
  await test("Activation rechecks availability even for a synthetic click", () => {
    button.dispatchEvent(new MouseEvent("click")); closed();
  });
  await test("Valid provider alone is insufficient", async () => {
    select("provider"); await settled("provider"); assert(button.disabled);
  });
  await test("Invalid taxpayer blocks dashboard", async () => {
    select("taxpayer", false); await settled("taxpayer", "invalid"); assert(button.disabled);
  });
  await test("Both valid inputs enable dashboard with accounting empty", async () => {
    select("taxpayer"); await settled("taxpayer");
    assert(!button.disabled && find("#accounting-card").dataset.status === "empty");
  });
  await test("Other dashboards stay disabled and reject activation", () => {
    for (const id of ["provider-accounting", "accounting-taxpayer"]) {
      const other = find("#" + id + " button");
      assert(other.disabled); other.dispatchEvent(new MouseEvent("click")); closed();
    }
  });
  await test("First card opens configured dashboard in the viewer", () => {
    open(); assert(find("#homeView").hidden && frame.getAttribute("src") === option.dashboardPath);
    assert(document.activeElement === find("#dashboardBack"));
  });
  await test("Iframe preserves script-only sandbox and no-referrer", () => {
    assert(frame.getAttribute("sandbox") === "allow-scripts" && frame.referrerPolicy === "no-referrer");
    assert(getComputedStyle(frame).colorScheme === "light");
  });
  await test("Sample disclosure remains visible outside iframe", () => {
    const notice = find("#dashboardDisclosure");
    assert(notice.getBoundingClientRect().height > 0 && !frame.contains(notice));
    assert(notice.textContent.includes("مغایرت‌گیری روی آن‌ها انجام نمی‌شود"));
  });
  await test("Real iframe load completes", async () => {
    await until(() => frame.parentElement.getAttribute("aria-busy") === "false");
  });
  await test("Returning unloads iframe and retains valid input states", () => {
    find("#dashboardBack").click(); closed();
    assert(!button.disabled && document.activeElement === button);
  });
  await test("Provider replacement immediately disables and closes viewer", () => {
    open(); select("provider", false); closed();
    assert(button.disabled && !["valid", "invalid"].includes(find("#provider-card").dataset.status));
  });
  await test("Invalid provider replacement keeps dashboard unavailable", async () => {
    await settled("provider", "invalid"); assert(button.disabled);
  });
  await test("Corrected provider enables dashboard again", async () => {
    select("provider"); await settled("provider"); assert(!button.disabled);
  });
  await test("Taxpayer replacement immediately disables and closes viewer", () => {
    open(); select("taxpayer"); closed(); assert(button.disabled);
  });
  await test("Valid replacement restores availability after validation", async () => {
    await settled("taxpayer"); assert(!button.disabled);
  });
  await test("Provider removal closes and unloads an open dashboard", () => {
    open(); remove("provider"); closed();
    assert(button.disabled && find("#provider-card").dataset.status === "empty");
  });
  await test("Taxpayer alone cannot open dashboard", () => {
    button.dispatchEvent(new MouseEvent("click")); closed();
  });
  await test("Reselecting provider restores availability", async () => {
    select("provider"); await settled("provider"); assert(!button.disabled);
  });
  await test("Taxpayer removal closes and unloads an open dashboard", () => {
    open(); remove("taxpayer"); closed();
    assert(button.disabled && find("#taxpayer-card").dataset.status === "empty");
  });
  await test("Reselecting taxpayer restores availability", async () => {
    select("taxpayer"); await settled("taxpayer"); assert(!button.disabled);
  });
  await test("Accounting remains unavailable and cannot affect first dashboard", () => {
    assert(find("#accounting-input").disabled); select("accounting");
    assert(find("#accounting-card").dataset.status === "empty" && !button.disabled);
  });
  await test("Header home link returns without clearing validated files", () => {
    open(); find("[data-home-link]").click(); closed(); assert(!button.disabled);
  });
  await test("Header section navigation returns from the viewer", () => {
    open(); find('.header-nav a[href="#upload"]').click(); closed(); assert(!button.disabled);
  });

  return { passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length, results };
}
