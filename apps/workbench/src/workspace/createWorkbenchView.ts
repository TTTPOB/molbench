import { designateTarget, replacementSourceFor } from '../materials/projectMaterialActions.ts';
import type usePrimerDisplayProjection from '../primers/usePrimerDisplayProjection.ts';
import { localizedError, t } from '@molbench/i18n';
import { uniqueAnnotationIds } from '@molbench/core/editor/annotationFocus';
import { businessError } from '@molbench/protocol/errors';
import { createTaskActions, type TaskHost } from './createTaskActions';
import type { AnnotationFocus, Camera, ConfiguredDisplaySettings, DocumentViewState, FindState, FocusOptions, ViewNavigation, ViewSelection, ViewSnapshot } from '@molbench/core/editor/viewTypes';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import type { Identifier } from '@molbench/protocol/schema';
import { canStageContentEdit } from '@molbench/core/document/editAdapter';
import type { PublishedView } from '../session/viewIdentity.ts';
import type { EditorAccess, WorkbenchPorts, PrimerTools, ProjectChanges, ProjectNavigation, SelectionActions } from '@molbench/ui/components/WorkbenchViewContext';
import { describeScheme } from '@molbench/core/document/projectTarget';
import { projectSnapshotData } from '@molbench/core/sequenceProjection';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import MainSequenceAnalysisProvider from '../editor/MainSequenceAnalysisProvider';
import { calculatePrimerEnzymeProduct } from '../primers/primerEnzymeProduct';

type Snapshot = ReturnType<WorkbenchDocumentRuntime['c']['getState']>;
/** Edit the published material only. A predicted draft can precede activation of its own tab. */
export function editorAccess(state: Pick<Snapshot, 'project' | 'draft'> | null, target?: PublishedView): EditorAccess {
  const id = target?.sequenceId;
  if (!state || !target || id == null) return { controlsDraft: false,
    annotationBlock: 'collab:sequenceToolCommands.synchronizing', contentBlock: 'collab:sequenceToolCommands.synchronizing' };
  const controlsDraft = state.draft?.targetId === id && (target.independentDNA || target.materialView);
  const annotationBlock = state.draft && !controlsDraft ? 'ui:navigationScope.draftReadOnly' : null;
  return { controlsDraft, annotationBlock,
    contentBlock: annotationBlock ?? (canStageContentEdit(state.project, id, target.independentDNA) ? null : 'collab:inputImpact.readOnly') };
}

export interface WorkbenchViewPresentation {
  busy: boolean; descriptionDraft: string | null; activeSourceId: number | null; taskPrimerPair: ReturnType<PrimerTools['getPrimerEnzymePair']>;
}
export interface WorkbenchViewBindings extends TaskHost, Pick<SelectionActions, 'prepareSelectionLink'> {
  primerQuery?: Pick<ReturnType<typeof usePrimerDisplayProjection>, 'showQuery' | 'clearQuery'>;
  onSelectSequence?: ProjectNavigation['onSelectSequence'];
  scope(): { runtime: WorkbenchDocumentRuntime | null; documentKey: string | null; access: EditorAccess };
  presentation(): WorkbenchViewPresentation;
  documentAction<T>(action: (runtime: WorkbenchDocumentRuntime) => T | Promise<T>): Promise<T | undefined>;
  reportError(error: unknown): void;
  setSelectionPending(pending: boolean): void;
  setDescriptionDraft: ProjectChanges['setDescriptionDraft'];
  setProjectSection(value: string): void;
  closeNodeMenu(): void;
  setDocumentNotice(notice: string | null): void;
}

/** One view-port producer for the React shell and headless native viewport. */
export function createWorkbenchView(bindings: WorkbenchViewBindings): WorkbenchPorts {
  let boundRuntime: WorkbenchDocumentRuntime | null = null, boundKey: string | null = null, documentPort: DocumentViewState | null = null;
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
      interactionVersion: () => viewState.interactionVersion(documentKey),
      prepareMaterial: id => active.viewState.prepareMaterial(id),
      beginInteraction: materialId => active.viewState.beginInteraction(documentKey, materialId),
      select: (selection, intent = 'user') => { if (current()) return active.selectRange(selection, intent); },
      navigate: (selection, options) => { if (current()) active.viewState.navigate(selection, options, documentKey); },
      pendingNavigation: paneId => active.viewState.pendingNavigation(paneId, documentKey),
      consumeNavigation: (paneId, requestId) => active.viewState.consumeNavigation(paneId, requestId, documentKey),
      focusAnnotation: (target, options?: FocusOptions) => { if (current()) active.viewState.focusAnnotation(target, options); },
      deleteFocusedAnnotations: async deleteSequence => {
        if (!current()) return false;
        const access = bindings.scope().access;
        const reason = deleteSequence ? access.contentBlock : access.annotationBlock;
        if (reason) throw new Error(t(reason));
        return active.viewState.deleteFocusedAnnotations(deleteSequence);
      },
      write: (field, value, intent, pane, materialId) => active.viewState.write(field, value, documentKey, intent, pane, materialId),
    };
    return documentPort;
  };
  const active = () => bindings.scope().runtime;
  const editable = () => {
    const { runtime, access } = bindings.scope();
    return access.annotationBlock ? undefined : runtime;
  };
  const requireRuntime = () => {
    const runtime = bindings.current();
    if (!runtime) throw localizedError('WORKBENCH_UNINITIALIZED');
    return runtime;
  };
  const project = () => active()?.getPublishedContent().project;
  return {
    ...createTaskActions(bindings, requireRuntime),
    documentViewport: {
      getDocumentViewState: documentView,
    },
    editorSourceView: {
      getCurrentEditorSource: () => active()?.getEditorSource() ?? null,
      subscribeEditorSource: listener => active()?.workspace.viewportSubscriptions.subscribeEditorSource(listener) ?? (() => {}),
      getEditorSelection: () => bindings.current()?.c.getState().selection ?? null,
      getAgentSelection: () => active()?.agentSelection,
      MainSequenceAnalysisProvider,
    },
    editorChanges: {
      getEditorAccess: () => bindings.scope().access,
      getRecordEditorEdit() { return editable()?.recordEditorEdit; },
      getRecordEditorInput() { return bindings.scope().access.contentBlock ? undefined : active()?.recordEditorInput; },
      setAnnotationsHidden: bindings.scope().access.annotationBlock ? undefined : (source, targets, hidden) => bindings.documentAction(runtime => {
        const record = runtime.toolRecords().currentRecord;
        if (runtime !== active() || runtime.activeDocument !== bindings.scope().documentKey || !record || record.sequenceId !== source.sequenceId || record.data !== source.molecule) throw businessError('EDIT_BASIS_CHANGED');
        const annotationIds = uniqueAnnotationIds(record.data, targets);
        return runtime.run({ operation: 'setAnnotationsHidden', documentKey: record.documentKey, sequenceId: record.sequenceId, annotationIds, hidden });
      }),
      canEditorUndo: () => bindings.current()?.c.getState().history.canUndo ?? false,
      canEditorRedo: () => bindings.current()?.c.getState().history.canRedo ?? false,
      onEditorUndo: () => bindings.current()?.stepHistory(-1)?.catch(bindings.reportError),
      onEditorRedo: () => bindings.current()?.stepHistory(1)?.catch(bindings.reportError),
    },
    selectionActions: {
      onCanonicalSelectionChange: (selection, intent) => documentView()?.select(selection, intent),
      onSelectionPendingChange: bindings.setSelectionPending,
      onMaterialSelectionChange: (id, selection, intent = 'user') => requireRuntime().updateMaterialSelection(id, selection, intent).catch(bindings.reportError),
      onMaterialSelectionFinished: (id, selection) => requireRuntime().finishMaterialSelection(id, selection).catch(bindings.reportError),
      prepareSelectionLink: bindings.prepareSelectionLink,
    },
    decisions: {
      requestDecision: bindings.requestDecision,
    },
    projectView: {
      getProjectSnapshot: () => {
        const owner = active();
        if (!owner) throw new Error('Project content requires an active document');
        return owner.getProjectSnapshot();
      },
      subscribeProject: listener => active()?.workspace.viewportSubscriptions.subscribeProject(listener) ?? (() => {}),
      getHasDraft() { return !!active()?.getPublishedContent().draft; },
      getBusy() { return bindings.presentation().busy; },
      getScheme() { const value = project(); return value ? describeScheme(value) : null; },
      getTargetName() {
        const value = project();
        if (!value) return null;
        const scheme = describeScheme(value);
        return scheme.target.status === 'resolved'
          ? materialDisplayName(scheme.target.sequenceId, projectSnapshotData(value).moleculesById[scheme.target.sequenceId], value) : null;
      },
      getProjectName() { return project()?.name || ''; },
      getConfirmedSequenceData: id => { const value = project(); return value ? projectSnapshotData(value).moleculesById[id] ?? null : null; },
      getMaterialDisplayName: id => {
        const value = project();
        return value ? materialDisplayName(id, { name: projectSnapshotData(value).moleculesById[id]?.name }, value) : undefined;
      },
      branchImpact: id => bindings.current()?.branchImpact(id),
      getInspectTerminalState() { return active()?.inspectTerminalState; },
    },
    projectChanges: {
      commitProjectChange: command => bindings.invoke(runtime => runtime.commitProjectChange(command)),
      onRenameProject: name => bindings.documentAction(runtime => runtime.commitProjectChange({ operation: 'previewProjectDetails', content: 'full', name })),
      onDesignateTarget: sequenceId => bindings.documentAction(runtime => designateTarget(runtime, sequenceId)),
      onRecompute: () => bindings.documentAction(async runtime => {
        const result = await runtime.run({ operation: 'previewRecompute', content: 'full', baseState: runtime.c.getState().baseState });
        const status = result && typeof result === 'object' && 'status' in result ? result.status : undefined;
        const notice = status === 'nothing' ? t('collab:scheme.recomputeNothing') : status === 'needs-target' ? t('collab:scheme.recomputeNeedsTarget') : null;
        bindings.setDocumentNotice(notice);
      }),
      getDescriptionDraft() { return bindings.presentation().descriptionDraft; },
      setDescriptionDraft: bindings.setDescriptionDraft,
    },
    projectNavigation: {
      onSelectSequence: bindings.onSelectSequence ?? (id => requireRuntime().selectSequence(id).then(() => bindings.setProjectSection('sequence')).catch(bindings.reportError)),
      onNavigateView: section => bindings.documentAction(async runtime => { await runtime.showDocument(runtime.workspace.projectFor(runtime.activeDocument)?.key || runtime.key); bindings.setProjectSection(section); }),
      openReplacement: (id, reload = false, documentKey) => {
        bindings.closeNodeMenu();
        bindings.invoke(async runtime => {
          const owner = documentKey ? runtime.workspace.documentSession(documentKey) : runtime;
          if (!owner) throw new Error(t('collab:documentMenu.materialUnavailable'));
          if (owner.c.getState().draft) throw new Error(t('collab:workbenchShell.resolveDraftBeforeReplacement'));
          const source = replacementSourceFor(owner, id);
          if (reload && !source) throw new Error(t('collab:workbenchShell.noFileHandle'));
          const project = owner.workspace.projectFor(owner.key) ?? owner;
          await owner.showDocument(project.key);
          if (bindings.current() === project) bindings.navigateContext({ type: 'openTool', tool: { type: 'replaceMaterials', targetId: id, reloadRequest: reload ? source : null } });
        }).catch(() => {});
      },
      openSource: id => requireRuntime().openSource(id),
    },
    materialFiles: {
      bindSequenceExport: id => requireRuntime().bindSequenceExport(id),
      importMaterials: files => bindings.invoke(runtime => runtime.importMaterials(files)),
    },
    primerTools: {
      openExistingPrimerBindings: request => { try { requireRuntime().openExistingPrimerBindings(request); } catch (error) { bindings.reportError(error); } },
      getSearchPrimerBindings() { return active()?.searchPrimerBindings; },
      calculatePrimerEnzymeProduct,
      getPrimerEnzymeSourceId() { return bindings.presentation().activeSourceId; },
      getPrimerEnzymePair() { return bindings.presentation().taskPrimerPair; },
      getRecordPrimerEdit() { return editable()?.recordPrimerEdit; },
      getInspectPrimerBinding() {
        const owner = active();
        if (!owner) return undefined;
        return ({ sequenceId, templateLocation, query }) => {
          if (owner !== bindings.current() || owner.currentSequenceId() !== sequenceId) return;
          const locate = (location: typeof templateLocation) => owner.inspectPrimerBinding({ sequenceId, templateLocation: location });
          if (query) bindings.primerQuery?.showQuery({ ...query, onLocate: locate });
          if (templateLocation) locate(templateLocation);
        };
      },
      clearPrimerQuery: () => { if (active() === bindings.current()) bindings.primerQuery?.clearQuery(); },
      primerDeletionImpact: ids => requireRuntime().primerDeletionImpact(ids),
    },
    verificationActions: {
      importVerification: (id, files, isCurrent) => bindings.invoke(runtime => runtime.importVerification(id, files, isCurrent), 'inline'),
      realignVerification: sequenceId => bindings.invoke(runtime => runtime.run({ operation: 'realignVerification', sequenceId })),
      readAttachment: id => requireRuntime().c.getAttachment(id),
    },
  };
}
