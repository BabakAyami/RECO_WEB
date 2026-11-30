// Single source of truth for validation feature flags.
// `moadian` maps to the existing runtime source id `taxpayer`.
export const VALIDATION_CONFIG = Object.freeze({
  schema_validation: Object.freeze({
    enabled: true,
    accounting: true,
    moadian: true,
    provider: true
  })
});

export const SCHEMA_SOURCE_KEYS = Object.freeze({
  accounting: "accounting",
  taxpayer: "moadian",
  provider: "provider"
});

export function isSchemaValidationEnabled(sourceId, config = VALIDATION_CONFIG) {
  const settings = config?.schema_validation;
  const key = SCHEMA_SOURCE_KEYS[sourceId];
  return Boolean(settings && key && settings.enabled === true && settings[key] === true);
}
