// Tokens stored in primer footprint records and exposed by document sessions.
export const PRIMER_BINDING_STATUS = Object.freeze({
  exact: 'exact-known-footprint',
  ambiguous: 'ambiguous-known-footprint',
  noExact: 'no-exact-binding',
  templateUnavailable: 'known-footprint-template-unavailable',
  pcrFootprint: 'known-pcr-footprint',
  multiple: 'multiple-known-footprints',
  historical: 'historical-manual-window',
  algorithmResult: 'saved-algorithm-result',
  stale: 'stale-primer-reference',
  checkStatus: 'saved-check-status',
  unknown: 'unknown',
});

export const PRIMER_BINDING_PROVENANCE = Object.freeze({
  savedDesign: 'saved-design-footprint',
  backendDesign: 'backend-pydna-design-footprint',
  manualWindow: 'manual-explicit-window',
  pcr: 'pcr',
});
