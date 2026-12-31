import { businessError, businessErrorData } from '@molbench/protocol/errors';
import type { Identifier } from '@molbench/protocol/schema';
import type { ViewIntent, EditorEditRequest } from '@molbench/core/editor/viewTypes';
import type { Span } from '@molbench/protocol/schema';
import type { Command } from '@molbench/protocol';
import { localizedError } from '@molbench/i18n';
import { endGeometry, assertTerminalPreviewCurrent } from '@molbench/core/endState';
import { inspectTerminalState, previewTerminalEdit } from '@molbench/core/terminalEditing';
import { toolLocationSelection, primerSearchSource } from '../workspace/workspaceToolSources.ts';
import { equal } from '@molbench/core/document/shared';
import { prepareAnnotationAdd, prepareSequenceEdit } from '@molbench/core/sequenceOperations';
import { normalizeEditEvent } from '@molbench/core/document/sequenceData';
import { createEditorCompositionGate } from '../editor/editorComposition.ts';
import { searchPrimerBindings, searchPrimerBindingsBatch, dialogPrimerChange } from '@molbench/core/primerBindingSearch';
import { api } from '@molbench/core/runtime/api';
import type { RuntimeSelection, DocumentData, WorkspaceData } from './viewportState.ts';
import type { installDocuments } from './documents.ts';
import type { installCommands } from './commands.ts';
import type { createEditBatch } from './editBatch.ts';
import type { WorkspaceRun } from './workspaceCommands.ts';
import { uniqueAnnotationIds } from '@molbench/core/editor/annotationFocus';
import type { EditorSource } from '@molbench/core/editor/viewTypes';
import type { ProjectView, PrimerTools } from '@molbench/ui/components/WorkbenchViewContext';
import type { createSessionMirror } from './mirror.ts';
import type { installProjection } from './projection.ts';
import { isHistoryDecisionCancelled, type installHistoryDecision } from './historyDecision.ts';
function isProposalFields(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function proposalFields(value: unknown): Record<string, unknown> {
  if (!isProposalFields(value)) throw localizedError('EDIT_BASIS_CHANGED');
  return value;
}
function proposalTarget(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') throw localizedError('EDIT_BASIS_CHANGED');
  return value;
}
type Controller = ReturnType<typeof createSessionMirror>;
type ToolRange = Parameters<typeof toolLocationSelection>[0] & { source: Partial<Pick<ReturnType<ReturnType<typeof installProjection>['toolRecords']>['projectRecords'][number], 'key' | 'sequenceId' | 'documentKey'>> & { sequenceData?: Pick<import('@molbench/protocol/schema').Molecule, 'sequence' | 'circular'> }; span?: Span };
type EditContext = Pick<DocumentData, 'key' | 'pendingSaveTarget' | 'snapshot' | 'replaceRejectedMirror'> & Pick<WorkspaceData<unknown>, 'busy' | 'activeDocument' | 'documents'> & {
  locateToolRange: (input: ToolRange) => Promise<void>;
  workspace: {
    documentSession: (key?: string) => Pick<EditContext, 'locateToolRange'> | undefined;
    activate: (key: string) => Promise<unknown>; stateReceipts: { refresh: () => Promise<unknown> };
  };
  toolRecords: ReturnType<typeof installProjection>['toolRecords'];
  openSequenceDocument: ReturnType<typeof installDocuments>['openSequenceDocument'];
  showDocument: ReturnType<typeof installDocuments>['showDocument'];
  activateDraftDocument: ReturnType<typeof installDocuments>['activateDraftDocument'];
  viewState: ReturnType<typeof installDocuments>['viewState'];
  selectRange: (selection: RuntimeSelection | null, intent?: ViewIntent) => unknown;
  currentSequenceId: (viewKey?: string | null) => number | null;
  run: WorkspaceRun; edits: ReturnType<typeof createEditBatch>;
  commitProjectChange: ReturnType<typeof installCommands>['commitProjectChange'];
};
type EditOptions = {
  getRuntime: () => EditContext; c: Controller;
  selectedData: ReturnType<typeof installProjection>['selectedData'];
  guardedDispatch: ReturnType<typeof installHistoryDecision>['dispatch'];
  assertDescriptionCommitted: Controller['assertDescriptionCommitted'];
  projectView: ReturnType<typeof installProjection>['projectView']; clearOperationError: () => void;
  error: (cause: unknown) => unknown; isActive: () => boolean;
};
export function installEdits({ getRuntime, c, selectedData, guardedDispatch, assertDescriptionCommitted, projectView, clearOperationError, error, isActive }: EditOptions) {
  const actionLocateToolRange = async ({ source, span, location, boundary }: ToolRange): Promise<void> => {
    const target = getRuntime().workspace.documentSession(source.documentKey || source.key);
    if (source.documentKey && !target) throw localizedError('WORKBENCH_EDITS_COMPARISON_STATE_MISMATCH');
    if (target && target !== getRuntime()) {
      const key = source.documentKey || source.key;
      if (!key) throw new Error('Locating another document requires its comparison source key');
      await getRuntime().workspace.activate(key); return target.locateToolRange({ source, span, location, boundary });
    }
    const current = getRuntime().toolRecords().currentRecord;
    const sequenceId = source.sequenceId;
    if (sequenceId == null) throw localizedError('WORKBENCH_EDITS_COMPARISON_STATE_MISMATCH');
    const data = selectedData(sequenceId);
      if (source.sequenceData && (source.sequenceData.sequence !== data.sequence || !!source.sequenceData.circular !== !!data.circular)) {
        throw localizedError('WORKBENCH_EDITS_COMPARISON_STATE_MISMATCH');
      }
    if (current?.sequenceId !== sequenceId) await getRuntime().openSequenceDocument(sequenceId);
    const selection = toolLocationSelection({ location, boundary }, data.sequence.length, !!data.circular);
    getRuntime().selectRange(selection);
    getRuntime().viewState.navigate(c.getState().selection, { edge: 'start' });
  };
  const actionAddAnnotations = async ({ sequenceId, features, expectedSequenceData }: { sequenceId: number; features: Parameters<typeof prepareAnnotationAdd>[1]; expectedSequenceData: ReturnType<ReturnType<typeof installProjection>['selectedData']> }) => {
    const current = c.getState(), data = selectedData(sequenceId);
    if (current.draft && current.draft.targetId !== sequenceId) throw localizedError('WORKBENCH_EDITS_FINISH_DRAFT');
    if (!equal(data, expectedSequenceData)) throw localizedError('WORKBENCH_EDITS_ANNOTATION_LIST_STALE');
    const prepared = prepareAnnotationAdd(data, features);
    await guardedDispatch({ type: 'recordEdit', ...(!current.draft && { direct: true }), targetId: sequenceId, events: prepared.events, observedSequence: prepared.sequenceData.sequence, baseSequenceData: data, actor: 'human' });
    if (current.draft) await getRuntime().activateDraftDocument();
    return c.getState().baseState;
  };
  // The annotation-list delete reuses the generic in-place annotation command, so it
  // shares one preview, one deletion impact and one Undo step with the Agent path.
  const actionRemoveAnnotations = async ({ source, targets }: { source: EditorSource; targets: readonly { collection: string; id: Identifier }[] }) => {
    const record = getRuntime().toolRecords().currentRecord;
    if (!isActive() || !record || record.sequenceId !== source.sequenceId || record.data !== source.molecule) throw businessError('EDIT_BASIS_CHANGED');
    const { sequenceId } = record;
    const annotationIds = uniqueAnnotationIds(record.data, targets);
    const preview = await getRuntime().run<Command<'previewAnnotationChange'>>({ operation: 'previewAnnotationChange', content: 'full', changes: [{ sequenceId, removeIds: annotationIds }] });
    if (preview === null) throw businessError('STALE_PREVIEW');
    if (preview.status === 'empty') return { status: 'empty', removed: 0 };
    if (!('candidates' in preview)) throw businessError('STALE_PREVIEW');
    const candidate = preview.candidates[0];
    if (!candidate) throw businessError('CANDIDATE_REQUIRED');
    await getRuntime().run<Command<'commitCandidate'>>({ operation: 'commitCandidate', candidateId: candidate.candidateId, baseState: preview.baseState });
    const removed = 'annotations' in preview && isProposalFields(preview.annotations) ? preview.annotations.removed : undefined;
    if (removed != null && typeof removed !== 'number') throw businessError('STALE_PREVIEW');
    return { status: 'removed', removed: removed ?? 0, deletionImpact: candidate.deletionImpact };
  };
  const actionAttachExistingPrimer = async ({ sequenceId, primerId, bindingSearch, expectedSequenceData }: { sequenceId: number; primerId: number; bindingSearch: Parameters<typeof dialogPrimerChange>[0]['bindingSearch']; expectedSequenceData: ReturnType<ReturnType<typeof installProjection>['selectedData']> }) => {
    if (!equal(selectedData(sequenceId), expectedSequenceData)) throw localizedError('WORKBENCH_EDITS_SEARCH_STALE');
    const primer = c.getState().project.strategy.primers.find(item => item.id === primerId);
    if (!primer) throw localizedError('WORKBENCH_EDITS_MISSING_EXISTING_PRIMER');
    const editKey = c.getState().draft?.primerChanges.find(change => change.primerId === primerId)?.editKey || 'existing-' + crypto.randomUUID();
    return actionRecordPrimerEdit({ targetId: sequenceId, originalPrimerId: primerId, editKey,
      name: primer.name, sequence: primer.sequence, bindingSearch, attach: true }, true);
  };
  const actionInspectTerminalState = async ({ sequenceId, sequenceData }: Parameters<NonNullable<ReturnType<ProjectView['getInspectTerminalState']>>>[0]) => {
    // Read-only views may inspect their committed snapshot without selecting it
    // or accidentally using an unresolved draft from the main canvas.
    const data = sequenceData ?? selectedData(sequenceId);
    return inspectTerminalState({ sequenceId, sequenceData: data, api });
  };
  const actionPreviewTerminalEdit = async (operation: Parameters<typeof previewTerminalEdit>[0]['operation'] & Pick<Parameters<typeof previewTerminalEdit>[0], 'sequenceId'>) => {
    const data = selectedData(operation.sequenceId);
    const result = await previewTerminalEdit({ sequenceId: operation.sequenceId, sequenceData: data, operation, api });
    assertTerminalPreviewCurrent(result, selectedData(operation.sequenceId));
    return result;
  };
  const actionApplyTerminalEdit = async (preview: Awaited<ReturnType<typeof previewTerminalEdit>>, actor = 'human') => {
    assertDescriptionCommitted();
    const targetId = preview.edit.sequenceId, s = c.getState();
    if (s.draft && s.draft.targetId !== targetId) throw localizedError('WORKBENCH_EDITS_FINISH_DRAFT');
    assertTerminalPreviewCurrent(preview, selectedData(targetId));
    await guardedDispatch({ type: 'recordEdit', targetId, baseSequenceData: selectedData(targetId), events: preview.edit.events, observedSequence: preview.sequenceData.sequence, actor });
    await projectView(); await getRuntime().activateDraftDocument();
    return c.getState().baseState;
  };
  const actionRecordEditorEdit = (request: unknown): boolean | Promise<boolean> => {
    const { targetId: rawTarget, baseSequenceData, events, observedSequence } = proposalFields(request);
    const targetId = proposalTarget(rawTarget);
    if (!Array.isArray(events)) throw localizedError('EDIT_BASIS_CHANGED');
    if (getRuntime().busy && getRuntime().pendingSaveTarget?.editable !== 'writing') throw localizedError('OPERATION_IN_PROGRESS');
    assertDescriptionCommitted();
    const current = selectedData(targetId, c.getState());
    if (!isActive() || getRuntime().currentSequenceId() !== targetId || current !== baseSequenceData && !equal(current, baseSequenceData)) {
      throw localizedError('EDIT_BASIS_CHANGED');
    }
    if (!events.length) {
      if (observedSequence !== current.sequence) throw localizedError('EDIT_RESULT_MISMATCH');
      return true;
    }
    // Every UI intent crosses the same annotation-ID normalization boundary before replay.
    const prepared = prepareSequenceEdit(current, events.map(event => normalizeEditEvent(event)));
    const result = guardedDispatch({ type: 'recordEdit', ...(!c.getState().draft && { direct: true }), targetId, baseSequenceData: current, events: prepared.events,
      observedSequence, actor: 'human' });
    return result instanceof Promise ? result.then(() => true) : true;
  };
  const rejectNativeEdit = async (cause: unknown) => {
    if (isHistoryDecisionCancelled(cause)) return false;
    error(cause);
    if (businessErrorData(cause).code === 'EDIT_RESULT_MISMATCH') {
      // Preserve earlier accepted fine steps, then restore the actual session snapshot.
      await getRuntime().edits.flush();
      getRuntime().replaceRejectedMirror = true;
      await getRuntime().workspace.stateReceipts.refresh();
      await projectView({ preserveSection: true, force: true });
    }
    return false;
  };
  const actionCompositionGate = createEditorCompositionGate((proposal: unknown) => {
    try {
      const accepted = actionRecordEditorEdit(proposal);
      return accepted instanceof Promise ? accepted.catch(rejectNativeEdit) : accepted;
    }
    catch (cause) { return rejectNativeEdit(cause); }
  });
  const actionRecordEditorInput = (request: EditorEditRequest) => actionCompositionGate.change(request, {});
  const templateBasis = <Id extends number | string | null | undefined>(sequenceId: Id) => { const draft = c.getState().draft; return { sequenceId, documentKey: getRuntime().key, templateVersion: draft && draft.targetId === sequenceId ? draft.templateVersion || 0 : 0 }; };
  const primerSource = (sequenceId: number | string | null | undefined) => {
    const s = c.getState();
    const source = primerSearchSource(sequenceId, s.project, s.draft, selectedData);
    return { ...source, viewKey: getRuntime().activeDocument, templateBasis: templateBasis(source.apiSequenceId) };
  };
  // Direct edits have no persistent draft version. Keep the exact search template
  // with its live UI result, not in the document or the wire evidence.
  const searchTemplates = new WeakMap<object, ReturnType<typeof selectedData>>();
  const sameTemplate = (a: ReturnType<typeof selectedData> | undefined, b: ReturnType<typeof selectedData>) =>
    a && a.sequence === b.sequence && !!a.circular === !!b.circular && equal(endGeometry(a), endGeometry(b));
  const actionSearchPrimerBindings = async ({ sequenceId, primer, ...options }: Parameters<NonNullable<ReturnType<PrimerTools['getSearchPrimerBindings']>>>[0]) => {
    const source = primerSource(sequenceId), data = source.data, basis = source.templateBasis;
    const result = await searchPrimerBindings({ sequenceId: source.apiSequenceId, sequenceData: data, templateSequence: source.templateSequence, primer, settings: c.getState().project.strategy.globalPrimerSettings, ...options, api });
    const latest = primerSource(sequenceId), current = latest.data;
    if (getRuntime().activeDocument !== source.viewKey || !sameTemplate(current, data) || !equal(latest.templateBasis, basis)) {
      throw localizedError('WORKBENCH_EDITS_BINDING_TEMPLATE_CHANGED');
    }
    const response = { ...result, templateBasis: basis };
    searchTemplates.set(response, data);
    return response;
  };
  // Read-only Gateway site lookup for task-local primer design: build the request
  // from the selected sequence record and let the production runtime perform it.
  const actionFindGatewaySites = async ({ sequenceId, greedy = false }: { sequenceId: Identifier; greedy?: boolean }) => {
    if (typeof sequenceId !== 'number' || !Number.isSafeInteger(sequenceId)) throw localizedError('WORKSPACE_TOOL_SOURCES_CLOSED_DOCUMENT');
    const source = primerSource(sequenceId);
    return api('annotation/get_gateway_sites', { ...source.data, id: source.apiSequenceId }, { greedy: greedy ? 'true' : 'false' });
  };
  const actionSearchDisplayPrimerBindings = ({ sequenceId, primers, ...options }: Omit<Parameters<typeof searchPrimerBindingsBatch>[0], 'sequenceData' | 'templateSequence' | 'settings' | 'api'>) => {
    const source = primerSource(sequenceId);
    return searchPrimerBindingsBatch({ sequenceId: source.apiSequenceId, sequenceData: source.data,
      templateSequence: source.templateSequence, primers, settings: getRuntime().snapshot.project.strategy.globalPrimerSettings, ...options, api });
  };
  const actionRecordPrimerEdit = async ({ targetId, editKey, originalPrimerId, annotationId, name, sequence, notes, oligoFeatures, endChemistry, bindingSearch, attach, actor = 'human' }: Parameters<NonNullable<ReturnType<PrimerTools['getRecordPrimerEdit']>>>[0], fromCommand = false) => {
    if (getRuntime().busy && !fromCommand) throw localizedError('WORKBENCH_EDITS_WAIT_TRANSACTION');
    assertDescriptionCommitted();
    const current = c.getState();
    if (current.draft && current.draft.targetId !== targetId) throw localizedError('WORKBENCH_EDITS_FINISH_DRAFT');
    const viewKey = getRuntime().activeDocument, basis = templateBasis(targetId);
    const search = isProposalFields(bindingSearch) ? bindingSearch : undefined;
    const searchBasis = search && isProposalFields(search.templateBasis) ? search.templateBasis : undefined;
    const baseline = current.draft?.sequenceData || selectedData(targetId);
    if (attach && (!search || !sameTemplate(searchTemplates.get(search), baseline) || search.stale || searchBasis?.documentKey !== basis.documentKey || searchBasis?.sequenceId !== basis.sequenceId || searchBasis?.templateVersion !== basis.templateVersion)) throw localizedError('WORKBENCH_EDITS_STALE_BINDING');
    const change = dialogPrimerChange({ editKey, originalPrimerId, annotationId, name, sequence, notes, oligoFeatures, endChemistry, bindingSearch, attach });
    await guardedDispatch({ type: 'recordPrimerEdit', ...(actor === 'human' && !current.draft && { direct: true }), targetId, baseSequenceData: baseline, actor, change });
    // Adopt the confirmed edit and any intervening Agent navigation before promoting its view.
    await getRuntime().edits.flush();
    if (current.draft && getRuntime().activeDocument === viewKey) await getRuntime().activateDraftDocument();
    return c.getState().baseState;
  };
  const actionInspectPrimerBinding = ({ sequenceId, templateLocation }: Omit<Parameters<NonNullable<ReturnType<PrimerTools['getInspectPrimerBinding']>>>[0], 'query'>) => {
    if (!isActive() || getRuntime().currentSequenceId() !== sequenceId || !templateLocation) return;
    const { data } = primerSource(sequenceId);
    clearOperationError();
    let selection;
    try { selection = toolLocationSelection({ location: templateLocation }, data.sequence.length, !!data.circular); }
    catch (cause) {
      if (businessErrorData(cause).code !== 'WORKSPACE_TOOL_SOURCES_DISJOINT_LOCATION') throw cause;
      error(localizedError('PRIMER_BINDING_DISJOINT_LOCATION'));
      return;
    }
    getRuntime().selectRange(selection);
    getRuntime().viewState.navigate(c.getState().selection, { edge: 'start' });
  };
  return { locateToolRange: actionLocateToolRange, addAnnotations: actionAddAnnotations, removeAnnotations: actionRemoveAnnotations, attachExistingPrimer: actionAttachExistingPrimer, inspectTerminalState: actionInspectTerminalState, previewTerminalEdit: actionPreviewTerminalEdit, applyTerminalEdit: actionApplyTerminalEdit, recordEditorEdit: actionRecordEditorEdit, compositionGate: actionCompositionGate, recordEditorInput: actionRecordEditorInput, searchPrimerBindings: actionSearchPrimerBindings, searchDisplayPrimerBindings: actionSearchDisplayPrimerBindings, findGatewaySites: actionFindGatewaySites, recordPrimerEdit: actionRecordPrimerEdit, inspectPrimerBinding: actionInspectPrimerBinding };
}
