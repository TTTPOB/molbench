import { readDto, readCanonicalDto } from '@molbench/protocol/messageCodec';
import type { EditEvent, EditStep, Molecule, MoleculeRecord } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { stableAnnotationIds } from '@molbench/utils/annotatedSequence';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { validateSequenceAnnotationGeometry, validateEditGeometry, type IdentifiedAnnotation } from './annotationGeometry.ts';
import { copy, requireCore, assertJson } from './shared.ts';
import { normalizeAnnotationFields, type NormalizedAnnotationCollections } from './sequenceDataAnnotations.ts';

export type EditEventInput = { [Key in keyof EditEvent as Key extends 'add' | 'update' | 'remove' ? never : Key]: EditEvent[Key] } & { [Key in 'add' | 'update' | 'remove']?: EditEvent[Key] };
type EventMetadata = Pick<EditStep, 'title' | 'featurePolicy'> & { events?: EditEvent[] };
export type NormalizedSequenceData = NormalizedAnnotationCollections<IdentifiedAnnotation> & { sequence: string };

// OVE/parser DTOs use undefined for absent optional decorations and edit options.
// Normalize only this boundary, never a canonical strategy, opaque envelope or binary registry.
function omitAbsentFields(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, child]) => child !== undefined)
    .map(([key, child]) => [key, omitAbsentOptions(child)]));
}

function omitAbsentOptions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(omitAbsentOptions);
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    const fields: Record<string, unknown> = Object(value);
    return omitAbsentFields(fields);
  }
  return value;
}

function sequenceFields(sequenceData: unknown) {
  requireCore(editingObject(sequenceData) && typeof sequenceData.sequence === 'string', 'INVALID_EDIT', 'Editing needs complete canonical sequenceData');
  return normalizeAnnotationFields({ extraLines: [], ...omitAbsentFields(sequenceData) });
}

function completeSequenceData(data: Molecule): NormalizedSequenceData;
function completeSequenceData(data: Record<string, unknown>, readShape: (value: Record<string, unknown>) => Molecule): NormalizedSequenceData;
function completeSequenceData(data: Record<string, unknown>, readShape?: (value: Record<string, unknown>) => Molecule): NormalizedSequenceData {
  const normalized = data;
  requireCore(Array.isArray(normalized.extraLines), 'INVALID_EDIT', 'Molecule extraLines must be an array');
  validateSequenceAnnotationGeometry(normalized, []);
  // OVE's render identity is not biological content or shared draft history.
  delete normalized.stateTrackingId;
  assertJson(normalized, 'sequenceData');
  // The shared field step has converted present annotation containers to arrays.
  return (readShape ? readShape(normalized) : normalized) as NormalizedSequenceData;
}

export function normalizeSequenceData(sequenceData: unknown) {
  const fields = stableAnnotationIds(sequenceFields(sequenceData));
  return completeSequenceData(fields, value => readCanonicalDto('Molecule', value));
}

const editingObject = (value: unknown): value is Record<string, unknown> => !!value && Object.getPrototypeOf(value) === Object.prototype;

function requestFields(value: unknown, field: string) {
  if (!editingObject(value)) throw businessError('INVALID_REQUEST', {}, { field });
  return value;
}

function canonicalFields(value: unknown) {
  requireCore(editingObject(value), 'INVALID_ARCHIVE_FIELD', 'Editing needs a plain object');
  return value;
}

export function readSequenceData(value: unknown) {
  const fields = stableAnnotationIds(sequenceFields(requestFields(value, 'sequenceData')));
  return completeSequenceData(readDto('Molecule', fields, 'sequenceData'));
}

export function readCanonicalSequenceData(value: unknown) {
  return completeSequenceData(stableAnnotationIds(readCanonicalDto('Molecule', sequenceFields(canonicalFields(value)))));
}

function eventFields(event: Record<string, unknown>) {
  return { add: [], update: [], remove: [], ...omitAbsentFields(event) };
}

function completeEditEvent(event: EditEventInput & Pick<EditEvent, 'add' | 'update' | 'remove'> & EventMetadata, context?: unknown) {
  requireCore(Array.isArray(event.add) && Array.isArray(event.update) && Array.isArray(event.remove),
    'INVALID_EDIT', 'Edit event annotation changes must be arrays');
  for (const field of ['title', 'featurePolicy']) requireCore(event[field] === undefined || typeof event[field] === 'string',
    'INVALID_EDIT', `${field} must be text`);
  validateEditGeometry(event, context);
  assertJson(event, 'editEvent');
  // Geometry validation establishes the mutually exclusive coordinate inputs.
  return event as EditEvent & EventMetadata;
}

export function normalizeEditEvent(event: EditEventInput & EventMetadata = {}, context?: unknown) {
  const fields: EditEventInput & EventMetadata = eventFields(event);
  return completeEditEvent({ add: [], update: [], remove: [], ...fields }, context);
}

export function readEditEvent(value: unknown, context?: unknown) {
  return completeEditEvent(readDto('EditEvent', eventFields(requestFields(value, 'editEvent')), 'editEvent'), context);
}

export function readCanonicalEditEvent(value: unknown, context?: unknown) {
  return completeEditEvent(readCanonicalDto('EditEvent', eventFields(canonicalFields(value))), context);
}

function normalizedSequenceRecord<Value extends MoleculeRecord>(sequence: Value, content: Molecule) {
  const data = normalizeSequenceData(copy(content));
  return { ...sequence, ...moleculeRecord(data, { id: sequence.id, primerBindings: sequence.primerBindings }), id: sequence.id };
}

/** Resolve canonical annotation identities once at the material write boundary. */
export function withDisambiguatedAnnotationIds<Value extends MoleculeRecord & { molecular_content: Molecule }>(sequence: Value): ReturnType<typeof normalizedSequenceRecord<Value>>;
export function withDisambiguatedAnnotationIds<Value extends MoleculeRecord>(sequence: Value): Value | ReturnType<typeof normalizedSequenceRecord<Value>>;
export function withDisambiguatedAnnotationIds<Value extends MoleculeRecord>(sequence: Value) {
  if (!sequence.molecular_content) return sequence;
  return normalizedSequenceRecord(sequence, sequence.molecular_content);
}
