import { enzymeDisplayPresets } from "@molbench/utils/enzymeDisplayFilter";

// Display-only: the Golden Gate preset already names the enzymes this workbench treats
// as the standard Golden Gate (Type IIS) set, so the label badge reuses that single list
// instead of keeping a second one. Matching is case-insensitive like selectEnzymeNames.
// Nothing is computed, filtered or scored from this list.
const LOWER_CASE_NAMES = new Set(
  enzymeDisplayPresets.goldenGate.names.map(name => name.toLowerCase())
);

export function isGoldenGateEnzyme(name:unknown) {
  // Display labels may append isoschizomer names in parentheses; the first name keeps its badge.
  return !!name && LOWER_CASE_NAMES.has(String(name).split(' (')[0].toLowerCase());
}
