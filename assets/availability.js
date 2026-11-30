import { INPUT_SOURCES } from "./demo-config.js";
import { INPUT_STATUS } from "./state.js";

// Pure derived state: no DOM, file reading, navigation, or cached readiness.
export function getReconciliationAvailability(reconciliation, inputs) {
  if (!reconciliation.implemented) {
    return { available: false, reason: "not-implemented", blockingSources: [] };
  }
  if (!reconciliation.dashboardPath) {
    return { available: false, reason: "no-dashboard", blockingSources: [] };
  }
  const blockingSources = reconciliation.requiredSources.filter(sourceId => {
    const source = INPUT_SOURCES[sourceId];
    const input = inputs[sourceId];
    return !source || !source.schema || !input || input.file == null ||
      input.status !== INPUT_STATUS.VALID;
  });
  return {
    available: blockingSources.length === 0,
    reason: blockingSources.length === 0 ? "ready" : "inputs-not-valid",
    blockingSources
  };
}
