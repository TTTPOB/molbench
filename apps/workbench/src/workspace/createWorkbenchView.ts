import type { AnnotationFocus, Camera, ConfiguredDisplaySettings, DocumentViewState, FindState, FocusOptions, ViewNavigation, ViewSelection, ViewSnapshot } from '@molbench/core/editor/viewTypes';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import type { Identifier } from '@molbench/protocol/schema';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import { describeScheme } from '@molbench/core/document/projectTarget';
import { taskMethodDefaults } from '@molbench/core/operations/taskMethods';
import { resolveTaskConflict } from './resolveTaskConflict';
import { projectSnapshotData } from '@molbench/core/sequenceProjection';
import { t, errorDisplayMessage } from '@molbench/i18n';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import NativeManualPrimerDialog from '../editor/NativeManualPrimerDialog.tsx';
import MainSequenceAnalysisProvider from '../editor/MainSequenceAnalysisProvider';
import { calculatePrimerEnzymeProduct } from '../primers/primerEnzymeProduct';

export type WorkbenchViewRuntime = WorkbenchDocumentRuntime;
type Snapshot = ReturnType<WorkbenchDocumentRuntime['c']['getState']>;
export interface WorkbenchViewPresentation {
  busy: boolean; descriptionDraft: string | null; activeSourceId: number | null; taskPrimerPair: ReturnType<WorkbenchView['getPrimerEnzymePair']>;
}
export interface WorkbenchViewBindings {
  scope(): { runtime: WorkbenchViewRuntime | null; documentKey: string | null; editorReadOnly?: boolean; continuingInput?: boolean };
  current(): WorkbenchViewRuntime | null;
  content(): Pick<Snapshot, 'project' | 'draft'> | null;
  presentation(): WorkbenchViewPresentation;
  requestDecision: WorkbenchView['requestDecision'];
  invoke<T>(action: (runtime: WorkbenchViewRuntime) => T | Promise<T>, errorTarget?: "global" | "inline"): Promise<T>;
  documentAction<T>(action: (runtime: WorkbenchViewRuntime) => T | Promise<T>): Promise<T | undefined>;
  reportError(error: unknown): void;
  setSelectionPending(pending: boolean): void;
  setDescriptionDraft: WorkbenchView['setDescriptionDraft'];
  setContextView(value: string): void; requestContext(): void; setProjectSection(value: string): void;
  openStartingMaterial(): void;
  requestOperationTask(): void;
  onTaskCancelled?(trigger: HTMLElement): void;
  closeNodeMenu(): void;
  setTool(tool: { type: 'replaceMaterials'; targetId: number; reloadRequest: { handle: FileSystemFileHandle } | null }): void;
  setDocumentNotice(notice: string | null): void;
}

/** The existing bound-file lookup is shared with the shell's material menu. */
export function replacementSourceFor(runtime: WorkbenchViewRuntime | null, id: number): { handle: FileSystemFileHandle } | null {
  if (!runtime) return null;
  const project = runtime.workspace.projectFor(runtime.key);
  const origin = project?.snapshot.project.materialFiles.findLast(file => file.sequenceIds.includes(id) && 'documentKey' in file && file.documentKey);
  if (!origin || !('documentKey' in origin) || typeof origin.documentKey !== 'string') return null;
  const source = runtime.workspace.documentSession(origin.documentKey);
  return source?.origin.sourceHandle ? { handle: source.origin.sourceHandle } : null;
}


/** One view-port producer for the React shell and headless native viewport. */
export function createWorkbenchView(bindings: WorkbenchViewBindings): WorkbenchView {
  let boundRuntime: WorkbenchViewRuntime | null = null, boundKey: string | null = null, documentPort: DocumentViewState | null = null;
  const documentView = () => {
    const { runtime: active, documentKey } = bindings.scope();
    if (!active) return null;
    if (documentKey === null) throw new Error('An active workbench view requires its document key');
    if (active === boundRuntime && documentKey === boundKey) return documentPort;
    boundRuntime = active; boundKey = documentKey;
    const current = () => bindings.current() === active && active.activeDocument === documentKey;
    const viewState = active.viewState;
    function read(field: 'selection'): ViewSelection | null;
    function read(field: 'findTool'): FindState | undefined;
    function read(field: 'propertiesTool'): ViewSnapshot['fields']['propertiesTool'];
    function read(field: 'navigation'): ViewNavigation | null;
    function read(field: 'focus'): AnnotationFocus | null;
    function read(field: 'display', pane?: string, materialId?: Identifier): ConfiguredDisplaySettings;
    function read(field: 'camera', pane?: string, materialId?: Identifier): Camera | undefined;
    function read(field: string, pane?: string, materialId?: Identifier): unknown;
    function read(field: string, pane?: string, materialId?: Identifier): unknown { return viewState.read(field, documentKey, pane, materialId); }
    documentPort = {
      documentKey, sceneKey: active.key, subscribe: active.viewState.subscribe, getSnapshot: active.viewState.getSnapshot, read,
      prepareMaterial: id => active.viewState.prepareMaterial(id),
      beginInteraction: materialId => active.viewState.beginInteraction(documentKey, materialId),
      select: (selection, intent = 'user') => { if (current()) return active.selectRange(selection, intent); },
      navigate: (selection, options) => { if (current()) active.viewState.navigate(selection, options, documentKey); },
      pendingNavigation: paneId => active.viewState.pendingNavigation(paneId, documentKey),
      consumeNavigation: (paneId, requestId) => active.viewState.consumeNavigation(paneId, requestId, documentKey),
      focusAnnotation: (target, options?: FocusOptions) => { if (current()) active.viewState.focusAnnotation(target, options); },
      deleteFocusedAnnotations: deleteSequence => active.viewState.deleteFocusedAnnotations(deleteSequence),
      write: (field, value, intent, pane, materialId) => active.viewState.write(field, value, documentKey, intent, pane, materialId),
    };
    return documentPort;
  };
  const active = () => bindings.scope().runtime;
  const editable = () => {
    const { runtime, editorReadOnly } = bindings.scope();
    return editorReadOnly ? undefined : runtime;
  };
  const requireRuntime = () => {
    const runtime = bindings.current();
    if (!runtime) throw Object.assign(new Error('WORKBENCH_UNINITIALIZED'), { code: 'WORKBENCH_UNINITIALIZED', params: {} });
    return runtime;
  };
  const project = () => bindings.content()?.project;
  return {
    getDocumentViewState: documentView, requestDecision: bindings.requestDecision,
    onCanonicalSelectionChange: (selection, intent) => documentView()?.select(selection, intent),
    onSelectionPendingChange: bindings.setSelectionPending,
    getAgentSelection: () => active()?.agentSelection,
    getCurrentEditorSource: () => active()?.getEditorSource() ?? null,
    subscribeEditorSource: listener => active()?.subscribeEditorSource(listener) ?? (() => {}),
    getHasDraft() { return !!bindings.content()?.draft; },
    getBusy() { return bindings.presentation().busy; },
    onRecompute: () => bindings.documentAction(async runtime => {
      const result = await runtime.run({ operation: 'previewRecompute', content: 'full', baseState: runtime.c.getState().baseState });
      const status = result && typeof result === 'object' && 'status' in result ? result.status : undefined;
      const notice = status === 'nothing' ? t('collab:scheme.recomputeNothing') : status === 'needs-target' ? t('collab:scheme.recomputeNeedsTarget') : null;
      bindings.setDocumentNotice(notice);
    }),
    getScheme() { const value = project(); return value ? describeScheme(value) : null; },
    getTargetName() {
      const value = project();
      if (!value) return null;
      const scheme = describeScheme(value);
      return scheme.target.status === 'resolved'
        ? materialDisplayName(scheme.target.sequenceId, projectSnapshotData(value).moleculesById[scheme.target.sequenceId], value) : null;
    },

    getProjectName() { return project()?.name || ''; },
    onRenameProject: name => bindings.documentAction(runtime => runtime.commitProjectChange({ operation: 'previewProjectDetails', content: 'full', name })),
    onDesignateTarget: sequenceId => bindings.documentAction(runtime => runtime.commitProjectChange({ operation: 'previewDesignateTarget', content: 'full', sequenceId })),
    getBaseSequenceData: id => requireRuntime().selectedData(id), getEditorSelection: () => bindings.current()?.c.getState().selection ?? null,
    getConfirmedSequenceData: id => { const value = project(); return value ? projectSnapshotData(value).moleculesById[id] ?? null : null; },
    bindSequenceExport: id => requireRuntime().bindSequenceExport(id),
    getMaterialDisplayName: id => {
      const value = project();
      return value ? materialDisplayName(id, { name: projectSnapshotData(value).moleculesById[id]?.name }, value) : undefined;
    },
    openExistingPrimerBindings: request => { try { requireRuntime().openExistingPrimerBindings(request); } catch (error) { bindings.reportError(error); } },
    openTaskTemplate: id => requireRuntime().openSequenceDocument(id),
    designTaskPrimers: command => bindings.invoke(runtime => runtime.run({ ...command, operation: 'previewPrimerDesign', content: 'full' })),
    getSearchPrimerBindings() { return active()?.searchPrimerBindings; }, calculatePrimerEnzymeProduct,
    findGatewaySites: async request => {
      const runtime = requireRuntime();
      return runtime.findGatewaySites(request);
    },
    getPrimerEnzymeSourceId() { return bindings.presentation().activeSourceId; }, getPrimerEnzymePair() { return bindings.presentation().taskPrimerPair; },
    getRecordPrimerEdit() { return editable()?.recordPrimerEdit; },
    setAnnotationsHidden: bindings.scope().editorReadOnly ? undefined : (annotationIds, hidden) => bindings.documentAction(runtime => {
      const record = runtime.toolRecords().currentRecord;
      if (!record || typeof record.sequenceId !== 'number') throw Object.assign(new Error(t('collab:workbenchProjection.openDnaFirst')), { code: 'WORKBENCH_PROJECTION_OPEN_DNA_FIRST' });
      return runtime.run({ operation: 'setAnnotationsHidden', documentKey: record.documentKey, sequenceId: record.sequenceId, annotationIds, hidden });
    }),
    getInspectPrimerBinding() { return active()?.inspectPrimerBinding; }, getInspectTerminalState() { return active()?.inspectTerminalState; },
    clearPrimerQuery: () => bindings.current()?.primerPaint?.clearQuery(), openStartingMaterial: bindings.openStartingMaterial,
    commitProjectChange: command => bindings.invoke(runtime => runtime.commitProjectChange(command)),
    primerDeletionImpact: ids => requireRuntime().primerDeletionImpact(ids),
    importVerification: (id, files, isCurrent) => bindings.invoke(runtime => runtime.importVerification(id, files, isCurrent), 'inline'),
    realignVerification: sequenceId => bindings.invoke(runtime => runtime.run({ operation: 'realignVerification', sequenceId })),
    readAttachment: id => requireRuntime().c.getAttachment(id),
    previewOperation: command => bindings.invoke(async runtime => { const result = await runtime.run({ ...command, operation: 'previewOperation', content: 'full' }); bindings.setContextView('results'); bindings.requestContext(); return result; }),
    previewMaterial: command => bindings.invoke(runtime => runtime.run({ ...command, operation: 'previewMaterial', content: 'full' })),
    openOperationTask: (request, returnFocus) => {
      // The decision may outlive the selected range or the editor's current viewport.
      const requested = structuredClone(request);
      const trigger = returnFocus ?? document.activeElement;
      return bindings.invoke(async runtime => {
        const resolved = taskMethodDefaults(requested.method);
        const expected = { ...resolved.parameters, ...requested.parameters };
        const choice = await resolveTaskConflict(runtime, { ...requested, method: resolved.method, targetSourceId: null, parameters: expected }, bindings.requestDecision);
        if (choice === 'cancel' && trigger instanceof HTMLElement) bindings.onTaskCancelled?.(trigger);
        if (choice === 'continue') bindings.requestOperationTask();
        if (choice !== 'start') return;
        await runtime.updateTaskDraft({ method: resolved.method, targetSourceId: null, inputIds: [...requested.inputIds],
          parameters: { ...expected, ...(requested.selection ? { selection: requested.selection } : {}), ...(requested.prepareSelection ? { selectionPreparationPending: true } : {}) } });
        bindings.requestOperationTask();
        if (requested.prepareSelection) {
          try {
            await runtime.flushTaskDraft();
            await runtime.run({ operation: 'previewTaskDraft', content: 'full', humanConfirmation: true });
          } catch (error) {
            // Keep the configured task and expose a retryable design failure in its own panel.
            await runtime.updateTaskDraft({ parameters: { selectionPreparationError: errorDisplayMessage(error) } });
          }
        }
      });
    },
    previewTaskDraft: () => bindings.invoke(async runtime => { await runtime.flushTaskDraft(); return runtime.run({ operation: 'previewTaskDraft', content: 'full', humanConfirmation: true }); }),
    getTaskDraft: () => active()?.c.getState().taskDraft ?? null,
    subscribeTaskDraft: listener => active()?.c.subscribe(listener) ?? (() => {}),
    updateTaskDraft: command => requireRuntime().updateTaskDraft(command),
    discardTaskDraft: () => requireRuntime().discardTaskDraft(),
    flushTaskDraft: () => requireRuntime().flushTaskDraft(),
    importMaterials: files => bindings.invoke(runtime => runtime.importMaterials(files)),
    branchImpact: id => bindings.current()?.branchImpact(id), openSource: id => requireRuntime().openSource(id), openReplacement: (id, reload = false, documentKey) => {
      bindings.closeNodeMenu();
      bindings.invoke(async runtime => {
        const owner = documentKey ? runtime.workspace.documentSession(documentKey) : runtime;
        if (!owner) throw new Error(t('collab:documentMenu.materialUnavailable'));
        if (owner.c.getState().draft) throw new Error(t('collab:workbenchShell.resolveDraftBeforeReplacement'));
        const source = replacementSourceFor(owner, id);
        if (reload && !source) throw new Error(t('collab:workbenchShell.noFileHandle'));
        await owner.showDocument(owner.workspace.projectFor(owner.key)?.key || owner.key);
        bindings.setTool({ type: 'replaceMaterials', targetId: id, reloadRequest: reload ? source : null }); bindings.setContextView('tools'); bindings.requestContext();
      }).catch(() => {});
    },
    getDescriptionDraft() { return bindings.presentation().descriptionDraft; }, setDescriptionDraft: bindings.setDescriptionDraft,
    onSelectSequence: id => requireRuntime().selectSequence(id).then(() => bindings.setProjectSection('sequence')).catch(bindings.reportError),
    NativeManualPrimerDialog, MainSequenceAnalysisProvider,
    // Overlay gestures must not acquire the content-command busy gate between update and release.
    onMaterialSelectionChange: (id, selection, intent = 'user') => requireRuntime().updateMaterialSelection(id, selection, intent).catch(bindings.reportError),
    onMaterialSelectionFinished: (id, selection) => requireRuntime().finishMaterialSelection(id, selection).catch(bindings.reportError),
    getContinuingEditorInput: id => bindings.scope().continuingInput ? active()?.continuingInput(id) : undefined,
    getRecordEditorEdit() { return editable()?.recordEditorEdit; }, getRecordEditorInput() { return editable()?.recordEditorInput; },
    // Rendering can outlive the current runtime during viewport teardown or startup.
    canEditorUndo: () => bindings.current()?.c.getState().history.canUndo ?? false, canEditorRedo: () => bindings.current()?.c.getState().history.canRedo ?? false,

    onEditorUndo: () => bindings.current()?.run({ operation: 'jump', cursor: requireRuntime().c.getState().history.cursor - 1 }).catch(bindings.reportError),
    onEditorRedo: () => bindings.current()?.run({ operation: 'jump', cursor: requireRuntime().c.getState().history.cursor + 1 }).catch(bindings.reportError),
    onNavigateView: section => bindings.documentAction(async runtime => { await runtime.showDocument(runtime.workspace.projectFor(runtime.activeDocument)?.key || runtime.key); bindings.setProjectSection(section); }),
  } satisfies WorkbenchView;
}
