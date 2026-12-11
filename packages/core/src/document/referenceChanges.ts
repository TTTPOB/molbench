import { businessError } from '@molbench/protocol/errors';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Identifier, type Molecule, type MoleculeRecord, type PrimerIdMap,
  type ProjectReference, type ProjectReferenceKind } from '@molbench/protocol/schema';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { applyPrimerInputChanges, primerPhysicalContentChanged, usedLibraryPrimerIds } from '../operations/primerLibrary.ts';
import { syncPrimerRenameAnnotations } from '../operations/primerRenameSync.ts';
import { copy, requireCore, sameContent } from './shared.ts';
import { markPendingConsumers, sequenceLayerMoleculeFields } from './projectTarget.ts';
import { getNextUniqueId } from './projectGraph.ts';
import { inputImpact } from './inputImpact.ts';
import { carriedPrimerContent, materialFingerprint, projectReferenceMaterial } from './materialFingerprint.ts';
import { examineReferenceGraph, type ReferenceGraphInput, type ReferenceObservation } from './referenceGraph.ts';
import { referenceLocator, referenceLocatorFor, referencePositionKey, type ReferenceLocation, type ReferenceLocator } from './referencePath.ts';
import type { ReferenceSnapshot } from './referenceSnapshot.ts';
import { detachReferenceSource } from './editAdapter.ts';
import { validateProject, type ValidatedProject } from './projectEnvelope.ts';

type StoredReference = ProjectReference & { carried_primers: PrimerIdMap[] };
function findReference(project: ValidatedProject, sourceId: number) {
  const source = project.strategy.sources.find(item => item.id === sourceId);
  const reference = source?.project_reference;
  if (!source || !reference) throw businessError('REFERENCE_NOT_FOUND', { sourceId });
  const record = project.strategy.sequences.find(item => item.id === sourceId);
  requireCore(record?.molecular_content, 'INVALID_PROJECT', 'The reference source needs its local material snapshot', { sourceId });
  return { source, reference, record: { ...record, molecular_content: record.molecular_content } };
}

const referenceStructure = Symbol('referenceStructure');
type ReferenceStructure = { holder?: ReferenceLocation; references: readonly ReferenceObservation[] };
export function referenceStructureFailure(error: unknown) {
  return error instanceof Error && referenceStructure in error ? error[referenceStructure] as ReferenceStructure : undefined;
}

async function checkedSnapshot(input: ReferenceGraphInput, sourceId: number,
  proposed?: ReferenceLocator & Pick<ProjectReference, 'kind'> & Partial<Pick<ProjectReference, 'material_digest' | 'digest_version' | 'accepted_target_id'>>) {
  const graph = await examineReferenceGraph({ ...input, followDirect: false }, proposed && { sourceId, reference: proposed });
  const structural = graph.structural[0];
  if (structural) {
    // The hypothetical source must not poison A's actual graph if the preview is rejected.
    const actual: ReferenceStructure = { holder: input.holder, references: graph.references.filter(ref => !proposed || ref.sourceId !== sourceId) };
    throw Object.assign(businessError(structural.code, structural.params, { ...structural.details, pathChain: structural.pathChain }),
      { [referenceStructure]: actual });
  }
  const entry = graph.entries.find(item => item.observation.sourceId === sourceId);
  if (entry?.observation.issue) {
    const { code, params, details, pathChain } = entry.observation.issue;
    throw businessError(code, params, { ...details, pathChain });
  }
  requireCore(entry?.snapshot, 'REFERENCE_NOT_FOUND', 'No readable reference at this source', { sourceId });
  // Keep just this candidate's reachable files, not unrelated project references.
  const remaining = new Map(graph.files.map(file => [referencePositionKey(file.location), file]));
  const files: (typeof graph.files)[number][] = [];
  const visit = (location?: ReferenceLocation) => {
    if (!location) return;
    const key = referencePositionKey(location), file = remaining.get(key);
    if (!file) return;
    remaining.delete(key); files.push(file);
    file.references.forEach(reference => visit(reference.location));
  };
  visit(entry.observation.location);
  return { observation: entry.observation, snapshot: entry.snapshot, files };
}

function descriptor(locator: ReferenceLocator, kind: ProjectReferenceKind, snapshot: ReferenceSnapshot, carried_primers: PrimerIdMap[]): ProjectReference {
  return { ...locator, kind, accepted_target_id: snapshot.targetId, material_digest: snapshot.digest, digest_version: snapshot.digestVersion, carried_primers };
}

function referenceWarning(observation: ReferenceObservation) {
  return observation.chain === 'verified' ? undefined : { code: 'REFERENCE_UPSTREAM_UNVERIFIED',
    chain: observation.chain, ...(observation.chainIssue ? { issue: observation.chainIssue } : {}) };
}

function referenceCandidate(project: ValidatedProject, sourceId: number, code: string, outputIds: number[] = []) {
  return { kind: 'project' as const, candidateId: crypto.randomUUID(), project: validateProject(project),
    targetId: sourceId, outputIds, label: { code, params: {} } };
}

/** Following a move updates only the locator. Accepting a new snapshot is a separate command. */
export function prepareFollowProjectReferenceLocations(original: ValidatedProject, holder: ReferenceLocation | undefined, references: ReferenceObservation[]) {
  const moves = references.flatMap(({ sourceId, issue, location, locator, relocationCandidates }) => !issue && location?.rootId === locator.rooted.root_id
    && relocationCandidates?.length === 1 && referencePositionKey(location) === referencePositionKey(relocationCandidates[0]) ? [{ sourceId, location }] : []);
  if (!moves.length) return;
  const project = copy(original);
  const updates = new Map(moves.map(({ sourceId, location }) => [sourceId, referenceLocatorFor(holder, location)]));
  for (const source of project.strategy.sources) {
    const locator = updates.get(source.id);
    if (!locator || !source.project_reference) continue;
    const { relative_path: _, ...prior } = source.project_reference;
    source.project_reference = { ...prior, ...locator };
  }
  return {
    candidate: referenceCandidate(project, moves[0].sourceId, 'RELOCATE_PROJECT_REFERENCE'),
    references: references.map(observation => {
      const locator = updates.get(observation.sourceId);
      if (!locator) return observation;
      const { relocationCandidates: _, ...moved } = observation;
      return { ...moved, locator, locationUpdated: true };
    }),
  };
}

function installCarriedPrimers(project: ValidatedProject, snapshot: ReferenceSnapshot, prior: PrimerIdMap[] = []) {
  const oldIds = new Map(prior.map(item => [item.referenced_primer_id, item.local_primer_id]));
  const changedPrimerIds: number[] = [];
  const renamed: { id: number; name: string }[] = [];
  const carried = snapshot.primers.map(primer => {
    const previous = project.strategy.primers.find(item => item.id === oldIds.get(primer.id));
    const id = previous?.id ?? getNextUniqueId(project.strategy);
    const next = { ...copy(primer), id };
    if (previous) {
      if (primerPhysicalContentChanged(previous, next)) changedPrimerIds.push(id);
      if (previous.name !== next.name) renamed.push({ id, name: next.name });
      project.strategy.primers[project.strategy.primers.indexOf(previous)] = next;
    } else project.strategy.primers.push(next);
    return { referenced_primer_id: primer.id, local_primer_id: id };
  });
  for (const { id, name } of renamed) syncPrimerRenameAnnotations(project, id, name);
  applyPrimerInputChanges(project, changedPrimerIds);
  return { carried, changedPrimerIds };
}

function remapSnapshot(snapshot: ReferenceSnapshot, localId: number, carried: PrimerIdMap[]) {
  const ids = new Map(carried.map(item => [item.referenced_primer_id, item.local_primer_id]));
  return projectReferenceMaterial(snapshot.record, localId, primerId => {
    const id = ids.get(primerId);
    requireCore(id !== undefined, 'REFERENCE_MISSING_PRIMER', 'The reference snapshot needs a carried primer', { primerId });
    return id;
  });
}

export async function prepareAddProjectReference(input: ReferenceGraphInput, { target, kind }: { target: ReferenceLocation; kind: ProjectReferenceKind }) {
  const sourceId = getNextUniqueId(input.project.strategy);
  const locator = referenceLocatorFor(input.holder, target);
  const { snapshot, observation, files } = await checkedSnapshot(input, sourceId, { ...locator, kind });
  const project = copy(input.project);
  // Reserve the snapshot/source id before allocating entries in the shared primer bank.
  const source: ValidatedProject['strategy']['sources'][number] = { id: sourceId, type: 'ProjectReferenceSource', input: [],
    restriction_enzymes: [], assembly: [], recombinases: [], options: [] };
  project.strategy.sources.push(source);
  const { carried } = installCarriedPrimers(project, snapshot);
  const material = remapSnapshot(snapshot, sourceId, carried);
  source.project_reference = descriptor(locator, kind, snapshot, carried);
  if (material.molecular_content.name !== undefined) source.output_name = material.molecular_content.name;
  const record = moleculeRecord(material.molecular_content, { id: sourceId, primerBindings: material.primerBindings });
  project.strategy.sequences.push({ ...record, id: sourceId });
  return { ...referenceCandidate(project, sourceId, 'ADD_PROJECT_REFERENCE', [sourceId]),
    referenceObservation: observation, referenceDependencies: files, referenceWarning: referenceWarning(observation) };
}

/** Read confirmed project states without changing the cursor; suitable for controller.getStateAt. */
export type ReferenceHistory = { cursor: number; projectAt: (cursor: number) => ValidatedProject };
async function acceptedBaseline(current: ValidatedProject, sourceId: number, reference: StoredReference, history?: ReferenceHistory) {
  const match = async (project: ValidatedProject) => {
    const record = project.strategy.sequences.find(item => item.id === sourceId);
    if (!record?.molecular_content) return;
    const digest = await materialFingerprint({ ...record, molecular_content: record.molecular_content }, project.strategy.primers);
    return digest === reference.material_digest ? { project, record } : undefined;
  };
  const currentMatch = await match(current);
  if (currentMatch) return currentMatch;
  if (!history) return;
  for (let index = history.cursor - 1; index >= 0; index--) {
    const project = history.projectAt(index);
    const previous = project.strategy.sources.find(source => source.id === sourceId)?.project_reference;
    if (!previous || previous.material_digest !== reference.material_digest || previous.digest_version !== reference.digest_version) break;
    const baseline = await match(project);
    if (baseline) return baseline;
  }
}

type AttachmentChange = { field: string; id?: Identifier; name?: string; change: 'local-addition' | 'local-edit' | 'local-removal' | 'unattributed' };
function attachmentOverwrites(current: MoleculeRecord, next: MoleculeRecord, baseline?: MoleculeRecord) {
  const entries: AttachmentChange[] = [];
  const report = (field: string, oldValue: unknown, currentValue: unknown, nextValue: unknown, item: { id?: Identifier; name?: string } = {}) => {
    if (sameContent(currentValue, nextValue) || (baseline ? sameContent(oldValue, currentValue) : currentValue === undefined)) return;
    const change = !baseline ? 'unattributed' : oldValue === undefined ? 'local-addition' : currentValue === undefined ? 'local-removal' : 'local-edit';
    entries.push({ field, ...item, change });
  };
  const before: Partial<Molecule> = baseline?.molecular_content ?? {};
  const after: Partial<Molecule> = next.molecular_content ?? {}, now: Partial<Molecule> = current.molecular_content ?? {};
  const annotations = new Set<string>(MOLECULE_ANNOTATION_COLLECTIONS);
  for (const key of new Set([...Object.keys(before), ...Object.keys(now), ...Object.keys(after)])) {
    if (key === 'id' || key === 'stateTrackingId' || sequenceLayerMoleculeFields.has(key) || annotations.has(key)) continue;
    report(key, before[key], now[key], after[key]);
  }
  const compareItems = <Item extends { name?: string | null }>(field: string, values: (readonly Item[] | Record<string, Item> | null | undefined)[], keyOf: (item: Item) => Identifier | undefined) => {
    const maps = values.map(collection => new Map(Object.entries(collection ?? {}).map(([key, item]) => [keyOf(item) ?? key, item])));
    const [prior, local, incoming] = maps;
    for (const id of new Set(maps.flatMap(map => [...map.keys()]))) {
      const b = prior.get(id), c = local.get(id), n = incoming.get(id);
      report(field, b, c, n, { id, name: (c ?? b ?? n)?.name ?? undefined });
    }
  };
  for (const key of MOLECULE_ANNOTATION_COLLECTIONS) compareItems(key,
    [baseline?.molecular_content?.[key], current.molecular_content?.[key], next.molecular_content?.[key]], item => item.id);
  compareItems('primerBindings', [baseline?.primerBindings, current.primerBindings, next.primerBindings], item => item.annotationId);
  return { attribution: baseline ? 'known' as const : 'unavailable' as const, entries, report };
}

type ReferenceUpdateCandidate = ReturnType<typeof referenceCandidate> & {
  referenceObservation: ReferenceObservation;
  referenceDependencies: Awaited<ReturnType<typeof checkedSnapshot>>['files'];
  referenceWarning?: ReturnType<typeof referenceWarning>;
  attachmentOverwrites?: Omit<ReturnType<typeof attachmentOverwrites>, 'report'>;
  changedInputIds?: number[];
  changedPrimerIds?: number[];
  retainedPrimers?: { primerId: number; affectedSteps: ReturnType<typeof inputImpact> }[];
  affectedSteps?: ReturnType<typeof inputImpact>;
};

async function prepareReferenceUpdate(input: ReferenceGraphInput, sourceId: number, history: ReferenceHistory | undefined,
  newLocation?: ReferenceLocation): Promise<ReferenceUpdateCandidate> {
  const { reference, record, source: originalSource } = findReference(input.project, sourceId);
  const oldLocator = referenceLocator(reference);
  const locator = newLocation ? referenceLocatorFor(input.holder, newLocation) : oldLocator;
  const { kind, accepted_target_id, material_digest, digest_version } = reference;
  const proposed = newLocation ? { ...locator, kind, accepted_target_id, material_digest, digest_version } : undefined;
  const { snapshot, observation, files } = await checkedSnapshot(input, sourceId, proposed);
  if (observation.direct === 'matches' && sameContent(oldLocator, locator) && (!newLocation || reference.accepted_target_id === snapshot.targetId)) {
    throw businessError('REFERENCE_ALREADY_CURRENT', { sourceId });
  }
  const project = copy(input.project);
  const source = project.strategy.sources[input.project.strategy.sources.indexOf(originalSource)];
  const code = newLocation ? 'RELOCATE_PROJECT_REFERENCE' : 'ADOPT_PROJECT_REFERENCE';
  const metadata = { referenceObservation: observation, referenceDependencies: files, referenceWarning: referenceWarning(observation) };
  if (reference.material_digest === snapshot.digest) {
    // Equal content never overwrites local attachment edits, even when the other
    // file resolves to a different target id.
    const carried = reference.carried_primers.map((entry, index) => {
      const primer = snapshot.primers[index];
      requireCore(primer, 'REFERENCE_CARRIED_PRIMER_MISMATCH', 'The accepted primer mapping does not match the reference material', { sourceId });
      return { ...entry, referenced_primer_id: primer.id };
    });
    source.project_reference = descriptor(locator, reference.kind, snapshot, carried);
    return { ...referenceCandidate(project, sourceId, code), ...metadata };
  }
  const baseline = await acceptedBaseline(input.project, sourceId, reference, history);
  const { carried, changedPrimerIds } = installCarriedPrimers(project, snapshot, reference.carried_primers);
  const material = remapSnapshot(snapshot, sourceId, carried);
  const index = project.strategy.sequences.findIndex(item => item.id === sourceId);
  const updated = { ...record, ...moleculeRecord(material.molecular_content, { id: sourceId, primerBindings: material.primerBindings }), id: sourceId };
  project.strategy.sequences[index] = updated;
  if (material.molecular_content.name === undefined) delete source.output_name;
  else source.output_name = material.molecular_content.name;
  source.project_reference = descriptor(locator, reference.kind, snapshot, carried);
  const newIds = new Set(carried.map(item => item.local_primer_id));
  const used = usedLibraryPrimerIds(project);
  const removed = reference.carried_primers.filter(item => !newIds.has(item.local_primer_id));
  const dropped = new Set(removed.filter(item => !used.has(item.local_primer_id)).map(item => item.local_primer_id));
  project.strategy.primers = project.strategy.primers.filter(primer => !dropped.has(primer.id));
  const retainedPrimers = removed.filter(item => used.has(item.local_primer_id)).map(({ local_primer_id: primerId }) => ({
    primerId, affectedSteps: inputImpact(input.project, [primerId]),
  }));
  const sequenceChanged = observation.materialLayer === 'sequence';
  const changedInputIds = sequenceChanged ? [sourceId] : [];
  const { report, ...overwrites } = attachmentOverwrites(record, updated, baseline?.record);
  const primerInfo = (p: ValidatedProject | undefined, id: number) => {
    const model = p?.strategy.primers.find(primer => primer.id === id);
    return model ? carriedPrimerContent(model) : undefined;
  };
  for (const { local_primer_id: id } of reference.carried_primers) {
    const current = input.project.strategy.primers.find(p => p.id === id);
    report('carriedPrimers', primerInfo(baseline?.project, id), primerInfo(input.project, id), primerInfo(project, id), { id, name: current?.name });
  }
  const next = sequenceChanged ? markPendingConsumers(project, changedInputIds) : project;
  return { ...referenceCandidate(next, sourceId, code, changedInputIds), ...metadata,
    attachmentOverwrites: overwrites, changedInputIds, changedPrimerIds, retainedPrimers,
    affectedSteps: inputImpact(input.project, [...changedInputIds, ...changedPrimerIds]) };
}

export function prepareAdoptProjectReference(input: ReferenceGraphInput, { sourceId, history }: { sourceId: number; history?: ReferenceHistory }) {
  return prepareReferenceUpdate(input, sourceId, history);
}

export function prepareRelocateProjectReference(input: ReferenceGraphInput, { sourceId, target, history }: { sourceId: number; target: ReferenceLocation; history?: ReferenceHistory }) {
  return prepareReferenceUpdate(input, sourceId, history, target);
}

export function prepareDetachProjectReference(original: ValidatedProject, sourceId: number) {
  const project = copy(original);
  detachReferenceSource(findReference(project, sourceId).source);
  return referenceCandidate(project, sourceId, 'DETACH_PROJECT_REFERENCE');
}
