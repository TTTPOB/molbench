import { readDto, readCanonicalDto } from '@molbench/protocol/messageCodec';
import type { EditEvent, EditStep, Molecule, MoleculeRecord, Source, Project, Strategy } from '@molbench/protocol/schema';
import { validateProject, type ValidatedProject, type ValidatedDraft, type Refine } from './projectEnvelope.ts';

import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { validateSequenceAnnotationGeometry, validateEditGeometry, type IdentifiedAnnotation } from './annotationGeometry.ts';
import { copy, equal, requireCore, assertJson, sameContent } from './shared.ts';
import { normalizeAnnotationFields, annotationList, type NormalizedAnnotationCollections } from './sequenceDataAnnotations.ts';
import { manualPrimerPartition, referencedPrimer, preserveExistingPrimer } from '@molbench/utils/manualPrimer';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { materialName } from '@molbench/utils/sequenceValidation';

import { stableAnnotationIds } from '@molbench/utils/annotatedSequence';
import { featurePolicy } from '../biologicalChecks.ts';
import { hasSequenceEdit, materializePrimerChanges, bindingAnnotation, uniquePrimerName } from './primerEdits.ts';
import { editHistoryType } from './editHistoryType.ts';
import { adoptReplacement, biologicalContentChanged, clearKeepBaselines, markPendingConsumers, retainInputBaseline } from './projectTarget.ts';
import { inputImpact } from './inputImpact.ts';

type ConstructionStrategy = Refine<Strategy, { [Key in 'sources' | 'sequences' | 'primers']: (Strategy[Key][number] & { id: number })[] }>;
type ProjectConstruction = Refine<Project, { strategy: ConstructionStrategy }>;
type SourceFields = Refine<Partial<Source>, { id?: unknown }>;
type DerivedPair = { source: SourceFields; sequence: MoleculeRecord };
type PrimerProposals = Pick<ReturnType<typeof import('../primerProposals.ts').buildPrimerProposals>, 'newPrimers'>;

function requireDerivedPair(pair: Partial<DerivedPair> | null | undefined): asserts pair is DerivedPair {
  requireCore(pair?.source && pair?.sequence, 'INVALID_DERIVED_PAIR', 'A complete source/sequence pair is required');
}

function sourceFields(source: SourceFields) {
  return { input: [], restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...copy(source) };
}
const integer = (value: unknown): value is number => Number.isInteger(value);

export type EditEventInput = { [Key in keyof EditEvent as Key extends 'add' | 'update' | 'remove' ? never : Key]: EditEvent[Key] } & { [Key in 'add' | 'update' | 'remove']?: EditEvent[Key] };
type EventMetadata = Pick<EditStep, 'title' | 'featurePolicy'> & { events?: EditEvent[] };
export type NormalizedSequenceData = NormalizedAnnotationCollections<IdentifiedAnnotation> & { sequence: string };

export const DEFAULT_FEATURE_POLICY = featurePolicy;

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

export function normalizeEffectiveEdit(beforeInput: Partial<Molecule>, afterInput: Partial<Molecule>, event: Partial<EditEventInput> & { events?: EditEvent[]; composing?: boolean; valid?: boolean; title?: EditStep['title']; featurePolicy?: EditStep['featurePolicy'] } = {}, context: unknown = {}) {
  if (event.composing || event.valid === false) return null;
  const before = normalizeSequenceData(beforeInput);
  const after = normalizeSequenceData(afterInput);
  const normalizedEvent = normalizeEditEvent(event, { length: before.sequence.length, circular: before.circular === true });
  if (equal(before, after)) return null;
  const lengthDelta = after.sequence.length - (before.sequence || '').length;
  const events = normalizedEvent.events ?? (normalizedEvent.kind ? [normalizedEvent] : []);
  requireCore(events.length > 0 && events.every(item => typeof item.kind === 'string' && item.events === undefined),
    'INVALID_EDIT', 'A sequence fine step needs nonempty ordered primitive events');
  const metadata = copy(normalizedEvent);
  for (const key of ['kind', 'span', 'boundary', 'location', 'insert', 'strand', 'circular', 'collection', 'add', 'update', 'remove',
    'endChemistry', 'overhang_crick_3prime', 'overhang_watson_3prime', 'description', 'options']) delete metadata[key];
  return ({
    ...metadata, kind: 'sequence', events: copy(events), type: editHistoryType(events),
    title: normalizedEvent.title || (before.sequence === after.sequence ? 'Edit annotation' : 'Edit DNA'),
    coordinateConvention: '0-based-half-open', before, after, lengthDelta,
    featurePolicy: normalizedEvent.featurePolicy || DEFAULT_FEATURE_POLICY,
  } satisfies { kind: 'sequence' } & Record<string, unknown>);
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

export function appendSourceSequence(project: ProjectConstruction, pair: Partial<DerivedPair> | null | undefined, options: { remap?: boolean } = {}) {
  const { remap = false } = options;
  requireDerivedPair(pair);
  const next = copy(project);
  const source = sourceFields(pair.source);
  const sequence = copy(withDisambiguatedAnnotationIds(pair.sequence));
  const usedIds = new Set([...next.strategy.sources, ...next.strategy.sequences, ...(next.strategy.primers)].map((entity) => entity.id));
  let id = source.id;
  if (remap && (!integer(id) || id < 1 || usedIds.has(id))) id = Math.max(0, ...usedIds) + 1;
  requireCore(integer(id) && id > 0 && !usedIds.has(id), 'DERIVED_ID_CONFLICT', `Output id ${id} is invalid or already in use`);
  requireCore(remap || sequence.id === id, 'DERIVED_ID_MISMATCH', 'Source and sequence IDs must match');
  source.id = id;
  sequence.id = id;
  next.strategy.sources.push({ ...source, id });
  next.strategy.sequences.push({ ...sequence, id });
  return { project: next, outputId: id };
}

// One current scheme per project. Filling an unfinished source keeps its identity;
// recomputing a completed product places a new node and moves the consumers onto
// it, so the old product survives only as source material, never as a second
// branch. The moved consumers are stale until an explicit recompute.
export function applyOperationCandidate(project: ProjectConstruction, candidate: { source: Partial<Source>; sequence: MoleculeRecord; targetSourceId?: number; outputMode?: string }) {
  if (candidate.targetSourceId === undefined) return appendSourceSequence(project, candidate, { remap: true });
  const id = candidate.targetSourceId;
  const sourceIndex = project.strategy.sources.findIndex(source => source.id === id);
  const sequenceIndex = project.strategy.sequences.findIndex(sequence => sequence.id === id);
  requireCore(sourceIndex >= 0, 'MISSING_TARGET', `Source ${id} is no longer in the project`);
  const completed = sequenceIndex >= 0 && project.strategy.sequences[sequenceIndex].type !== 'TemplateSequence';
  requireCore(candidate.outputMode === (completed ? 'replace' : 'add'),
    'INVALID_OUTPUT_MODE', 'Native candidate must name whether it adds or replaces the source output');
  requireCore(candidate.source.id === id && candidate.sequence.id === id, 'DERIVED_ID_MISMATCH', 'Native source/sequence IDs must match their target');
  if (completed) {
    // Record the consumers' pre-reconnect consumption before the replacement moves
    // their real input edges; the replacement keeps these anchors verifiable.
    const preReconnect = retainInputBaseline(validateProject(project), [id]);
    const { project: appended, outputId } = appendSourceSequence(preReconnect, candidate, { remap: true });
    return { project: adoptReplacement(validateProject(appended), id, outputId, { invalidate: true, supersede: true }), outputId };
  }
  const next = copy(project);
  next.strategy.sources[sourceIndex] = { ...sourceFields(candidate.source), id };
  const product = copy(withDisambiguatedAnnotationIds(candidate.sequence));
  if (sequenceIndex >= 0) next.strategy.sequences[sequenceIndex] = { ...product, id };
  else next.strategy.sequences.push({ ...product, id });
  // The placeholder had the same id but no content; its consumers now receive a
  // real product and must be recomputed explicitly before claiming validity.
  return { project: markPendingConsumers(clearKeepBaselines(validateProject(next), [id]), [id]), outputId: id };
}

// Attachment-only changes use the same construction input comparison as drafts.
export function annotationOnlyChange(before: Molecule, after: Molecule) {
  return !biologicalContentChanged(before, after) && !sameContent(before, after);
}

// Independent molecule documents and annotation-only project edits share this canonical write.

export function writeInPlaceSequenceData(project: ValidatedProject, sequenceId: unknown, data: Molecule, options: { fields?: Partial<MoleculeRecord>; primerBindings?: MoleculeRecord['primerBindings'] } = {}) {
  const { fields = {}, primerBindings } = options;
  const index = project.strategy.sequences.findIndex(sequence => sequence.id === sequenceId);
  requireCore(index >= 0, 'MISSING_TARGET', 'The edited sequence no longer exists');
  const targetId = project.strategy.sequences[index].id;
  const typed = normalizeSequenceData(data);
  typed.id = targetId;
  project.strategy.sequences[index] = { ...project.strategy.sequences[index], ...copy(fields),
    ...moleculeRecord(typed, { id: targetId, primerBindings: project.strategy.sequences[index].primerBindings }), id: targetId,
    ...(primerBindings === undefined ? {} : { primerBindings: copy(primerBindings) }) };
  return project;
}

// Both project rename candidates and draft confirmation publish names through this writer.
export function writeMaterialName(project: ValidatedProject, sequenceId: number, value: unknown) {
  const sequence = project.strategy.sequences.find(item => item.id === sequenceId);
  if (!sequence || sequence.type === 'TemplateSequence' || !sequence.molecular_content) throw businessError('MATERIAL_NOT_FOUND');
  const name = materialName(value);
  const source = project.strategy.sources.find(item => item.id === sequenceId);
  if (!source) throw businessError('PROJECT_STEP_NOT_FOUND', { v0: sequenceId });
  source.output_name = name;
  sequence.molecular_content.name = name;
  return project;
}

export function confirmSequenceDraft(project: ValidatedProject, draft: ValidatedDraft, derived: PrimerProposals,
  { basisHistoryId, independent = false, detachReference = false }: { basisHistoryId?: string; independent?: boolean; detachReference?: boolean } = {}) {
  const contentChanged = assertContentEditable(project, draft.targetId, draft.baseSequenceData, draft.sequenceData, { independent, detachReference });
  const outputId = draft.targetId;
  const next = validateProject(contentChanged && basisHistoryId ? retainInputBaseline(project, [draft.targetId], basisHistoryId) : copy(project));
  if (contentChanged) {
    const source = next.strategy.sources.find(item => item.id === outputId);
    if (source?.project_reference) detachReferenceSource(source);
  }
  const sequenceEdited = hasSequenceEdit(draft);
  const baseline = annotationList(draft.baseSequenceData.primers);
  const usedIds = new Set([...next.strategy.sources, ...next.strategy.sequences, ...(next.strategy.primers)].map(p => p.id));
  const computedModels = materializePrimerChanges(next, draft, derived, usedIds);
  if (!sequenceEdited) return { project: next, outputId: null };
  const mappedData: Molecule & { sequence: string } = copy(draft.sequenceData);
  const primerBindings: MoleculeRecord['primerBindings'] = [];
  const forkedModels = new Map<string, ValidatedProject['strategy']['primers'][number]>();
  mappedData.primers = annotationList(draft.sequenceData.primers).map(annotation => {
    const computed = computedModels.get(annotation);
    if (computed) {
      const { model: computedModel, change, candidateIndex } = computed;
      const geometry = bindingAnnotation(change.bindingSearch, candidateIndex, draft.sequenceData);
      requireCore(annotation.name === change.name && annotation.bases === change.sequence
        && equal(annotation.location, geometry.location),
      'INVALID_PRIMER_BINDINGS', 'Attached annotations must retain the selected computed binding geometry and complete oligo');
      primerBindings.push({ primerId: computedModel.id, annotationId: annotation.id, editKey: change.editKey,
        name: annotation.name, sequence: change.sequence, ...geometry,
        bindingCandidate: copy(change.bindingSearch.candidates[candidateIndex]),
        siteIndex: candidateIndex, searchStatus: change.bindingSearch.status,
        templateBasis: copy(change.bindingSearch.templateBasis),
        algorithm: copy(change.bindingSearch.algorithm), coordinateConvention: change.bindingSearch.coordinate_convention,
        provenance: change.bindingSearch.algorithm.name });
      return { ...copy(annotation), primerId: computedModel.id };
    }
    const baseAnnotation = baseline.find(p => p.id === annotation.id);
    for (const item of [annotation, baseAnnotation].filter((item): item is NonNullable<typeof item> => Boolean(item))) {
      requireCore(item.primerId === undefined || referencedPrimer(item, project.strategy.primers),
        'INVALID_MANUAL_PRIMER', `Primer reference ${item.primerId} no longer exists`);
    }
    // An edit stays attached to its real baseline identity, not another same-name oligo.
    const reference = annotation.primerId !== undefined ? referencedPrimer(annotation, project.strategy.primers)
      : referencedPrimer(baseAnnotation || annotation, project.strategy.primers);
    const preserved = preserveExistingPrimer(annotation, draft.sequenceData, {
      primers: project.strategy.primers, baseAnnotation, baseSequenceData: draft.baseSequenceData, events: draft.events,
      explicitPrimerWindows: draft.explicitPrimerWindows,
    });
    if (preserved) {
      const record = project.strategy.sequences.find(sequence => sequence.id === draft.targetId);
      const evidence = record?.primerBindings.find(binding => binding.annotationId === annotation.id && binding.primerId === preserved.primerId);
      if (evidence) primerBindings.push({ ...copy(evidence), location: copy(preserved.location ?? evidence.location) });
      return copy(preserved);
    }
    let partition;
    try { partition = manualPrimerPartition(annotation, draft.sequenceData, {
      primers: project.strategy.primers, baseAnnotation, baseSequenceData: draft.baseSequenceData,
    }); } catch (error) {
      const reason = businessErrorData(error);
      throw businessError('INVALID_MANUAL_PRIMER', { reason }, { cause: reason });
    }
    const proposals = (derived.newPrimers || []).filter(p => p.annotationId === annotation.id);
    requireCore(proposals.length === 1, 'INVALID_MANUAL_PRIMER', 'Each draft primer needs exactly one derived primer proposal');
    const proposal = proposals[0];
    requireCore(proposal.name === annotation.name && proposal.sequence === partition.sequence,
      'INVALID_MANUAL_PRIMER', 'Derived primer must preserve the complete 5′→3′ oligo, not replace it with the template');
    // All binding hits of the same physical oligo share one fork within this commit.
    const forkKey = JSON.stringify([reference ? ['primer', reference.id] : ['annotation', annotation.id], partition.sequence]);
    let model = reference?.sequence.toUpperCase() === partition.sequence ? reference : forkedModels.get(forkKey);
    if (!model) {
      requireCore(Number.isInteger(proposal.id) && proposal.id > 0 && !usedIds.has(proposal.id),
        'DERIVED_ID_CONFLICT', 'Primer id ' + proposal.id + ' is invalid or already in use');
      const name = baseAnnotation && annotation.name === baseAnnotation.name
        ? uniquePrimerName(partition.name, next.strategy.primers) : partition.name;
      model = { id: proposal.id, name, sequence: partition.sequence, bindings: [] };
      usedIds.add(model.id);
      forkedModels.set(forkKey, model);
      next.strategy.primers = [...(next.strategy.primers), model];
    }
    primerBindings.push({ primerId: model.id, name: model.name, annotationId: annotation.id,
      sequence: partition.sequence, primerBindsOn: partition.primerBindsOn,
      coordinateConvention: partition.coordinateConvention, provenance: partition.provenance, location: copy(partition.location),
      ...(annotation.oligoFeatures?.length ? { oligoFeatures: copy(annotation.oligoFeatures) } : {}) });
    return { ...copy(annotation), bases: partition.sequence, primerId: model.id, primerBindsOn: partition.primerBindsOn };
  });
  if (contentChanged) {
    delete mappedData.ligation;
    if (sameContent(mappedData.duplex, draft.baseSequenceData.duplex)) delete mappedData.duplex;
  }
  writeInPlaceSequenceData(next, outputId, mappedData, { primerBindings });
  if (mappedData.name !== undefined && mappedData.name !== draft.baseSequenceData.name) writeMaterialName(next, outputId, mappedData.name);
  return { project: contentChanged ? markPendingConsumers(next, [outputId]) : next, outputId };
}

const startingSourceTypes = new Set([
  'UploadedFileSource', 'ManuallyTypedSource', 'RepositoryIdSource', 'GenomeCoordinatesSource',
  'NCBISequenceSource', 'BenchlingUrlSource', 'IGEMSource', 'SEVASource', 'AddgeneIdSource',
  'SnapGenePlasmidSource', 'EuroscarfSource', 'WekWikGeneIdSource', 'OpenDNACollectionsSource',
]);

export function detachReferenceSource(source: ValidatedProject['strategy']['sources'][number]) {
  delete source.project_reference;
  source.type = 'ManuallyTypedSource';
}

// References may be staged; confirming the edit still requires detaching them.
export function canStageContentEdit(project: ValidatedProject, targetId: number, independent: boolean) {
  const source = project.strategy.sources.find(item => item.id === targetId);
  return independent || !!source?.project_reference || (!!source && startingSourceTypes.has(source.type ?? '')
    && source.input.length === 0 && !project.replayRecipes?.[targetId]);
}

export function assertContentEditable(project: ValidatedProject, targetId: number, before: Partial<Molecule>, after: Partial<Molecule>,
  { independent = false, staging = false, detachReference = false }: { independent?: boolean; staging?: boolean; detachReference?: boolean } = {}) {
  if (!biologicalContentChanged(before, after)) return false;
  requireCore(canStageContentEdit(project, targetId, independent),
    'OPERATION_PRODUCT_CONTENT_READ_ONLY', 'Edit upstream materials or operation parameters, then explicitly recompute', { targetId });
  if (!staging && !detachReference) {
    const reference = project.strategy.sources.find(item => item.id === targetId)?.project_reference;
    if (reference) {
      const { rooted, relative_path } = reference;
      const locator = { rooted, relative_path };
      const affectedSteps = inputImpact(project, [targetId]);
      throw businessError('REFERENCE_DETACH_REQUIRED', { targetId, locator, affectedSteps }, { affectedSteps });
    }
  }
  return true;
}
