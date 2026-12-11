import { COMMAND_ENVELOPE_KEYS, COMMON_PARAMS, omittedContent, contentValue } from '@molbench/protocol';
import type { Command, ViewportSelection } from '@molbench/protocol';
import { validateSpanShape } from '@molbench/protocol/coordinates';
import { createCollabController } from '../document/controller.ts';
import { createProjectEnvelope, projectForNewDocument } from '../document/projectConstruction.ts';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { businessError } from '@molbench/protocol/errors';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import { prepareProjectChange } from '../operations/projectChanges.ts';
import { preparePrimerLibraryChange, normalizePrimer, validatePrimer } from '../operations/primerLibrary.ts';
import { uniquePrimerName } from '../document/primerEdits.ts';
import { validateProject } from '../document/projectEnvelope.ts';
import { acquireMaterial, buildMaterialRequest } from '../operations/materialRequests.ts';
import { prepareMaterialImport } from '../operations/materials.ts';
import { prepareSelectionMaterial } from '../operations/selectionMaterial.ts';
import { createMoleculeEnvelope } from '../document/moleculeArchive.ts';
import { createTimeline } from '../document/timeline.ts';
import { retainReplayRecipe, isReplayRequest } from '../document/replayProvenance.ts';
import { endGeometry } from '../endState.ts';
import { equal } from '../document/shared.ts';
import { sequenceSummary, inspectSequence } from '../sequenceSummary.ts';
import { prepareSequenceEdit } from '../sequenceOperations.ts';
import { prepareVerification, prepareVerificationCandidate, prepareRemoveAttachment, inspectVerification } from '../operations/verification.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { buildPrimerDesign, coordinateSystem } from '../integrationOperations.ts';
import { primerDesign } from '../builders/index.ts';
import { analyzeTerminalOverlaps, analyzeEditBiology, editCheckRows } from '../biologicalChecks.ts';
import { checkPrimerSet, primerCheckRoutes } from '../primerChecks.ts';
import { computeOperationCandidates, parseOperationCommand } from '../executeOperation.ts';
import { buildRequest } from '../operations/molecularRequests.ts';
import { prepareOperationTask, resolveTaskPrimerDesigns, type OperationTaskCommand } from '../operations/operationTask.ts';
import { linkTaskPrimerPairs } from '../taskPrimerCandidates.ts';
import { replayProject, prepareRecompute, executeReplayRequest } from '../replayProject.ts';
import { createApi } from '../runtime/api.ts';
import { parseSequenceBase64 } from '@molbench/utils/sequenceFiles';
import { isAnalysisCommand, runAnalysisCommand } from './analysisCommands.ts';
import { clone, nextId } from '../runtime/values.ts';
import { OPERATIONS } from '@molbench/protocol/operations';
import { deletionImpact as normalizeDeletionImpact, historyImpact } from '@molbench/protocol/deletionImpact';
import { projectSequenceData, projectMolecule } from '../sequenceProjection.ts';
import { normalizePrimerChange, applyPrimerChange } from '../document/primerEdits.ts';
import { dialogPrimerChange } from '../primerBindingSearch.ts';
import { assertContentEditable } from '../document/editAdapter.ts';
import { inputImpact } from '../document/inputImpact.ts';
import { biologicalContentChanged, downstreamIds, pendingScope } from '../document/projectTarget.ts';
import { withAnnotationsHidden } from '../document/annotationVisibility.ts';
import { inaccessibleProjectReferences, inspectProjectReferences, type ReferenceGraphInput, type ReferenceObservation } from '../document/referenceGraph.ts';
import { prepareAddProjectReference, prepareAdoptProjectReference, prepareDetachProjectReference, prepareFollowProjectReferenceLocations, prepareRelocateProjectReference } from '../document/referenceChanges.ts';
import type { ReferencePosition } from '@molbench/protocol/schema';

export function replayPreviewCandidate({ previewId, project, result, sequence, summary, replayDeletions }: { previewId: string, project: import('../document/projectEnvelope.ts').ValidatedProject, result: Extract<Awaited<ReturnType<typeof replayProject>>, { outputId: unknown }>, sequence: import('@molbench/protocol/schema').MoleculeRecord, summary: Omit<Extract<Awaited<ReturnType<typeof replayProject>>, { outputId: unknown }>, 'project'>, replayDeletions: ReturnType<typeof normalizeDeletionImpact> }) {

  const candidate = {
    candidateId: 'replay-' + previewId, kind: 'project' as const, project, outputId: result.outputId, sequence, label: { code: 'NEW_VARIANT_BRANCH', params: {} },
    ...sequenceSummary(sequence, recordMolecule(sequence)), replay: summary, warnings: result.warnings,
    ...(replayDeletions ? { deletionImpact: replayDeletions } : {})
  };
  return candidate;
}

export function recomputePreviewCandidate({ result, recomputeDeletions }: { result: Extract<Awaited<ReturnType<typeof prepareRecompute>>, { project: unknown }>, recomputeDeletions: ReturnType<typeof normalizeDeletionImpact> }) {

  const candidate = {
    candidateId: 'recompute-' + crypto.randomUUID(), kind: 'project' as const, project: result.project,
    label: { code: 'RECOMPUTE_TARGET_CHAIN', params: {} }, steps: result.steps, pending: result.pending, outputIds: result.steps.map(step => step.outputId),
    ...(recomputeDeletions ? { deletionImpact: recomputeDeletions } : {}),
    outputId: result.target.sequenceId, droppedAttachmentRefs: result.droppedAttachmentRefs,
    annotationOverwrites: result.annotationOverwrites, annotationRestorations: result.annotationRestorations,
    warnings: [
      ...result.warnings,
      ...(result.annotationOverwriteCount ? [{ code: 'recompute_annotation_overwrite', count: result.annotationOverwriteCount }] : []),
      ...(result.annotationRestorationCount ? [{ code: 'recompute_annotation_restore', count: result.annotationRestorationCount }] : []),
    ]
  };
  return candidate;
}

export function primerDesignPreviewCandidate({ project, built, primers, templateRefs, pairs, checked }: { project: import('../document/projectEnvelope.ts').ValidatedProject, built: ReturnType<typeof buildPrimerDesign>, primers: ReturnType<typeof validatePrimer>[], templateRefs: (import('@molbench/protocol/schema').PrimerDesignTemplate | null)[], pairs: ReturnType<typeof linkTaskPrimerPairs>, checked: Awaited<ReturnType<typeof checkPrimerSet>> }) {

  const candidate = { candidateId: `primers-${crypto.randomUUID()}`, kind: 'primers' as const, project, label: { code: 'DESIGNED_PRIMERS_LABEL', params: { v0: built.endpoint, v1: primers.length } }, primers, templateRefs, pairs, ...checked, warnings: [] };
  return candidate;
}

export function editPreviewCandidate(edited: ReturnType<typeof prepareSequenceEdit> & { targetId: number, biologicalChecks: ReturnType<typeof analyzeEditBiology>, checks: ReturnType<typeof editCheckRows>; affectedSteps?: ReturnType<typeof inputImpact>; detachReference?: boolean }) {

  const candidate = { candidateId: `edit-${crypto.randomUUID()}`, kind: 'edit' as const, ...edited, label: { code: 'IN_PLACE_EDIT', params: {} }, length: edited.sequenceData.sequence.length, warnings: [] };
  return candidate;
}

export function operationPreviewCandidate<C extends Awaited<ReturnType<typeof computeOperationCandidates>>['candidates'][number]>(candidate: C, previewId: string, warnings: unknown[]) {
  return { ...candidate, candidateId: `${previewId}:${candidate.candidateId}`, ...sequenceSummary(candidate.sequence, recordMolecule(candidate.sequence)), order: candidate.source.input, junctions: candidate.source.input, warnings };
}

export function withCandidateHistory<C extends Parameters<typeof historyImpact>[1] & { deletionImpact?: ReturnType<typeof normalizeDeletionImpact> }>(candidate: C, history: Parameters<typeof historyImpact>[0], documentKey: string, historySteps?: number) {
  return {
    ...candidate,
    ...(candidate.deletionImpact ? { deletionImpact: { ...candidate.deletionImpact, documentKey } } : {}),
    historyImpact: historyImpact(history, historySteps === undefined ? candidate : { kind: candidate.kind, steps: historySteps }),
  };
}

export function operationPreview(computed: Awaited<ReturnType<typeof computeOperationCandidates>>, previewId: string, baseState: NonNullable<Command['baseState']>, presentation: 'inline' | 'panel') {
  return { ...computed, previewId, baseState, presentation };
}

export function selectedSequenceData(controller: ReturnType<typeof createCollabController>, sequenceId: unknown) {
  const state = controller.getState();
  return state.draft && state.draft.targetId === sequenceId ? state.draft.sequenceData : projectSequenceData(state.project, sequenceId);
}

export type TaskPreparationRequired = { status: 'selection_required'; inputIndex: number; preparationCandidates: import('../document/controller.ts').TaskPreparationSelection['candidates']; warnings: unknown[] };
type ReadyOperationTask = Extract<Awaited<ReturnType<typeof prepareOperationTask>>, { status: 'ready' }>;
export function operationTaskPreviewCandidate(candidate: ReadyOperationTask['candidates'][number]) {
  return { candidateId: crypto.randomUUID(), kind: 'project' as const, project: candidate.project, outputId: candidate.outputId,
    outputIds: candidate.outputIds, steps: candidate.steps, sequence: candidate.sequence, source: candidate.source,
    label: candidate.label, warnings: candidate.warnings, ...sequenceSummary(candidate.sequence, recordMolecule(candidate.sequence)) };
}
type Controller = ReturnType<typeof createCollabController>;
type ReplaySummary<Value = Awaited<ReturnType<typeof replayProject>>> = Value extends unknown ? Omit<Value, 'project'> : never;
function recomputeFailure(result: Extract<Awaited<ReturnType<typeof prepareRecompute>>, { status: 'failed' }>) { return { ...result, kind: 'recompute' as const }; }
type ReferenceCapability = { reader: Omit<ReferenceGraphInput, 'project'> } | { unavailable: string };
export type ReferenceInspection = Awaited<ReturnType<typeof inspectProjectReferences>> & {
  documentKey: string; holder: ReferencePosition | null; checkedAt: number; inaccessibleReason?: string;
};
export type ReferenceBlock = { sourceId: number; issue: NonNullable<ReferenceObservation['issue']> };
export type ExecutionRecord = {
  referenceCapability?: ReferenceCapability;
  referenceBlocks?: readonly ReferenceBlock[];
  key: string; kind: string; c: Controller; selections: Record<'browser' | 'agent', { selection: ViewportSelection | null }>;
  unsavedContent?: boolean; replayResult?: ReplaySummary | ReturnType<typeof recomputeFailure> | null; replayBaseState?: NonNullable<Command['baseState']> | null
};
type WorkspacePort = NonNullable<Parameters<typeof runAnalysisCommand>[1]['r']['workspace']>;
type CommandFor<Operation extends Command['operation']> = Extract<Command, { operation: Operation }>;

// The session owns routing, revisions, rollback, persistence and publication. This
// layer only executes document business against the supplied core controller.
export function createDocumentCommandExecutors({ record: r, command, workspace, apiBaseUrl }: { record: ExecutionRecord; command: Command; workspace: WorkspacePort; apiBaseUrl?: string }) {
  const c = r.c, selectedData = (id: unknown) => selectedSequenceData(c, id);
  const selections = () => ({ browser: r.selections.browser.selection, agent: r.selections.agent.selection });
  const httpRequest: NonNullable<NonNullable<Parameters<typeof createApi>[0]>['request']> = (path, options) => fetch(apiBaseUrl ? apiBaseUrl.replace(/\/$/, '') + path.replace(/^\/api/, '') : path, options);
  const api = createApi({ request: httpRequest });
  const templateBasis = (sequenceId: number | null | undefined) => { const { sequence } = projectMolecule(c.getState().project, sequenceId); const draft = c.getState().draft; return { sequenceId: sequence.id, documentKey: r.key, templateVersion: draft?.targetId === sequence.id ? draft.templateVersion || 0 : 0 }; };
  const assertDescriptionCommitted = () => c.assertDescriptionCommitted();
  const dispatch = (value: Parameters<Controller['dispatch']>[0] & Record<string, unknown>) => c.dispatch({ ...value, allowTruncate: command.allowTruncate, allowTrim: command.allowTrim });
  const clearReplayPreview = () => { r.replayResult = null; r.replayBaseState = null; c.dispatch({ type: 'discardPreview' }); };
  const recordPrimerEdit = async ({ targetId, actor, ...fields }: Parameters<typeof dialogPrimerChange>[0] & { targetId: number; actor: string }) => {
    const current = c.getState(), basis = templateBasis(targetId);
    if (current.draft && current.draft.targetId !== targetId) throw businessError('WORKBENCH_EDITS_FINISH_DRAFT');
    const { bindingSearch, attach } = fields;
    if (attach && (!bindingSearch || typeof bindingSearch !== 'object' || Array.isArray(bindingSearch) || !('templateBasis' in bindingSearch) || ('stale' in bindingSearch && bindingSearch.stale) || !equal(bindingSearch.templateBasis, basis))) throw businessError('WORKBENCH_EDITS_STALE_BINDING');
    const change = dialogPrimerChange(fields), baseline = selectedData(targetId);
    const draft = current.draft || { targetId, templateVersion: 0, primerChanges: [], sequenceData: baseline, baseSequenceData: baseline };
    const normalized = normalizePrimerChange(change, draft, current.project);
    applyPrimerChange(draft.sequenceData, normalized, current.project, draft.baseSequenceData);
    dispatch({ type: 'recordPrimerEdit', targetId, baseSequenceData: baseline, actor, change });
    return c.getState().baseState;
  };
  const previewOperation = async (command: CommandFor<'previewOperation'>) => {
    if (c.getState().draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_PREVIEW');
    const baseState = command.baseState || c.getState().baseState;
    const computed = await computeOperationCandidates({ project: c.getState().project, request: httpRequest, command });
    const previewId = crypto.randomUUID();
    computed.candidates = computed.candidates.map(candidate => operationPreviewCandidate(candidate, previewId, computed.warnings));
    acceptPreview(operationPreview(computed, previewId, baseState, command.humanConfirmation ? 'inline' : 'panel'));
    return c.getState().preview;
  };
  const editPreview = async (command: CommandFor<'applyEdit' | 'previewEdit'>) => {
    const s = c.getState(), targetId = requireSequenceId(command);
    if (!Array.isArray(command.events) || !command.events.length) throw businessError('INVALID_EDIT');
    if (command.events.some(event => ['annotations', 'properties'].includes(event.kind))) throw businessError('FEATURE_EDIT_UNSUPPORTED');
    const data = selectedData(targetId), edited = prepareSequenceEdit(data, command.events);
    const detachReference = 'detachReference' in command && command.detachReference === true;
    if (command.operation === 'applyEdit') assertContentEditable(s.project, targetId, data, edited.sequenceData,
      { independent: r.kind === 'molecule', detachReference });
    const biologicalChecks = analyzeEditBiology(data, edited.sequenceData, { project: s.project, targetId });
    return { targetId, ...edited, biologicalChecks, checks: editCheckRows(biologicalChecks), ...(detachReference ? { detachReference } : {}) };
  };
  // Every viewport supplies its DNA identity; an overlay is never a command target.
  const requireSequenceId = (command: Pick<Command, 'sequenceId'>) => {
    if (typeof command.sequenceId !== 'number' || !Number.isSafeInteger(command.sequenceId)) throw businessError('ANALYSIS_SEQUENCE_REQUIRED');
    return command.sequenceId;
  };
  // Every prepared candidate publishes the two facts a dry run needs: the document it
  // belongs to and what committing it does to history. Filling them here keeps each
  // preview from repeating the bookkeeping.
  const acceptPreview = (preview: Parameters<Controller['acceptPreview']>[0]) => {
    const accepted = preview.request === undefined
      ? c.acceptPreview({ ...preview, candidates: preview.candidates.map(candidate => withCandidateHistory(candidate, c.getState().history, r.key, preview.method === 'selection_material' && (r.kind === 'molecule' || preview.params?.span !== undefined) ? 0 : undefined)) })
      : c.acceptPreview({ ...preview, candidates: preview.candidates.map(candidate => withCandidateHistory(candidate, c.getState().history, r.key, preview.method === 'selection_material' && (r.kind === 'molecule' || preview.params?.span !== undefined) ? 0 : undefined)) });
    // A newly accepted preview supersedes the previous calculation outcome even
    // when it does not change the project revision.
    r.replayResult = null; r.replayBaseState = null;
    return accepted;
  };
  // Attachment refs that stop describing current DNA stay in the registry for
  // Undo/Redo, so they are reported as retained rather than lost.
  const evidenceEntries = (refs: Extract<Awaited<ReturnType<typeof replayProject>>, { status: 'ready' }>['droppedAttachmentRefs'] | undefined) => (refs || []).flatMap(ref => {
    const id = ref.attachmentId ?? ref.fileName;
    return id ? [{
      what: 'attachmentReference', ids: [id], names: [ref.fileName ?? null], count: 1,
      where: { sequenceId: ref.sequenceId }, retained: true
    }] : [];
  });
  // An Agent commit never opens the human confirmation dialog. The cost of discarding
  // committed redo or trimming history is reported as data instead, and the caller opts
  // in with the declared consent fields. Consent is honored only at a clean save point,
  // because discarded steps are recoverable only from the saved file.
  const agentHistoryConsent = (command: Pick<Command, 'candidateId' | 'baseState' | 'allowTruncate' | 'allowTrim'>, directImpact?: ReturnType<typeof historyImpact>) => {
    const state = c.getState();
    const impact = directImpact ?? historyImpact(state.history, c.getCandidate({ candidateId: command.candidateId, baseState: command.baseState }));
    const lostRedo = impact.truncatedRedo > 0, trims = impact.trimmed > 0;
    if (!lostRedo && !trims) return {};
    const recovery = {
      saveRequired: state.dirty || r.unsavedContent || state.savedRevision !== state.baseState.revision,
      requiredConsent: [...(lostRedo ? ['allowTruncate'] : []), ...(trims ? ['allowTrim'] : [])],
      truncatedRedo: impact.truncatedRedo, trimmed: impact.trimmed, limit: impact.limit,
    };
    if ((lostRedo && command.allowTruncate !== true) || (trims && command.allowTrim !== true)) {
      const redo = lostRedo && command.allowTruncate !== true;
      throw businessError(redo ? 'REDO_TRUNCATION_REQUIRED' : 'HISTORY_CAPACITY_REQUIRED', { ...recovery, ...(redo ? { v0: impact.truncatedRedo } : { v0: impact.trimmed, v1: impact.limit }) }, { historyImpact: impact });
    }
    // Session metadata includes input not yet written to a native file.
    if (recovery.saveRequired) {
      throw businessError('HISTORY_CONSENT_REQUIRES_SAVED_PROJECT', recovery, { historyImpact: impact });
    }
    return { ...(lostRedo ? { allowTruncate: true } : {}), ...(trims ? { allowTrim: true } : {}) };
  };
  const actor = command.actor || 'human', s = c.getState();
  if (r.kind === 'molecule' && OPERATIONS[command.operation]?.molecule === false) throw businessError('DOCUMENT_SESSIONS_SELECT_PROJECT');
  if (!isAnalysisCommand(command.operation) && !OPERATIONS[command.operation]?.skipsDescriptionGate && !(command.operation === 'commitCandidate' && s.preview?.method === 'previewProjectDetails')) assertDescriptionCommitted();

  const projectPreview = async (command: CommandFor<"previewAnnotationChange" | "previewCopyBranch" | "previewCreateStep" | "previewDeleteBranch" | "previewMarkDownstreamPending" | "previewKeepCurrentVersion" | "previewDesignateTarget" | "previewInsertStep" | "previewPrimerLibraryChange" | "previewProjectDetails" | "previewRemoveAttachment" | "previewRenameMaterial" | "previewUpdateStep">) => {
    if (s.draft) throw businessError('SHARED_DRAFT_RESOLUTION_REQUIRED');
    const prepared = command.operation === 'previewPrimerLibraryChange' ? preparePrimerLibraryChange(s.project, command)
      : command.operation === 'previewRemoveAttachment' ? prepareRemoveAttachment(s.project, command)
        : prepareProjectChange(s.project, command, command.operation === 'previewKeepCurrentVersion' ? { readBaseline: entryId => c.getRecomputeBaseline(entryId) } : {});
    // No effective annotation difference: report the counts without an empty history step.
    if ('annotations' in prepared && prepared.annotations?.changed === false) return {
      status: 'empty', annotations: prepared.annotations,
      featureCoordinateConvention: prepared.featureCoordinateConvention
    };
    const candidate = { ...prepared, candidateId: crypto.randomUUID() };
    acceptPreview({ baseState: command.baseState || s.baseState, method: command.operation, presentation: command.humanConfirmation ? 'inline' : 'panel', candidates: [candidate] });
    return c.getState().preview;
  };
  const handleSetDescriptionDraft = async (command: CommandFor<"setDescriptionDraft" | "cancelDescriptionDraft">) => {
    dispatch({ type: command.operation, description: command.description });
    const state = c.getState();
    return { baseState: state.baseState, descriptionDraft: state.descriptionDraft };
  };
  const handlePreviewMaterial = async (command: CommandFor<"previewMaterial" | "previewImportMaterials" | "previewUseMaterial">) => {
    if (s.draft) throw businessError('SHARED_DRAFT_RESOLUTION_REQUIRED');
    const baseState = command.baseState || s.baseState;
    let records = command.records, targetSourceId = command.targetSourceId, request, raw;
    let warnings: unknown[] = [];
    let label: unknown = command.label ?? null, method: unknown = command.operation;
    if (command.candidateId) {
      const { candidate: previous, preview: selectedPreview } = c.getCandidateSelection({ candidateId: command.candidateId, baseState });
      if (!previous.materialRecords) throw businessError('NOT_MATERIAL_IMPORT_CANDIDATE');
      records = previous.materialRecords; targetSourceId = previous.targetSourceId;
      request = selectedPreview.request; raw = 'raw' in selectedPreview ? selectedPreview.raw : undefined; warnings = previous.warnings;
      label = Object.hasOwn(command, 'label') ? command.label : previous.label;
      method = selectedPreview.method;
    } else if (command.operation === 'previewMaterial') {
      // The bytes are explicit runtime input. Only this JSON descriptor enters history.
      const acquired = await acquireMaterial(s.project, command, { request: httpRequest });
      const { built } = acquired;
      request = built.requestDescriptor; raw = acquired.raw; warnings = [...(acquired.warning ? [acquired.warning] : []), ...acquired.warnings];
      records = acquired.records;
    }
    const prepared = prepareMaterialImport(s.project, { records, selectedRecords: command.selectedRecords, targetSourceId, label });
    // Filling an unfinished placeholder reuses its id and stores no DNA; report the
    // consumed placeholder so a dry run does not read as a pure addition.
    const filling = prepared.targetSourceId === undefined ? null
      : s.project.strategy.sequences.find(sequence => sequence.id === prepared.targetSourceId);
    const placeholderImpact = filling?.type === 'TemplateSequence'
      ? normalizeDeletionImpact([{
        what: 'sequence', ids: [filling.id], names: [null], count: 1,
        where: { sequenceId: filling.id, sourceId: filling.id }, retained: true
      }])
      : null;
    if (request) for (const pair of prepared.imported) retainReplayRecipe(prepared.project, { kind: 'operation', source: pair.source, targetSourceId: pair.source.id }, { request }, { outputId: pair.source.id });
    const candidate = {
      ...prepared, warnings: [...new Set([...prepared.warnings, ...warnings])], candidateId: crypto.randomUUID(),
      ...(placeholderImpact ? { deletionImpact: placeholderImpact } : {})
    };
    acceptPreview({
      baseState, method, label: prepared.label, presentation: command.humanConfirmation ? 'inline' : 'panel',
      ...(request ? { request, raw, params: request.params, inputs: isReplayRequest(request) ? request.requestData.source.input : [] } : {}), candidates: [candidate]
    });
    return c.getState().preview;
  };
  const handleInspectSequence = async (command: CommandFor<"inspectSequence">) => {
    const content = contentValue(command.content, ['meta', 'annotations', 'bases', 'full'], 'annotations');
    if (command.annotationIds && (content === 'meta' || content === 'bases')) throw businessError('INVALID_REQUEST', {}, { path: 'annotationIds', content });
    const superseded = supersededMaterialIds({ ...s.project.strategy, target: s.project.target, replayRecipes: s.project.replayRecipes, keepInputBaselines: s.project.keepInputBaselines });
    const read = (id: number) => ({
      ...inspectSequence({
        sequence: { id }, nativeData: selectedData(id),
        span: command.span, strand: command.strand, content: command.content, annotationIds: command.annotationIds, documentKey: r.key
      }),
      superseded: superseded.has(id), selections: selections(), mode: s.draft ? 'draft' : 'committed', coordinateConvention: '0-based half-open', coordinateSystem
    });
    if (command.all && (command.sequenceId !== undefined || command.sequenceIds !== undefined)) throw businessError('INSPECT_SEQUENCE_IDS_INVALID', {}, { path: 'all' });
    if (!command.all && command.sequenceIds === undefined) return { documentKey: r.key, ...read(requireSequenceId(command)) };
    // Resolve all materials from the addressed document, never the active viewport.
    const ids = command.all ? s.project.strategy.sequences.filter(sequence => sequence.type !== 'TemplateSequence').map(sequence => sequence.id) : command.sequenceIds;
    if (command.sequenceId !== undefined) {
      throw businessError('INSPECT_SEQUENCE_IDS_INVALID');
    }
    if (!Array.isArray(ids) || (!command.all && !ids.length) || !ids.every(Number.isSafeInteger)) {
      throw businessError('INSPECT_SEQUENCE_IDS_INVALID');
    }
    const sequences = ids.map(read);
    const omitted = sequences.flatMap((item, index) => (item.omitted || []).map(entry => ({ ...entry, path: 'sequences[' + index + '].' + entry.path })));
    return {
      documentKey: r.key, selections: selections(), mode: s.draft ? 'draft' : 'committed', coordinateConvention: '0-based half-open',
      coordinateSystem, sequences: sequences.map(({ omitted: _omitted, ...item }) => item), ...(omitted.length ? { omitted } : {})
    };
  };
  const handleAnalyzeJunctions = async (command: CommandFor<"analyzeJunctions">) => {
    const refs: readonly unknown[] = command.fragments || (command.inputSequenceIds || []).map(sequenceId => ({ sequenceId }));
    const fragments = refs.map((ref, index) => {
      const field = 'fragments[' + index + ']';
      if (!ref || typeof ref !== 'object' || Array.isArray(ref) || !('sequenceId' in ref) || typeof ref.sequenceId !== 'number' || !Number.isSafeInteger(ref.sequenceId)) throw businessError('INVALID_REQUEST', {}, { field });
      const span = 'span' in ref ? ref.span == null ? ref.span : validateSpanShape(ref.span) : undefined;
      const strand = 'strand' in ref ? ref.strand : undefined;
      if (strand !== undefined && typeof strand !== 'number') throw businessError('INVALID_REQUEST', {}, { field: field + '.strand' });
      return { ...ref, sequenceId: ref.sequenceId, span, strand, data: selectedData(ref.sequenceId) };
    });
    const minimalHomology = command.options?.minimal_homology ?? 20;
    if (typeof minimalHomology !== 'number') throw businessError('INVALID_REQUEST', {}, { field: 'options.minimal_homology' });
    const result = { ...analyzeTerminalOverlaps(fragments, minimalHomology), baseState: s.baseState, mode: s.draft ? 'draft' : 'committed', coordinateSystem };
    return result;
  };
  const handleSetAnnotationsHidden = async (command: CommandFor<"setAnnotationsHidden">) => {
    if (!Number.isSafeInteger(command.sequenceId)) throw businessError('ANNOTATION_VISIBILITY_SEQUENCE_REQUIRED');
    if (s.draft && s.draft.targetId !== command.sequenceId) throw businessError('DRAFT_TARGET_MISMATCH');
    const data = selectedData(command.sequenceId);
    const changed = !equal(data, withAnnotationsHidden(data, command.annotationIds, command.hidden));
    if (changed) {
      const consent = actor === 'agent' && !s.draft ? agentHistoryConsent(command, historyImpact(s.history)) : {};
      dispatch({
        type: 'setAnnotationsHidden', targetId: command.sequenceId, baseSequenceData: data,
        annotationIds: command.annotationIds, hidden: command.hidden, actor, ...consent
      });
    }
    return {
      baseState: c.getState().baseState, outputIds: [], changed,
      sequenceId: command.sequenceId, annotationIds: command.annotationIds, hidden: command.hidden
    };
  };
  const handleBeginDraft = async (command: CommandFor<"beginDraft">) => {
    const targetId = requireSequenceId(command);
    await dispatch({ type: 'beginDraft', targetId, sequenceData: selectedData(targetId), actor }); return c.getState().baseState;
  };
  const handlePreviewEdit = async (command: CommandFor<"previewEdit">) => {
    const edited = await editPreview(command);
    acceptPreview({ baseState: s.baseState, method: 'edit', candidates: [{ ...editPreviewCandidate(edited), affectedSteps: biologicalContentChanged(edited.baseSequenceData, edited.sequenceData) ? inputImpact(s.project, [edited.targetId]) : [] }] });
    return c.getState().preview;
  };
  const handleApplyEdit = async (command: CommandFor<"applyEdit">) => {
    if (command.primerChange !== undefined) {
      if (command.events !== undefined) throw businessError('WORKBENCH_COMMANDS_INVALID_COMBINED_PRIMER_CHANGE');
      const change = command.primerChange;
      if (change?.attachmentMode !== 'all-hits' && change?.attachmentMode !== 'oligo-only') throw businessError('WORKBENCH_COMMANDS_ATTACHMENT_MODE');
      const targetId = requireSequenceId(command);
      return recordPrimerEdit({
        targetId, actor, editKey: change.editKey, originalPrimerId: change.primerId,
        annotationId: change.originalLocalAnnotationId, name: change.name, sequence: change.sequence,
        notes: change.notes, oligoFeatures: change.oligoFeatures, endChemistry: change.endChemistry, bindingSearch: change.bindingSearch,
        attach: change.attachmentMode === 'all-hits'
      });
    }
    const edited = await editPreview(command);
    await dispatch({ type: 'recordEdit', targetId: edited.targetId, events: edited.events, baseSequenceData: selectedData(edited.targetId), actor }); return c.getState().baseState;
  };
  const handleConfirmDraft = async (command: CommandFor<"confirmDraft">) => {
    const preview = c.previewDraft({ baseState: command.baseState || s.baseState,
      detachReference: 'detachReference' in command && command.detachReference === true });
    const candidateId = preview.preview.candidates[0].candidateId;
    const consent = actor === 'agent' ? agentHistoryConsent({ ...command, candidateId }) : {};
    const { state, outputIds } = c.commitCandidate({ candidateId, confirmAffectedSteps: command.confirmAffectedSteps, baseState: preview.state.baseState, actor, allowTruncate: command.allowTruncate, allowTrim: command.allowTrim, ...consent });
    return { baseState: state.baseState, outputIds };
  };
  // The same prepared draft candidate the human one-click confirm uses, so a dry
  // run reports exactly what confirmDraft would commit.
  const handlePreviewDraft = async (command: CommandFor<"previewDraft">) => {
    const { state, preview } = c.previewDraft({ baseState: command.baseState,
      detachReference: 'detachReference' in command && command.detachReference === true });
    return {
      ...preview, candidates: preview.candidates.map(candidate => ({
        ...candidate,
        historyImpact: historyImpact(state.history, candidate)
      }))
    };
  };
  const handleCancelDraft = async (command: CommandFor<"cancelDraft">) => {
    // Nothing is prepared to inspect: report the fine steps this cancel would
    // discard and keep the draft when the caller only asked for a dry run.
    if (command.dryRun) {
      const draft = c.getState().draft;
      if (!draft) throw businessError('NO_DRAFT');
      const titles = (draft.events || []).map(event => event.title ?? null);
      const impact = titles.length
        ? normalizeDeletionImpact([{ what: 'historyEntry', names: titles, count: titles.length, where: { targetId: draft.targetId } }])
        : null;
      return {
        status: 'dry-run', dryRun: true, targetId: draft.targetId,
        deletionImpact: impact ? { ...impact, documentKey: r.key } : null,
        historyImpact: historyImpact(c.getState().history, { steps: 0 })
      };
    }
    dispatch({ type: 'cancelDraft', actor }); return c.getState().baseState;
  };
  const handleJump = async (command: CommandFor<"jump">) => {
    await dispatch({ type: 'jump', cursor: command.cursor }); return c.getState().baseState;
  };
  const handlePreviewReplay = async (command: CommandFor<"previewReplay">) => {
    if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_REPLAY');
    clearReplayPreview();
    const baseState = c.getState().baseState;
    const result = await replayProject({ project: s.project, readBaseline: c.getRecomputeBaseline, replacements: command.replacements, targetSequenceId: command.targetSequenceId, execute: descriptor => executeReplayRequest(descriptor, { request: httpRequest }) });
    let summary: ReplaySummary;
    const replayDeletions = result.status === 'ready' ? normalizeDeletionImpact(evidenceEntries(result.droppedAttachmentRefs)) : null;
    if (!equal(baseState, c.getState().baseState)) throw businessError('STALE_PREVIEW');
    if (result.status === 'ready') {
      const { project, ...readySummary } = result;
      summary = readySummary;
      const previewId = crypto.randomUUID();
      const { sequence } = projectMolecule(project, result.outputId);
      acceptPreview({
        previewId, baseState, method: 'replay_project', label: { code: 'REPLAY_REPLACEMENT_VARIANT', params: {} },
        params: { replacementIds: Object.keys(command.replacements).map(Number), ...(command.targetSequenceId !== undefined ? { targetSequenceId: command.targetSequenceId } : {}) },
        candidates: [replayPreviewCandidate({ previewId, project, result, sequence, summary: readySummary, replayDeletions })]
      });
    }
    else summary = result;
    r.replayResult = summary; r.replayBaseState = baseState;
    return { ...summary, preview: c.getState().preview };
  };
  const handleInspectProjectReferences = async (command: CommandFor<'inspectProjectReferences'>): Promise<ReferenceInspection> => {
    const capability = r.referenceCapability ?? { unavailable: 'viewport-unavailable' };
    const { truncatedRedo, trimmed } = historyImpact(s.history);
    const followDirect = command.followMoves !== false && !s.preview && !s.draft && s.descriptionDraft === null && !truncatedRedo && !trimmed;
    const checked = 'reader' in capability ? await inspectProjectReferences({ project: s.project, ...capability.reader, followDirect })
      : inaccessibleProjectReferences(s.project, capability.unavailable);
    const holder = 'reader' in capability ? capability.reader.holder : undefined;
    if (followDirect && checked.graphCheck !== 'invalid') {
      const follow = prepareFollowProjectReferenceLocations(s.project, holder, checked.references);
      if (follow) {
        acceptPreview({ baseState: s.baseState, method: 'previewRelocateProjectReference', candidates: [follow.candidate] });
        c.commitCandidate({ candidateId: follow.candidate.candidateId, actor: command.actor });
        checked.references = follow.references;
      }
    }
    return { ...checked, documentKey: r.key, holder: holder ?? null, checkedAt: Date.now(),
      ...('unavailable' in capability ? { inaccessibleReason: capability.unavailable } : {}) };
  };
  const handleProjectReferencePreview = async (command: CommandFor<'previewAddProjectReference' | 'previewAdoptProjectReference' | 'previewRelocateProjectReference' | 'previewDetachProjectReference'>) => {
    if (s.draft) throw businessError('SHARED_DRAFT_RESOLUTION_REQUIRED');
    const baseState = command.baseState ?? s.baseState;
    const history = { cursor: s.baseState.cursor, projectAt: (cursor: number) => c.getStateAt(cursor).project };
    const graph = () => {
      const capability = r.referenceCapability ?? { unavailable: 'viewport-unavailable' };
      if ('unavailable' in capability) throw businessError('REFERENCE_FILE_INACCESSIBLE', { reason: capability.unavailable });
      return { project: s.project, ...capability.reader };
    };
    const target = () => {
      if (!command.target || command.path !== undefined) throw businessError('INVALID_REQUEST', {}, { field: 'target', expectedType: 'ReferencePosition' });
      return command.target;
    };
    let candidate;
    switch (command.operation) {
      case 'previewAddProjectReference': {
        const { kind } = command;
        if (kind !== 'PROJECT_TARGET' && kind !== 'MOLECULE_ROOT') throw businessError('REFERENCE_INVALID_KIND', { kind });
        candidate = await prepareAddProjectReference(graph(), { target: target(), kind });
        break;
      }
      case 'previewAdoptProjectReference': candidate = await prepareAdoptProjectReference(graph(), { ...command, history }); break;
      case 'previewRelocateProjectReference': candidate = await prepareRelocateProjectReference(graph(), { ...command, target: target(), history }); break;
      case 'previewDetachProjectReference': candidate = prepareDetachProjectReference(s.project, command.sourceId); break;
    }
    const warnings = 'referenceWarning' in candidate && candidate.referenceWarning ? [candidate.referenceWarning] : [];
    acceptPreview({ baseState, method: command.operation, presentation: command.humanConfirmation ? 'inline' : 'panel', candidates: [{ ...candidate, warnings }] });
    return c.getState().preview;
  };
  const handlePreviewRecompute = async (command: CommandFor<"previewRecompute">) => {
    if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_RECOMPUTE');
    const baseState = command.baseState || s.baseState;
    assertRecomputeReferences(s.project, r.referenceBlocks);
    const result = await prepareRecompute({ project: s.project, readBaseline: c.getRecomputeBaseline, execute: descriptor => executeReplayRequest(descriptor, { request: httpRequest }) });
    if (!equal(baseState, c.getState().baseState)) throw businessError('STALE_PREVIEW');
    if (result.status !== 'ready') {
      r.replayResult = result.status === 'failed' ? recomputeFailure(result) : null;
      r.replayBaseState = result.status === 'failed' ? baseState : null;
      return result;
    }
    const recomputeDeletions = normalizeDeletionImpact([
      ...(result.annotationOverwrites ?? []).map(entry => ({
        what: 'annotation', ids: entry.ids, names: entry.names,
        count: entry.count, where: { sourceId: entry.sourceId }
      })),
      ...evidenceEntries(result.droppedAttachmentRefs),
    ]);
    const candidate = recomputePreviewCandidate({ result, recomputeDeletions });
    const recompute = {
      status: 'ready', steps: result.steps, pending: result.pending,
      annotationOverwrites: result.annotationOverwrites, annotationOverwriteCount: result.annotationOverwriteCount,
      annotationRestorations: result.annotationRestorations, annotationRestorationCount: result.annotationRestorationCount
    };
    acceptPreview({ baseState, method: 'recompute', candidates: [candidate], recompute });
    return { ...c.getState().preview, recompute };
  };
  const handlePreviewOperation = async (command: CommandFor<"previewOperation">) => {
    return previewOperation(command);
  };
  const handleDiscardPreview = async (command: CommandFor<"discardPreview">) => {
    clearReplayPreview(); return null;
  };
  const handleCommitCandidate = async (command: CommandFor<"commitCandidate">) => {
    const p = c.getState().preview;
    if (p?.method === 'replay_project') throw businessError('REPLAY_EXPORT_SEPARATE_FILE');
    if (!p || p.status === 'stale' || (command.baseState && JSON.stringify(command.baseState) !== JSON.stringify(c.getState().baseState))) throw businessError('WORKBENCH_COMMANDS_STALE_CANDIDATES');
    if (c.getCandidate({ candidateId: command.candidateId, baseState: command.baseState }).canCommit === false) throw businessError('MATERIAL_RECORD_REQUIRED');
    if (r.kind === 'molecule' && s.taskDraft?.previewId === p.previewId) {
      const destination = createCollabController({ envelope: createProjectEnvelope(c.exportProject()) });
      const retained = c.captureRecovery({ includePreview: true }).recovery.preview;
      if (!retained || retained.status !== 'ready') throw businessError('STALE_PREVIEW');
      const candidates = retained.candidates.map(candidate => candidate.kind === 'project' || candidate.kind === 'primers'
        ? { ...candidate, project: projectForNewDocument(candidate.project) } : candidate);
      // The stored preview already passed core validation; only its destination and project defaults change.
      destination.acceptPreview({ ...retained, candidates, baseState: destination.getState().baseState } as Parameters<Controller['acceptPreview']>[0]);
      const { outputIds } = destination.commitCandidate({ candidateId: command.candidateId, baseState: destination.getState().baseState, actor });
      dispatch({ type: 'discardTaskDraft' });
      return { newDocumentEnvelope: destination.exportProject(), outputIds, candidateId: command.candidateId, kind: 'operation-task' as const };
    }
    if (p.method === 'selection_material' && (r.kind === 'molecule' || p.params?.span !== undefined)) {
      const selected = c.getCandidate({ candidateId: command.candidateId, baseState: command.baseState });
      if (selected.kind !== 'project' || selected.outputId == null) throw businessError('INVALID_CANDIDATE_KIND');
      const envelope = createMoleculeEnvelope({ ...c.exportProject(), project: selected.project, history: createTimeline(selected.project, { timestamp: Date.now() }) }, selected.outputId);
      clearReplayPreview();
      return { newDocumentEnvelope: envelope, outputIds: [selected.outputId], candidateId: selected.candidateId, kind: 'selection-material' as const };
    }
    // History consent is data for an Agent: the page's confirm dialog is only for humans.
    const consent = actor === 'human' ? {} : agentHistoryConsent(command);
    const commit = (dispatchCommand: Parameters<Controller['commitCandidate']>[0]) => c.commitCandidate({ ...dispatchCommand, confirmAffectedSteps: command.confirmAffectedSteps, allowTruncate: command.allowTruncate, allowTrim: command.allowTrim, ...consent });
    const candidate = c.getCandidate({ candidateId: command.candidateId, baseState: command.baseState });
    const { state, outputIds } = await commit({ candidateId: command.candidateId, actor, baseState: command.baseState });
    const omitted = outputIds.length ? [omittedContent('sequences', outputIds.map(id => selectedSequenceData(c, id)), { operation: 'inspectSequence', params: { documentKey: r.key, sequenceIds: outputIds, content: 'full' } })] : [];
    return { baseState: state.baseState, outputIds, candidateId: candidate.candidateId, kind: candidate.kind, label: candidate.label ?? null,
      warnings: candidate.warnings ?? [], historyImpact: candidate.historyImpact, ...(candidate.deletionImpact ? { deletionImpact: candidate.deletionImpact } : {}),
      ...(omitted.length ? { omitted } : {}) };
  };
  const handlePreviewPrimerDesign = async (command: CommandFor<"previewPrimerDesign">) => {
    if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_DESIGN');
    const baseState = command.baseState || s.baseState;
    const built = buildPrimerDesign(s.project.strategy, command);
    const result = await api(`primer_design/${built.endpoint}`, built.requestData, built.params);
    const project = clone(s.project), start = nextId(project.strategy);
    const primers = result.primers.filter((primer): primer is NonNullable<typeof primer> => !!primer).map((primer, i) => validatePrimer({ ...primer, id: start + i }, 'primers[' + i + ']'));
    for (const primer of primers) {
      primer.name = uniquePrimerName(primer.name, project.strategy.primers);
      project.strategy.primers.push(primer);
    }
    const originalIndices = result.primers.flatMap((primer, i) => primer ? [i] : []);
    const knownBindings = originalIndices.map(index => result.bindings?.find(binding => binding.primer_index === index));
    const templateRefs = knownBindings.map((binding, i) => {
      const ref = built.templates[binding?.template_index ?? Math.floor(originalIndices[i] / 2)];
      return ref || (binding ? { sequenceId: binding.template_sequence_id, strand: binding.template_strand } : null);
    });
    const checked = await checkPrimerSet({ primers, project, templates: templateRefs.map(ref => ref ? { ...ref, data: selectedData(ref.sequenceId) } : null), knownBindings, settings: project.strategy.globalPrimerSettings, api });
    checked.primerChecks = checked.primerChecks.map((primer, i) => primer.bindingSearch ? {
      ...primer,
      bindingSearch: { ...primer.bindingSearch, templateBasis: templateBasis(templateRefs[i]?.sequenceId) }
    } : primer);
    const pairs = linkTaskPrimerPairs(project, built.templates, primers, built.endpoint);

    const design = primerDesign({ method: built.endpoint, params: built.params, templates: built.templates, pairs, bindings: checked.primerChecks, pairChecks: checked.pairChecks });
    project.primerDesigns = [...(project.primerDesigns || []), design];
    acceptPreview({ baseState, method: 'primer_design', params: built.params, inputs: built.templates, candidates: [primerDesignPreviewCandidate({ project, built, primers, templateRefs, pairs, checked })] });
    return c.getState().preview;
  };
  const handlePreviewEditPrimerCandidate = async (command: CommandFor<"previewEditPrimerCandidate">) => {
    if (s.draft) throw businessError('SHARED_RESOLVE_DRAFT');
    const selection = c.getCandidateSelection({ candidateId: command.candidateId, baseState: command.baseState });
    const preview = selection.preview;
    const candidate = selection.copyCandidate();
    if (candidate.kind !== 'primers') throw businessError('WORKBENCH_COMMANDS_NOT_PRIMER_CANDIDATE');
    const index = candidate.primers.findIndex(primer => primer.id === command.primerId);
    if (index < 0) throw businessError('WORKBENCH_COMMANDS_MISSING_CANDIDATE_PRIMER');
    const { name, sequence, notes, oligoFeatures } = command.change;
    if (typeof name !== 'string' || !name.trim() || typeof sequence !== 'string' || !dnaNonEmpty.test(sequence)) throw businessError('WORKBENCH_COMMANDS_INVALID_PRIMER');
    candidate.primers[index] = {
      ...normalizePrimer({
        ...candidate.primers[index], id: command.primerId, name: name.trim(), sequence,
        ...(notes !== undefined ? { notes } : {}), ...(oligoFeatures !== undefined ? { oligoFeatures } : {})
      }, 'change'), sequence
    };
    const project = candidate.project;
    project.strategy.primers = project.strategy.primers.map(primer => candidate.primers.find(item => item.id === primer.id) || primer);
    validateProject(project);
    const design = project.primerDesigns.pop();
    if (!design) throw businessError('WORKBENCH_COMMANDS_NOT_PRIMER_CANDIDATE');
    const templates = candidate.templateRefs.map(ref => ref ? { ...ref, data: selectedData(ref.sequenceId) } : null);
    // The changed physical oligo no longer has the algorithm's original footprint.
    const knownBindings = candidate.primerChecks.map((primer, i) => i === index ? [] : primer.bindings);
    const checked = await checkPrimerSet({ primers: candidate.primers, project, templates, knownBindings, settings: project.strategy.globalPrimerSettings, api });
    checked.primerChecks = checked.primerChecks.map((primer, i) => primer.bindingSearch ? { ...primer, bindingSearch: { ...primer.bindingSearch, templateBasis: templateBasis(candidate.templateRefs[i]?.sequenceId) } } : primer);
    project.primerDesigns.push({ ...design, bindings: checked.primerChecks, pairChecks: checked.pairChecks });
    candidate.candidateId = `primers-${crypto.randomUUID()}`;
    Object.assign(candidate, checked);
    c.getCandidate({ candidateId: command.candidateId });
    acceptPreview({ ...preview, candidates: [candidate] });
    return c.getState().preview;
  };
  const handlePreviewVerificationImport = async (command: CommandFor<"previewVerificationImport">) => {
    if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_SEQUENCING');
    const baseState = command.baseState || s.baseState;
    const prepared = await prepareVerification(s.project, id => c.getAttachment(id), command, { align: data => api('align_sanger', data), parse: (bytes, name) => parseSequenceBase64(bytes, name, { request: httpRequest }) });
    if (!equal(baseState, c.getState().baseState)) {
      throw businessError('STALE_VERIFICATION');
    }
    const candidate = { ...prepareVerificationCandidate(s.project, prepared), candidateId: crypto.randomUUID() };
    acceptPreview({ baseState, method: 'previewVerificationImport', presentation: command.humanConfirmation ? 'inline' : 'panel', candidates: [candidate] });
    return c.getState().preview;
  };
  const handleRealignVerification = async (command: CommandFor<'realignVerification'>) => {
    if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_SEQUENCING');
    const baseState = command.baseState || s.baseState;
    const prepared = await prepareVerification(s.project, id => c.getAttachment(id), { sequenceId: command.sequenceId, files: [] },
      { align: data => api('align_sanger', data), parse: (bytes, name) => parseSequenceBase64(bytes, name, { request: httpRequest }) });
    if (!equal(baseState, c.getState().baseState)) throw businessError('STALE_VERIFICATION');
    const candidate = { ...prepareVerificationCandidate(s.project, prepared), candidateId: crypto.randomUUID(), targetId: command.sequenceId,
      label: { code: 'REALIGN_VERIFICATION', params: {} } };
    acceptPreview({ baseState, method: 'realignVerification', candidates: [candidate] });
    return handleCommitCandidate({ operation: 'commitCandidate', candidateId: candidate.candidateId, baseState,
      allowTruncate: command.allowTruncate, allowTrim: command.allowTrim });
  };
  const handleInspectVerification = async (command: CommandFor<"inspectVerification">) => {
    const result = await inspectVerification(s.project, id => c.getAttachment(id), command, { parse: (bytes, name) => parseSequenceBase64(bytes, name, { request: httpRequest }) });
    return { ...result, baseState: s.baseState, mode: s.draft ? 'draft' : 'committed', referenceMode: 'committed' };
  };
  const handleCheckDesign = async (command: CommandFor<"checkDesign">) => {
    if (command.request) return api(primerCheckRoutes.details, command.request, command.options);
    const primers: Array<Parameters<typeof checkPrimerSet>[0]['primers'][number] | undefined> = command.primers ? command.primers.map((value, index) => {
      const field = 'primers[' + index + ']';
      if (!value || typeof value !== 'object' || Array.isArray(value) || !('id' in value) || typeof value.id !== 'number' || !Number.isSafeInteger(value.id)) throw businessError('INVALID_REQUEST', {}, { field });
      return normalizePrimer({ ...value, id: value.id }, field);
    }) : (command.primerIds || []).map(id => s.project.strategy.primers.find(p => p.id === id));
    if (!primers.length || !primers.every((primer): primer is NonNullable<typeof primer> => !!primer)) throw businessError('WORKBENCH_COMMANDS_INVALID_PRIMERS');
    const templateId = requireSequenceId(command);
    const template = { sequenceId: templateId, data: selectedData(templateId), templateSequence: s.project.strategy.sequences.find(sequence => sequence.id === templateId), strand: 1 };
    const basis = templateBasis(templateId);
    const checked = await checkPrimerSet({ primers, project: s.project, templates: primers.map(() => template), settings: command.settings ?? s.project.strategy.globalPrimerSettings, api, minimum3PrimeMatch: command.minimum3PrimeMatch, allowIsolatedMismatch: command.allowIsolatedMismatch, minimum5PrimeMatch: command.minimum5PrimeMatch, minTm: command.minTm });
    const current = selectedData(templateId);
    if (current.sequence !== template.data.sequence || !!current.circular !== !!template.data.circular || !equal(endGeometry(current), endGeometry(template.data)) || templateBasis(templateId).templateVersion !== basis.templateVersion) {
      throw businessError('WORKBENCH_COMMANDS_TEMPLATE_CHANGED');
    }
    checked.primerChecks = checked.primerChecks.map(primer => primer.bindingSearch ? { ...primer, bindingSearch: { ...primer.bindingSearch, templateBasis: basis } } : primer);
    const result = { ...checked, primers: checked.primerChecks, heterodimer: checked.pairChecks.length === 1 ? checked.pairChecks[0].heterodimer : null, baseState: s.baseState, mode: s.draft ? 'draft' : 'committed', coordinateSystem };
    return result;
  };

  const commands = {
    updateTaskDraft: async (command: CommandFor<'updateTaskDraft'>) => {
      dispatch({ ...command, type: 'updateTaskDraft' });
      r.replayResult = null; r.replayBaseState = null;
      return { taskDraft: c.getState().taskDraft, baseState: c.getState().baseState };
    },
    discardTaskDraft: async (_command: CommandFor<'discardTaskDraft'>) => {
      dispatch({ type: 'discardTaskDraft' });
      r.replayResult = null; r.replayBaseState = null;
      return { taskDraft: c.getState().taskDraft, baseState: c.getState().baseState };
    },
    previewTaskDraft: async (_command: CommandFor<'previewTaskDraft'>) => {
      let task = c.getState().taskDraft;
      let taskBaseState = c.getState().baseState;
      if (!task) throw businessError('NO_DRAFT');
      if (c.getState().draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_PREVIEW');
      if (task.parameters.primerDesign || task.parameters.inputPreparations) {
        const parameters = await resolveTaskPrimerDesigns(projectForNewDocument(c.getState().project), { ...task.parameters, method: task.method, inputIds: task.inputIds } as OperationTaskCommand, httpRequest);
        if (!equal(c.getState().baseState, taskBaseState)
          || !equal(c.getState().taskDraft && { ...c.getState().taskDraft, previewId: null }, { ...task, previewId: null })) throw businessError('STALE_PREVIEW');
        const preparationOnly = task.parameters.selectionPreparationPending === true && task.inputIds.length === 1
          && !['pcr', 'restriction'].includes(task.method) && parameters.inputPreparations?.some(preparation => !!preparation.primerDesign);
        dispatch({ type: 'updateTaskDraft', parameters: { ...parameters, selectionPreparationPending: null, selectionPreparationError: null, ...(preparationOnly ? { selectionPreparationReady: true } : {}) } });
        task = c.getState().taskDraft;
        // Persisting the design advances the task epoch; the input revision was checked before this dispatch.
        taskBaseState = c.getState().baseState;
        if (!task) throw businessError('NO_DRAFT');
        if (preparationOnly) return { status: 'preparation_ready' as const, taskDraft: task };
      }
      const target = task.targetSourceId === null ? {} : { targetSourceId: task.targetSourceId };
      if (task.method === 'copy') {
        if (typeof task.parameters.sequenceId !== 'number') throw businessError('INPUT_IDS_REQUIRED');
        await projectPreview({ operation: 'previewCopyBranch', sequenceId: task.parameters.sequenceId, ...(task.targetSourceId === null ? {} : { replaceSourceId: task.targetSourceId }), humanConfirmation: _command.humanConfirmation });
      } else if (task.method === 'primer_design') await handlePreviewPrimerDesign({ ...task.parameters, operation: 'previewPrimerDesign' });
      else if (['file', 'manual', 'repository', 'genome', 'collection'].includes(task.method)) {
        await handlePreviewMaterial({ ...task.parameters, ...target, operation: 'previewMaterial', method: task.method, humanConfirmation: _command.humanConfirmation });
      } else if (task.parameters.inputPreparations !== undefined || task.parameters.primerDesign !== undefined) {
        const computed = await prepareOperationTask({ project: projectForNewDocument(c.getState().project), command: { ...task.parameters, ...target, method: task.method, inputIds: task.inputIds }, request: httpRequest });
        if (computed.status === 'selection_required') {
          if (!equal(c.getState().taskDraft && { ...c.getState().taskDraft, previewId: null }, { ...task, previewId: null })) throw businessError('STALE_PREVIEW');
          c.recordTaskPreparationSelection(task, { inputIndex: computed.inputIndex, candidates: computed.candidates, warnings: computed.warnings });
          const required: TaskPreparationRequired = { status: computed.status, inputIndex: computed.inputIndex, preparationCandidates: computed.candidates, warnings: computed.warnings };
          return required;
        }
        acceptPreview({ ...computed, baseState: taskBaseState, presentation: _command.humanConfirmation ? 'inline' : 'panel',
          candidates: computed.candidates.map(operationTaskPreviewCandidate) });
      } else await previewOperation({ ...task.parameters, ...target, operation: 'previewOperation', method: task.method, inputIds: task.inputIds, humanConfirmation: _command.humanConfirmation });
      const preview = c.getState().preview;
      if (!preview?.previewId) throw businessError('STALE_PREVIEW');
      c.bindTaskPreview(task, preview.previewId);
      return c.getState().preview;
    },
    previewAnnotationChange: projectPreview,
    previewCopyBranch: projectPreview,
    previewCreateStep: projectPreview,
    previewDeleteBranch: projectPreview,
    previewMarkDownstreamPending: projectPreview,
    previewKeepCurrentVersion: projectPreview,
    previewDesignateTarget: projectPreview,
    previewInsertStep: projectPreview,
    previewPrimerLibraryChange: projectPreview,
    previewProjectDetails: projectPreview,
    previewRemoveAttachment: projectPreview,
    previewRenameMaterial: projectPreview,
    previewUpdateStep: projectPreview,
    setDescriptionDraft: handleSetDescriptionDraft,
    cancelDescriptionDraft: handleSetDescriptionDraft,
    previewMaterial: handlePreviewMaterial,
    previewImportMaterials: handlePreviewMaterial,
    previewUseMaterial: handlePreviewMaterial,
    inspectSequence: handleInspectSequence,
    analyzeJunctions: handleAnalyzeJunctions,
    setAnnotationsHidden: handleSetAnnotationsHidden,
    beginDraft: handleBeginDraft,
    previewEdit: handlePreviewEdit,
    applyEdit: handleApplyEdit,
    confirmDraft: handleConfirmDraft,
    previewDraft: handlePreviewDraft,
    cancelDraft: handleCancelDraft,
    jump: handleJump,
    previewReplay: handlePreviewReplay,
    inspectProjectReferences: handleInspectProjectReferences,
    previewAddProjectReference: handleProjectReferencePreview,
    previewAdoptProjectReference: handleProjectReferencePreview,
    previewRelocateProjectReference: handleProjectReferencePreview,
    previewDetachProjectReference: handleProjectReferencePreview,
    previewRecompute: handlePreviewRecompute,
    previewSelectionMaterial: async (command: CommandFor<'previewSelectionMaterial'>) => {
      if (s.draft) throw businessError('WORKBENCH_COMMANDS_RESOLVE_DRAFT_BEFORE_PREVIEW');
      const candidate = await prepareSelectionMaterial(s.project, command, httpRequest, actor);
      acceptPreview({ baseState: command.baseState || s.baseState, method: 'selection_material', params: command.span ? { span: command.span } : {}, candidates: [{ ...candidate, candidateId: crypto.randomUUID() }] });
      return c.getState().preview;
    },
    previewOperation: handlePreviewOperation,
    previewPrimerDesign: handlePreviewPrimerDesign,
    previewEditPrimerCandidate: handlePreviewEditPrimerCandidate,
    previewVerificationImport: handlePreviewVerificationImport,
    realignVerification: handleRealignVerification,
    inspectVerification: handleInspectVerification,
    checkDesign: handleCheckDesign,
    searchSequence: (command: CommandFor<'searchSequence'>) => runAnalysisCommand(command, { r: { ...r, workspace }, s, api }),
    compareSequences: (command: CommandFor<'compareSequences'>) => runAnalysisCommand(command, { r: { ...r, workspace }, s, api })
  };
  const validateSourcePreview = () => {
    if (command.operation === 'previewOperation' && command.oligos === undefined) buildRequest(s.project, parseOperationCommand(command));
    if (command.operation === 'previewPrimerDesign') buildPrimerDesign(s.project.strategy, command);
    if (command.operation === 'previewMaterial' && !command.candidateId) buildMaterialRequest(s.project, command);
  };
  return { commands, validateSourcePreview, discardDocumentPreview: handleDiscardPreview, commitDocumentCandidate: handleCommitCandidate };
}

export function assertRecomputeReferences(project: ReturnType<Controller['getState']>['project'], blocks: readonly ReferenceBlock[] = []) {
  if (!blocks.length) return;
  const pending = new Set(pendingScope(project).scope);
  const blocked = blocks.find(({ sourceId }) => {
    const reference = project.strategy.sources.find(source => source.id === sourceId)?.project_reference;
    const inputs = [sourceId, ...(reference?.carried_primers.map(primer => primer.local_primer_id) ?? [])];
    return downstreamIds(project, inputs).some(sourceId => pending.has(sourceId));
  });
  if (blocked) {
    const { sourceId, issue: { code, params, details, pathChain } } = blocked;
    throw businessError(code, params, { ...details, sourceId, pathChain });
  }
}

export type DocumentCommandExecutors = ReturnType<typeof createDocumentCommandExecutors>['commands'];
export type DocumentOperation = keyof DocumentCommandExecutors;
export type DocumentCommandResult<Operation extends DocumentOperation> = Awaited<ReturnType<DocumentCommandExecutors[Operation]>>;

type DocumentResultMap = { [Operation in DocumentOperation]: ReturnType<DocumentCommandExecutors[Operation]> };
type DispatchTable = { [Operation in DocumentOperation]: (command: CommandFor<Operation>) => DocumentResultMap[Operation] };
function invokeDocument<Operation extends DocumentOperation>(table: DispatchTable, operation: Operation, command: CommandFor<Operation>): DocumentResultMap[Operation] {
  return table[operation](command);
}
function isDocumentCommand(command: Command, table: DocumentCommandExecutors): command is CommandFor<DocumentOperation> {
  return Object.hasOwn(table, command.operation);
}
export async function executeDocumentCommand(options: Parameters<typeof createDocumentCommandExecutors>[0]) {
  const executor = createDocumentCommandExecutors(options);
  if (!isDocumentCommand(options.command, executor.commands)) throw businessError('WORKBENCH_COMMANDS_DISCONNECTED_OPERATION', { v1: options.command.operation });
  return invokeDocument(executor.commands, options.command.operation, options.command);
}

type DeclaredFields<Value> = { [Key in keyof Value as string extends Key ? never : number extends Key ? never : Key]: Value[Key] };
type UsedFields<Value, Fields = DeclaredFields<Value>> = { [Key in keyof Fields]-?: [Exclude<Fields[Key], undefined>] extends [never] ? never : Key }[keyof Fields];
type UndeclaredExecutorParameters = { [Operation in DocumentOperation]: Exclude<UsedFields<Extract<Parameters<DocumentCommandExecutors[Operation]>[0], { operation: Operation }>>,
  typeof COMMAND_ENVELOPE_KEYS[number] | keyof typeof COMMON_PARAMS | ((typeof OPERATIONS)[Operation] extends { params: infer Params } ? keyof Params : never)> }[DocumentOperation];
type NoUndeclaredParameters<Value extends never> = Value;
export type CoreCommandParameterCheck = NoUndeclaredParameters<UndeclaredExecutorParameters>;
