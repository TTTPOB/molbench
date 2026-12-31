import { cloneDeep, isEqual } from 'lodash-es';
import { cdsTranslationPolicy, parseCodonStart, parseTranslationTable } from '@molbench/utils/translation';
import type { Annotation, Location, LocationPart, Molecule } from '@molbench/protocol/schema';

import { fromDisplay, toDisplay, rangeLength, CoordinateError } from '@molbench/protocol/coordinates';
import { sequenceDataFromOve, sequenceDataToOve } from '@molbench/utils/coordinates';
import { getFeatureToColorMap } from '@molbench/utils/annotatedSequence';

export type FeatureFormRange = Partial<LocationPart> & {
  start?: number | ''; end?: number | ''; position?: number | '';
};
export type FeatureEditorValues = Annotation & {
  start?: number | ''; end?: number | ''; strand?: number; forward?: boolean;
  locations?: FeatureFormRange[]; locationOperator?: Location['operator'];
  overlapsSelf?: boolean; arrowheadType?: string;
};
export type FeatureSequence = Pick<Molecule, 'sequence' | 'circular' | 'isProtein'>;
export type FeatureCoordinateEdge = 'start' | 'end' | 'position';
export type FeatureSubmitProps = {
  initialValues?: FeatureEditorValues; sequenceData?: FeatureSequence;
  readOnly?: boolean | string; allowMultipleFeatureDirections?: boolean; bases?: Annotation['bases'];
  upsertFeature: (annotation: Annotation, options?: { strandIntent: -1 | 1 }) => unknown;
  beforeAnnotationCreate?: (context: {
    bases: Annotation['bases']; annotationTypePlural: 'features'; annotation: Annotation;
    props: FeatureSubmitProps; isEdit: boolean;
  }) => unknown;
  onSelectLocation?: (location: Location) => unknown;
  annotationVisibilityShow?: (collection: 'features') => unknown;
  hideModal?: () => void;
};
type FeatureErrors = Partial<Record<'name' | 'type' | 'start' | 'end' | 'codon_start' | 'transl_table', string>> & {
  locations?: Array<{ start?: string; end?: string }>;
};

export const FEATURE_FORM = 'AddOrEditFeatureDialog';

export function featureInitialValues(initialValues: FeatureEditorValues = {}, sequenceData: FeatureSequence = {}) {
  const values = cloneDeep(initialValues);
  if (values.location) {
    const context = { length: featureSequenceLength(sequenceData), circular: !!sequenceData.circular };
    let location = values.location;
    const native = sequenceDataToOve({ sequence: sequenceData.sequence, circular: !!sequenceData.circular, extraLines: [], features: [values] });
    if (native.features[0]?.overlapsSelf) {
      delete native.features[0].overlapsSelf;
      location = sequenceDataFromOve(native).features[0].location;
      values.overlapsSelf = true;
    }
    if (!location.parts.length) throw new CoordinateError('COORDINATE_EMPTY_RANGE');
    const parts = location.parts.map(part => ({ ...part, ...toDisplay(part.span ?? part.boundary, context) }));
    values.strand = parts[0]?.strand ?? 0;
    values.locations = parts.length === 1 && !parts[0].boundary ? [] : parts;
    values.locationOperator = values.location.operator;
    if (parts.length === 1 && !parts[0].boundary) Object.assign(values, { start: parts[0].start, end: parts[0].end });
    values.location = location;
  }
  const forward = values.strand === -1 ? false : values.forward ?? (values.strand === 0 ? undefined : true);
  return {
    name: '', type: 'misc_feature', start: 1, end: sequenceData.isProtein ? 3 : 1,
    notes: {}, ...values, forward,
    arrowheadType: values.arrowheadType || (values.strand === 0 ? 'NONE' : forward ? 'TOP' : 'BOTTOM'),
  };
}

export function featureSequenceLength(sequenceData: FeatureSequence = {}) {
  return sequenceData.sequence?.length ?? 0;
}

export function featureSpan(values: FeatureEditorValues): Pick<FeatureFormRange, 'start' | 'end'> {
  return values.locations?.length
    ? { start: values.locations[0].start, end: values.locations[values.locations.length - 1].end }
    : { start: values.start, end: values.end };
}

export function featureLength(values: FeatureEditorValues, sequenceData: FeatureSequence) {
  const length = featureSequenceLength(sequenceData);
  const ranges: FeatureFormRange[] = values.locations?.length ? values.locations : [featureSpan(values)];
  if (!length) return null;
  const context = { length, circular: !!sequenceData.circular };
  try { return ranges.reduce((total, range) => total + rangeLength(fromDisplay(range.position !== undefined ? { position: range.position } : range, context), context), 0) + (values.overlapsSelf ? length : 0); }
  catch (error) { if (error instanceof CoordinateError && error.code.startsWith('COORDINATE_')) return null; throw error; }
}

// Assigned NCBI genetic code IDs, not an assertion of local translation support.
// https://www.ncbi.nlm.nih.gov/Taxonomy/Utils/wprintgc.cgi
const tableIds = new Set([1, 2, 3, 4, 5, 6, 9, 10, 11, 12, 13, 14, 15, 16, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33]);
const entries = (raw: unknown): unknown[] => Array.isArray(raw) ? (raw.length ? raw : [null]) : raw === undefined ? [] : [raw];
export function qualifierIssues(values: FeatureEditorValues, initial?: FeatureEditorValues) {
  const issues: Array<{ key: 'codon_start' | 'transl_table'; source: 'notes' | 'extra'; index: number; message: string; blocking: boolean }> = [];
  for (const key of ['codon_start', 'transl_table'] as const) {
    for (const source of ['notes', 'extra'] as const) {
      const current = source === 'notes' ? values.notes?.[key] : values[key];
      const original = source === 'notes' ? initial?.notes?.[key] : initial?.[key];
      entries(current).forEach((raw, index) => {
        const valid = key === 'codon_start' ? parseCodonStart(raw) !== null
          : tableIds.has(parseTranslationTable(raw) ?? 0);
        if (valid) {
          if (key === 'transl_table' && !cdsTranslationPolicy({ transl_table: raw }).supported)
            issues.push({ key, source, index, message: 'unsupportedTable', blocking: false });
          return;
        }
        const retained = initial?.id != null && (Array.isArray(current) && Array.isArray(original) && current.length && original.length
          ? isEqual(raw, original[index]) : isEqual(current, original));
        const message = key === 'codon_start' ? 'invalidCodon' : 'invalidTable';
        issues.push({ key, source, index, message: retained ? 'retainedQualifier' : message, blocking: !retained });
      });
    }
  }
  return issues;
}

export function validateFeature(values: FeatureEditorValues, { sequenceData = {}, initialValues }: Pick<FeatureSubmitProps, 'sequenceData' | 'initialValues'> = {}) {
  const errors: FeatureErrors = {};
  for (const issue of qualifierIssues(values, initialValues)) if (issue.blocking) errors[issue.key] = issue.message;
  const length = featureSequenceLength(sequenceData);
  const validateRange = (range: FeatureFormRange) => {
    if (range.boundary || range.position !== undefined) {
      try { fromDisplay({ position: range.position ?? range.boundary?.position }, { length, circular: !!sequenceData.circular }); return null; }
      catch (error) { if (error instanceof CoordinateError && error.code.startsWith('COORDINATE_')) return 'range'; throw error; }
    }
    if (typeof range.start !== 'number' || typeof range.end !== 'number' || !Number.isInteger(range.start) || !Number.isInteger(range.end)) return 'integer';
    if (range.start < 1 || range.end < 1 || range.start > length || range.end > length) return 'range';
    if (!sequenceData.circular && range.start > range.end) return 'linear';
    return null;
  };
  if (!values.name) errors.name = 'required';
  if (!values.type) errors.type = 'required';
  const spanError = values.locations?.length ? null : validateRange(featureSpan(values));
  if (spanError) { errors.start = spanError; errors.end = spanError; }
  if (values.locations?.length) {
    const locations = values.locations;
    const locationErrors = locations.map(location => {
      const error = validateRange(location);
      return error ? { start: error, end: error } : {};
    });
    if (spanError) {
      locationErrors[0].start = spanError;
      locationErrors[locations.length - 1].end = spanError;
    }
    if (locationErrors.some(error => Object.keys(error).length)) errors.locations = locationErrors;
  }
  return errors;
}

export function toFeatureAnnotation(values: FeatureEditorValues, { sequenceData = {}, allowMultipleFeatureDirections }: { sequenceData?: FeatureSequence; allowMultipleFeatureDirections?: boolean } = {}) {
  const data = cloneDeep(values);
  const context = { length: featureSequenceLength(sequenceData), circular: !!sequenceData.circular };
  const strand = data.strand === 0 ? 0 : allowMultipleFeatureDirections ? (data.arrowheadType === 'BOTTOM' ? -1 : 1) : data.forward === false ? -1 : 1;
  const displayParts: FeatureFormRange[] = data.locations?.length ? data.locations : [{ ...data.location?.parts[0], ...featureSpan(data), strand }];
  const parts: LocationPart[] = displayParts.map(part => {
    const { start, end, span, boundary, position, strand: partStrand, ...metadata } = part;
    if (boundary || position !== undefined) return { ...metadata, boundary: fromDisplay({ position: position ?? boundary?.position }, context), strand: partStrand ?? strand };
    return { ...metadata, span: fromDisplay({ start, end }, context), strand: partStrand ?? strand };
  });
  for (const key of ['start', 'end', 'locations', 'strand', 'forward', 'overlapsSelf']) delete data[key];
  const annotation = { ...data, id: data.id ?? crypto.randomUUID(), location: { operator: values.locationOperator ?? 'join', parts } };
  delete annotation.locationOperator;
  const colors: Record<string, string> = getFeatureToColorMap({ includeHidden: true });
  if (!annotation.color) annotation.color = colors[String(annotation.type)];
  if (values.overlapsSelf) {
    const native = sequenceDataToOve({ sequence: sequenceData.sequence, circular: !!sequenceData.circular, extraLines: [], features: [annotation] });
    native.features[0].overlapsSelf = true;
    return sequenceDataFromOve(native).features[0];
  }
  return annotation;
}

// A false hook result is a veto. Rejections propagate to the form, which stays open.
export async function submitFeature(values: FeatureEditorValues, props: FeatureSubmitProps) {
  if (props.readOnly) return { saved: false, reason: 'readOnly' };
  const errors = validateFeature(values, props);
  if (Object.keys(errors).length) return { saved: false, reason: 'validation', errors };
  const annotation = toFeatureAnnotation(values, props);
  if (props.beforeAnnotationCreate && await props.beforeAnnotationCreate({
    bases: values.bases || props.bases,
    annotationTypePlural: 'features', annotation, props,
    isEdit: props.initialValues?.id !== undefined && props.initialValues?.id !== null,
  }) === false) return { saved: false, reason: 'veto' };
  if (annotation.location.parts.length === 1 && annotation.location.parts[0].span) props.onSelectLocation?.(annotation.location);
  const result = await props.upsertFeature(annotation);
  if (result === false) return { saved: false, reason: 'upsert' };
  props.annotationVisibilityShow?.('features');
  props.hideModal?.();
  return { saved: true, annotation };
}

export function setFirstQualifier(notes: NonNullable<Annotation['notes']> = {}, key: string, value: string) {
  const next = cloneDeep(notes);
  const previous = next[key];
  if (value === '') {
    if (Array.isArray(previous) && previous.length > 1) next[key] = previous.slice(1);
    else delete next[key];
  } else next[key] = [value, ...(Array.isArray(previous) ? previous.slice(1) : [])];
  return next;
}

export function formatFeatureCoordinate(value: number | '' | null | undefined, edge: FeatureCoordinateEdge, isProtein: boolean) {
  if (value === '' || value == null) return '';
  return isProtein ? Math.round(edge === 'start' ? (value + 2) / 3 : value / 3) : value;
}

export function parseFeatureCoordinate(value: string, edge: FeatureCoordinateEdge, isProtein: boolean) {
  if (value === '') return '';
  const number = Number(value);
  return isProtein ? (edge === 'start' ? number * 3 - 2 : number * 3) : number;
}
