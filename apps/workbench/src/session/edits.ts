import { editorViews } from '../editor/controllerPort.ts';
import { CoreError } from '@molbench/core/document/shared';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import type { Identifier } from '@molbench/protocol/schema';
import type { ViewIntent, EditorEditRequest } from '@molbench/core/editor/viewTypes';
import type { Span } from '@molbench/protocol/schema';
import type { Command } from '@molbench/protocol';
import { t } from '@molbench/i18n';
import { endGeometry, assertTerminalPreviewCurrent } from '@molbench/core/endState';
import { inspectTerminalState, previewTerminalEdit } from '@molbench/core/terminalEditing';
import { toolLocationSelection, primerSearchSource } from '../workspace/workspaceToolSources.ts';
import { equal } from '@molbench/core/document/shared';
import { prepareAnnotationAdd, prepareSequenceEdit } from '@molbench/core/sequenceOperations';
import { normalizeEditEvent } from '@molbench/core/document/editAdapter';
import { normalizePrimerChange, applyPrimerChange } from '@molbench/core/document/primerEdits';
import { createEditorCompositionGate } from '../editor/editorComposition.ts';
import { searchPrimerBindings, searchPrimerBindingsBatch, dialogPrimerChange } from '@molbench/core/primerBindingSearch';
import { api } from '@molbench/core/runtime/api';
import type { RuntimeOptions, RuntimeSelection, DocumentData, WorkspaceData } from './createRuntime.ts';
import type { installDocuments } from './documents.ts';
import type { installCommands } from './commands.ts';
import type { createEditBatch } from './editBatch.ts';
import type { WorkspaceRun } from './workspaceCommands.ts';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import type { createSessionMirror } from './mirror.ts';
import type { installProjection } from './projection.ts';
import { isHistoryDecisionCancelled, type installHistoryDecision } from './historyDecision.ts';
function isProposalFields(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function proposalFields(value: unknown): Record<string, unknown> {
  if (!isProposalFields(value)) throw new CoreError('EDIT_BASIS_CHANGED', t('collab:business.EDIT_BASIS_CHANGED'));
  return value;
}
function proposalTarget(value: unknown) {
  if (typeof value !== 'number' && typeof value !== 'string') throw new CoreError('EDIT_BASIS_CHANGED', t('collab:business.EDIT_BASIS_CHANGED'));
  return value;
}
function hasNumericTarget(value: { targetId: unknown }): value is { targetId: number } { return typeof value.targetId === 'number'; }
type Controller = ReturnType<typeof createSessionMirror>;
type EditContext = Pick<DocumentData, 'kind' | 'workspace' | 'key' | 'snapshot' | 'replaceRejectedMirror' | 'primerPaint'> & Pick<WorkspaceData, 'busy' | 'activeDocument' | 'documents'> & {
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
type EditOptions = Pick<RuntimeOptions, 'store'> & {
  getRuntime: () => EditContext; c: Controller;
  selectedData: ReturnType<typeof installProjection>['selectedData'];
  guardedDispatch: ReturnType<typeof installHistoryDecision>['dispatch'];
  assertDescriptionCommitted: Controller['assertDescriptionCommitted'];
  projectView: ReturnType<typeof installProjection>['projectView']; clearOperationError: () => void;
  error: (cause: unknown) => unknown; isActive: () => boolean;
};
export function installEdits({ getRuntime, c, store, selectedData, guardedDispatch, assertDescriptionCommitted, projectView, clearOperationError, error, isActive }: EditOptions) {
  const actionLocateToolRange = async ({ source, span, location, boundary }: Parameters<typeof toolLocationSelection>[0] & { source: Partial<Pick<ReturnType<ReturnType<typeof installProjection>['toolRecords']>['comparisonSources'][number], 'key' | 'sequenceId' | 'documentKey'>> & { sequenceData?: Pick<import('@molbench/protocol/schema').Molecule, 'sequence' | 'circular'> }; span?: Span }): Promise<void> => {
    const target = getRuntime().workspace?.documentSession(source.documentKey || source.key);
    if (target && target !== getRuntime()) {
      const key = source.documentKey || source.key;
      if (!key) throw new Error('Locating another document requires its comparison source key');
      await getRuntime().workspace.activate(key); return target.locateToolRange({ source, span, location, boundary });
    }
    const current = getRuntime().toolRecords().currentRecord;
    const sequenceId = source.sequenceId;
    if (sequenceId == null) throw Object.assign(new Error(t('collab:workbenchEdits.comparisonStateMismatch')), { code: 'WORKBENCH_EDITS_COMPARISON_STATE_MISMATCH' });
    const data = selectedData(sequenceId);
      if (source.sequenceData && (source.sequenceData.sequence !== data.sequence || !!source.sequenceData.circular !== !!data.circular)) {
        throw Object.assign(new Error(t('collab:workbenchEdits.comparisonStateMismatch')), { code: 'WORKBENCH_EDITS_COMPARISON_STATE_MISMATCH' });
      }
    if (current?.sequenceId !== sequenceId) await getRuntime().openSequenceDocument(sequenceId);
    const selection = toolLocationSelection({ location, boundary }, data.sequence.length, !!data.circular);
    getRuntime().selectRange(selection);
    getRuntime().viewState.navigate(c.getState().selection, { edge: 'start' });
  };
  const actionAddAnnotations = async ({ sequenceId, features, expectedSequenceData }: { sequenceId: number; features: Parameters<typeof prepareAnnotationAdd>[1]; expectedSequenceData: ReturnType<ReturnType<typeof installProjection>['selectedData']> }) => {
    const current = c.getState(), data = selectedData(sequenceId);
    if (current.draft && current.draft.targetId !== sequenceId) throw Object.assign(new Error(t('collab:workbenchEdits.finishDraft')), { code: 'WORKBENCH_EDITS_FINISH_DRAFT' });
    if (!equal(data, expectedSequenceData)) throw Object.assign(new Error(t('collab:workbenchEdits.annotationListStale')), { code: 'WORKBENCH_EDITS_ANNOTATION_LIST_STALE' });
    const prepared = prepareAnnotationAdd(data, features);
    await guardedDispatch({ type: 'recordEdit', targetId: sequenceId, events: prepared.events, observedSequence: prepared.sequenceData.sequence, baseSequenceData: data, actor: 'human' });
    await projectView(); await getRuntime().activateDraftDocument();
  };
  // The annotation-list delete reuses the generic in-place annotation command, so it
  // shares one preview, one deletion impact and one Undo step with the Agent path.
  const actionRemoveAnnotations = async ({ annotationIds }: { annotationIds: Parameters<NonNullable<WorkbenchView['setAnnotationsHidden']>>[0] }) => {
    const sequenceId = getRuntime().toolRecords().currentRecord?.sequenceId;
    if (sequenceId == null) throw Object.assign(new Error(t('collab:workbenchEdits.annotationTargetRequired')), { code: 'WORKBENCH_EDITS_ANNOTATION_TARGET_REQUIRED' });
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
    if (!equal(selectedData(sequenceId), expectedSequenceData)) throw Object.assign(new Error(t('collab:workbenchEdits.searchStale')), { code: 'WORKBENCH_EDITS_SEARCH_STALE' });
    const primer = c.getState().project.strategy.primers.find(item => item.id === primerId);
    if (!primer) throw Object.assign(new Error(t('collab:workbenchEdits.missingExistingPrimer')), { code: 'WORKBENCH_EDITS_MISSING_EXISTING_PRIMER' });
    const editKey = c.getState().draft?.primerChanges.find(change => change.primerId === primerId)?.editKey || 'existing-' + crypto.randomUUID();
    return actionRecordPrimerEdit({ targetId: sequenceId, originalPrimerId: primerId, editKey,
      name: primer.name, sequence: primer.sequence, bindingSearch, attach: true }, true);
  };
  const actionInspectTerminalState = async ({ sequenceId, sequenceData }: Parameters<NonNullable<ReturnType<WorkbenchView['getInspectTerminalState']>>>[0]) => {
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
    if (s.draft && s.draft.targetId !== targetId) throw Object.assign(new Error(t('collab:workbenchEdits.finishDraft')), { code: 'WORKBENCH_EDITS_FINISH_DRAFT' });
    assertTerminalPreviewCurrent(preview, selectedData(targetId));
    await guardedDispatch({ type: 'recordEdit', targetId, baseSequenceData: selectedData(targetId), events: preview.edit.events, observedSequence: preview.sequenceData.sequence, actor });
    await projectView(); await getRuntime().activateDraftDocument();
    return c.getState().baseState;
  };
  // A native first step promotes the live project canvas, not a new editing surface.
  let promotingInput: number | null = null;
  const endInputPromotion = () => { promotingInput = null; };
  const actionRecordEditorEdit = (request: unknown, nativeInput = false): boolean | Promise<boolean> => {
    const { targetId: rawTarget, baseSequenceData, events, observedSequence } = proposalFields(request);
    const targetId = proposalTarget(rawTarget);
    if (!Array.isArray(events)) throw new CoreError('EDIT_BASIS_CHANGED', t('collab:business.EDIT_BASIS_CHANGED'));
    if (getRuntime().busy) throw new CoreError('OPERATION_IN_PROGRESS', t('collab:business.OPERATION_IN_PROGRESS'));
    assertDescriptionCommitted();
    const current = selectedData(targetId, c.getState());
    if (!isActive() || getRuntime().currentSequenceId() !== targetId || current !== baseSequenceData && !equal(current, baseSequenceData)) {
      throw new CoreError('EDIT_BASIS_CHANGED', t('collab:business.EDIT_BASIS_CHANGED'));
    }
    if (!events.length) {
      if (observedSequence !== current.sequence) throw new CoreError('EDIT_RESULT_MISMATCH', t('collab:business.EDIT_RESULT_MISMATCH'));
      return true;
    }
    // Every UI intent crosses the same annotation-ID normalization boundary before replay.
    const prepared = prepareSequenceEdit(current, events.map(event => normalizeEditEvent(event)));
    const firstInput = nativeInput && getRuntime().kind === 'project' && !c.getState().draft
      && getRuntime().activeDocument === getRuntime().key;
    const result = guardedDispatch({ type: 'recordEdit', targetId, baseSequenceData: current, events: prepared.events,
      observedSequence, actor: 'human' });
    // This is the first write to the real editor, after consent and the transaction.
    const projectAccepted = (next: ReturnType<Controller['getState']>) => {
      const accepted = next.draft;
      if (!accepted || promotingInput === accepted.targetId) return true;
      // A later edit can keep the original canvas active beyond the tab receipt.
      // Successful promotion ends at the actual viewport switch, not the HTTP reply.
      if (firstInput) {
        promotingInput = accepted.targetId;
        editorViews(store).state.invalidate();
      }
      getRuntime().activateDraftDocument().catch(cause => {
        if (firstInput) {
          endInputPromotion();
          editorViews(store).state.invalidate();
        }
        error(cause);
      });
      return true;
    };
    return result instanceof Promise ? result.then(projectAccepted) : projectAccepted(result);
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
      const accepted = actionRecordEditorEdit(proposal, true);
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
  const actionSearchPrimerBindings = async ({ sequenceId, primer, ...options }: Parameters<NonNullable<ReturnType<WorkbenchView['getSearchPrimerBindings']>>>[0]) => {
    const source = primerSource(sequenceId), data = source.data, basis = source.templateBasis;
    const result = await searchPrimerBindings({ sequenceId: source.apiSequenceId, sequenceData: data, templateSequence: source.templateSequence, primer, settings: c.getState().project.strategy.globalPrimerSettings, ...options, api });
    const latest = primerSource(sequenceId), current = latest.data;
    if (getRuntime().activeDocument !== source.viewKey || current.sequence !== data.sequence || !!current.circular !== !!data.circular
      || !equal(endGeometry(current), endGeometry(data)) || !equal(latest.templateBasis, basis)) {
      throw Object.assign(new Error(t('collab:workbenchEdits.bindingTemplateChanged')), { code: 'WORKBENCH_EDITS_BINDING_TEMPLATE_CHANGED' });
    }
    return { ...result, templateBasis: basis };
  };
  // Read-only Gateway site lookup for task-local primer design: build the request
  // from the selected sequence record and let the production runtime perform it.
  const actionFindGatewaySites = async ({ sequenceId, greedy = false }: { sequenceId: Identifier; greedy?: boolean }) => {
    if (typeof sequenceId !== 'number' || !Number.isSafeInteger(sequenceId)) throw Object.assign(new Error(t('collab:workspaceToolSources.closedDocument')), { code: 'WORKSPACE_TOOL_SOURCES_CLOSED_DOCUMENT' });
    const source = primerSource(sequenceId);
    return api('annotation/get_gateway_sites', { ...source.data, id: source.apiSequenceId }, { greedy: greedy ? 'true' : 'false' });
  };
  const actionSearchDisplayPrimerBindings = ({ sequenceId, primers, ...options }: Omit<Parameters<typeof searchPrimerBindingsBatch>[0], 'sequenceData' | 'templateSequence' | 'settings' | 'api'>) => {
    const source = primerSource(sequenceId);
    return searchPrimerBindingsBatch({ sequenceId: source.apiSequenceId, sequenceData: source.data,
      templateSequence: source.templateSequence, primers, settings: getRuntime().snapshot.project.strategy.globalPrimerSettings, ...options, api });
  };
  const actionRecordPrimerEdit = async ({ targetId, editKey, originalPrimerId, annotationId, name, sequence, notes, oligoFeatures, endChemistry, bindingSearch, attach, actor = 'human' }: Parameters<NonNullable<ReturnType<WorkbenchView['getRecordPrimerEdit']>>>[0], fromCommand = false) => {
    if (getRuntime().busy && !fromCommand) throw Object.assign(new Error(t('collab:workbenchEdits.waitTransaction')), { code: 'WORKBENCH_EDITS_WAIT_TRANSACTION' });
    assertDescriptionCommitted();
    const current = c.getState();
    if (current.draft && current.draft.targetId !== targetId) throw Object.assign(new Error(t('collab:workbenchEdits.finishDraft')), { code: 'WORKBENCH_EDITS_FINISH_DRAFT' });
    const viewKey = getRuntime().activeDocument, basis = templateBasis(targetId);
    const search = isProposalFields(bindingSearch) ? bindingSearch : undefined;
    const searchBasis = search && isProposalFields(search.templateBasis) ? search.templateBasis : undefined;
    if (attach && (!search || search.stale || searchBasis?.documentKey !== basis.documentKey || searchBasis?.sequenceId !== basis.sequenceId || searchBasis?.templateVersion !== basis.templateVersion)) throw Object.assign(new Error(t('collab:workbenchEdits.staleBinding')), { code: 'WORKBENCH_EDITS_STALE_BINDING' });
    const change = dialogPrimerChange({ editKey, originalPrimerId, annotationId, name, sequence, notes, oligoFeatures, endChemistry, bindingSearch, attach });
    const baseline = current.draft?.sequenceData || selectedData(targetId);
    const draft = current.draft || { targetId, templateVersion: 0, primerChanges: [], sequenceData: baseline, baseSequenceData: baseline };
    // Reuse core validation/projection before opening a new draft. A rejected Agent
    // payload must not leave an empty overlay or change the current selection.
    if (!hasNumericTarget(draft)) throw new CoreError('EDIT_BASIS_CHANGED', t('collab:business.EDIT_BASIS_CHANGED'));
    const normalized = normalizePrimerChange(change, draft, current.project);
    applyPrimerChange(draft.sequenceData, normalized, current.project, draft.baseSequenceData);
    await guardedDispatch({ type: 'recordPrimerEdit', targetId, baseSequenceData: baseline, actor, change });
    // Adopt the confirmed edit and any intervening Agent navigation before promoting its view.
    await getRuntime().edits.flush();
    await projectView();
    if (getRuntime().activeDocument === viewKey) await getRuntime().activateDraftDocument();
    return c.getState().baseState;
  };
  const actionInspectPrimerBinding = ({ sequenceId, templateLocation, query }: Omit<Parameters<NonNullable<ReturnType<WorkbenchView['getInspectPrimerBinding']>>>[0], 'query'> & { query?: Omit<Parameters<NonNullable<DocumentData['primerPaint']>['showQuery']>[0], 'onLocate'> }) => {
    if (query && getRuntime().currentSequenceId() === sequenceId) getRuntime().primerPaint?.showQuery({ ...query, onLocate: templateLocation => actionInspectPrimerBinding({ sequenceId, templateLocation }) });
    if (getRuntime().currentSequenceId() !== sequenceId || !templateLocation) return;
    const { data } = primerSource(sequenceId);
    clearOperationError();
    let selection;
    try { selection = toolLocationSelection({ location: templateLocation }, data.sequence.length, !!data.circular); }
    catch (cause) {
      if (businessErrorData(cause).code !== 'WORKSPACE_TOOL_SOURCES_DISJOINT_LOCATION') throw cause;
      error(new CoreError('PRIMER_BINDING_DISJOINT_LOCATION', t('collab:business.PRIMER_BINDING_DISJOINT_LOCATION')));
      return;
    }
    getRuntime().selectRange(selection);
    getRuntime().viewState.navigate(c.getState().selection, { edge: 'start' });
  };
  const continuingInput = (id: number | string) => promotingInput === id && isActive()
    && getRuntime().activeDocument === getRuntime().key && c.getState().draft?.targetId === id
    && getRuntime().currentSequenceId() === id ? actionRecordEditorInput : undefined;
  return { continuingInput, endInputPromotion, locateToolRange: actionLocateToolRange, addAnnotations: actionAddAnnotations, removeAnnotations: actionRemoveAnnotations, attachExistingPrimer: actionAttachExistingPrimer, inspectTerminalState: actionInspectTerminalState, previewTerminalEdit: actionPreviewTerminalEdit, applyTerminalEdit: actionApplyTerminalEdit, recordEditorEdit: actionRecordEditorEdit, compositionGate: actionCompositionGate, recordEditorInput: actionRecordEditorInput, searchPrimerBindings: actionSearchPrimerBindings, searchDisplayPrimerBindings: actionSearchDisplayPrimerBindings, findGatewaySites: actionFindGatewaySites, recordPrimerEdit: actionRecordPrimerEdit, inspectPrimerBinding: actionInspectPrimerBinding };
}
