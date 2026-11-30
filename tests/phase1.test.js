// Dependency-free ES module. Import and call runTests() in a module-capable runner.
import { INPUT_SOURCES, RECONCILIATIONS } from "../assets/demo-config.js";
import {
  INPUT_STATUS, createInputState, setInputFile, startValidation, completeValidation
} from "../assets/state.js";
import { getReconciliationAvailability } from "../assets/availability.js";

export function runTests() {
  const results = [];
  const first = RECONCILIATIONS.find(option => option.id === "provider-taxpayer");
  const file = id => Object.freeze({ name: id + ".csv" });
  const assert = (condition, message = "Assertion failed") => {
    if (!condition) throw new Error(message);
  };
  const throws = callback => {
    let caught = false;
    try { callback(); } catch (_) { caught = true; }
    assert(caught, "Expected rejection");
  };
  const test = (name, callback) => {
    try { callback(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: error.message }); }
  };
  const validate = (inputs, id, valid = true) => {
    inputs = setInputFile(inputs, id, file(id));
    const revision = inputs[id].revision;
    inputs = startValidation(inputs, id, revision);
    return completeValidation(inputs, id, revision, valid);
  };
  const ready = () => validate(validate(createInputState(), "provider"), "taxpayer");
  const available = inputs => getReconciliationAvailability(first, inputs).available;

  test("Three distinct source and reconciliation definitions", () => {
    assert(Object.keys(INPUT_SOURCES).length === 3);
    assert(RECONCILIATIONS.length === 3);
    assert(new Set(RECONCILIATIONS.map(option => option.id)).size === 3);
    assert(INPUT_SOURCES.accounting.schema === null);
    assert(INPUT_SOURCES.provider.schema.expectedHeaders.length === 33);
    assert(INPUT_SOURCES.taxpayer.schema.expectedHeaders.length === 3);
    assert(first.requiredSources.join(",") === "provider,taxpayer");
    assert(first.dashboardPath === "reference_files/provider_taxpayer_dashboard.html");
    assert(first.implemented === true);
    assert(RECONCILIATIONS.filter(option => option.implemented).length === 1);
    assert(RECONCILIATIONS.every(option => option.displayName && option.requiredSources.length === 2));
    assert(RECONCILIATIONS[1].requiredSources.join(",") === "provider,accounting");
    assert(RECONCILIATIONS[2].requiredSources.join(",") === "accounting,taxpayer");
  });
  test("Every source starts empty and independent", () => {
    const inputs = createInputState();
    Object.values(inputs).forEach(input => {
      assert(input.status === INPUT_STATUS.EMPTY && input.file === null);
      assert(input.validation === null && input.revision === 0);
    });
    assert(inputs.provider !== inputs.taxpayer);
    assert(inputs !== createInputState());
    assert(!available(inputs));
  });
  test("Selected, validating, valid, and invalid transitions", () => {
    let inputs = setInputFile(createInputState(), "provider", file("provider"));
    assert(inputs.provider.status === INPUT_STATUS.SELECTED);
    inputs = startValidation(inputs, "provider", 1);
    assert(inputs.provider.status === INPUT_STATUS.VALIDATING);
    inputs = completeValidation(inputs, "provider", 1, true);
    assert(inputs.provider.status === INPUT_STATUS.VALID && inputs.provider.validation.valid);
    inputs = validate(inputs, "provider", false);
    assert(inputs.provider.status === INPUT_STATUS.INVALID && !inputs.provider.validation.valid);
  });
  test("Provider and taxpayer valid, accounting missing: first available", () => {
    const inputs = ready();
    assert(inputs.accounting.status === INPUT_STATUS.EMPTY);
    assert(available(inputs));
  });
  for (const id of ["provider", "taxpayer"]) {
    test(id + " missing blocks the first reconciliation", () => {
      assert(!available(setInputFile(ready(), id, null)));
    });
    test(id + " invalid blocks the first reconciliation", () => {
      const result = getReconciliationAvailability(first, validate(ready(), id, false));
      assert(!result.available && result.blockingSources.includes(id));
    });
    test(id + " replacement clears validity while preserving the other source", () => {
      const previous = ready();
      const next = setInputFile(previous, id, file("replacement"));
      const other = id === "provider" ? "taxpayer" : "provider";
      assert(next[id].status === INPUT_STATUS.SELECTED && next[id].validation === null);
      assert(next[id].revision === previous[id].revision + 1);
      assert(next[other] === previous[other]);
      assert(!available(next) && available(previous));
    });
    test(id + " validating blocks availability until the current result passes", () => {
      let inputs = setInputFile(ready(), id, file("replacement"));
      const revision = inputs[id].revision;
      inputs = startValidation(inputs, id, revision);
      assert(!available(inputs));
      inputs = completeValidation(inputs, id, revision, true);
      assert(available(inputs));
    });
    test(id + " old validation result cannot validate a replacement", () => {
      let inputs = setInputFile(ready(), id, file("old"));
      const oldRevision = inputs[id].revision;
      inputs = startValidation(inputs, id, oldRevision);
      inputs = setInputFile(inputs, id, file("new"));
      assert(startValidation(inputs, id, oldRevision) === inputs);
      assert(completeValidation(inputs, id, oldRevision, true) === inputs);
      inputs = startValidation(inputs, id, inputs[id].revision);
      assert(completeValidation(inputs, id, oldRevision, true) === inputs);
      assert(!available(inputs));
    });
    test(id + " removal rejects a pending validation result", () => {
      let inputs = setInputFile(ready(), id, file("pending"));
      const revision = inputs[id].revision;
      inputs = startValidation(inputs, id, revision);
      inputs = setInputFile(inputs, id, null);
      assert(inputs[id].status === INPUT_STATUS.EMPTY && inputs[id].validation === null);
      assert(completeValidation(inputs, id, revision, true) === inputs);
      assert(!available(inputs));
    });
  }
  test("Re-selecting the same file still invalidates the previous result", () => {
    const inputs = ready();
    const next = setInputFile(inputs, "provider", inputs.provider.file);
    assert(next.provider.validation === null && !available(next));
  });
  test("A result without an active validation cannot mark a file valid", () => {
    const inputs = setInputFile(createInputState(), "provider", file("provider"));
    assert(completeValidation(inputs, "provider", inputs.provider.revision, true) === inputs);
  });
  test("Accounting cannot enter validation or be marked valid without a schema", () => {
    const inputs = setInputFile(createInputState(), "accounting", file("accounting"));
    throws(() => startValidation(inputs, "accounting", inputs.accounting.revision));
    const forged = { ...inputs, accounting: { ...inputs.accounting, status: INPUT_STATUS.VALIDATING } };
    throws(() => completeValidation(forged, "accounting", inputs.accounting.revision, true));
    assert(inputs.accounting.status === INPUT_STATUS.SELECTED);
  });
  test("Accounting state never affects the first reconciliation", () => {
    for (const status of Object.values(INPUT_STATUS)) {
      const inputs = ready();
      assert(available({ ...inputs, accounting: { file: file("accounting"), status } }));
    }
  });
  for (const option of RECONCILIATIONS.filter(option => !option.implemented)) {
    test(option.id + " stays disabled for every combination of input states", () => {
      for (const provider of Object.values(INPUT_STATUS)) {
        for (const taxpayer of Object.values(INPUT_STATUS)) {
          for (const accounting of Object.values(INPUT_STATUS)) {
            const inputs = Object.fromEntries(Object.entries({ provider, taxpayer, accounting })
              .map(([id, status]) => [id, { file: file(id), status }]));
            const result = getReconciliationAvailability(option, inputs);
            assert(!result.available && result.reason === "not-implemented");
          }
        }
      }
    });
  }
  test("Disabled implementation or absent dashboard blocks otherwise valid inputs", () => {
    assert(!getReconciliationAvailability({ ...first, implemented: false }, ready()).available);
    assert(!getReconciliationAvailability({ ...first, dashboardPath: null }, ready()).available);
  });
  test("Availability fails closed for unknown schema, missing state, or missing file", () => {
    const inputs = ready();
    assert(!getReconciliationAvailability({ ...first, requiredSources: ["accounting"] }, {
      ...inputs, accounting: { file: file("accounting"), status: INPUT_STATUS.VALID }
    }).available);
    assert(!getReconciliationAvailability({ ...first, requiredSources: ["unknown"] }, inputs).available);
    assert(!available({ taxpayer: inputs.taxpayer }));
    assert(!available({ ...inputs, provider: { ...inputs.provider, file: null } }));
  });
  test("Unknown sources and nonboolean results are rejected", () => {
    throws(() => setInputFile(createInputState(), "unknown", file("unknown")));
    let inputs = setInputFile(createInputState(), "provider", file("provider"));
    inputs = startValidation(inputs, "provider", 1);
    throws(() => completeValidation(inputs, "provider", 1, "valid"));
  });

  return {
    passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length,
    results
  };
}
