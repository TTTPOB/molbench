import { historyImpact } from '@molbench/protocol/deletionImpact';
import { dnaNonEmpty, dna } from '@molbench/utils/sequenceValidation';
import { businessError } from '@molbench/protocol/errors';
import { sessionPreviewMetadata } from '@molbench/protocol/session';
import { Immer, freeze } from 'immer';
import { copy, snapshot, equal, requireCore, CoreError } from './shared.ts';
import { displayLabel } from './historyLabel.ts';
const transactions = new Immer({ autoFreeze: true });
import { createTimeline, makeEntry, appendSteps, requireHistoryConsent, entriesOf, historyEntry,
  entryIndex, stateAt, storedState, storedDraft, referencedState } from './timeline.ts';
import { diffState, applyChange, type Delta } from './changes.ts';
import { validateProject, validateEnvelope, validateDraftShape, validateHistoryEntry, readNativeDocument, type NativeDocumentKind } from './projectEnvelope.ts';
import { createAttachmentRegistry, registerAttachment, validateAttachmentRefs } from './attachmentRegistry.ts';
import type { normalizeAttachment } from './attachmentRegistry.ts';
import { normalizeSequenceData, normalizeEditEvent, readSequenceData, readCanonicalSequenceData, readEditEvent, readCanonicalEditEvent, normalizeEffectiveEdit, applyOperationCandidate, confirmSequenceDraft, assertContentEditable, writeInPlaceSequenceData } from './editAdapter.ts';
import { normalizePrimerChange, applyPrimerChange, hasSequenceEdit } from './primerEdits.ts';
import { endGeometry } from '../endState.ts';
import { applyCanonicalSequenceEdit } from '@molbench/utils/canonicalSequenceEdits';
import { projectSequenceData } from '../sequenceProjection.ts';
import { withAnnotationsHidden, visibilityCollections } from './annotationVisibility.ts';
import { annotationList } from './sequenceDataAnnotations.ts';
import { validateAnnotationGeometry } from './annotationGeometry.ts';
import { retainReplayRecipe, pruneReplayRecipes } from './replayProvenance.ts';
import { buildPrimerProposals } from '../primerProposals.ts';
import { isDeferredHistory, resolveNativeHistory, nativeAttachment, nativeStorageWarnings, validateNativeEnvelope } from './nativeStorage.ts';
import { initialProjectPrimerSettings } from './projectConstruction.ts';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { inputImpact, requireInputImpactConsent } from './inputImpact.ts';
import { biologicalContentChanged, downstreamIds, retainInputBaseline } from './projectTarget.ts';
import { materialContentDirty } from './materialStatus.ts';


import type { Attachment, EditStep, Entry, Molecule, Revision, Source } from '@molbench/protocol/schema';
import type { ValidatedProject, ValidatedState, ValidatedDraft, ValidatedEntry, ValidatedHistory } from './projectEnvelope.ts';
import type { EditEventInput } from './editAdapter.ts';
import type { IdentifiedMolecule as CheckedContent } from './annotationGeometry.ts';

export function draftPreviewCandidate({ candidateId, targetId, outputId, draftVersion, project, affectedSteps = [] }: {
  candidateId: string; targetId: number; outputId: ReturnType<typeof confirmSequenceDraft>['outputId']; draftVersion: number;
  project: ValidatedProject; affectedSteps?: ReturnType<typeof inputImpact>;
}) {
  const candidate = { kind: 'draft', candidateId, targetId, outputId, draftVersion, project, affectedSteps } satisfies { kind: 'draft' } & Record<string, unknown>;
  return candidate;
}
export function openProjectPreviewCandidate({ candidateId, envelope }: { candidateId: string; envelope?: unknown }) {
  const candidate = { kind: 'open-project', candidateId, envelope } satisfies { kind: 'open-project' } & Record<string, unknown>;
  return candidate;
}
export function newProjectPreviewCandidate({ candidateId, envelope }: { candidateId: string; envelope?: unknown }) {
  const candidate = { kind: 'new-project', candidateId, envelope } satisfies { kind: 'new-project' } & Record<string, unknown>;
  return candidate;
}
type ProducedCandidate = Awaited<ReturnType<typeof import('../executeOperation.ts').computeOperationCandidates>>['candidates'][number]
 | Extract<Awaited<ReturnType<typeof import('../operations/operationTask.ts').prepareOperationTask>>, { status: 'ready' }>['candidates'][number]
 | ReturnType<typeof import('../operations/projectChanges.ts').prepareProjectChange>
  | Awaited<ReturnType<typeof import('./referenceChanges.ts').prepareAddProjectReference>>
  | Awaited<ReturnType<typeof import('./referenceChanges.ts').prepareAdoptProjectReference>>
  | ReturnType<typeof import('./referenceChanges.ts').prepareDetachProjectReference>
 | ReturnType<typeof import('../operations/primerLibrary.ts').preparePrimerLibraryChange>
 | ReturnType<typeof import('../operations/materials.ts').prepareMaterialImport>
 | Awaited<ReturnType<typeof import('../operations/selectionMaterial.ts').prepareSelectionMaterial>>
 | ReturnType<typeof import('../operations/verification.ts').prepareVerificationCandidate>
 | ReturnType<typeof import('../operations/verification.ts').prepareRemoveAttachment>
 | ReturnType<typeof import('../execution/commands.ts').operationPreviewCandidate>
 | ReturnType<typeof import('../execution/commands.ts').editPreviewCandidate>
 | ReturnType<typeof import('../execution/commands.ts').replayPreviewCandidate>
 | ReturnType<typeof import('../execution/commands.ts').recomputePreviewCandidate>
 | ReturnType<typeof import('../execution/commands.ts').primerDesignPreviewCandidate>
 | ReturnType<typeof draftPreviewCandidate> | ReturnType<typeof openProjectPreviewCandidate> | ReturnType<typeof newProjectPreviewCandidate>;
type CandidateKeys<U> = U extends unknown ? keyof U : never;
type CandidateValue<U, K> = U extends unknown ? K extends keyof U ? U[K] : never : never;
type CandidateMetadataSources = CheckedCandidate<ProducedCandidate> | Pick<ReturnType<typeof import('../execution/commands.ts').withCandidateHistory>, 'historyImpact'>;
type MaterialCandidate = ReturnType<typeof import('../operations/materials.ts').prepareMaterialImport>;
type MaterialSelection = Pick<MaterialCandidate, 'materialRecords' | 'selectedRecords'>;
type AbsentMaterialSelection = { [K in keyof MaterialSelection]?: undefined };
type IndependentCandidateFields<U> = { [K in keyof U as K extends keyof MaterialSelection ? never : K]?: K extends 'attachments' ? ReturnType<typeof normalizeAttachment>[] : U[K] };
type CandidateMetadata<Kind> = { [K in CandidateKeys<CandidateMetadataSources> as K extends keyof MaterialSelection ? never : K]?: K extends 'attachments' ? ReturnType<typeof normalizeAttachment>[] : K extends 'historyImpact' ? CandidateValue<CandidateMetadataSources, K> : CandidateValue<Extract<CheckedCandidate<ProducedCandidate>, { kind: Kind }>, K> };
type GuardedCandidateKeys<Kind> = 'kind' | (Kind extends 'operation' ? 'source' | 'sequence'
  : Kind extends 'primers' ? CandidateKeys<Extract<ProducedCandidate, { kind: Kind }>>
  : Kind extends 'project' ? 'project'
  : Kind extends 'edit' ? 'targetId' | 'sequenceData' | 'events'
  : Kind extends 'draft' ? 'targetId' | 'draftVersion' | 'project'
  : Kind extends 'open-project' | 'new-project' ? 'envelope' : never);
type IdentifiedCandidate<U> = U extends { kind: infer Kind }
  ? IndependentCandidateFields<U> & Pick<U, Extract<GuardedCandidateKeys<Kind>, keyof U>> & Omit<CandidateMetadata<Kind>, keyof U> & { candidateId: string } & Record<string, unknown>
    & (U extends MaterialSelection ? MaterialSelection & Pick<MaterialCandidate, 'warnings'> : AbsentMaterialSelection) : never;
type OperationComputation = Awaited<ReturnType<typeof import('../executeOperation.ts').computeOperationCandidates>>;
type OperationSource = Extract<OperationComputation['candidates'][number], { kind: 'operation' }>['source'];
type ProducedRequest = OperationComputation['request'] | ReturnType<typeof import('../operations/materialRequests.ts').buildMaterialRequest>['requestDescriptor'];
type RequestCandidate<U, CandidateSource = Partial<Source>> = U extends { kind: 'operation' }
  ? { [K in keyof U]: K extends 'source' ? CandidateSource : U[K] }
  : U extends { kind: 'edit' }
    ? { [K in keyof U]: K extends 'sequenceData' | 'baseSequenceData' ? Partial<Molecule> : K extends 'events' ? EditEventInput[] : U[K] } : U;
type CheckedCandidate<U> = U extends { kind: 'edit' }
  ? { [K in keyof U]: K extends 'sequenceData' ? ReturnType<typeof replayEdits>['sequenceData'] : K extends 'baseSequenceData' ? ReturnType<typeof normalizeSequenceData> : K extends 'events' ? ReturnType<typeof replayEdits>['events'] : U[K] }
  : U extends { kind: 'project' | 'primers' | 'draft' }
  ? { [K in keyof U]: K extends 'project' ? ValidatedProject : U[K] }
  : U extends { kind: 'open-project' | 'new-project' }
    ? { [K in keyof U]: K extends 'envelope' ? import('./nativeStorage.ts').NativeEnvelope : U[K] } : U;
type IncomingCandidate = IdentifiedCandidate<RequestCandidate<ProducedCandidate>>;
type StoredCandidate = IdentifiedCandidate<CheckedCandidate<RequestCandidate<ProducedCandidate>>>;
export type BaseState = ReturnType<typeof baseState>;
type PreviewFields<Basis = BaseState> = Partial<Omit<ReturnType<typeof import('../execution/commands.ts').operationPreview>, 'candidates' | 'raw' | 'request' | 'baseState' | 'method' | 'label' | 'inputs'>> & {
  baseState: Basis; method?: unknown; label?: unknown;
  inputs?: OperationComputation['inputs'] | ReturnType<typeof import('../integrationOperations.ts').buildPrimerDesign>['templates']
    | Partial<{ [Key in keyof Pick<ReturnType<typeof import('../sequenceOperations.ts').prepareSequenceEdit>, 'sequenceData' | 'baseSequenceData'>]: Parameters<typeof normalizeSequenceData>[0] }> & Record<string, unknown>;
} & Record<string, unknown>;
type PreviewCandidates<Minimal, Requested> = { request?: undefined; candidates: Minimal[] }
  | { request: ProducedRequest; candidates: Requested[] };
type RequestedCandidate = IdentifiedCandidate<CheckedCandidate<RequestCandidate<ProducedCandidate, OperationSource>>>;
type PreviewInput = PreviewFields & PreviewCandidates<StoredCandidate, RequestedCandidate>;
type PreviewSubmission = PreviewFields<Revision> & PreviewCandidates<IncomingCandidate, IdentifiedCandidate<RequestCandidate<ProducedCandidate, OperationSource>>>;
type MetadataPreviewInput = ReturnType<typeof sessionPreviewMetadata<PreviewInput>>;
type StoredPreview = ReturnType<typeof computingPreview> | ReturnType<typeof readyPreview> | ReturnType<typeof stalePreview>;
export type Candidate = ReturnType<typeof publicCandidate>;
export type Preview = NonNullable<ReturnType<typeof publicPreview>>;
function computingPreview(preview: PreviewInput | MetadataPreviewInput) {
  return { ...preview, status: 'computing' as const };
}
function readyPreview(preview: PreviewInput) {
  const ready = { ...preview, status: 'ready' } satisfies { status: 'ready' } & Record<string, unknown>;
  return ready;
}
function stalePreview(preview: PreviewInput | MetadataPreviewInput, reason: string) {
  const stale = { ...preview, status: 'stale', invalidatedBy: reason } satisfies { status: 'stale' } & Record<string, unknown>;
  return stale;
}
const publicAttachment = <Input extends Attachment>(attachment: Input) => nativeAttachment(attachment);
type PreviewMetadataAttachment = NonNullable<MetadataPreviewInput['candidates'][number]['attachments']>[number]
  | NonNullable<MetadataPreviewInput['candidates'][number]['envelope']>['attachments'][number];
type PreviewAttachment = Attachment | PreviewMetadataAttachment;
const publicMetadataAttachment = (attachment: PreviewMetadataAttachment) => structuredClone(attachment);
const publicPreviewAttachment = (attachment: PreviewAttachment) => 'bytes' in attachment && attachment.bytes instanceof Uint8Array
  ? publicAttachment({ ...attachment, bytes: attachment.bytes }) : publicMetadataAttachment(attachment);
const attachmentSummary = ({ bytes: _bytes, nativeSegment: _segment, ...metadata }: Partial<Attachment>) => metadata;
const publicEnvelope = (envelope: import('./nativeStorage.ts').NativeEnvelope | NonNullable<MetadataPreviewInput['candidates'][number]['envelope']>) => isDeferredHistory(envelope.history) ? { ...envelope,
  history: { cursor: envelope.history.cursor, limit: envelope.history.limit, trimmedCount: envelope.history.trimmedCount,
    entries: envelope.history.entries, baseline: { entry: envelope.history.baseline.entry } },
  attachments: envelope.attachments.map(attachmentSummary) }
  : { ...envelope, attachments: envelope.attachments.map(publicPreviewAttachment) };
const publicCandidate = (candidate: StoredCandidate | MetadataPreviewInput['candidates'][number]) => {
  const attachments = candidate.attachments ? { attachments: candidate.attachments.map(publicPreviewAttachment) } : {};
  if (candidate.envelope) return { ...candidate, ...attachments, envelope: publicEnvelope(candidate.envelope) };
  return { ...candidate, ...attachments };
};
const publicPreview = (preview: StoredPreview | null) => preview && { ...preview, candidates: preview.candidates.map(publicCandidate) };

type ControllerDraft = ValidatedDraft & { baseProject?: ValidatedProject };
export type TaskPreparationSelection = Pick<Extract<Awaited<ReturnType<typeof import('../operations/operationTask.ts').prepareOperationTask>>, { status: 'selection_required' }>, 'inputIndex' | 'candidates' | 'warnings'>;
export type TaskDraft = { method: string; targetSourceId: number | null; inputIds: number[]; parameters: Record<string, unknown> & { preparationSelection?: TaskPreparationSelection }; previewId: string | null };
function readTaskDraft(value: unknown): TaskDraft | null {
  if (value == null) return null;
  const task = readCanonicalDto('TaskDraft', value);
  requireCore(typeof task.method === 'string' && (task.targetSourceId === null || Number.isSafeInteger(task.targetSourceId))
    && Array.isArray(task.inputIds) && task.inputIds.every(Number.isSafeInteger)
    && commandFields(task.parameters), 'INVALID_COMMAND', 'Task draft needs method, target, input references and parameters');
  return { method: task.method, targetSourceId: task.targetSourceId as number | null, inputIds: task.inputIds, parameters: task.parameters, previewId: task.previewId ?? null };
}
type RuntimeHistory = import('./nativeStorage.ts').NativeEnvelope['history'];
type DocumentEnvelope = import('./nativeStorage.ts').NativeEnvelope & { document?: ReturnType<typeof readNativeDocument> };
function withReadDocument(envelope: import('./nativeStorage.ts').NativeEnvelope): DocumentEnvelope {
  const { document, ...native } = envelope;
  if (!Object.hasOwn(envelope, 'document')) return native;
  if (document === undefined) readCanonicalDto('Document', document);
  return { ...native, document: readNativeDocument(document) };
}
type PendingStep = { entry: ValidatedEntry; change: Delta<ValidatedState> & NonNullable<Entry['change']>; inverse: Delta<ValidatedState> & NonNullable<Entry['inverse']> };
type PersistentEnvelope<History extends RuntimeHistory = RuntimeHistory> = DocumentEnvelope & { history: History; recovery?: undefined };
type Runtime = {
  envelope: PersistentEnvelope; project: ValidatedProject; history: RuntimeHistory; cursorState: ValidatedState;
  attachments: ReturnType<typeof createAttachmentRegistry>;
  draft: ControllerDraft | null; draftBase: { project: ValidatedProject; cursor: number; dirty: boolean } | null;
  taskDraft: TaskDraft | null; descriptionDraft: string | null; pending: PendingStep[]; pendingCursor: number; preview: StoredPreview | null;
  revision: number; draftVersion: number; stateEpoch: number; contentVersion: number; dirty: boolean; savedRevision: number | null;
  savedBaseState: Revision | null; savedHistoryEntryId: string | null; savedMaterialState: ValidatedState | null; serial: number; boundary: boolean;
};
type ActionMetadata = { actor?: string; title?: string; allowTrim?: boolean; allowTruncate?: boolean; boundary?: boolean };
const commandFields = (value: unknown): value is Record<string, unknown> => value !== null && (typeof value === 'object' || typeof value === 'function');
type CandidateCommand = ActionMetadata & { confirmAffectedSteps?: boolean; detachReference?: boolean; baseState?: Revision | null; candidateId?: string; targetId?: number; envelope?: unknown; baseSequenceData?: Partial<Molecule> };
type ApplicableCandidate = Extract<StoredCandidate, { kind: 'operation' | 'project' | 'primers' }>;
function defaultApplyCandidate(candidate: ApplicableCandidate, project: ValidatedProject) {
  return candidate.kind === 'primers' || candidate.kind === 'project'
    ? { project: copy(candidate.project), outputId: candidate.outputId ?? null } : applyOperationCandidate(project, candidate);
}
type ControllerOptions = { project?: unknown; envelope?: unknown; recovery?: unknown; transientPreview?: ReturnType<typeof captureRuntimeRecovery>['recovery']['preview']; snapshotPreview?: StoredPreview | null; historyLimit?: number; now?: () => number;
  applyCandidate?: (candidate: ApplicableCandidate, project: ValidatedProject, preview?: StoredPreview | null) => ReturnType<typeof defaultApplyCandidate> };

function captureRuntimeRecovery(runtime: Runtime, includePreview: boolean) {
  const recovery = { version: 1, taskDraft: runtime.taskDraft ? { ...runtime.taskDraft, previewId: includePreview ? runtime.taskDraft.previewId : null } : null, descriptionDraft: runtime.descriptionDraft, draft: runtime.draft ? storedDraft(runtime.draft) : null,
    draftBase: runtime.draftBase, pending: runtime.pending, pendingCursor: runtime.pendingCursor,
    revision: runtime.revision, draftVersion: runtime.draftVersion, stateEpoch: runtime.stateEpoch, contentVersion: runtime.contentVersion,
    dirty: runtime.dirty, savedRevision: runtime.savedRevision, savedBaseState: runtime.savedBaseState, savedHistoryEntryId: runtime.savedHistoryEntryId,
    savedMaterialState: runtime.savedMaterialState,
    serial: runtime.serial, boundary: runtime.boundary, baseState: baseState(runtime),
    ...(includePreview ? { preview: runtime.preview } : {}) };
  return freeze({ ...runtime.envelope, project: runtime.project, history: runtime.history,
    attachments: Object.values(runtime.attachments), recovery }, true);
}


function replayEdits(baseline: Partial<Molecule>, inputs: unknown) {
  requireCore(Array.isArray(inputs) && inputs.length > 0, 'INVALID_EDIT', 'A fine step needs nonempty ordered primitive events');
  let sequenceData: ReturnType<typeof applyCanonicalSequenceEdit>['sequenceData'] = normalizeSequenceData(snapshot(baseline));
  const events = [];
  for (const input of inputs) {
    requireCore(typeof input?.kind === 'string' && input.events === undefined, 'INVALID_EDIT', 'Each edit needs one primitive kind without nested events');
    if (input.kind === 'annotations') {
      for (const values of [input.add, input.update]) if (Array.isArray(values)) {
        for (const annotation of values) validateAnnotationGeometry(annotation, { length: sequenceData.sequence.length, circular: sequenceData.circular === true });
      }
    }
    const replay = applyCanonicalSequenceEdit(sequenceData, readEditEvent(input), { mode: 'replay' });
    sequenceData = replay.sequenceData;
    events.push(replay.event);
  }
  return { sequenceData, events };
}

type PreviewContext = Pick<Runtime, 'project' | 'draft'> & { baseState: BaseState; documentKind: NativeDocumentKind };
type ReadySubmission = PreviewSubmission & { status: 'ready' };
function validatePreviewPayload(preview: ReadySubmission | ReturnType<typeof readyPreview>, context: PreviewContext): ReturnType<typeof readyPreview>;
function validatePreviewPayload(preview: StoredPreview | null, context: PreviewContext): StoredPreview | null;
function validatePreviewPayload(preview: ReadySubmission | StoredPreview | null, context: PreviewContext) {
  if (preview === null) return null;
  requireCore(preview.status === 'computing' || preview.status === 'ready' || preview.status === 'stale', 'INVALID_PREVIEW', 'Unsupported preview status');
  if (preview.status !== 'stale' && !equal(preview.baseState, context.baseState)) throw businessError('STALE_PREVIEW');
  if (preview.status === 'computing') {
    requireCore(Array.isArray(preview.candidates) && preview.candidates.length === 0, 'INVALID_PREVIEW', 'Computing preview cannot have candidates');
    return computingPreview(copy(preview));
  }
  requireCore(Array.isArray(preview.candidates), 'INVALID_PREVIEW', 'Preview must include a candidate array');
  const candidateIds = new Set();
  for (const candidate of preview.candidates) {
    requireCore(typeof candidate.candidateId === 'string' && candidate.candidateId.length && !candidateIds.has(candidate.candidateId),
      'INVALID_CANDIDATE_ID', 'Every candidate needs a stable unique candidateId');
    const kind = candidate.kind === undefined ? 'operation' : candidate.kind;
    requireCore(['operation', 'primers', 'edit', 'project', 'draft', 'open-project', 'new-project'].includes(kind), 'INVALID_CANDIDATE_KIND', `Unsupported candidate kind ${kind}`);
    if (preview.status === 'stale') {
      if (candidate.kind === 'project' || candidate.kind === 'primers' || candidate.kind === 'draft') validateProject(candidate.project);
      if (candidate.kind === 'open-project' || candidate.kind === 'new-project') validateProject(commandFields(candidate.envelope) ? candidate.envelope.project : undefined);
      candidateIds.add(candidate.candidateId);
      continue;
    }
    if (kind === 'draft') {
      requireActiveDraft(context.draft, candidate.targetId);
      if (!(candidate.draftVersion === context.baseState.draftVersion)) throw businessError('STALE_PREVIEW');
      validateProject(candidate.project, 'draft candidate.project', { documentKind: context.documentKind });
    } else if (kind === 'open-project' || kind === 'new-project') {
      noDraft(context);
      validateNativeEnvelope(candidate.envelope);
    } else if (kind === 'operation') {
      requireCore(candidate.source && candidate.sequence, 'INVALID_CANDIDATE', `Candidate ${candidate.candidateId} needs its complete backend source/sequence pair`);
    } else if (kind === 'project') {
      requireCore(candidate.project, 'INVALID_PROJECT_CANDIDATE', `Candidate ${candidate.candidateId} needs the complete proposed project`);
      validateProject(candidate.project, `candidate ${candidate.candidateId}.project`, { documentKind: context.documentKind });
    } else if (kind === 'primers') {
      requireCore(Array.isArray(candidate.primers) && candidate.primers.length > 0
        && candidate.primers.every((primer) => typeof primer.sequence === 'string' && dnaNonEmpty.test(primer.sequence)),
      'INVALID_PRIMER_CANDIDATE', `Candidate ${candidate.candidateId} needs a nonempty array of complete DNA primers`);
      requireCore(candidate.project, 'INVALID_PRIMER_CANDIDATE', `Candidate ${candidate.candidateId} needs the complete proposed project`);
      validateProject(candidate.project, `candidate ${candidate.candidateId}.project`, { documentKind: context.documentKind });
    } else {
      requireCore(candidate.event === undefined && Array.isArray(candidate.events) && candidate.events.length > 0
        && candidate.events.every(event => typeof event?.kind === 'string' && event.events === undefined),
      'INVALID_EDIT', 'An edit candidate needs ordered primitive events');
      requireCore(context.project.strategy.sequences.some((sequence) => sequence.id === candidate.targetId),
        'MISSING_TARGET', `Edit candidate ${candidate.candidateId} target ${candidate.targetId} is missing`);
      requireCore(candidate.sequenceData && typeof candidate.sequenceData.sequence === 'string'
        && dna.test(candidate.sequenceData.sequence),
      'INVALID_EDIT_CANDIDATE', `Candidate ${candidate.candidateId} needs complete valid edited OVE sequenceData`);
      if (candidate.kind === 'edit') assertContentEditable(context.project, candidate.targetId,
        candidate.baseSequenceData ?? projectSequenceData(context.project, candidate.targetId), candidate.sequenceData,
        { independent: context.documentKind === 'molecule', detachReference: candidate.detachReference });
    }
    candidateIds.add(candidate.candidateId);
  }

  if (preview.status === 'stale') {
    requireCore(typeof preview.invalidatedBy === 'string', 'INVALID_PREVIEW', 'Stale preview needs its invalidation reason');
    return stalePreview(copy(preview), preview.invalidatedBy);
  }
  const copied = copy(preview);
  const normalized = { ...copied, candidates: copied.candidates.map((candidate) => candidate.kind === 'edit' ? {
    ...candidate, sequenceData: readCanonicalSequenceData(candidate.sequenceData),
    ...(candidate.baseSequenceData ? { baseSequenceData: readCanonicalSequenceData(candidate.baseSequenceData) } : {}),
    events: candidate.events.map(event => readCanonicalEditEvent(event)),
  } : candidate) };
  const inputs = normalized.inputs;
  if (commandFields(inputs)) for (const field of ['sequenceData', 'baseSequenceData']) {
    if (inputs[field]) inputs[field] = readCanonicalSequenceData(inputs[field]);
  }

  return readyPreview(normalized as PreviewInput);
}

function emptyProject(): ValidatedProject {
  return { strategy: { sources: [], sequences: [], primers: [], files: [], sourcesWithHiddenAncestors: [], description: '',
    globalPrimerSettings: initialProjectPrimerSettings() },
    attachmentRefs: [], primerDesigns: [], pendingRecompute: [], keptCurrentVersion: [], materialFiles: [], keepInputBaselines: [] };
}
function recoveryCounter(value: unknown, field: string) {
  requireCore(typeof value === 'number' && Number.isInteger(value) && value >= 0, 'INVALID_RECOVERY', 'Invalid recovery counter: ' + field);
  return value;
}

function recoveryBoolean(value: unknown, field: string) {
  requireCore(typeof value === 'boolean', 'INVALID_RECOVERY', 'Invalid recovery flag: ' + field);
  return value;
}

function recoveryRevision(value: unknown, field: string) {
  requireCore(commandFields(value) && typeof value === 'object' && !Array.isArray(value), 'INVALID_RECOVERY', 'Invalid recovery revision: ' + field);
  return { ...value, revision: recoveryCounter(value.revision, field + '.revision'), cursor: recoveryCounter(value.cursor, field + '.cursor'),
    draftVersion: recoveryCounter(value.draftVersion, field + '.draftVersion'), stateEpoch: recoveryCounter(value.stateEpoch, field + '.stateEpoch') };
}

function recoveryMetadata(state: Record<string, unknown>) {
  requireCore(state.descriptionDraft === null || typeof state.descriptionDraft === 'string', 'INVALID_RECOVERY', 'Invalid recovered description');
  requireCore(state.savedHistoryEntryId === null || typeof state.savedHistoryEntryId === 'string', 'INVALID_RECOVERY', 'Invalid recovered save position');
  return { revision: recoveryCounter(state.revision, 'revision'), draftVersion: recoveryCounter(state.draftVersion, 'draftVersion'),
    stateEpoch: recoveryCounter(state.stateEpoch, 'stateEpoch'), contentVersion: recoveryCounter(state.contentVersion, 'contentVersion'), serial: recoveryCounter(state.serial, 'serial'),
    dirty: recoveryBoolean(state.dirty, 'dirty'), boundary: recoveryBoolean(state.boundary, 'boundary'), descriptionDraft: state.descriptionDraft,
    savedRevision: state.savedRevision === null ? null : recoveryCounter(state.savedRevision, 'savedRevision'),
    savedBaseState: state.savedBaseState === null ? null : recoveryRevision(state.savedBaseState, 'savedBaseState'), savedHistoryEntryId: state.savedHistoryEntryId };
}

function recoveryDraftBase(value: unknown, documentKind: NativeDocumentKind) {
  requireCore(value === null || (commandFields(value) && typeof value === 'object' && !Array.isArray(value)), 'INVALID_RECOVERY', 'Invalid recovered draft baseline');
  return value === null ? null : { ...value, project: validateProject(value.project, 'recovery.draftBase.project', { documentKind }), cursor: recoveryCounter(value.cursor, 'draftBase.cursor'),
    dirty: recoveryBoolean(value.dirty, 'draftBase.dirty') };
}

function hydrate({ project = emptyProject(), envelope, recovery, transientPreview, snapshotPreview, historyLimit = 100 }: ControllerOptions, timestamp: number): Runtime {
  requireCore(!commandFields(envelope) || !envelope.recovery, 'SESSION_SNAPSHOT', 'Restore browser snapshots with createCollabController({ recovery })');
  envelope = recovery || envelope;
  const preview = transientPreview;
  // Transient candidates may carry attachment bytes; they are not native envelope JSON.
  let initial: import('./nativeStorage.ts').NativeEnvelope;
  let resume: Record<string, unknown> | undefined;
  if (recovery) {
    requireCore(commandFields(recovery) && commandFields(recovery.recovery) && recovery.recovery.version === 1, 'INVALID_RECOVERY', 'Unsupported or incomplete controller recovery state');
    const metadata = recovery.recovery;
    const persistent = { ...metadata };
    Reflect.deleteProperty(persistent, 'preview');
    const input = { ...recovery, recovery: persistent };
    const cloned = copy({ ...validateNativeEnvelope(input), recovery: persistent });
    resume = cloned.recovery;
    initial = cloned;
  } else if (envelope) initial = copy(validateNativeEnvelope(envelope));
  else {
    const checkedProject = validateProject(project, 'project', { documentKind: 'project' });
    initial = { schemaVersion: 1, project: copy(checkedProject),
      history: createTimeline(checkedProject, { limit: historyLimit, timestamp }), attachments: [] };
  }
  const { recovery: _recovery, ...persistentEnvelope } = withReadDocument(initial);
  const cursorState = isDeferredHistory(initial.history) ? initial.history.currentState : stateAt(initial.history, initial.history.cursor);
  // A saved cursor may point at a retained editable overlay, without new pending edits.
  const restored: Runtime = { envelope: persistentEnvelope, project: initial.project, history: initial.history, cursorState,
    attachments: createAttachmentRegistry(initial.attachments), taskDraft: null, draft: null, draftBase: null, descriptionDraft: null,
    pending: [], pendingCursor: -1, preview: null, revision: 0, draftVersion: 0, stateEpoch: 0, contentVersion: 0,
    dirty: false, savedRevision: null, savedBaseState: null, savedHistoryEntryId: historyEntry(initial.history, initial.history.cursor).id,
    savedMaterialState: cursorState, serial: 1 + initial.history.entries.length, boundary: true };
  if (!resume) {
    if (cursorState.draft) {
      const history = isDeferredHistory(restored.history) ? resolveNativeHistory(initial) : restored.history;
      restored.history = history;
      const draft = restoreDraft(restored, history.cursor, cursorState.draft, history);
      restored.draft = draft;
      const cursor = entryIndex(history, draft.originEntryId);
      restored.draftBase = { project: draft.baseProject, cursor, dirty: !atSavedCursor(restored, cursor) };
    }
    return restored;
  }
  Object.assign(restored, recoveryMetadata(resume));
  if (resume.savedMaterialState !== undefined) {
    if (resume.savedMaterialState === null) restored.savedMaterialState = null;
    else {
      const saved = readCanonicalDto('State', resume.savedMaterialState);
      const project = validateProject(saved.project, 'recovery.savedMaterialState.project', { documentKind: restored.envelope.document?.kind ?? 'project' });
      restored.savedMaterialState = { ...saved, project,
        draft: saved.draft ? validateDraftShape(saved.draft, project, 'recovery.savedMaterialState.draft') : null };
    }
  } else {
    // Existing journals predate this retained baseline; recover the actual saved entry when available.
    const history = isDeferredHistory(initial.history) ? resolveNativeHistory(initial) : initial.history;
    const savedIndex = entryIndex(history, restored.savedHistoryEntryId);
    restored.savedMaterialState = savedIndex < 0 ? null : stateAt(history, savedIndex);
  }
  restored.taskDraft = readTaskDraft(resume.taskDraft);
  // Transient session clones may retain a ready or stale preview without re-accepting it.
  restored.preview = preview ? copy(preview) : null;
  const pendingCursor = resume.pendingCursor;
  requireCore(Array.isArray(resume.pending) && typeof pendingCursor === 'number' && Number.isInteger(pendingCursor) && pendingCursor >= -1 && pendingCursor < resume.pending.length, 'INVALID_RECOVERY', 'Invalid pending recovery cursor');
  const pendingInputs: unknown[] = resume.pending;
  requireCore(resume.draft === null || (resume.draft && typeof resume.draft === 'object' && !Array.isArray(resume.draft)), 'INVALID_RECOVERY', 'Invalid recovered draft');
  restored.pendingCursor = pendingCursor;
  restored.draftBase = recoveryDraftBase(resume.draftBase, restored.envelope.document?.kind ?? 'project');
  if (resume.draft || pendingInputs.length) {
    if (isDeferredHistory(restored.history)) {
      restored.history = resolveNativeHistory({ ...initial, history: restored.history });
      restored.cursorState = stateAt(restored.history, restored.history.cursor);
    }
    const pending = pendingInputs.map((step, index) => {
      requireCore(commandFields(step), 'INVALID_RECOVERY', 'Invalid pending recovery step: ' + index);
      return { ...step, change: step.change, inverse: step.inverse, entry: validateHistoryEntry(step.entry, 'recovery.pending[' + index + '].entry') };
    });
    const history = { ...restored.history, entries: [...restored.history.entries.slice(0, restored.history.cursor), ...pending.map(step => ({ ...step.entry, change: step.change, inverse: step.inverse }))],
      checkpoints: restored.history.checkpoints.filter(point => point.index <= restored.history.cursor), cursor: restored.history.cursor + pendingCursor + 1 };
    const checked = validateEnvelope({ ...initial, history }).history;
    const from = restored.history.cursor;
    restored.pending = pending.map((step, index) => ({ ...step,
      entry: { ...readCanonicalDto('Entry', step.entry), id: step.entry.id, timestamp: step.entry.timestamp },
      change: checked.entries[from + index].change, inverse: checked.entries[from + index].inverse }));
    requireCore(resume.draft && restored.draftBase, 'INVALID_RECOVERY', 'Pending recovery edits need their draft and baseline');
    const draft = validateDraftShape(resume.draft, restored.draftBase.project, 'recovery.draft');
    restored.draft = { ...restoreDraft(restored, history.cursor, draft, restored.history), baseProject: restored.draftBase.project };
  }
  requireCore(equal(baseState(restored), resume.baseState), 'INVALID_RECOVERY', 'Recovery baseState does not match the retained cursor');
  if (restored.draftBase && atSavedCursor(restored, restored.draftBase.cursor)) restored.draftBase.dirty = false;
  if (!requiresDraftResolution(restored) && atSavedCursor(restored, restored.history.cursor)) restored.dirty = false;
  if (snapshotPreview !== undefined) restored.preview = validatePreviewPayload(snapshotPreview, { project: restored.project, draft: restored.draft, baseState: baseState(restored), documentKind: restored.envelope.document?.kind ?? 'project' });
  return restored;
}

function previousLiveState(runtime: Runtime) {
  // Pending fine steps are diffed against their retained cursor state.
  if (runtime.pending.length && runtime.pendingCursor >= 0) {
    return pendingState(runtime, runtime.history.cursor + runtime.pendingCursor + 1);
  }
  return runtime.cursorState;
}

function stepChange(runtime: Runtime, index: number, history: ValidatedHistory) {
  const committed = runtime.history.cursor;
  return !runtime.pending.length || index <= committed
    ? history.entries[index - 1].change
    : runtime.pending[index - committed - 1].change;
}

function visibleState(runtime: Runtime, index: number, history: ValidatedHistory) {
  if (!runtime.pending.length || index <= history.cursor) return stateAt(history, index);
  return pendingState(runtime, index);
}

function pendingState(runtime: Runtime, index: number) {
  const committed = runtime.history.cursor;
  let state = runtime.cursorState;
  for (let cursor = committed + 1; cursor <= index; cursor += 1) state = applyChange(state, runtime.pending[cursor - committed - 1].change);
  return freeze(state, true);
}

function restoreDraft(runtime: Runtime, index: number, draft: ValidatedDraft, history: ValidatedHistory) {
  const originIndex = entryIndex(runtime.history, draft.originEntryId);
  requireCore(originIndex >= 0, 'MISSING_DRAFT_BASELINE', `Draft baseline ${draft.originEntryId} is no longer retained`);
  const events = (draft.events || []).map(summary => ({ ...summary }));
  requireCore(events.length === index - originIndex, 'INVALID_DRAFT_HISTORY',
    'Draft fine steps do not match the retained change log', { events: events.length, steps: index - originIndex });
  let state = visibleState(runtime, originIndex, history);
  const baseProject = state.project;
  let before = draft.historyBaseSequenceData ?? draft.baseSequenceData;
  for (let cursor = originIndex + 1; cursor <= index; cursor += 1) {
    state = applyChange(state, stepChange(runtime, cursor, history));
    requireCore(state.draft, 'INVALID_DRAFT_HISTORY', 'Draft fine steps need their retained editing state');
    const after = state.draft.sequenceData;
    events[cursor - originIndex - 1] = { ...events[cursor - originIndex - 1], before, after };
    before = after;
  }
  return { ...draft, baseProject, events, sequenceData: before };
}

function visibleEntries(runtime: Runtime) {
  const committed = entriesOf(runtime.history);
  if (!runtime.pending.length) return committed;
  // Pending steps replace the redo future; all of them stay addressable while
  // the cursor points at the current one.
  return [...committed.slice(0, runtime.history.cursor + 1), ...runtime.pending.map(step => step.entry)];
}

/** @param {{ revision: number, history: { cursor: number }, pending: readonly unknown[], pendingCursor: number, draftVersion: number, stateEpoch: number }} runtime */
function baseState(runtime: Pick<Runtime, 'revision' | 'history' | 'pending' | 'pendingCursor' | 'draftVersion' | 'stateEpoch'>) {
  /** @satisfies {Pick<import('@molbench/protocol/schema').Revision, 'revision' | 'cursor' | 'draftVersion' | 'stateEpoch'>} */
  const state = { revision: runtime.revision, cursor: runtime.history.cursor + (runtime.pending.length ? runtime.pendingCursor + 1 : 0),
    draftVersion: runtime.draftVersion, stateEpoch: runtime.stateEpoch };
  return state;
}

function invalidate(runtime: Runtime, reason: string, { draft = false } = {}) {
  runtime.stateEpoch += 1;
  if (runtime.taskDraft) runtime.taskDraft.previewId = null;
  if (draft) runtime.draftVersion += 1;
  if (runtime.preview) runtime.preview = stalePreview(runtime.preview, reason);
}

function requiresDraftResolution(runtime: Runtime) {
  // Retained overlays remain history navigation until a new content step exists.
  return !!runtime.draft && (runtime.pending.length > 0 || !runtime.cursorState.draft);
}

function noDraft(runtime: Pick<Runtime, 'draft'>) {
  if (runtime.draft) throw businessError('DRAFT_ACTIVE', {}, { actor: runtime.draft?.actor, targetId: runtime.draft?.targetId });
}

function requireActiveDraft(draft: Runtime['draft'], targetId: unknown): asserts draft is ControllerDraft {
  if (!draft) throw businessError('NO_DRAFT');
  if (!(targetId === undefined || targetId === draft.targetId)) throw businessError('DRAFT_TARGET_MISMATCH', {}, { targetId: draft.targetId, requestedTargetId: targetId });
}

function nextId(runtime: Runtime) {
  const used = new Set([...entriesOf(runtime.history), ...runtime.pending.map(step => step.entry)].map(entry => entry.id));
  let id;
  do { id = `step-${runtime.serial++}`; } while (used.has(id));
  return id;
}

function entryFor(runtime: Runtime, options: Pick<Parameters<typeof makeEntry>[0], 'title' | 'system_title' | 'actor' | 'targetId' | 'hasDraft' | 'boundary'>, timestamp: number) {
  const previous = runtime.pending[runtime.pendingCursor]?.entry ?? historyEntry(runtime.history, runtime.history.cursor);
  return makeEntry({ id: nextId(runtime), timestamp, previous, boundary: runtime.boundary, ...options });
}

function discardDraft(runtime: Runtime, history: ValidatedHistory) {
  const baseline = runtime.draftBase;
  requireCore(baseline, 'DANGLING_DRAFT_BASELINE', 'Active draft needs its retained project baseline');
  runtime.project = baseline.project;
  runtime.history.cursor = baseline.cursor;
  runtime.cursorState = stateAt(history, baseline.cursor);
  runtime.dirty = baseline.dirty;
  runtime.draft = null;
  runtime.draftBase = null;
  runtime.pending = [];
  runtime.pendingCursor = -1;
  runtime.boundary = true;
  invalidate(runtime, 'cancelDraft', { draft: true });
}

// Materialize from the frozen base runtime, then assign into the Immer draft:
// reading history through a draft would leak draft proxies into retained states.
function atSavedCursor(runtime: Runtime, cursor: number) {
  // Entry identity survives cursor shifts after trimming, but not a replacement redo branch.
  return runtime.savedHistoryEntryId != null && historyEntry(runtime.history, cursor)?.id === runtime.savedHistoryEntryId;
}

function dirtyAtCursor(runtime: Runtime, cursor: number) {
  if (atSavedCursor(runtime, cursor)) return false;
  if (runtime.draftBase?.cursor === cursor) return runtime.draftBase.dirty;
  return cursor !== runtime.history.cursor || runtime.dirty;
}

function activateState(next: Runtime, from: Runtime, index: number, history: ValidatedHistory) {
  const stored = visibleState(from, index, history);
  next.project = stored.project;
  const restoredDraft = stored.draft ? restoreDraft(from, index, stored.draft, history) : null;
  next.draft = restoredDraft;
  if (restoredDraft) {
    const originIndex = entryIndex(from.history, restoredDraft.originEntryId);
    const cursor = originIndex >= 0 ? originIndex : from.history.cursor;
    next.draftBase = { project: restoredDraft.baseProject, cursor, dirty: dirtyAtCursor(from, cursor) };
  } else next.draftBase = null;
  // cursorState always tracks the committed cursor state; only a pending target
  // leaves the committed cursor untouched.
  const pendingTarget = from.pending.length > 0 && index > from.history.cursor;
  next.cursorState = pendingTarget ? from.cursorState : stored;
  next.boundary = true;
  next.dirty = requiresDraftResolution(next) || dirtyAtCursor(from, index);
  invalidate(next, 'jump', { draft: true });
}

function historyConsent<Command extends object>(runtime: Runtime, command: Command) {
  // Navigation does not invalidate a backup of the entire retained timeline.
  // Only controller-acknowledged saves count, never a caller's consent flag.
  return { ...command, redoSaved: runtime.savedRevision === runtime.revision };
}

function retainedOperation(preview: StoredPreview | null, candidate: StoredCandidate) {
  const sourceType = candidate.source?.type ?? candidate.imported?.[0]?.source?.type;
  return { candidateId: candidate.candidateId, kind: candidate.kind ?? 'operation',
    ...(preview?.method ? { method: preview.method } : {}),
    ...(sourceType ? { sourceType } : {}),
    ...(preview?.previewId !== undefined ? { previewId: preview.previewId } : {}),
    ...(preview?.baseState !== undefined ? { previewBaseState: copy(preview.baseState) } : {}) };
}

function changedProducts(runtime: Runtime, next: Pick<Runtime, 'project'>) {
  const previous = runtime.project.strategy.sequences;
  const products = next.project.strategy.sequences
    .filter(sequence => sequence.type === 'TextFileSequence'
      && !previous.some(item => item.id === sequence.id && equal(item.molecular_content, sequence.molecular_content)))
    .map(sequence => sequence.id);
  return products.length ? products : undefined;
}

function summaryOf(event: EditStep) {
  const { before: _before, after: _after, checks: _checks, ...summary } = event;
  return summary;
}

function effectiveDraftContent(runtime: Runtime) {
  const draft = runtime.draft;
  if (!draft || equal(draft.sequenceData, draft.baseSequenceData) && !draft.primerChanges.length) return null;
  return { targetId: draft.targetId, sequenceData: draft.sequenceData, primerChanges: draft.primerChanges };
}

function sameContent(before: Runtime, after: Runtime) {
  return (before.project === after.project || equal(before.project, after.project))
    && (before.draft === after.draft || equal(effectiveDraftContent(before), effectiveDraftContent(after)));
}

function runtimeSnapshot(runtime: Runtime) {
  const committed = entriesOf(runtime.history);
  const visible = visibleEntries(runtime);
  const warnings = nativeStorageWarnings(runtime.attachments);
  // Entry metadata is frozen and shared; only the internal change/inverse are hidden.
  const publicEntry = ({ change: _change, inverse: _inverse, ...metadata }: ValidatedEntry) => metadata;
  const cursor = runtime.history.cursor + (runtime.pending.length ? runtime.pendingCursor + 1 : 0);
  const needsResolution = requiresDraftResolution(runtime);
  const history = { entries: visible.map(publicEntry), cursor,
    canUndo: cursor > (needsResolution ? runtime.history.cursor : 0),
    canRedo: cursor < visible.length - 1 && (!needsResolution || runtime.pending.length > 0),
    requiresDraftResolution: needsResolution,
    limit: runtime.history.limit, trimmedCount: runtime.history.trimmedCount,
    earliest: committed[0] ? { id: committed[0].id, title: displayLabel(committed[0], runtime.project), timestamp: committed[0].timestamp } : null };
  return freeze({ project: runtime.project, history, taskDraft: runtime.taskDraft, draft: runtime.draft, descriptionDraft: runtime.descriptionDraft, preview: publicPreview(runtime.preview),
    baseState: baseState(runtime), dirty: runtime.dirty || runtime.descriptionDraft !== null, savedRevision: runtime.savedRevision, savedBaseState: runtime.savedBaseState, savedHistoryEntryId: runtime.savedHistoryEntryId, warnings }, true);
  }

export function createCollabController(options: ControllerOptions = {}) {
  const now = options.now || (() => Date.now());
  return controllerFromRuntime(freeze(hydrate(options, now()), true), now, options.applyCandidate || defaultApplyCandidate);
}

/** Branches share an owned immutable runtime; every write still uses the same COW transaction. */
function controllerFromRuntime(initial: Runtime, now: () => number, applyCandidate: NonNullable<ControllerOptions['applyCandidate']>) {
  let runtime = initial;
  let publishedSnapshot: ReturnType<typeof runtimeSnapshot> | null = null;
  let candidateSerial = 0;
  const listeners = new Set<(state: ReturnType<typeof runtimeSnapshot>) => void>();

  // Binary I/O cannot be frozen like JSON objects. Share all metadata and isolate
  // only the byte buffers exposed by staged attachment/open-project candidates.
  function getState() {
    if (publishedSnapshot) return publishedSnapshot;
    return publishedSnapshot = runtimeSnapshot(runtime);
  }

  function publish(next: Runtime) {
    runtime = next;
    publishedSnapshot = null;
    const snapshot = getState();
    // Listener failures must not turn an already-applied command into a failed transaction.
    for (const listener of listeners) {
      try { listener(snapshot); }
      catch (error) { console.error('Collaboration projection listener failed', error); }
    }
    return snapshot;
  }

  function prepareHistory(history = runtime.history): ValidatedHistory {
    if (!isDeferredHistory(history)) return history;
    const resolved = resolveNativeHistory({ ...runtime.envelope, project: runtime.project, history, attachments: Object.values(runtime.attachments) });
    runtime = freeze({ ...runtime, history: resolved, cursorState: stateAt(resolved, resolved.cursor) }, true);
    publishedSnapshot = null;
    return resolved;
  }

  function transact(operation: (next: Runtime, beforeState: ValidatedState) => void) {
    const beforeState = storedState(previousLiveState(runtime));
    let next = transactions.produce<Runtime, Runtime>(runtime, draft => {
      operation(draft, beforeState);
      if (draft.descriptionDraft === (draft.project.strategy.description ?? '')) draft.descriptionDraft = null;
      validateProject(draft.project, 'project', { documentKind: draft.envelope.document?.kind ?? 'project' });
      validateAttachmentRefs(draft.project, draft.attachments);
    });
    if (next === runtime) return getState();
    // Epochs also track preview/task lifecycle. This version tracks actual content only.
    const contentVersion = runtime.contentVersion + (sameContent(runtime, next) ? 0 : 1);
    if (next.contentVersion !== contentVersion) next = transactions.produce(next, draft => { draft.contentVersion = contentVersion; });
    return publish(next);
  }

  function dispatch(command: unknown) {
    requireCore(commandFields(command) && typeof command.type === 'string', 'INVALID_COMMAND', 'Command needs a type');
    const commandActor = command.actor, title = command.title;
    requireCore(commandActor === undefined || typeof commandActor === 'string', 'INVALID_COMMAND', 'actor must be text');
    requireCore(title === undefined || typeof title === 'string', 'INVALID_COMMAND', 'title must be text');
    const actor = commandActor || 'human';
    const commandType = command.type;
    if (['updateTaskDraft', 'discardTaskDraft', 'discardPreview', 'setDescriptionDraft', 'cancelDescriptionDraft'].includes(command.type)) {
      return transact(next => {
        now();
        switch (command.type) {
          case 'updateTaskDraft': {
            const previous = next.taskDraft;
            const targetSourceId = command.targetSourceId === undefined ? previous?.targetSourceId ?? null : command.targetSourceId;
            requireCore(targetSourceId === null || next.project.strategy.sources.some(source => source.id === targetSourceId), 'STEP_NOT_FOUND', 'Task target must exist');
            requireCore(!previous || previous.targetSourceId === targetSourceId, 'TASK_DRAFT_ACTIVE', 'Abandon or confirm the current task before changing its target');
            const method = command.method ?? previous?.method ?? '';
            const retained = { ...(previous?.method === method ? previous.parameters : {}) };
            delete retained.preparationSelection;
            const task = readTaskDraft({ method, targetSourceId,
              inputIds: command.inputIds ?? previous?.inputIds ?? [], parameters: { ...retained, ...(commandFields(command.parameters) ? command.parameters : {}),
                ...(commandFields(command.parameters) && commandFields(command.parameters.formValues) ? { formValues: { ...(commandFields(retained.formValues) ? retained.formValues : {}), ...command.parameters.formValues } } : {}) }, previewId: null });
            requireCore(task && task.inputIds.every(id => next.project.strategy.sequences.some(sequence => sequence.id === id) || next.project.strategy.primers.some(primer => primer.id === id)), 'INPUT_SEQUENCE_NOT_FOUND', 'Task inputs must reference existing entities');
            if (commandFields(command.parameters)) for (const [key, value] of Object.entries(command.parameters)) {
              if (value === null) delete task.parameters[key];
            }
            if (previous && Array.isArray(task.parameters.inputPreparations)) {
              const prior = Array.isArray(previous.parameters.inputPreparations) ? previous.parameters.inputPreparations : [];
              task.parameters.inputPreparations = task.parameters.inputPreparations.map(preparation => {
                if (!commandFields(preparation)) return preparation;
                const old = prior.find(item => commandFields(item) && item.inputIndex === preparation.inputIndex);
                if (!commandFields(old)) return preparation;
                const { candidateIndex: _oldChoice, ...oldParameters } = old;
                const { candidateIndex: _choice, ...newParameters } = preparation;
                const index = typeof preparation.inputIndex === 'number' ? preparation.inputIndex : -1;
                return previous.inputIds[index] !== task.inputIds[index] || !equal(oldParameters, newParameters) ? newParameters : preparation;
              });
            }
            if (equal(previous && { ...previous, previewId: null }, task)) break;
            next.taskDraft = task;
            next.preview = null;
            invalidate(next, command.type);
            break;
          }
          case 'discardTaskDraft': {
            if (!next.taskDraft) break;
            next.taskDraft = null;
            next.preview = null;
            invalidate(next, command.type);
            break;
          }
          case 'setDescriptionDraft':
          case 'cancelDescriptionDraft': {
            let text: string | null;
            if (command.type === 'cancelDescriptionDraft') text = null;
            else {
              const description = command.description;
              requireCore(typeof description === 'string', 'INVALID_PROJECT_DESCRIPTION', 'Description input must be text');
              text = description;
            }
            const value = text === (next.project.strategy.description ?? '') ? null : text;
            if (next.descriptionDraft !== value) {
              next.descriptionDraft = value;
              invalidate(next, command.type);
            }
            break;
          }
          case 'discardPreview': {
            next.preview = null;
            // Cancel both the visible result and any computation bound to the previous epoch.
            invalidate(next, 'discardPreview');
            break;
          }
        }
      });
    }
    const history = prepareHistory();
    return transact((next, beforeState) => {
      const timestamp = now();
      switch (command.type) {
        case 'beginDraft': {
          noDraft(next);
          const target = next.project.strategy.sequences.find(sequence => sequence.id === command.targetId);
          if (!target) throw businessError('MISSING_TARGET', { v0: command.targetId });
          requireCore(commandFields(command.sequenceData) && typeof command.sequenceData.sequence === 'string',
            'INVALID_EDIT', 'beginDraft needs complete OVE sequenceData');
          const sequenceData = readSequenceData(command.sequenceData);
          next.draftBase = { project: snapshot(next.project), cursor: next.history.cursor, dirty: next.dirty };
          next.draft = { targetId: target.id, actor, startedAt: timestamp,
            originEntryId: historyEntry(next.history, next.history.cursor).id,
            baseSequenceData: sequenceData, sequenceData, events: [], primerChanges: [], explicitPrimerWindows: [], templateVersion: 0 };
          next.boundary = true;
          invalidate(next, 'beginDraft', { draft: true });
          break;
        }
        case 'setAnnotationsHidden': {
          if (next.draft) requireActiveDraft(next.draft, command.targetId);
          const baseline = next.draft?.sequenceData || readSequenceData(command.baseSequenceData);
          requireCore(baseline, 'INVALID_EDIT_BASELINE', 'Annotation visibility needs the target sequence data');
          const after = withAnnotationsHidden(baseline, command.annotationIds, command.hidden);
          // The preceding visibility parser validated the nonempty, unique scalar ID array.
          const ids = new Set((command.annotationIds as import('@molbench/protocol/schema').Identifier[]).map(String));
          const events = visibilityCollections.flatMap(collection => {
            const update = annotationList(after[collection]).filter(annotation => ids.has(String(annotation.id)));
            return update.length ? [normalizeEditEvent({ kind: 'annotations', collection, update })] : [];
          });
          const event = normalizeEffectiveEdit(baseline, after, { type: 'feature', events });
          if (!event) break;
          if (next.draft) {
            requireActiveDraft(next.draft, command.targetId);
            recordDraftStep(next, next.draft, event, actor, timestamp, command, beforeState, commandType);
            break;
          }
          const consent = historyConsent(next, command);
          requireHistoryConsent(next.history, 1, consent);
          writeInPlaceSequenceData(next.project, command.targetId, event.after);
          const afterState = storedState({ project: snapshot(next.project), draft: null });
          // The in-place writer just found this ID in the validated numeric node bank.
          const entry = entryFor(next, { title: event.title, actor, targetId: command.targetId as number, boundary: true }, timestamp);
          appendSteps(prepareHistory(next.history), [{ entry: { ...entry, hasDraft: false, editType: event.type },
            change: diffState(beforeState, afterState, 'State'), inverse: diffState(afterState, beforeState, 'State') }],
          { consent, baseState: beforeState, materializeAt: (index: number) => stateAt(history, index) });
          next.cursorState = afterState;
          next.revision += 1;
          next.boundary = true;
          next.dirty = true;
          invalidate(next, command.type);
          break;
        }
        case 'recordEdit': {
          const baseline = next.draft?.sequenceData || (command.baseSequenceData ? readSequenceData(command.baseSequenceData) : projectSequenceData(next.project, command.targetId));
          if (next.draft) requireActiveDraft(next.draft, command.targetId);
          requireCore(command.sequenceData === undefined && command.event === undefined
            && Array.isArray(command.events) && command.events.length > 0,
          'INVALID_EDIT', 'recordEdit needs a nonempty ordered list of canonical edit events, not an after molecule');
          const { sequenceData, events } = replayEdits(baseline, command.events);
          requireCore(command.observedSequence === undefined || command.observedSequence === sequenceData.sequence,
            'EDIT_RESULT_MISMATCH', 'The observed editor content differs from the authoritative edit result');
          const event = normalizeEffectiveEdit(baseline, sequenceData, { events }, { project: next.project, targetId: command.targetId ?? next.draft?.targetId });
          if (!event) break;
          if (!next.draft) {
            const target = next.project.strategy.sequences.find(sequence => sequence.id === command.targetId);
            if (!target) throw businessError('MISSING_TARGET', { v0: command.targetId });
            const sequenceData = normalizeSequenceData(baseline);
            next.draftBase = { project: snapshot(next.project), cursor: next.history.cursor, dirty: next.dirty };
            next.draft = { targetId: target.id, actor, startedAt: timestamp,
              originEntryId: historyEntry(next.history, next.history.cursor).id,
              baseSequenceData: sequenceData, sequenceData, events: [], primerChanges: [], explicitPrimerWindows: [], templateVersion: 0 };
            next.boundary = true;
          }
          requireActiveDraft(next.draft, command.targetId);
          if (event.before.sequence !== event.after.sequence || !!event.before.circular !== !!event.after.circular
            || !equal(endGeometry(event.before), endGeometry(event.after))) {
            next.draft.templateVersion = (next.draft.templateVersion || 0) + 1;
            next.draft.primerChanges = (next.draft.primerChanges || []).map(change => change.attachmentMode === 'all-hits'
              ? { ...change, bindingSearch: { ...change.bindingSearch, stale: true } }
              : change.bindingSearch ? { ...change, bindingSearch: { ...change.bindingSearch, stale: true } } : change);
            const primers = event.after.primers;
            if (primers) event.after.primers = primers.map(annotation => annotation.bindingSearch ? { ...annotation,
              bindingSearch: { ...annotation.bindingSearch, stale: true } } : annotation);
          }
          recordDraftStep(next, next.draft, event, actor, timestamp, command, beforeState, commandType);
          break;
        }
        case 'recordPrimerEdit': {
          // Open and record atomically: cancelled history consent must not leave an empty draft.
          if (!next.draft && command.baseSequenceData) {
            const target = next.project.strategy.sequences.find(sequence => sequence.id === command.targetId);
            if (!target) throw businessError('MISSING_TARGET', { v0: command.targetId });
            const sequenceData = readSequenceData(command.baseSequenceData);
            next.draftBase = { project: snapshot(next.project), cursor: next.history.cursor, dirty: next.dirty };
            next.draft = { targetId: target.id, actor, startedAt: timestamp,
              originEntryId: historyEntry(next.history, next.history.cursor).id,
              baseSequenceData: sequenceData, sequenceData, events: [], primerChanges: [], explicitPrimerWindows: [], templateVersion: 0 };
            next.boundary = true;
          }
          requireActiveDraft(next.draft, command.targetId);
          const change = normalizePrimerChange(readEditEvent(command.change), next.draft, next.project);
          const beforeChanges = snapshot(next.draft.primerChanges || []);
          const changes = [...beforeChanges];
          const index = changes.findIndex(item => item.editKey === change.editKey);
          if (index < 0) changes.push(change); else changes[index] = change;
          const sequenceData = normalizeSequenceData(applyPrimerChange(next.draft.sequenceData, change, next.project, next.draft.baseSequenceData));
          if (equal(beforeChanges, changes) && equal(next.draft.sequenceData, sequenceData)) break;
          const event = { kind: 'primer', type: 'primer', title: title || 'Edit physical primer', coordinateConvention: '0-based-half-open',
            before: snapshot(next.draft.sequenceData), after: sequenceData, beforePrimerChanges: beforeChanges, afterPrimerChanges: changes } satisfies Extract<EditStep, { kind: 'primer' }>;
          next.draft.primerChanges = changes;
          recordDraftStep(next, next.draft, event, actor, timestamp, command, beforeState, commandType);
          break;
        }
        case 'cancelDraft': {
          requireActiveDraft(next.draft, command.targetId);
          discardDraft(next, history);
          break;
        }
        case 'jump': {
          if (!(typeof command.cursor === 'number' && Number.isInteger(command.cursor) && command.cursor >= 0 && command.cursor < visibleEntries(next).length)) throw businessError('INVALID_HISTORY_CURSOR', { v0: command.cursor });
          if (next.pending.length && command.cursor === next.history.cursor && next.draft) {
            if (runtime.cursorState.draft) activateState(next, runtime, command.cursor, history);
            else {
              next.draft.sequenceData = next.draft.baseSequenceData;
              next.draft.events = [];
              next.draft.primerChanges = [];
            }
            next.pendingCursor = -1;
            requireCore(next.draftBase, 'DANGLING_DRAFT_BASELINE', 'Active draft needs its retained project baseline');
            next.dirty = dirtyAtCursor(runtime, command.cursor);
            next.boundary = true;
            invalidate(next, 'jumpDraft', { draft: true });
            break;
          }
          if (next.pending.length && command.cursor > next.history.cursor) {
            next.pendingCursor = command.cursor - next.history.cursor - 1;
            activateState(next, runtime, command.cursor, history);
            break;
          }
          if (requiresDraftResolution(runtime)) {
            if (!command.discardDraft) throw businessError('DRAFT_RESOLUTION_REQUIRED');
            discardDraft(next, history);
          }
          next.history.cursor = command.cursor;
          activateState(next, runtime, command.cursor, history);
          break;
        }
        default: throw new CoreError('UNKNOWN_COMMAND', `Unsupported command ${commandType}`);
      }
    });
  }

  function acknowledgeSaved({ baseState: savedBaseState, historyEntryId, materialState }: { baseState: Revision; historyEntryId: string; materialState?: ValidatedState }) {
    const revision = savedBaseState?.revision;
    requireCore(typeof revision === 'number' && Number.isInteger(revision) && typeof historyEntryId === 'string',
      'INVALID_SAVE_RECEIPT', 'A save receipt needs its exported baseState and history entry');
    const savedIndex = visibleEntries(runtime).findIndex(entry => entry.id === historyEntryId);
    const savedContent = materialState ?? (savedIndex >= 0 ? getStateAt(savedIndex) : null);
    return transact(next => {
      next.savedMaterialState = savedContent ? storedState(savedContent) : null;
      next.savedRevision = revision;
      next.savedBaseState = copy(savedBaseState);
      next.savedHistoryEntryId = historyEntryId;
      next.dirty = visibleEntries(next)[baseState(next).cursor]?.id !== historyEntryId;
      if (next.draftBase) next.draftBase.dirty = !atSavedCursor(next, next.draftBase.cursor);
    });
  }

  function recordDraftStep(next: Runtime, draft: ControllerDraft, event: NonNullable<ReturnType<typeof normalizeEffectiveEdit>> | (Extract<EditStep, { kind: 'primer' }> & { type: string; before: CheckedContent; after: CheckedContent }), actor: string, timestamp: number, command: Record<string, unknown>, beforeState: ValidatedState, commandType: string) {
    requireHistoryConsent(next.history, 0, historyConsent(next, { ...command, allowTrim: true }));
    if (!(next.pendingCursor === next.pending.length - 1 || command.allowTruncate)) {
      const futureCount = next.pending.length - 1 - next.pendingCursor;
      throw businessError('REDO_TRUNCATION_REQUIRED', { v0: futureCount, futureCount, saveRequired: false, requiredConsent: ['allowTruncate'] });
    }
    next.pending = next.pending.slice(0, next.pendingCursor + 1);
    assertContentEditable(next.project, draft.targetId, draft.baseSequenceData, event.after,
      { independent: next.envelope.document?.kind === 'molecule', staging: true });
    draft.sequenceData = event.after;
    // Live events keep OVE before/after for confirm-time primer preservation;
    // stored states strip them (timeline.storedDraft) and checks are derived.
    draft.events.push({ ...event, actor, timestamp });
    const afterState = storedState({ project: snapshot(next.project), draft: snapshot(draft) });
    const entry = entryFor(next, { title: event.title, actor, targetId: draft.targetId }, timestamp);
    next.pending.push({ entry: { ...entry, hasDraft: true, editType: event.type },
      change: diffState(beforeState, afterState, 'State'), inverse: diffState(afterState, beforeState, 'State') });
    next.pendingCursor = next.pending.length - 1;
    next.boundary = false;
    next.dirty = true;
    invalidate(next, commandType, { draft: true });
  }

  function beginPreview(preview: Pick<PreviewInput, 'baseState' | 'method'> & { previewId: string }) {
    const prepared = validatePreviewPayload(computingPreview({ ...preview, candidates: [] }), {
      project: runtime.project, draft: runtime.draft, baseState: baseState(runtime), documentKind: runtime.envelope.document?.kind ?? 'project',
    });
    return transact(next => {
      next.preview = prepared;
      if (next.taskDraft) next.taskDraft.previewId = null;
    });
  }

  function acceptPreview(preview: PreviewSubmission) {
    requireCore(!Array.isArray(preview?.candidates) || !preview.candidates.some(candidate =>
      ['draft', 'open-project', 'new-project'].includes(candidate.kind)),
    'INVALID_CANDIDATE_KIND', 'Use previewDraft, previewOpenProject or previewNewProject for core-prepared candidates');
    return storePreview(preview).state;
  }

  function storePreview(preview: PreviewSubmission) {
    const prepared = validatePreviewPayload({ ...preview, previewId: preview.previewId || crypto.randomUUID(), status: 'ready' }, { project: runtime.project, draft: runtime.draft, baseState: baseState(runtime), documentKind: runtime.envelope.document?.kind ?? 'project' });
    const state = transact((next) => {
      next.preview = prepared;
      if (next.taskDraft) next.taskDraft.previewId = null;
    });
    return { state, preview: prepared };
  }

  function recordTaskPreparationSelection(task: TaskDraft, selection: TaskPreparationSelection) {
    requireCore(equal(runtime.taskDraft && { ...runtime.taskDraft, previewId: null }, { ...task, previewId: null }), 'STALE_PREVIEW', 'Task changed during calculation');
    return transact(next => {
      if (next.taskDraft) { next.taskDraft.previewId = null; next.taskDraft.parameters.preparationSelection = copy(selection); }
      next.preview = null;
    });
  }

  function bindTaskPreview(task: TaskDraft, previewId: string) {
    requireCore(equal(runtime.taskDraft && { ...runtime.taskDraft, previewId: null }, { ...task, previewId: null })
      && runtime.preview?.previewId === previewId, 'STALE_PREVIEW', 'Task changed during calculation');
    return transact(next => { if (next.taskDraft) next.taskDraft.previewId = previewId; });
  }

  function previewDraft(command: CandidateCommand = {}) {
    const currentBase = baseState(runtime);
    if (!(!command.baseState || equal(command.baseState, currentBase))) throw businessError('STALE_PREVIEW');
    requireActiveDraft(runtime.draft, command.targetId);
    const draft = runtime.draft;
    if (!(hasSequenceEdit(draft) || draft.primerChanges?.length)) throw businessError('EMPTY_DRAFT');
    const proposal = buildPrimerProposals(runtime.project.strategy,
      draft.sequenceData, draft.baseSequenceData, draft.primerChanges);
    const derived = hasSequenceEdit(draft) ? proposal : { newPrimers: proposal.newPrimers || [] };
    const { project, outputId } = confirmSequenceDraft(runtime.project, draft, derived, { basisHistoryId: draft.originEntryId, independent: runtime.envelope.document?.kind === 'molecule', detachReference: command.detachReference });
    const candidate = draftPreviewCandidate({
      candidateId: command.candidateId || `draft-${++candidateSerial}`,
      targetId: draft.targetId, outputId, draftVersion: runtime.draftVersion, project,
      affectedSteps: biologicalContentChanged(draft.baseSequenceData, draft.sequenceData) ? inputImpact(runtime.project, [draft.targetId]) : [],
    });
    return storePreview({ baseState: currentBase, method: 'Finalize draft', candidates: [{ ...candidate, historyImpact: historyImpact(getState().history, candidate) }] });
  }

  function previewOpenProject(command: CandidateCommand = {}) {
    noDraft(runtime);
    return storePreview({ baseState: command.baseState || baseState(runtime), method: 'Open project',
      candidates: [openProjectPreviewCandidate({ candidateId: command.candidateId || `open-${++candidateSerial}`, envelope: command.envelope })] }).state;
  }

  function previewNewProject(command: CandidateCommand = {}) {
    noDraft(runtime);
    const project = emptyProject();
    const envelope = { schemaVersion: 1 as const, project,
      history: createTimeline(project, { limit: runtime.history.limit, timestamp: now() }), attachments: [] };
    return storePreview({ baseState: command.baseState || baseState(runtime), method: 'New project',
      candidates: [newProjectPreviewCandidate({ candidateId: command.candidateId || `new-${++candidateSerial}`, envelope })] }).state;
  }

  function selectedCandidate(current: Runtime, command: { candidateId?: unknown; baseState?: unknown }) {
    if (!(current.preview?.status === 'ready' && equal(current.preview.baseState, baseState(current)))) throw businessError('STALE_PREVIEW');
    if (command.baseState) if (!(equal(command.baseState, baseState(current)))) throw businessError('STALE_PREVIEW');
    if (!(typeof command.candidateId === 'string')) throw businessError('CANDIDATE_REQUIRED');
    const index = current.preview.candidates.findIndex((item) => item.candidateId === command.candidateId);
    const candidate = current.preview.candidates[index];
    if (!(candidate)) throw businessError('MISSING_CANDIDATE', { v0: command.candidateId });
    return { candidate, preview: current.preview, index };
  }

  function getCandidateSelection(command: { candidateId?: unknown; baseState?: unknown } = {}) {
    const { index, candidate: selected } = selectedCandidate(runtime, command);
    const preview = getState().preview;
    if (!preview) throw businessError('STALE_PREVIEW');
    return { candidate: preview.candidates[index], preview, copyCandidate: () => copy(selected) };
  }

  function getCandidate(command: { candidateId?: unknown; baseState?: unknown } = {}) {
    return getCandidateSelection(command).candidate;
  }

  function getOpenEnvelope(command: CandidateCommand = {}) {
    const { candidate } = selectedCandidate(runtime, command);
    if (!(candidate.kind === 'open-project')) throw businessError('INVALID_OPEN_CANDIDATE');
    return copy(withReadDocument(candidate.envelope));
  }

  function commitCandidate(command: CandidateCommand = {}) {
    const { candidate, preview, index } = selectedCandidate(runtime, command);
    let outputIds: number[] = [];
    const edit = candidate.kind === 'draft' ? runtime.draft : candidate.kind === 'edit' ? candidate : null;
    if (edit?.baseSequenceData && biologicalContentChanged(edit.baseSequenceData, edit.sequenceData)) {
      requireInputImpactConsent(inputImpact(runtime.project, [edit.targetId]), command.confirmAffectedSteps);
    }
    const changedInputIds = [...(candidate.changedPrimerIds ?? []), ...(candidate.changedInputIds ?? [])];
    if (changedInputIds.length) requireInputImpactConsent(inputImpact(runtime.project, changedInputIds), command.confirmAffectedSteps);
    if (candidate.kind === 'open-project' || candidate.kind === 'new-project') {
      const state = transact(next => {
        noDraft(next);
        const timestamp = now();
        const replacement = hydrate({ envelope: candidate.envelope }, timestamp);
        replacement.revision = next.revision + 1;
        replacement.stateEpoch = next.stateEpoch + 1;
        replacement.draftVersion = next.draftVersion + 1;
        replacement.dirty = candidate.kind === 'new-project';
        if (replacement.dirty) replacement.savedHistoryEntryId = null;
        Object.assign(next, replacement);
      });
      return { state, outputIds };
    }
    const history = prepareHistory();
    const state = transact((next, beforeState) => {
      const isDraft = candidate.kind === 'draft';
      if (isDraft) {
        requireActiveDraft(next.draft, candidate.targetId);
        if (!(candidate.draftVersion === next.draftVersion)) throw businessError('STALE_PREVIEW');
      } else noDraft(next);
      const timestamp = now();
      const isEdit = candidate.kind === 'edit';
      // Read pending steps from the frozen base runtime: reading them through
      // the Immer draft would wrap their stored change values in draft proxies.
      const pendingSteps = isDraft ? runtime.pending.slice(0, runtime.pendingCursor + 1) : [];
      const consent = historyConsent(next, command);
      requireHistoryConsent(next.history, pendingSteps.length + (isEdit ? 2 : 1), consent);
      for (const attachment of candidate.attachments || []) {
        const previous = next.attachments[attachment.id];
        // Realignment candidates include existing reads as raw bytes. Compare
        // their content, not raw bytes against a saved zstd frame.
        if (previous?.nativeSegment && !('nativeSegment' in attachment && attachment.nativeSegment)) next.attachments[attachment.id] = nativeAttachment(snapshot(previous));
        registerAttachment(next.attachments, attachment);
      }
      const actor = command.actor || 'human';
      const steps = [...pendingSteps];
      const replayBase = pendingSteps.length ? storedState(runtime.cursorState) : beforeState;
      let previousStepState = beforeState;
      let outputId = candidate.outputId ?? null;
      let changedSequenceLayer = false;
      if (isDraft) {
        requireActiveDraft(next.draft, candidate.targetId);
        changedSequenceLayer = biologicalContentChanged(next.draft.baseSequenceData, next.draft.sequenceData);
        next.project = copy(candidate.project);
        next.draft = null;
        next.draftBase = null;
        next.pending = [];
        next.pendingCursor = -1;
      } else if (isEdit) {
        const baseline = candidate.baseSequenceData || command.baseSequenceData;
        requireCore(baseline && typeof baseline.sequence === 'string', 'INVALID_EDIT_BASELINE',
          'Edit commit needs the real pre-edit OVE sequenceData in candidate.baseSequenceData or command.baseSequenceData');
        const replay = replayEdits(baseline, candidate.events);
        requireCore(equal(normalizeSequenceData(candidate.sequenceData), normalizeSequenceData(replay.sequenceData)),
          'EDIT_RESULT_MISMATCH', 'The preview content differs from the authoritative edit result');
        const event = normalizeEffectiveEdit(baseline, replay.sequenceData, { events: replay.events }, { project: next.project, targetId: candidate.targetId });
        if (!(event)) throw businessError('EMPTY_EDIT');
        changedSequenceLayer = biologicalContentChanged(event.before, event.after);
        next.draft = { targetId: candidate.targetId, actor, startedAt: timestamp, primerChanges: [], explicitPrimerWindows: [],
          originEntryId: historyEntry(next.history, next.history.cursor).id,
          baseSequenceData: event.before, sequenceData: event.after,
          events: [{ ...summaryOf(event), actor, timestamp }] };
        const editState = storedState({ project: snapshot(next.project), draft: snapshot(next.draft) });
        const editEntry = entryFor(next, { title: event.title, actor, targetId: candidate.targetId, boundary: true }, timestamp);
        steps.push({ entry: { ...editEntry, hasDraft: true, editType: event.type }, change: diffState(beforeState, editState, 'State'), inverse: diffState(editState, beforeState, 'State') });
        previousStepState = editState;
        const result = confirmSequenceDraft(next.project, next.draft, buildPrimerProposals(next.project.strategy, event.after, event.before),
          { basisHistoryId: historyEntry(next.history, next.history.cursor).id, independent: next.envelope.document?.kind === 'molecule', detachReference: candidate.detachReference });
        next.project = result.project; outputId = result.outputId;
        next.draft = null;
      } else {
        // Capture the earliest confirmed input baseline BEFORE the change lands, so the
        // captured anchors name the true old materials and primers each consumer used.
        // downstreamIds resolves both DNA source ids and primer-library ids in one pass;
        // completing a placeholder (outputMode === 'add') also anchors any existing
        // downstream consumer against the pre-fill unfinished state.
        const changedSeedIds = [...new Set([
          ...(candidate.changedInputIds ?? []),
          ...(candidate.changedPrimerIds ?? []),
          ...(candidate.kind === 'operation' && candidate.outputMode === 'add' && candidate.targetSourceId != null
            ? [candidate.targetSourceId] : []),
        ])];
        const affectedConsumers = changedSeedIds.length ? downstreamIds(next.project, changedSeedIds) : [];
        const entryId = historyEntry(next.history, next.history.cursor).id;
        const preChange = affectedConsumers.length ? retainInputBaseline(next.project, changedSeedIds, entryId) : next.project;
        const result = applyCandidate(copy(candidate), preChange, copy(preview));
        requireCore(result?.project && !('then' in result && typeof result.then === 'function'), 'ASYNC_ADAPTER', 'applyCandidate must synchronously return {project, outputId}; calculate before accepting preview.');
        const applied = validateProject(result.project, 'project', { documentKind: next.envelope.document?.kind ?? 'project' });
        // Preserve pre-change baselines for affected consumers when the candidate replaced
        // the project wholesale (reference adoption, primer library change), so the
        // history-backed pre-change anchor wins over any preview-time empty-history record.
        let project = applied;
        if (affectedConsumers.length) {
          const affected = new Set(affectedConsumers);
          const surviving = new Set(applied.strategy.sources.map(source => source.id));
          const bySeq = new Map<number, (typeof applied.keepInputBaselines)[number]>();
          for (const baseline of applied.keepInputBaselines || []) {
            if (baseline.sequenceId != null && surviving.has(baseline.sequenceId)) bySeq.set(baseline.sequenceId, baseline);
          }
          for (const baseline of preChange.keepInputBaselines || []) {
            if (baseline.sequenceId != null && affected.has(baseline.sequenceId) && surviving.has(baseline.sequenceId)) {
              bySeq.set(baseline.sequenceId, baseline);
            }
          }
          const merged: typeof applied = { ...applied, keepInputBaselines: [...bySeq.values()] };
          // Restore the shared-history anchor on live recipes too, so recomputation
          // reads the confirmed pre-change input; existing anchors never move.
          if (merged.replayRecipes) for (const consumer of affectedConsumers) {
            const recipe = merged.replayRecipes[consumer];
            const prior = preChange.replayRecipes?.[consumer];
            if (recipe && prior?.basisHistoryId && !recipe.basisHistoryId) recipe.basisHistoryId = prior.basisHistoryId;
          }
          project = validateProject(merged, 'project', { documentKind: next.envelope.document?.kind ?? 'project' });
        }
        outputId = result.outputId;
        // The adapter names the actual output, including a remapped replacement.
        if (preview.request) retainReplayRecipe(project, preview.candidates[index], preview, { outputId });
        pruneReplayRecipes(project);
        next.project = copy(validateProject(project, 'project', { documentKind: next.envelope.document?.kind ?? 'project' }));
      }
      // Report newly created DNA and explicit in-place DNA production, not history products
      // (which also include annotation-only changes to a GenBank exchange cache).
      const previousIds = new Set(runtime.project.strategy.sequences.filter(sequence => sequence.type === 'TextFileSequence').map(sequence => sequence.id));
      outputIds = next.project.strategy.sequences.filter(sequence => sequence.type === 'TextFileSequence' && !previousIds.has(sequence.id)).map(sequence => sequence.id);
      if (candidate.imported) outputIds = [...candidate.imported].sort((a, b) => a.recordIndex - b.recordIndex).map(record => record.id);
      else if (candidate.outputIds) outputIds = [...candidate.outputIds];
      else if (candidate.steps?.length) outputIds = [...new Set(candidate.steps.map(step => step.outputId))];
      else if (outputId != null && (changedSequenceLayer || !isDraft && !isEdit && candidate.kind !== 'primers') && !outputIds.includes(outputId)) outputIds.push(outputId);
      const afterState = storedState({ project: snapshot(next.project), draft: snapshot(next.draft) });
      const suppliedTitle = command.title ?? (typeof candidate.label === 'string' ? candidate.label : undefined);
      const proposedLabel = candidate.label;
      const system_title = commandFields(proposedLabel) && typeof proposedLabel.code === 'string'
        ? readCanonicalDto('SystemTitle', proposedLabel)
        : { code: 'NATIVE_OPERATION_LABEL', params: { type: ('source' in candidate && candidate.source?.type) || candidate.kind } };
      const label = suppliedTitle !== undefined ? { title: suppliedTitle } : { system_title };
      const entry = entryFor(next, { ...label, actor, targetId: isEdit || isDraft ? candidate.targetId : outputId ?? candidate.targetId, boundary: true }, timestamp);
      const operation = { ...retainedOperation(preview, candidate), outputIds: [...outputIds] };
      const products = changedProducts(runtime, next);
      Object.assign(entry, { operation, ...(products ? { products } : {}) });
      steps.push({ entry: { ...entry, hasDraft: false }, change: diffState(previousStepState, afterState, 'State'),
        inverse: diffState(afterState, previousStepState, 'State') });
      appendSteps(prepareHistory(next.history), steps, { consent, baseState: replayBase,
        materializeAt: (index: number) => stateAt(history, index) });
      next.cursorState = afterState;
      next.revision += 1;
      next.boundary = true;
      next.dirty = true;
      if (next.taskDraft?.previewId === preview.previewId) next.taskDraft = null;
      next.preview = null;
      invalidate(next, 'commitCandidate', { draft: isEdit || isDraft });
    });
    return { state, outputIds };
  }

  function readNativeAttachments<Result>(read: () => Result) {
    const before = nativeStorageWarnings(runtime.attachments);
    try { return read(); }
    finally {
      if (!equal(before, nativeStorageWarnings(runtime.attachments))) publish(runtime);
    }
  }

  // COW references remain immutable; the worker's structured clone isolates buffers.
  // Do not activate/decompress history or validate/replay it on an editing callback.
  function captureRecovery({ includePreview = false } = {}) {
    return captureRuntimeRecovery(runtime, includePreview);
  }

  function assertDescriptionCommitted() {
    if (runtime.descriptionDraft !== null) throw businessError('WORKBENCH_CREATE_RUNTIME_UNCOMMITTED_DESCRIPTION');
  }

  function exportProject(descriptionHistoryCandidateId?: string): PersistentEnvelope<ValidatedHistory> {
    if (descriptionHistoryCandidateId === undefined) assertDescriptionCommitted();
    else {
      const { candidate, preview } = selectedCandidate(runtime, { candidateId: descriptionHistoryCandidateId });
      if (preview.method !== 'previewProjectDetails' || candidate.kind !== 'project' || runtime.descriptionDraft === null
        || candidate.project.strategy.description !== runtime.descriptionDraft || candidate.project.name !== runtime.project.name
        || !equal(candidate.project.strategy.globalPrimerSettings, runtime.project.strategy.globalPrimerSettings)) throw businessError('STALE_PREVIEW');
    }
    if (requiresDraftResolution(runtime)) noDraft(runtime);
    prepareHistory();
    const envelope = { ...copy(runtime.envelope), project: copy(runtime.project), history: copy(runtime.history),
      attachments: readNativeAttachments(() => Object.values(runtime.attachments).map(item => nativeAttachment(item, { preserveCorrupt: true }))) };
    const { document: _document, recovery: _recovery, ...checked } = validateEnvelope(envelope);
    return Object.hasOwn(envelope, 'document') ? { ...checked, document: envelope.document } : checked;
  }

  // Read original evidence during a draft without exporting or mutating the project.
  function getAttachment(id: string) { return runtime.attachments[id] ? readNativeAttachments(() => freeze(publicAttachment(runtime.attachments[id]), true)) : null; }

  // Materialize any retained history state without navigating the editor.
  let materialCache: { project: ValidatedProject; draft: Runtime['draft']; saved: Runtime['savedMaterialState']; values: Map<number, { dirty: boolean; hasDraft: boolean }> } | undefined;
  function materialStatus(sequenceId: number) {
    if (!materialCache || materialCache.project !== runtime.project || materialCache.draft !== runtime.draft || materialCache.saved !== runtime.savedMaterialState) {
      materialCache = { project: runtime.project, draft: runtime.draft, saved: runtime.savedMaterialState, values: new Map() };
    }
    let value = materialCache.values.get(sequenceId);
    if (!value) {
      value = freeze({ dirty: materialContentDirty({ project: runtime.project, draft: runtime.draft }, runtime.savedMaterialState, sequenceId),
        hasDraft: runtime.draft?.targetId === sequenceId });
      materialCache.values.set(sequenceId, value);
    }
    return value;
  }

  function getStateAt(cursor: number) {
    const history = prepareHistory();
    if (!(Number.isInteger(cursor) && cursor >= 0 && cursor < visibleEntries(runtime).length)) throw businessError('INVALID_HISTORY_CURSOR', { v0: cursor });
    const stored = visibleState(runtime, cursor, history);
    return freeze(stored.draft ? { ...stored, draft: restoreDraft(runtime, cursor, stored.draft, history) } : stored, true);
  }

  function getRecomputeBaseline(entryId: string) { return referencedState(prepareHistory(), entryId).project; }

  const methods = { getContentVersion: () => runtime.contentVersion, getRecomputeBaseline, getState, getStateAt, materialStatus, getAttachment, dispatch, beginPreview, acceptPreview, bindTaskPreview, recordTaskPreparationSelection, previewDraft, previewOpenProject, previewNewProject,
    getCandidate, getCandidateSelection, getOpenEnvelope, commitCandidate, exportProject, captureRecovery, acknowledgeSaved, assertDescriptionCommitted,
    subscribe(listener: (state: ReturnType<typeof runtimeSnapshot>) => void) { listeners.add(listener); return () => listeners.delete(listener); } };
  type Controller = typeof methods & { fork(): Controller };
  function fork(): Controller { return controllerFromRuntime(runtime, now, applyCandidate); }
  return { ...methods, fork };
}
