import type { Draft, Entry, Envelope, FileReference, MoleculeRecord, Primer, Project, Source, State, Strategy } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { PROJECT_REPEATED_FIELDS } from '@molbench/protocol/schema';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { classNameToEndPointMap } from '@molbench/utils/sourceFunctions';
import { assertJson, requireCore, sameContent } from './shared.ts';
import { validateSequenceAnnotationGeometry, validateAnnotationGeometry, validateBindingSearchGeometry, validateEditGeometry, type IdentifiedMolecule } from './annotationGeometry.ts';

import { createAttachmentRegistry, validateAttachmentRefs } from './attachmentRegistry.ts';
import { applyChange, type Delta } from './changes.ts';
import { annotationList } from './sequenceDataAnnotations.ts';
import { enumerateCurrentPrimerReferences } from './primerReferences.ts';
import { readPrimerChangeShape, type PrimerChangeShape } from './primerEdits.ts';

export type Refine<T, Fields> = { [Key in keyof T as Key extends keyof Fields ? never : Key]: T[Key] } & Fields;

// Geometry validation checks content and annotation identity without normalizing containers.
type CheckedContent = IdentifiedMolecule;
type ContentCheckedRecord = Refine<{
  [Key in keyof MoleculeRecord]: Key extends 'molecular_content'
    ? CheckedContent | Extract<MoleculeRecord[Key], null | undefined> : MoleculeRecord[Key]
}, { primerBindings: NonNullable<MoleculeRecord['primerBindings']> }>;

type SourceCut = NonNullable<Source['left_edge']>;
type SourceCutFields = { [Side in 'left_edge' | 'right_edge']?: (SourceCut & {
  boundary: NonNullable<SourceCut['boundary']>; overhang: NonNullable<SourceCut['overhang']>;
}) | null };

export function validateSourceCuts<T extends Source>(source: T, path?: string, reject?: () => never): asserts source is T & SourceCutFields;
export function validateSourceCuts(source: unknown, path?: string, reject?: () => never): void;
export function validateSourceCuts(source: unknown, path = 'source', reject: () => never = () => {
  throw businessError('INVALID_PROJECT', {}, { path });
}) {
  if (!source || typeof source !== 'object') reject();
  for (const side of ['left_edge', 'right_edge'] as const) {
    const cut = field(source, side), boundary = field(cut, 'boundary');
    const position = field(boundary, 'position'), overhang = field(cut, 'overhang');
    if (cut != null && (!boundary || !integer(position) || position < 0 || !integer(overhang))) reject();
  }
}

export type ValidatedProject = Refine<Project, { name?: NonNullable<Project['name']>; strategy: Refine<Strategy, {
  sources: Refine<Source, { id: number; input: Refine<NonNullable<Source['input']>[number], { sequence: number }>[] } & SourceCutFields>[];
  sequences: Refine<ContentCheckedRecord, { id: number }>[];
  primers: Refine<Primer, { id: number; name: string; sequence: string }>[];
  files: Refine<FileReference, { file_name: string; attachmentId: string }>[];
}> }>;

export type ValidatedDraft = Refine<Draft, {
  targetId: number; originEntryId: string;
  baseSequenceData: CheckedContent; sequenceData: CheckedContent;
  historyBaseSequenceData?: CheckedContent;
  primerChanges: PrimerChangeShape[];
}>;
export type ValidatedState = Refine<State, { project: ValidatedProject; draft?: ValidatedDraft | null }>;
export type ValidatedEntry = Entry & { id: string; timestamp: number };
export type ValidatedHistory = Refine<Envelope['history'], {
  cursor: number; limit: number;
  baseline: { entry: ValidatedEntry; state: ValidatedState };
  entries: (ValidatedEntry & { change: Delta<ValidatedState> & NonNullable<Entry['change']>; inverse: Delta<ValidatedState> & NonNullable<Entry['inverse']> })[];
  checkpoints: { index: number; state: ValidatedState }[];
  retainedStates: { entryId: string; state: ValidatedState }[];
}>;
export type ValidatedEnvelope = Refine<Envelope, { project: ValidatedProject; schemaVersion: 1; history: ValidatedHistory; document?: unknown; recovery?: unknown }>;

const integer = (value: unknown): value is number => Number.isInteger(value);

export const objectRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
const field = (value: unknown, key: string): unknown => value == null ? undefined : Reflect.get(Object(value), key);
function requireProjectArrays(project: Record<string, unknown>, path: string): asserts project is Record<string, unknown> & Record<typeof PROJECT_REPEATED_FIELDS[number], unknown[]> {
  for (const key of PROJECT_REPEATED_FIELDS) {
    const collectionPath = `${path}.${key}`;
    requireCore(Array.isArray(project[key]), 'INVALID_PROJECT', `${collectionPath} must be an array`, { path: collectionPath });
  }
}
function entityRows(entities: unknown, path: string) {
  requireCore(Array.isArray(entities), 'INVALID_PROJECT', `${path} must be an array`, { path });
  const ids = new Set<number>(), values: unknown[] = entities;
  const rows = values.map(item => {
    const id = field(item, 'id');
    requireCore(integer(id) && id > 0 && !ids.has(id), 'INVALID_ENTITY_ID', `${path} has an invalid or duplicate id ${id}`, { path, id });
    requireCore(objectRecord(item), 'INVALID_ENTITY_ID', `${path} has an invalid or duplicate id ${id}`, { path, id });
    ids.add(id);
    const row: Record<string, unknown> & { id: number } = { ...item, id };
    return row;
  });
  return { ids, rows };
}

export function readNativeDocument(input: unknown) {
  if (input == null) return input;
  requireCore(objectRecord(input) && (input.kind === 'project' || input.kind === 'molecule'), 'ARCHIVE_KIND_MISMATCH', 'Unknown MolBench document kind');
  if (input.kind === 'molecule') requireCore(typeof input.rootMoleculeId === 'number' && Number.isInteger(input.rootMoleculeId) && input.rootMoleculeId > 0,
    'INVALID_MOLECULE_ROOT', 'A molecule file needs its root molecule');
  const document = readCanonicalDto('Document', input);
  return { ...document, kind: input.kind };
}

export type NativeDocumentKind = NonNullable<ReturnType<typeof readNativeDocument>>['kind'];

export function validateProject(project: unknown, path = 'project', { json = true, documentKind }: { json?: boolean; documentKind?: NativeDocumentKind } = {}): ValidatedProject {
  requireCore(objectRecord(project) && project.strategy, 'INVALID_PROJECT', `${path} needs a complete strategy`);
  requireCore(!Object.hasOwn(project, 'name') || (typeof project.name === 'string' && project.name.trim().length > 0),
    'INVALID_PROJECT', `${path}.name must be a nonempty string`, { path: `${path}.name` });
  const strategy = project.strategy;
  requireCore(objectRecord(strategy) && Array.isArray(strategy.primers), 'INVALID_PROJECT', `${path}.strategy.primers must be an array`, { path: `${path}.strategy.primers` });
  requireCore(Array.isArray(strategy.files), 'INVALID_PROJECT', `${path}.strategy.files must be an array`, { path: `${path}.strategy.files` });
  if (documentKind === 'project') requireCore(strategy.globalPrimerSettings != null, 'INVALID_PROJECT',
    `${path}.strategy.globalPrimerSettings is required for a project document`, { path: `${path}.strategy.globalPrimerSettings` });
  requireProjectArrays(project, path);
  if (json) assertJson(project, path);
  const sourceSet = entityRows(strategy.sources, `${path}.strategy.sources`);
  const sequenceSet = entityRows(strategy.sequences, `${path}.strategy.sequences`);
  const primerSet = entityRows(strategy.primers, `${path}.strategy.primers`);
  const sourceIds: ReadonlySet<unknown> = sourceSet.ids;
  const sequenceIds: ReadonlySet<unknown> = sequenceSet.ids;
  const primerIds: ReadonlySet<unknown> = primerSet.ids;
  const sources = sourceSet.rows, sequences = sequenceSet.rows;
  const seenNames = new Set<string>(), clashes = new Set<string>();
  for (const [index, primer] of primerSet.rows.entries()) {
    requireCore(typeof primer.name === 'string' && primer.name.trim().length > 0, 'INVALID_PROJECT',
      `${path}.strategy.primers[${index}].name must be a nonempty string`, { path: `${path}.strategy.primers[${index}].name` });
    requireCore(typeof primer.sequence === 'string' && dnaNonEmpty.test(primer.sequence), 'INVALID_PROJECT',
      `${path}.strategy.primers[${index}].sequence must be nonempty IUPAC DNA`, { path: `${path}.strategy.primers[${index}].sequence` });
    if (sourceIds.has(primer.id) || sequenceIds.has(primer.id)) {
      throw businessError('PROJECT_ID_CONFLICT', { id: primer.id, path: `${path}.strategy.primers[${index}].id` });
    }
    for (const feature of annotationList(primer.oligoFeatures || [])) validateAnnotationGeometry(feature, { length: primer.sequence.length, circular: false });
    const name = primer.name.trim();
    if (seenNames.has(name)) clashes.add(name);
    seenNames.add(name);
  }
  if (clashes.size) throw businessError('PRIMER_NAMES_CLASH', { names: [...clashes].join(', ') });
  requireCore(Array.isArray(strategy.files), 'INVALID_PROJECT', `${path}.strategy.files must be an array`, { path: `${path}.strategy.files` });
  const files: unknown[] = strategy.files;
  for (const [index, file] of files.entries()) {
    const filePath = `${path}.strategy.files[${index}]`;
    requireCore(objectRecord(file) && typeof file.file_name === 'string' && file.file_name.length > 0, 'INVALID_PROJECT',
      `${filePath}.file_name must be a nonempty string`, { path: `${filePath}.file_name` });
    requireCore(typeof file.attachmentId === 'string' && file.attachmentId.length > 0, 'INVALID_PROJECT',
      `${file.file_name} needs an attachmentId`, { path: `${filePath}.attachmentId`, name: file.file_name });
  }
  for (const sequence of sequences) {
    requireCore(Array.isArray(sequence.primerBindings), 'INVALID_PROJECT', `${path}.strategy sequence ${sequence.id} primerBindings must be an array`);
    if (sequence.molecular_content) validateSequenceAnnotationGeometry(sequence.molecular_content, sequence.primerBindings);
    requireCore(sourceIds.has(sequence.id), 'DANGLING_SEQUENCE_SOURCE', `${path}.strategy sequence ${sequence.id} has no source`, { path, sequenceId: sequence.id });
  }
  const checkedSources = sources.map((source, sourceIndex) => {
    const sourcePath = `${path}.strategy.sources[${sourceIndex}]`;
    const isProjectReference = source.type === 'ProjectReferenceSource';
    requireCore(source.type == null || (typeof source.type === 'string' && (Object.hasOwn(classNameToEndPointMap, source.type)
      || source.type === 'NCBISequenceSource' || source.type === 'CollectionSource' || source.type === 'CopySequence' || isProjectReference)), 'INVALID_PROJECT',
    `${sourcePath}.type is not a supported material source`, { path: `${sourcePath}.type` });
    requireCore(isProjectReference === (source.project_reference != null), 'INVALID_PROJECT',
      `${sourcePath}.project_reference must match the material source type`, { path: `${sourcePath}.project_reference` });
    if (isProjectReference) {
      requireCore(Array.isArray(source.input) && source.input.length === 0, 'INVALID_PROJECT',
        `${sourcePath} must be a root`, { path: `${sourcePath}.input` });
      requireCore(sequences.some(sequence => sequence.id === source.id && sequence.type !== 'TemplateSequence' && sequence.molecular_content != null),
        'INVALID_PROJECT', `${sourcePath} needs a local material snapshot`, { path: sourcePath });
    }
    validateSourceCuts(source, `${path}.strategy.sources[${sourceIndex}]`);
    if (source.type === 'CollectionSource') {
      const optionsPath = `${path}.strategy.sources[${sourceIndex}].options`;
      if (!Array.isArray(source.options)) throw businessError('INVALID_COLLECTION_OPTIONS', { sourceId: source.id, path: optionsPath });
      const optionIds = new Set();
      const options: unknown[] = source.options;
      for (const [optionIndex, option] of options.entries()) {
        const optionPath = `${optionsPath}[${optionIndex}].optionId`, optionId = field(option, 'optionId');
        if (typeof optionId !== 'string' || !optionId.length) throw businessError('INVALID_COLLECTION_OPTION_ID', { sourceId: source.id, path: optionPath });
        if (optionIds.has(optionId)) throw businessError('DUPLICATE_COLLECTION_OPTION_ID', { sourceId: source.id, path: optionPath, optionId });
        optionIds.add(optionId);
      }
    }
    requireCore(Array.isArray(source.input), 'INVALID_PROJECT', `Source ${source.id} input must be an array`);
    const inputs: unknown[] = source.input;
    for (const input of inputs) {
      const inputId = field(input, 'sequence');
      requireCore(sequenceIds.has(inputId) || primerIds.has(inputId), 'DANGLING_SOURCE_INPUT', `${path}.strategy source ${source.id} references missing input ${inputId}`, { path, sourceId: source.id, inputId });
    }
    for (const key of ['forward_primer', 'reverse_primer']) {
      if (source[key] != null) requireCore(primerIds.has(source[key]), 'DANGLING_PRIMER', `${path}.strategy source ${source.id} references missing ${key} ${source[key]}`, { path, sourceId: source.id });
    }
    if (source.type === 'OverlapExtensionPCRLigationSource') {
      const paired = (source.forward_primer != null) === (source.reverse_primer != null);
      if (!paired || (source.overlap_pcr != null && source.forward_primer == null)) throw businessError('OVERLAP_PCR_UNSUPPORTED', { reason: 'primer_pair' });
    }
    const checked: Record<string, unknown> & { id: number; input: unknown[] } = { ...source, input: inputs };
    return checked;
  });
  // DNA dependencies form a DAG; primer-bank inputs are physical reagents, not DNA edges.
  const sourcesById = new Map(checkedSources.map(source => [source.id, source]));
  const visited = new Set(), visiting = new Set();
  const visit = (source: typeof checkedSources[number]) => {
    if (visiting.has(source.id)) throw businessError('CYCLIC_STEP_INPUT');
    if (visited.has(source.id)) return;
    visiting.add(source.id);
    for (const edge of source.input) {
      const inputId = field(edge, 'sequence');
      if (sequenceIds.has(inputId)) {
        requireCore(integer(inputId), 'DANGLING_SOURCE_INPUT', `Source ${source.id} needs a valid input id`);
        const inputSource = sourcesById.get(inputId);
        requireCore(inputSource, 'DANGLING_SEQUENCE_SOURCE', `${path}.strategy sequence ${inputId} has no source`, { path, sequenceId: inputId });
        visit(inputSource);
      }
    }
    visiting.delete(source.id); visited.add(source.id);
  };
  for (const source of checkedSources) visit(source);
  // Target identity and result validity are project content; both name node ids.
  if (project.target != null) {
    requireCore(integer(project.target) && project.target > 0 && sourceIds.has(project.target), 'DANGLING_TARGET', `${path}.target references missing step ${project.target}`, { path, target: project.target });
    const targetSequence = sequences.find(sequence => sequence.id === project.target);
    requireCore(targetSequence && targetSequence.type !== 'TemplateSequence', 'TARGET_NOT_COMPLETED', `${path}.target has no confirmed DNA result`, { path, target: project.target });
  }
  if (project.pendingRecompute !== undefined) {
    requireCore(Array.isArray(project.pendingRecompute), 'INVALID_PENDING_RECOMPUTE', `${path}.pendingRecompute must be a list of node ids`, { path });
    const seen = new Set();
    const pendingIds: unknown[] = project.pendingRecompute;
    for (const id of pendingIds) {
      requireCore(integer(id) && id > 0 && sourceIds.has(id) && !seen.has(id), 'INVALID_PENDING_RECOMPUTE', `${path}.pendingRecompute has an invalid or duplicate step ${id}`, { path, id });
      seen.add(id);
    }
  }
  if (project.keptCurrentVersion !== undefined) {
    requireCore(Array.isArray(project.keptCurrentVersion), 'INVALID_PENDING_RECOMPUTE', `${path}.keptCurrentVersion must be a list of node ids`, { path });
    const seenKept = new Set();
    const pendingSet = new Set((project.pendingRecompute || []) as unknown[]);
    const keptIds: unknown[] = project.keptCurrentVersion;
    for (const id of keptIds) {
      requireCore(integer(id) && id > 0 && sourceIds.has(id) && !seenKept.has(id), 'INVALID_PENDING_RECOMPUTE', `${path}.keptCurrentVersion has an invalid or duplicate step ${id}`, { path, id });
      seenKept.add(id);
      requireCore(!pendingSet.has(id), 'INVALID_PENDING_RECOMPUTE', `${path}.step ${id} cannot be pending and explicitly kept at once`, { path, id });
    }
  }
  const recipes = project.replayRecipes || {};
  for (const [id, recipe] of Object.entries(recipes)) {
    const basis = field(recipe, 'basisSequenceIds'), sequenceIdsValue = field(recipe, 'sequenceIds');
    requireCore(Array.isArray(basis), 'INVALID_RECOMPUTE_BASIS', `${path}.replayRecipes[${id}].basisSequenceIds must be an array`);
    if (!basis.length) continue;
    requireCore(sourceIds.has(Number(id)) && Array.isArray(sequenceIdsValue) && basis.length === sequenceIdsValue.length && basis.every(id => integer(id) && id > 0 && (recipe.basisHistoryId || sequenceIds.has(id))), 'INVALID_RECOMPUTE_BASIS', `${path}.replayRecipes[${id}] has missing or misaligned baseline inputs`, { path, sourceId: Number(id) });
  }
  const seenKeepBaselines = new Set<unknown>();
  for (const [index, baseline] of (project.keepInputBaselines || []).entries()) {
    const itemPath = `${path}.keepInputBaselines[${index}]`;
    requireCore(objectRecord(baseline), 'INVALID_RECOMPUTE_BASIS', `${itemPath} must be an object`, { path: itemPath });
    const seqId = field(baseline, 'sequenceId');
    const historyId = field(baseline, 'basisHistoryId');
    const seqBasis = field(baseline, 'basisSequenceIds');
    const primerBasis = field(baseline, 'basisPrimerIds');
    requireCore(integer(seqId) && seqId > 0 && sourceIds.has(seqId) && !seenKeepBaselines.has(seqId),
      'INVALID_RECOMPUTE_BASIS', `${itemPath} has an invalid or duplicate sequenceId`, { path: itemPath });
    seenKeepBaselines.add(seqId);
    requireCore(historyId === undefined || typeof historyId === 'string',
      'INVALID_RECOMPUTE_BASIS', `${itemPath}.basisHistoryId must be a string`, { path: itemPath });
    const hasHistory = typeof historyId === 'string' && historyId.length > 0;
    requireCore(Array.isArray(seqBasis) && seqBasis.every(id => integer(id) && id > 0 && (hasHistory || sourceIds.has(id))),
      'INVALID_RECOMPUTE_BASIS', `${itemPath}.basisSequenceIds has missing or invalid material inputs`, { path: itemPath });
    requireCore(Array.isArray(primerBasis) && primerBasis.every(id => integer(id) && id > 0 && (hasHistory || primerIds.has(id))),
      'INVALID_RECOMPUTE_BASIS', `${itemPath}.basisPrimerIds has missing or invalid primer inputs`, { path: itemPath });
  }
  const canonical = readCanonicalDto('Project', project);
  const validated = canonical as ValidatedProject;
  for (const reference of enumerateCurrentPrimerReferences(validated)) {
    if (!primerIds.has(reference.primerId)) throw businessError('DANGLING_PRIMER', { id: reference.primerId, path: path + '.' + reference.path }, { path: path + '.' + reference.path, primerId: reference.primerId });
  }
  return validated;
}

export function validateDraftShape(draft: unknown, project: ValidatedProject, path: string) {
  const targetId = field(draft, 'targetId');
  requireCore(objectRecord(draft) && project.strategy.sequences.some(sequence => sequence.id === targetId),
    'DANGLING_DRAFT_TARGET', `${path} draft target ${targetId} is missing`);
  requireCore(objectRecord(draft.baseSequenceData) && typeof draft.baseSequenceData.sequence === 'string',
    'INVALID_DRAFT_SNAPSHOT', `${path} needs its base OVE data`);
  requireCore(objectRecord(draft.sequenceData) && typeof draft.sequenceData.sequence === 'string',
    'INVALID_DRAFT_SNAPSHOT', `${path} needs complete edited OVE data`);
  validateSequenceAnnotationGeometry(draft.baseSequenceData, []);
  validateSequenceAnnotationGeometry(draft.sequenceData, [], { templateVersion: draft.templateVersion ?? 0 });
  if (draft.historyBaseSequenceData) validateSequenceAnnotationGeometry(draft.historyBaseSequenceData, []);
  requireCore(Array.isArray(draft.events) && Array.isArray(draft.primerChanges), 'INVALID_DRAFT_SNAPSHOT', `${path} needs event and primer-change lists`);
  requireCore(typeof draft.originEntryId === 'string', 'DANGLING_DRAFT_BASELINE', `${path} references a missing pre-edit history baseline`, { path, originEntryId: draft.originEntryId });
  const primerChangeLists: unknown[][] = [draft.primerChanges];
  const events: unknown[] = draft.events;
  for (const [eventIndex, event] of events.entries()) {
    requireCore(objectRecord(event) && !Array.isArray(event), 'INVALID_DRAFT_EVENT',
      `${path}.events[${eventIndex}] must be an event summary`);
    const primitives = event.events, beforeChanges = event.beforePrimerChanges, afterChanges = event.afterPrimerChanges;
    const sequenceStep = event.kind === 'sequence' && Array.isArray(primitives) && primitives.length > 0
      && beforeChanges === undefined && afterChanges === undefined;
    const primerStep = event.kind === 'primer' && primitives === undefined
      && Array.isArray(beforeChanges) && Array.isArray(afterChanges);
    requireCore(sequenceStep || primerStep, 'INVALID_DRAFT_EVENT', 'A fine step must contain exactly one sequence or primer transaction');
    if (sequenceStep) {
      const primitiveValues: unknown[] = primitives;
      for (const primitive of primitiveValues) {
        requireCore(objectRecord(primitive) && ['splice', 'extract', 'reverseComplement', 'rotate', 'topology', 'annotations', 'ends', 'properties'].some(kind => kind === primitive.kind)
          && primitive.events === undefined, 'INVALID_DRAFT_EVENT', 'A sequence step needs flat primitive events');
        validateEditGeometry(primitive);
        if (typeof primitive.insert === 'object') validateSequenceAnnotationGeometry(primitive.insert, []);
      }
    }
    if (primerStep) primerChangeLists.push(beforeChanges, afterChanges);
    if (event.before) validateSequenceAnnotationGeometry(event.before, []);
    if (event.after) validateSequenceAnnotationGeometry(event.after, []);
  }
  for (const changes of primerChangeLists) for (const input of changes) {
    const change = readPrimerChangeShape(input);
    const features = annotationList(change.oligoFeatures || []);
    if (features.length) {
      requireCore(typeof change.sequence === 'string', 'INVALID_DRAFT_SNAPSHOT', `${path} primer annotations need their oligo sequence`);
      for (const feature of features) validateAnnotationGeometry(feature, { length: change.sequence.length, circular: false });
    }
    if (change.bindingSearch) validateBindingSearchGeometry(change.bindingSearch,
      { length: draft.sequenceData.sequence.length, circular: draft.sequenceData.circular === true }, draft.templateVersion ?? 0);
  }
  requireCore(draft.baseProject === undefined, 'INVALID_DRAFT_SNAPSHOT',
    `${path} must not duplicate the base project; it is derived from the origin entry`);
  return readCanonicalDto('Draft', draft) as ValidatedDraft;
}

function validateDraft(draft: Draft, project: ValidatedProject, index: number, originIndex: number, path: string) {
  const checked = validateDraftShape(draft, project, path);
  requireCore(originIndex >= 0 && (originIndex < index || (originIndex === 0 && index === 0)),
    'DANGLING_DRAFT_BASELINE', `${path} references a missing pre-edit history baseline`, { path, originEntryId: draft.originEntryId });
  requireCore(draft.events.length === index - originIndex, 'INVALID_DRAFT_HISTORY',
    `${path} fine-step events do not match the retained change log`, { path, events: draft.events.length, steps: index - originIndex });
  return checked;
}

export function validateState(input: unknown, registry: import('./attachmentRegistry.ts').AttachmentRegistry, path: string, { index = 0, entryIds, projectJson = true, documentKind }: { index?: number; entryIds?: ReadonlyMap<unknown, number>; projectJson?: boolean; documentKind?: NativeDocumentKind } = {}) {
  const state = readCanonicalDto('State', input);
  requireCore(state && typeof state === 'object', 'INVALID_HISTORY_STATE', `${path} needs a complete state`);
  const project = validateProject(state.project, `${path}.project`, { json: projectJson, documentKind });
  validateAttachmentRefs(project, registry, `${path}.project`);
  const draft = state.draft ?? null;
  requireCore(draft === null || (typeof draft === 'object' && !Array.isArray(draft)),
    'INVALID_DRAFT_SNAPSHOT', `${path}.draft must be null or a draft overlay`);
  if (draft) {
    requireCore(entryIds, 'DANGLING_DRAFT_BASELINE', `${path}.draft needs its retained history entries`);
    const originIndex = entryIds.get(draft.originEntryId);
    validateDraft(draft, project, index, originIndex ?? -1, `${path}.draft`);
  }
  return state as ValidatedState;
}

/** Keep entry diagnostics ahead of structural decoding for native history/header metadata. */
export function validateHistoryEntryTypes(entry: unknown, path: string, wire = false) {
  if (!objectRecord(entry)) return;
  const text = (record: unknown, key: string) => {
    if (!objectRecord(record)) return undefined;
    if (wire && Array.isArray(record.null_fields) && record.null_fields.includes(key)) return null;
    return !wire || Object.hasOwn(record, key) ? record[key] : undefined;
  };
  requireCore(text(entry, 'title') === undefined || text(entry, 'system_title') === undefined,
    'INVALID_HISTORY_ENTRY', path + ' has mutually exclusive display labels');
  for (const [key, value] of [
    ['editType', text(entry, 'editType')], ['operation.method', text(entry.operation, 'method')], ['operation.sourceType', text(entry.operation, 'sourceType')],
  ]) {
    if (!(value === undefined || (typeof value === 'string' && value.trim().length > 0))) throw businessError('INVALID_HISTORY_ENTRY', { path: path + '.' + key, id: entry.id }, { path: path + '.' + key, entryId: entry.id });
  }
}

type CheckedEntryFields = Record<string, unknown> & Pick<ValidatedEntry, 'id' | 'timestamp'>;
export function validateHistoryEntry(entry: Entry | null | undefined, path: string): ValidatedEntry;
export function validateHistoryEntry(entry: unknown, path: string): CheckedEntryFields;
export function validateHistoryEntry(entry: unknown, path: string) {
  requireCore(objectRecord(entry) && !Array.isArray(entry), 'INVALID_HISTORY_ENTRY', `${path} needs entry metadata`);
  requireCore(typeof entry.id === 'string' && entry.id.length, 'INVALID_HISTORY_ENTRY', `${path} needs a stable entry id`);
  requireCore(typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp),
    'INVALID_PROJECT', `${path} needs a finite numeric timestamp`);
  if (entry.operation !== undefined) {
    requireCore(objectRecord(entry.operation)
      && typeof entry.operation.candidateId === 'string' && entry.operation.candidateId.length
      && typeof entry.operation.kind === 'string',
    'INVALID_HISTORY_ENTRY', `${path}.operation needs candidateId and kind`);
  }
  validateHistoryEntryTypes(entry, path);
  if (entry.system_title !== undefined) {
    requireCore(objectRecord(entry.system_title) && typeof entry.system_title.code === 'string' && entry.system_title.code.trim().length > 0
      && (entry.system_title.params === undefined || objectRecord(entry.system_title.params)),
    'INVALID_HISTORY_ENTRY', `${path}.system_title needs code and object params`);
  }
  if (entry.products !== undefined) {
    requireCore(Array.isArray(entry.products) && entry.products.every(id => integer(id) && id > 0),
      'INVALID_HISTORY_ENTRY', `${path}.products must be DNA ids`);
  }
  if (entry.hasDraft !== undefined) {
    requireCore(typeof entry.hasDraft === 'boolean', 'INVALID_HISTORY_ENTRY', `${path}.hasDraft must be boolean`);
  }
  return { ...entry, id: entry.id, timestamp: entry.timestamp };
}

function validateChanges(step: CheckedEntryFields, path: string): asserts step is CheckedEntryFields & { change: { ops: unknown[] }; inverse: { ops: unknown[] } } {
  requireCore(objectRecord(step.change) && Array.isArray(step.change.ops), 'INVALID_HISTORY_CHANGE', `${path} needs a forward change`);
  requireCore(objectRecord(step.inverse) && Array.isArray(step.inverse.ops), 'INVALID_HISTORY_CHANGE', `${path} needs an inverse change`);
}

export function validateEnvelope(envelope: unknown): ValidatedEnvelope {
  requireCore(objectRecord(envelope) && envelope.schemaVersion === 1, 'UNSUPPORTED_SCHEMA', 'Only complete project schemaVersion 1 is supported');
  const documentKind = readNativeDocument(envelope.document)?.kind ?? 'project';
  const project = validateProject(envelope.project, 'project', { documentKind });
  requireCore(Array.isArray(envelope.attachments), 'INVALID_ATTACHMENTS', 'Attachments must be an array');
  const attachmentInput: unknown[] = envelope.attachments;
  const registry = createAttachmentRegistry(attachmentInput);
  validateAttachmentRefs(project, registry);
  const history = envelope.history;
  requireCore(objectRecord(history), 'INVALID_HISTORY', 'History needs a baseline state');
  requireCore(Array.isArray(history.entries), 'INVALID_HISTORY', 'History entries must be an array');
  requireCore(integer(history.cursor) && history.cursor >= 0 && history.cursor <= history.entries.length,
    'INVALID_HISTORY_CURSOR', `History cursor ${history.cursor} is outside retained states`, { cursor: history.cursor });
  requireCore(integer(history.limit) && history.limit > 0, 'INVALID_HISTORY_LIMIT', 'History limit must be positive');
  requireCore(integer(history.trimmedCount || 0) && Number(history.trimmedCount || 0) >= 0,
    'INVALID_HISTORY', 'History trimmedCount must be a non-negative integer');
  requireCore(objectRecord(history.baseline), 'INVALID_HISTORY', 'History needs a baseline state');

  const entryIds = new Map<string, number>();
  const baselineEntry = validateHistoryEntry(history.baseline.entry, 'history.baseline.entry');
  requireCore(baselineEntry.change === undefined && baselineEntry.inverse === undefined,
    'INVALID_HISTORY_ENTRY', 'history.baseline.entry must not carry a change');
  entryIds.set(baselineEntry.id, 0);
  const entries: unknown[] = history.entries;
  for (const [index, step] of entries.entries()) {
    const entry = validateHistoryEntry(step, `history.entries[${index}]`);
    requireCore(!entryIds.has(entry.id), 'INVALID_HISTORY_ENTRY', 'History entries need unique ids');
    entryIds.set(entry.id, index + 1);
  }
  const retainedIds = new Set<string>();
  const retainedValues: unknown[] = Array.isArray(history.retainedStates) ? history.retainedStates : [];
  for (const [index, retained] of retainedValues.entries()) {
    const path = 'history.retainedStates[' + index + ']';
    requireCore(objectRecord(retained) && typeof retained.entryId === 'string' && retained.entryId.length > 0
      && !entryIds.has(retained.entryId) && !retainedIds.has(retained.entryId), 'INVALID_RECOMPUTE_BASIS', 'Pinned history identities must be unique', { path });
    retainedIds.add(retained.entryId);
    requireCore(objectRecord(retained.state) && retained.state.draft == null, 'INVALID_RECOMPUTE_BASIS', 'A pinned input state contains confirmed content only', { path });
    const pinned = validateProject(retained.state.project, path + '.state.project', { documentKind });
    validateAttachmentRefs(pinned, registry);
  }
  const validateInputReferences = (stateProject: ValidatedProject) => {
    for (const recipe of Object.values(stateProject.replayRecipes || {})) if (recipe.basisHistoryId) {
      requireCore(entryIds.has(recipe.basisHistoryId) || retainedIds.has(recipe.basisHistoryId), 'RECOMPUTE_BASELINE_MISSING',
        'A pending recipe references missing confirmed input history', { entryId: recipe.basisHistoryId });
    }
    for (const baseline of stateProject.keepInputBaselines || []) if (baseline.basisHistoryId) {
      requireCore(entryIds.has(baseline.basisHistoryId) || retainedIds.has(baseline.basisHistoryId), 'RECOMPUTE_BASELINE_MISSING',
        'A pending step baseline references missing confirmed input history', { entryId: baseline.basisHistoryId });
    }
  };
  validateInputReferences(project);
  let current = validateState(history.baseline.state, registry, 'history.baseline.state', { entryIds, documentKind });
  validateInputReferences(current.project);

  const checkpoints = new Map<number, ValidatedState>();
  const rawCheckpoints = history.checkpoints || [];
  if (!Array.isArray(rawCheckpoints)) throw new TypeError('history.checkpoints.entries is not a function');
  const checkpointValues: unknown[] = rawCheckpoints;
  for (const [index, checkpoint] of checkpointValues.entries()) {
    const path = `history.checkpoints[${index}]`;
    requireCore(objectRecord(checkpoint) && integer(checkpoint.index) && checkpoint.index > 0
      && checkpoint.index <= history.entries.length && !checkpoints.has(checkpoint.index),
    'INVALID_HISTORY_CHECKPOINT', `${path} has an invalid or duplicate index`, { path });
    const state = validateState(checkpoint.state, registry, `${path}.state`, { index: checkpoint.index, entryIds, documentKind });
    checkpoints.set(checkpoint.index, state);
  }

  for (const [entryIndex, value] of entries.entries()) {
    const index = entryIndex + 1;
    const path = `history.entries[${entryIndex}]`;
    const step = validateHistoryEntry(value, path);
    validateChanges(step, path);
    const previous = current;
    current = validateState(applyChange(current, step.change), registry, `${path}.state`, { index, entryIds, projectJson: false, documentKind });
    validateInputReferences(current.project);
    requireCore(sameContent(applyChange(current, step.inverse), previous),
      'INVALID_HISTORY_CHANGE', `${path} inverse does not restore the previous state`);
    const checkpoint = checkpoints.get(index);
    if (checkpoint) {
      requireCore(sameContent(checkpoint, current), 'INVALID_HISTORY_CHECKPOINT',
        `${path} checkpoint does not match the replayed state`);
    }
  }

  const withoutBytes = { ...envelope, attachments: Object.values(registry).map(({ bytes, ...metadata }) => metadata) };
  assertJson(withoutBytes, 'envelope');
  // Replay, inverse restoration and state validation above establish the history's Delta provenance.
  const checkedHistory = readCanonicalDto('History', history) as ValidatedHistory;
  const attachments = attachmentInput.map(item => registry[String(objectRecord(item) ? item.id : undefined)]);
  return { ...envelope, schemaVersion: 1, project, attachments, history: checkedHistory };
}
