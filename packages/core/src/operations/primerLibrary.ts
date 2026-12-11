import type { Primer } from '@molbench/protocol/schema';
import { readDto } from '@molbench/protocol/messageCodec';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { businessError } from '@molbench/protocol/errors';
import { getNextUniqueId } from '../document/projectGraph.ts';
import { validateProject } from '../document/projectEnvelope.ts';
import { enumerateCurrentPrimerReferences } from '../document/primerReferences.ts';
import { computePrimerDeletionImpact, removePrimerBindingAnnotations } from '../document/primerDeletion.ts';
import { normalizeNotes } from '../document/sequenceDataAnnotations.ts';
import { equal } from '../document/shared.ts';
import { normalizeEndChemistry } from '../endState.ts';
import { deletionImpact } from '@molbench/protocol/deletionImpact';
import { syncPrimerRenameAnnotations } from './primerRenameSync.ts';
import { inputImpact } from '../document/inputImpact.ts';
import { markPendingConsumers, retainInputBaseline } from '../document/projectTarget.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Annotation } from '@molbench/protocol/schema';
import { annotationList } from '../document/sequenceDataAnnotations.ts';
import { writeInPlaceSequenceData } from '../document/editAdapter.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';

/** Current references only: retained history has its own complete primer bank. */
export function usedLibraryPrimerIds(project: ValidatedProject) {
  return new Set(enumerateCurrentPrimerReferences(project).map(reference => reference.primerId));
}

export type PrimerInput = Record<string, unknown> & Pick<Primer, 'id' | 'name' | 'sequence' | 'notes' | 'endChemistry' | 'oligoFeatures'> & Partial<Pick<Primer, 'bindings'>>;

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function assertPrimer<Value extends Record<string, unknown> & { id: number }>(value: Value, field: string): asserts value is Value & Primer & { name: string; sequence: string } {
  const { name, sequence } = value;
  if (name !== undefined && typeof name !== 'string') throw businessError('INVALID_REQUEST', {}, { path: field + '.name', field: field + '.name', primerId: value.id });
  if (typeof name !== 'string' || !name.trim()) throw businessError('PRIMER_NAME_REQUIRED');
  if (sequence !== undefined && typeof sequence !== 'string') throw businessError('INVALID_REQUEST', {}, { path: field + '.sequence', field: field + '.sequence', primerId: value.id });
  if (typeof sequence !== 'string' || !dnaNonEmpty.test(sequence)) throw businessError('PRIMER_SEQUENCE_REQUIRED');
  readDto('Primer', value, field);
}
export function validatePrimer<Value extends Record<string, unknown> & { id: number }>(value: Value, field = 'primer') {
  assertPrimer(value, field);
  return value;
}
export function normalizePrimer(value: Record<string, unknown> & { id: number }, field = 'primer') {
  const bindings: Primer['bindings'] = [];
  const primer = validatePrimer({ bindings, ...value,
    ...(value.notes !== undefined ? { notes: normalizeNotes(value.notes) } : {}) }, field);
  return { ...primer, id: value.id, name: primer.name.trim(), sequence: primer.sequence.toUpperCase(),
    ...(primer.endChemistry ? { endChemistry: normalizeEndChemistry(primer.endChemistry) } : {}) };
}

// The library cascade is published in the shared deletion-impact shape, so the CLI, a
// dry run and the commit acknowledgement all read one contract. Molecule and
// annotation identities are preserved: every affected molecule keeps its name and every
// removed annotation id, and binding records are counted per molecule.
function primerDeletionEntries(project: ValidatedProject, cascade: ReturnType<typeof computePrimerDeletionImpact>) {
  const nameOf = (id: number) => project.strategy.primers.find(primer => primer.id === id)?.name ?? null;
  return [
    ...cascade.molecules.filter(molecule => molecule.annotations.length).map(molecule => ({ what: 'annotation',
      ids: molecule.annotations.map(annotation => annotation.annotationId ?? annotation.annotationKey),
      count: molecule.annotations.length, where: { sequenceId: molecule.sequenceId, sequenceName: molecule.name } })),
    { what: 'primer', ids: cascade.primerIds, names: cascade.primerIds.map(nameOf), count: cascade.primerIds.length },
    ...cascade.molecules.filter(molecule => molecule.bindingRecordCount).map(molecule => ({ what: 'reference',
      count: molecule.bindingRecordCount, where: { sequenceId: molecule.sequenceId, collection: 'primerBindings' } })),
  ];
}

type PhysicalPrimer = Pick<Primer, 'sequence' | 'endChemistry'>;
export function primerPhysicalContentChanged(before: PhysicalPrimer, after: PhysicalPrimer) {
  return before.sequence?.toUpperCase() !== after.sequence?.toUpperCase()
    || !equal(normalizeEndChemistry(before.endChemistry), normalizeEndChemistry(after.endChemistry));
}

/** The same invalidation applies to user edits and upstream carried-primer updates. */
export function applyPrimerInputChanges(project: ValidatedProject, changedPrimerIds: number[]) {
  if (!changedPrimerIds.length) return;
  const strategy = project.strategy;
  // Record the consumers' earliest confirmed consumption BEFORE any primer content is
  // rewritten: this project still names the true old primer library entries.
  Object.assign(project, retainInputBaseline(project, changedPrimerIds));
  const changed = new Set(changedPrimerIds);
  const markAnnotations = (annotations: readonly Annotation[]) => {
    for (const annotation of annotations) {
      if (annotation.primerId != null && changed.has(annotation.primerId)) {
        annotation.bindingStale = true;
        if (annotation.bindingSearch) annotation.bindingSearch.stale = true;
      }
      markAnnotations(annotationList(annotation.oligoFeatures ?? []));
    }
  };
  for (const sequence of [...strategy.sequences]) {
    if (sequence.type === 'TemplateSequence') continue;
    const before = projectBaseSequenceData(project, sequence.id);
    const data = structuredClone(before);
    for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) markAnnotations(annotationList(data[collection]));
    const primerBindings = sequence.primerBindings.map(binding => binding.primerId != null && changed.has(binding.primerId) ? { ...binding, stale: true } : binding);
    if (!equal(data, before) || !equal(primerBindings, sequence.primerBindings)) {
      writeInPlaceSequenceData(project, sequence.id, data, { primerBindings });
    }
  }
  Object.assign(project, markPendingConsumers(project, changedPrimerIds));
}

/** One complete bank candidate, including an entire CSV/TSV import. */
export function preparePrimerLibraryChange(original: ValidatedProject, { add = [], update = [], deleteIds = [] }: { add?: readonly unknown[]; update?: readonly unknown[]; deleteIds?: readonly number[] }) {
  if (![add, update, deleteIds].every(Array.isArray)) throw businessError('INVALID_PRIMER_CHANGE_ARRAYS');
  const patches = update.map((patch, index) => {
    if (!object(patch) || typeof patch.id !== 'number' || !Number.isSafeInteger(patch.id)) throw businessError('INVALID_REQUEST', {}, { field: 'update[' + index + '].id' });
    return { ...patch, id: patch.id };
  });
  const additions = add.map((primer, index) => {
    if (!object(primer)) throw businessError('INVALID_REQUEST', {}, { field: 'add[' + index + ']' });
    return primer;
  });
  const changedIds = [...patches.map(primer => primer.id), ...deleteIds];
  if (new Set(changedIds).size !== changedIds.length) throw businessError('DUPLICATE_PRIMER_CHANGE');
  const project = structuredClone(original), strategy = project.strategy;
  const changedPrimerIds: number[] = [], addedIds = [];
  const find = (id: number) => {
    const primer = strategy.primers.find(primer => primer.id === id);
    if (!primer) throw businessError('LIBRARY_PRIMER_NOT_FOUND', { v0: id });
    return primer;
  };
  for (const id of deleteIds) find(id);
  const cascade = computePrimerDeletionImpact(original, deleteIds);
  if (cascade.blockedUses.length) {
    const uses = cascade.blockedUses.map(reference => {
      const source = original.strategy.sources.find(source => source.id === reference.sourceId);
      return source ? '#' + source.id + (source.output_name ? ' ' + source.output_name : '') + ' (' + reference.path + ')' : reference.path;
    }).join(', ');
    // The blocked analysis is the cascade itself, not a deletion report: nothing is
    // going away, so it stays out of the deletionImpact contract.
    throw businessError('PRIMER_IN_USE', { uses }, { blockedDeletion: cascade });
  }
  removePrimerBindingAnnotations(project, cascade);
  for (const patch of patches) {
    const previous = find(patch.id), next = normalizePrimer({ ...previous, ...patch }, 'update[' + patches.indexOf(patch) + ']');
    if (primerPhysicalContentChanged(previous, next)) changedPrimerIds.push(previous.id);
    strategy.primers[strategy.primers.indexOf(previous)] = next;
  }
  // Bank labels and linked annotations change in the same in-place transaction.
  const renamed = [];
  for (const patch of patches) {
    const previous = original.strategy.primers.find(primer => primer.id === patch.id);
    const current = strategy.primers.find(primer => primer.id === patch.id);
    if (previous && current && current.name !== previous.name.trim()) {
      renamed.push(...syncPrimerRenameAnnotations(project, previous.id, current.name));
    }
  }
  for (const [index, value] of additions.entries()) {
    const primer = normalizePrimer({ ...value, id: getNextUniqueId(strategy) }, 'add[' + index + ']');
    strategy.primers.push(primer); addedIds.push(primer.id);
  }
  strategy.primers = strategy.primers.filter(primer => !deleteIds.includes(primer.id));
  applyPrimerInputChanges(project, changedPrimerIds);
  validateProject(project);
  const impact = deleteIds.length ? deletionImpact(primerDeletionEntries(original, cascade)) : null;
  return { kind: 'project', project, label: { code: 'SAVE_PRIMER_LIBRARY', params: {} }, addedIds, changedPrimerIds,
    affectedSteps: inputImpact(original, changedPrimerIds), deletedIds: [...deleteIds],
    ...(renamed.length ? { renamed } : {}),
    ...(impact ? { deletionImpact: impact } : {}) } satisfies { kind: 'project' } & Record<string, unknown>;
}
