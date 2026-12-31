import { t } from '@molbench/i18n';
import { businessError, displayId } from '@molbench/protocol/errors';
import { annotationViewDefaults } from '@molbench/core/editor/viewTypes';

import type { Annotation, Molecule } from '@molbench/protocol/schema';
import type { AnnotationViewSettings, EditorSource } from '@molbench/core/editor/viewTypes';

type AnnotationDisplay = AnnotationViewSettings;
const list = <Value extends Annotation>(value: Value[] | Record<string, Value> | null | undefined): Value[] => Array.isArray(value) ? value : Object.values(value || {});
export const defaultAnnotationView = () => structuredClone(annotationViewDefaults);
export const hiddenFeatureTypes = (visibility: Partial<AnnotationDisplay['annotationVisibility']> | null | undefined) => {
  const types = visibility?.featureTypesToHide || {};
  return Object.keys(types).filter(key => types[key]).sort();
};
export function displayedFeatureTypes(sequenceData: Pick<Molecule, 'features'> | null | undefined) {
  const counts = new Map<string, number>();
  for (const feature of list(sequenceData?.features)) if (feature.type) counts.set(feature.type, (counts.get(feature.type) || 0) + 1);
  return [...counts].map(([type, count]) => ({ type, count })).sort((a, b) => a.type.localeCompare(b.type));
}
export function hiddenAnnotationEntries<Value extends Annotation>(
  data: Partial<Record<'features' | 'primers' | 'parts', Value[] | Record<string, Value> | null>> | null | undefined
): { id: Value['id']; collection: 'features' | 'primers' | 'parts'; name: string; type: string; collectionLabel: string }[] {
  return (['features', 'primers', 'parts'] satisfies Array<keyof Pick<Molecule, 'features' | 'primers' | 'parts'>>).flatMap(collection => list(data?.[collection]).filter(annotation => annotation.molbench_hidden === true)
    .map(annotation => ({ id: annotation.id, collection, name: annotation.name || '', type: annotation.type || '', collectionLabel: t('collab:annotationVisibility.' + collection) })));
}
export function annotationViewSettingsSnapshot(source: EditorSource | null | undefined, display: Partial<AnnotationDisplay> | null | undefined) {
  return { sequenceId: source?.sequenceId ?? null,
    hiddenFeatureTypes: hiddenFeatureTypes(display?.annotationVisibility), featureTypes: displayedFeatureTypes(source?.molecule),
    annotationVisibility: Object.fromEntries(Object.entries(display?.annotationVisibility || {}).filter(([, value]) => typeof value === 'boolean')),
    annotationLabelVisibility: { ...display?.annotationLabelVisibility },
    lengthFilters: { features: display?.featureLengthsToHide, primers: display?.primerLengthsToHide, parts: display?.partLengthsToHide } };
}
export function applyAnnotationViewSettings(source: EditorSource | null | undefined, display: AnnotationDisplay, change: Readonly<Record<string, unknown>>, updateDisplay: (patch: Partial<AnnotationDisplay>) => AnnotationDisplay) {
  if (!source) throw businessError('ANNOTATION_VISIBILITY_NO_SEQUENCE');
  if (!Number.isSafeInteger(change.sequenceId)) throw businessError('ANNOTATION_VISIBILITY_SEQUENCE_REQUIRED');
  if (change.sequenceId !== source.sequenceId) throw businessError('ANNOTATION_VISIBILITY_WRONG_SEQUENCE', { v1: source.sequenceId, v2: displayId(change.sequenceId) });
  const invalid: (field: string) => never = field => { throw businessError('ANNOTATION_VISIBILITY_INVALID', { v1: field }); };
  const types = change.hiddenFeatureTypes;
  if (types !== undefined) {
    if (!Array.isArray(types) || types.some(type => typeof type !== 'string' || !type.length) || new Set(types).size !== types.length) invalid('hiddenFeatureTypes');
    const known = new Set(displayedFeatureTypes(source.molecule).map(item => item.type));
    const unknown = types.filter(type => !known.has(type));
    if (unknown.length) throw businessError('ANNOTATION_VISIBILITY_UNKNOWN_TYPES', { v1: unknown.join(', ') });
  }
  for (const field of ['annotationVisibility', 'annotationLabelVisibility'] satisfies Array<'annotationVisibility' | 'annotationLabelVisibility'>) if (change[field] !== undefined) {
    const value = change[field];
    const supported: Readonly<Record<string, unknown>> = annotationViewDefaults[field];
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.entries(value).some(([key, enabled]) =>
      typeof supported[key] !== 'boolean' || typeof enabled !== 'boolean')) invalid(field);
  }
  const patch: Partial<AnnotationDisplay> = {};
  if (types !== undefined || change.annotationVisibility !== undefined) {
    const annotationVisibility = Object.assign({}, display.annotationVisibility, change.annotationVisibility);
    patch.annotationVisibility = annotationVisibility;
    if (types !== undefined) {
      const keys = new Set([...Object.keys(display.annotationVisibility.featureTypesToHide), ...types]);
      annotationVisibility.featureTypesToHide = Object.fromEntries([...keys].map(type => [type, types.includes(type)]));
    }
  }
  if (change.annotationLabelVisibility !== undefined) patch.annotationLabelVisibility = { ...display.annotationLabelVisibility, ...change.annotationLabelVisibility };
  return annotationViewSettingsSnapshot(source, Object.keys(patch).length ? updateDisplay(patch) : display);
}
