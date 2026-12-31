import type { FileReference, MoleculeRecord, Primer, Project, Source, Strategy } from '@molbench/protocol/schema';
import { businessError, displayId } from '@molbench/protocol/errors';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { PROJECT_REPEATED_FIELDS } from '@molbench/protocol/schema';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { classNameToEndPointMap } from '@molbench/utils/sourceFunctions';
import { assertJson, field, integer, objectRecord, requireCore, type Refine } from './shared.ts';
import { validateSequenceAnnotationGeometry, validateAnnotationGeometry, type IdentifiedMolecule } from './annotationGeometry.ts';
import { annotationList } from './sequenceDataAnnotations.ts';
import { enumerateCurrentPrimerReferences } from './primerReferences.ts';

// Geometry validation checks content and annotation identity without normalizing containers.
type CheckedContent = IdentifiedMolecule;
type ContentCheckedRecord = Refine<{
  [Key in keyof MoleculeRecord]: Key extends 'molecular_content'
    ? CheckedContent | Extract<MoleculeRecord[Key], null | undefined> : MoleculeRecord[Key]
}, { primerBindings: NonNullable<MoleculeRecord['primerBindings']> }>;

type SourceCut = NonNullable<Source['left_edge']>;
export type SourceCutFields = { [Side in 'left_edge' | 'right_edge']?: (SourceCut & {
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
      if (source[key] != null && !primerIds.has(source[key])) throw businessError('DANGLING_PRIMER', {
        id: displayId(source[key]), path: sourcePath + '.' + key,
      }, { path, sourceId: source.id });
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
