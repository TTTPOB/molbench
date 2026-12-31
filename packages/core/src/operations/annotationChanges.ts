import type { Annotation } from '@molbench/protocol/schema';
import { readDto } from '@molbench/protocol/messageCodec';
import { normalizeNotes } from '../document/sequenceDataAnnotations.ts';
import type { ValidatedProject } from '../document/projectModel.ts';
import { type NormalizedSequenceData, normalizeSequenceData } from '../document/sequenceData.ts';
import { validateAnnotationGeometry } from '../document/annotationGeometry.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { equal, copy } from '../document/shared.ts';
import { writeInPlaceSequenceData } from '../document/editAdapter.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';
import { nativeCoordinateConvention } from '../sequenceOperations.ts';
import { deletionImpact } from '@molbench/protocol/deletionImpact';

type Collection = typeof MOLECULE_ANNOTATION_COLLECTIONS[number];
type AnnotationSelection = { collection?: Collection; type?: string; primerId?: number | 'none' | 'any' };
type AnnotationUpsert = ReturnType<typeof annotationUpsert>;
type AnnotationChange = { sequenceId: number; removeIds?: string[] | null; upsert?: AnnotationUpsert[] | null; select?: AnnotationSelection };
type NormalizedChange = { removeIds: NonNullable<AnnotationChange['removeIds']>;
  upsert: AnnotationUpsert[] } & Pick<AnnotationChange, 'select'>;
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

const hasPrimerReference = (annotation: Annotation | null | undefined) => annotation?.primerId !== undefined && annotation?.primerId !== null;

function selectionCriteria(select: unknown, sequenceId: number) {
  if (!(object(select) && Object.keys(select).every(key => key === 'collection' || key === 'type' || key === 'primerId'))) throw businessError('ANNOTATION_CHANGE_SELECT_INVALID', { v0: sequenceId });
  const collection = MOLECULE_ANNOTATION_COLLECTIONS.find(value => value === select.collection);
  if (select.collection !== undefined && collection === undefined) throw businessError('ANNOTATION_CHANGE_UNSUPPORTED_COLLECTION', { v0: String(select.collection) });
  const type = select.type;
  if (!(type === undefined || (typeof type === 'string' && type))) throw businessError('ANNOTATION_CHANGE_SELECT_INVALID', { v0: sequenceId });
  const primerId = select.primerId;
  if (!(primerId === undefined || primerId === 'none' || primerId === 'any' || (typeof primerId === 'number' && Number.isSafeInteger(primerId)))) throw businessError('ANNOTATION_CHANGE_SELECT_INVALID', { v0: sequenceId });
  return { ...(collection !== undefined ? { collection } : {}), ...(type !== undefined ? { type } : {}), ...(primerId !== undefined ? { primerId } : {}) } satisfies AnnotationSelection;
}

/**
 * Annotations of one node that match a provenance selection. This is a filter over
 * stored content only: it never infers a library reference from a name or a sequence,
 * so an inherited or imported binding stays out unless it carries an explicit id.
 */
function matchedAnnotationIds(data: NormalizedSequenceData, select: AnnotationSelection) {
  const matches = [];
  for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
    if (select.collection !== undefined && collection !== select.collection) continue;
    const list = data[collection];
    if (!Array.isArray(list)) continue;
    for (const annotation of list) {
      if (select.type !== undefined && annotation?.type !== select.type) continue;
      if (select.primerId === 'none' && hasPrimerReference(annotation)) continue;
      if (select.primerId === 'any' && !hasPrimerReference(annotation)) continue;
      if (Number.isSafeInteger(select.primerId) && (!hasPrimerReference(annotation)
        || String(annotation.primerId) !== String(select.primerId))) continue;
      matches.push(String(annotation.id));
    }
  }
  return matches;
}

function annotationId(annotation: unknown, sequenceId: number) {
  if (!(object(annotation)
    && typeof annotation.id === 'string' && annotation.id)) throw businessError('ANNOTATION_CHANGE_INVALID_ANNOTATION', { v0: sequenceId });
  return annotation.id;
}

function annotationUpsert(value: Record<string, unknown>, id: string, field: string) {
  const { collection, ...annotation } = value;
  if (collection !== undefined && typeof collection !== 'string') throw businessError('INVALID_REQUEST', {}, { field: field + '.collection' });
  const content: Record<string, unknown> & { id: string } = { ...annotation, id };
  return { collection, annotation: content, field };
}
function checkedAnnotation(annotation: AnnotationUpsert['annotation'], field: string) {
  const checked = readDto('Annotation', { ...annotation, ...(annotation.notes !== undefined ? { notes: normalizeNotes(annotation.notes) } : {}) }, field);
  return { ...checked, id: annotation.id };
}

function requirePrimerReference(annotation: Annotation, sequenceId: number, primers: ValidatedProject['strategy']['primers']) {
  const known = new Set(primers.map(primer => primer.id));
  if (!(annotation.primerId === undefined || annotation.primerId === null || known.has(annotation.primerId))) throw businessError('ANNOTATION_CHANGE_UNKNOWN_PRIMER', { v0: sequenceId, v1: annotation.id ?? '?', v2: String(annotation.primerId) });
}

// Every annotation ID with the collection(s) and positions that currently hold it.
function owners(data: NormalizedSequenceData) {
  const found = new Map<string, { collection: Collection; index: number; list: NonNullable<NormalizedSequenceData['features']> }[]>();
  for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
    const list = data[collection];
    if (!Array.isArray(list)) continue;
    list.forEach((annotation, index) => {
      const id = String(annotation?.id);
      const current = found.get(id);
      if (current) current.push({ collection, index, list });
      else found.set(id, [{ collection, index, list }]);
    });
  }
  return found;
}

function requireDeclaredCollection(declared: unknown, id: Annotation['id'], sequenceId: number) {
  if (!(declared !== undefined)) throw businessError('ANNOTATION_CHANGE_COLLECTION_REQUIRED', { v0: sequenceId, v1: String(id) });
  const collection = MOLECULE_ANNOTATION_COLLECTIONS.find(value => value === declared);
  if (collection === undefined) throw businessError('ANNOTATION_CHANGE_UNSUPPORTED_COLLECTION', { v0: String(declared) });
  return collection;
}

/**
 * Incremental annotation-only project change. `removeIds` deletes existing
 * annotations by ID across the encoded collections; `upsert` replaces an existing
 * annotation by ID or adds a new one into its declared `collection`. Annotations
 * the caller does not mention are never touched, so a lossy DTO round trip cannot
 * silently erase them. Each listed node keeps its identity and canonical
 * molecular_content. DNA, topology and end chemistry cannot be expressed here.
 */
export function prepareAnnotationChange(original: ValidatedProject, project: ValidatedProject, command: { changes?: readonly unknown[] | null }) {
  const changes = command.changes;
  if (!(Array.isArray(changes) && changes.length > 0)) throw businessError('ANNOTATION_CHANGE_REQUIRED');
  const requested = new Map<number, NormalizedChange>();
  for (const [index, change] of changes.entries()) {
    const field = 'changes[' + index + ']';
    if (!object(change)) throw businessError('INVALID_REQUEST', {}, { field });
    if (!Object.keys(change).every(key => key === 'sequenceId' || key === 'removeIds' || key === 'upsert' || key === 'select')) throw businessError('ANNOTATION_CHANGE_NOT_ANNOTATION_ONLY');
    if (typeof change.sequenceId !== 'number' || !Number.isSafeInteger(change.sequenceId)) throw businessError('INVALID_REQUEST', {}, { field: field + '.sequenceId' });
    if (!(change.sequenceId > 0)) throw businessError('ANNOTATION_CHANGE_SEQUENCE_ID_REQUIRED');
    if (requested.has(change.sequenceId)) throw businessError('ANNOTATION_CHANGE_DUPLICATE_SEQUENCE', { v0: change.sequenceId });
    const removeIds = change.removeIds ?? [];
    if (!(Array.isArray(removeIds) && removeIds.length === new Set(removeIds).size
      && removeIds.every((id): id is string => typeof id === 'string' && !!id))) throw businessError('ANNOTATION_CHANGE_REMOVE_IDS_INVALID', { v0: change.sequenceId });
    const upsert = change.upsert ?? [];
    if (!(Array.isArray(upsert))) throw businessError('ANNOTATION_CHANGE_INVALID_ANNOTATION', { v0: change.sequenceId });
    // A selection already names what to remove; upserting in the same item would make
    // "select all of these and delete them" ambiguous, so it is refused.
    if (!(change.select === undefined || !upsert.length)) throw businessError('ANNOTATION_CHANGE_SELECT_CONFLICT', { v0: change.sequenceId });
    const select = change.select === undefined ? undefined : selectionCriteria(change.select, change.sequenceId);
    const ids = new Set(), checkedUpserts = [];
    for (const annotation of upsert) {
      const id = annotationId(annotation, change.sequenceId);
      if (ids.has(id)) throw businessError('ANNOTATION_CHANGE_DUPLICATE_ID', { v0: change.sequenceId, v1: id });
      ids.add(id);
      if (!object(annotation)) throw businessError('INVALID_REQUEST', {}, { field: field + '.upsert' });
      checkedUpserts.push(annotationUpsert(annotation, id, field + '.upsert'));
    }
    if (!(removeIds.length > 0 || upsert.length > 0 || select !== undefined)) throw businessError('ANNOTATION_CHANGE_REQUIRED');
    requested.set(change.sequenceId, { removeIds, upsert: checkedUpserts, select });
  }
  const sequences = [], deletions = [];
  let removed = 0, added = 0, updated = 0;
  for (const [sequenceId, { removeIds, upsert, select }] of requested) {
    const sequence = project.strategy.sequences.find(item => item.id === sequenceId);
    if (!(sequence)) throw businessError('ANNOTATION_CHANGE_SEQUENCE_NOT_FOUND', { v0: sequenceId });
    if (!(sequence.type !== 'TemplateSequence')) throw businessError('ANNOTATION_CHANGE_UNFINISHED', { v0: sequenceId });
    // Edit the node's stored content, never the runtime display projection: bindings
    // that projection synthesizes from PCR steps are not annotations this command owns
    // (writing them back would duplicate them and removing them would be a no-op).
    const before = projectBaseSequenceData(original, sequenceId);
    const data = normalizeSequenceData(copy(before));
    const counts = { sequenceId, removed: 0, added: 0, updated: 0 }, removedIds = [], removedNames = [];
    // A provenance selection expands to the ids it matches in this node's stored
    // content; the caller's explicit ids are removed as well.
    const targetIds = select === undefined ? removeIds
      : [...new Set([...removeIds, ...matchedAnnotationIds(data, select)])];
    for (const id of targetIds) {
      const owned = owners(data).get(String(id));
      if (!owned) throw businessError('ANNOTATION_CHANGE_UNKNOWN_ID', { v0: sequenceId, v1: String(id) });
      const existing = owned[0].list[owned[0].index];
      removedIds.push(String(id));
      removedNames.push(typeof existing?.name === 'string' && existing.name ? existing.name : null);
      for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
        if (!Array.isArray(data[collection])) continue;
        const kept = data[collection].filter(annotation => String(annotation?.id) !== String(id));
        const difference = data[collection].length - kept.length;
        if (difference) { counts.removed += difference; data[collection] = kept; }
      }
    }
    // The report names every removed annotation, not only a count: a dry run has
    // to say what disappears, and an id-only list is useless to a person.
    if (counts.removed) deletions.push({ what: 'annotation', ids: removedIds, names: removedNames,
      count: counts.removed, where: { sequenceId } });
    for (const entry of upsert) {
      const { collection: declared, annotation, field } = copy(entry);
      const found = owners(data).get(String(annotation.id));
      if (found) {
        const owner = found.find(item => declared === undefined || item.collection === declared);
        if (!owner) throw businessError('ANNOTATION_CHANGE_COLLECTION_MISMATCH', { v0: sequenceId, v1: annotation.id, v2: String(declared) });
        if (equal(owner.list[owner.index], annotation)) continue;
        validateAnnotationGeometry(annotation, { length: data.sequence.length, circular: data.circular });
        const checked = checkedAnnotation(annotation, field);
        if (owner.collection === 'primers') requirePrimerReference(checked, sequenceId, project.strategy.primers);
        owner.list[owner.index] = checked;
        counts.updated += 1;
        continue;
      }
      const collection = requireDeclaredCollection(declared, annotation.id, sequenceId);
      validateAnnotationGeometry(annotation, { length: data.sequence.length, circular: data.circular });
      const checked = checkedAnnotation(annotation, field);
      if (collection === 'primers') requirePrimerReference(checked, sequenceId, project.strategy.primers);
      data[collection] = [...(data[collection] ?? []), checked];
      counts.added += 1;
    }
    sequences.push(counts);
    if (!(counts.removed || counts.added || counts.updated)) continue;
    writeInPlaceSequenceData(project, sequenceId, data);
    removed += counts.removed; added += counts.added; updated += counts.updated;
  }
  // The result names the native coordinate convention used by the canonical payload.
  const impact = deletionImpact(deletions);
  return { sequences, removed, added, updated, changed: removed + added + updated > 0,
    featureCoordinateConvention: nativeCoordinateConvention,
    ...(impact ? { deletionImpact: impact } : {}) };
}
