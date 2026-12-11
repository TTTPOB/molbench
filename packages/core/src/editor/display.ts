import { defaultRowDisplay, type AnnotationLengthFilter, type RowDisplay } from './types.ts';
import type { DisplaySettings } from './viewTypes.ts';

const layerKeys = ['features', 'parts', 'primers', 'translations', 'reverseSequence', 'sequence', 'axis', 'axisNumbers', 'cutsites', 'cutsitesInSequence', 'orfs', 'cdsFeatureTranslations', 'orfTranslations', 'aminoAcidNumbers', 'fivePrimeThreePrimeHints'] as const;

function lengthFilter(value: unknown): AnnotationLengthFilter | undefined {
  if (!value || typeof value !== 'object' || !('enabled' in value) || !('min' in value) || !('max' in value)) return undefined;
  return typeof value.enabled === 'boolean' && typeof value.min === 'number' && typeof value.max === 'number'
    ? { enabled: value.enabled, min: value.min, max: value.max } : undefined;
}
function booleanGroup(value: unknown): Readonly<Record<string, boolean>> | undefined {
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, enabled]) => [key, enabled === true])) : undefined;
}

type RowDisplayInput = Pick<DisplaySettings, 'annotationVisibility' | 'preferredEnzymes' | 'annotationLabelVisibility'
  | 'featureLengthsToHide' | 'primerLengthsToHide' | 'partLengthsToHide' | 'uppercaseSequenceMapFont' | 'aaColorType'>;

/** Project the existing display owner into layout inputs; no analysis, storage or additional settings owner. */
export function projectRowDisplay(display: RowDisplayInput): RowDisplay {

  const visibility = display.annotationVisibility, result: RowDisplay = { ...defaultRowDisplay };
  if (visibility && typeof visibility === 'object') {
    for (const key of layerKeys) { const value: unknown = Reflect.get(visibility, key); if (typeof value === 'boolean') result[key] = value; }
    const colors: unknown = Reflect.get(visibility, 'dnaColors');
    if (typeof colors === 'boolean') result.sequenceColors = colors;
    result.featureTypesToHide = booleanGroup(Reflect.get(visibility, 'featureTypesToHide'));
  }
  result.preferredEnzymes = display.preferredEnzymes;
  result.annotationLabelVisibility = booleanGroup(display.annotationLabelVisibility);
  result.featureLengthsToHide = lengthFilter(display.featureLengthsToHide);
  result.primerLengthsToHide = lengthFilter(display.primerLengthsToHide);
  result.partLengthsToHide = lengthFilter(display.partLengthsToHide);
  result.sequenceCase = display.uppercaseSequenceMapFont === 'uppercase' ? 'upper' : display.uppercaseSequenceMapFont === 'lowercase' ? 'lower' : 'raw';
  result.aminoAcidColor = display.aaColorType === 'byFamily' || display.aaColorType === 'byHydrophobicity' ? display.aaColorType : defaultRowDisplay.aminoAcidColor;
  return result;
}
