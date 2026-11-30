import { INPUT_SOURCES } from "./demo-config.js";

export const INPUT_STATUS = Object.freeze({
  EMPTY: "empty",
  SELECTED: "selected",
  VALIDATING: "validating",
  VALID: "valid",
  INVALID: "invalid"
});

export function createInputState() {
  return Object.freeze(Object.fromEntries(
    Object.keys(INPUT_SOURCES).map(id => [id, Object.freeze({
      file: null,
      status: INPUT_STATUS.EMPTY,
      revision: 0,
      validation: null
    })])
  ));
}

function getInput(inputs, sourceId) {
  if (!Object.prototype.hasOwnProperty.call(INPUT_SOURCES, sourceId)) {
    throw new Error("Unknown input source: " + sourceId);
  }
  return inputs[sourceId];
}

function replaceInput(inputs, sourceId, input) {
  return Object.freeze({ ...inputs, [sourceId]: Object.freeze(input) });
}

// Accepts a file reference only; it does not read or upload the file.
// Calling again, even with the same file, invalidates the earlier result.
export function setInputFile(inputs, sourceId, file) {
  const previous = getInput(inputs, sourceId);
  return replaceInput(inputs, sourceId, {
    file: file == null ? null : file,
    status: file == null ? INPUT_STATUS.EMPTY : INPUT_STATUS.SELECTED,
    revision: previous.revision + 1,
    validation: null
  });
}

export function startValidation(inputs, sourceId, revision) {
  const input = getInput(inputs, sourceId);
  if (input.revision !== revision || input.status !== INPUT_STATUS.SELECTED) {
    return inputs;
  }
  if (!INPUT_SOURCES[sourceId].schema) {
    throw new Error("Input schema is not defined: " + sourceId);
  }
  return replaceInput(inputs, sourceId, { ...input, status: INPUT_STATUS.VALIDATING });
}

// Record only the current job's outcome; this module never reads file contents.
export function completeValidation(inputs, sourceId, revision, valid, details = {}) {
  const input = getInput(inputs, sourceId);
  if (input.revision !== revision || input.status !== INPUT_STATUS.VALIDATING) {
    return inputs;
  }
  if (!INPUT_SOURCES[sourceId].schema) {
    throw new Error("Input schema is not defined: " + sourceId);
  }
  if (typeof valid !== "boolean") {
    throw new TypeError("Validation outcome must be a boolean");
  }
  return replaceInput(inputs, sourceId, {
    ...input,
    status: valid ? INPUT_STATUS.VALID : INPUT_STATUS.INVALID,
    validation: Object.freeze({
      valid,
      errors: Object.freeze([...(details.errors || [])]),
      warnings: Object.freeze([...(details.warnings || [])]),
      schema: details.schema ? Object.freeze({
        status: details.schema.status,
        enabled: details.schema.enabled,
        valid: details.schema.valid
      }) : null,
      rows: details.rows ?? null,
      cols: details.cols ?? null,
      encoding: details.encoding ?? null
    })
  });
}
