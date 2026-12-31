import { businessError } from '@molbench/protocol/errors';
import { validateLocation } from '@molbench/protocol/coordinates';
import { applyCanonicalSequenceEdit } from '@molbench/utils/canonicalSequenceEdits';
import { normalizeSequenceData, type NormalizedSequenceData } from './document/sequenceData.ts';
import type { Annotation, EditEvent, ExtractionOptions, Molecule, Span } from '@molbench/protocol/schema';
import { featurePolicy } from './biologicalChecks.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { freshAnnotationId } from '@molbench/utils/annotatedSequence';
import { assertDna } from '@molbench/utils/sequenceValidation';

export const nativeCoordinateConvention = '0-based-half-open-unrolled';
export const fragmentFeaturePolicy = 'Clip intersecting annotations to the requested span; retain ordered surviving parts, identity and qualifiers.';
const contextOf = (data: Pick<NormalizedSequenceData, 'sequence' | 'circular'>) => ({ length: data.sequence.length, circular: !!data.circular });
function assertStrand(strand: unknown): asserts strand is 1 | -1 {
  if (strand !== 1 && strand !== -1) throw businessError('INVALID_STRAND');
}

/** Extract canonical geometry; callers explicitly linearize a full-circle copy if needed. */
export function extractSequenceData(nativeData: Molecule, { span = null, strand = 1, options }: { span?: Span | null; strand?: number; options?: ExtractionOptions | null } = {}) {
  assertStrand(strand);
  const data = normalizeSequenceData(nativeData);
  assertDna(data);
  let extracted = span ? applyCanonicalSequenceEdit(data, { kind: 'extract', span, strand, add: [], update: [], remove: [], ...(options ? { options } : {}) }).sequenceData
    : strand === -1 ? applyCanonicalSequenceEdit(data, { kind: 'reverseComplement', add: [], update: [], remove: [] }).sequenceData : structuredClone(data);
  if (span) delete extracted.ligation;
  return normalizeSequenceData(extracted);
}

export function prepareAnnotationAdd(nativeData: Molecule, add: Annotation[]) {
  const data = normalizeSequenceData(nativeData);
  if (!Array.isArray(add)) throw businessError('INVALID_FEATURE_EDIT_ARRAYS');
  for (const annotation of add) validateLocation(annotation.location, contextOf(data));
  const usedIds = new Set([...MOLECULE_ANNOTATION_COLLECTIONS.flatMap(type => Object.values(data[type] || {})), ...add]
    .map(annotation => String(annotation.id)));
  const additions = add.map(annotation => annotation.id === undefined || annotation.id === null || annotation.id === ''
    ? { ...annotation, id: freshAnnotationId(usedIds) } : annotation);
  const event = { kind: 'annotations', collection: 'features', add: structuredClone(additions), update: [], remove: [] };
  return { baseSequenceData: data, sequenceData: normalizeSequenceData(applyCanonicalSequenceEdit(data, event).sequenceData), events: [event], featurePolicy };
}

/** Replay one user-visible fine step consisting of ordered canonical events. */
export function prepareSequenceEdit(nativeData: Molecule, events: EditEvent[]) {
  const data = normalizeSequenceData(nativeData);
  assertDna(data);
  if (!Array.isArray(events) || !events.length) throw businessError('INVALID_EDIT');
  let sequenceData: ReturnType<typeof applyCanonicalSequenceEdit>['sequenceData'] = data;
  const normalizedEvents = [];
  for (const event of events) {
    if (event.strand !== undefined) assertStrand(event.strand);
    const result = applyCanonicalSequenceEdit(sequenceData, event, { mode: 'normalize' });
    sequenceData = result.sequenceData;
    normalizedEvents.push(result.event);
  }
  return { baseSequenceData: data, sequenceData: normalizeSequenceData(sequenceData), events: normalizedEvents, featurePolicy };
}
