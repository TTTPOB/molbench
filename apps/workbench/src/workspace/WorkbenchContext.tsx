import { useTranslation } from '@molbench/i18n';
import { useEditorPreference } from '../editor/useEditorView.ts';
import React, { useEffect, useRef, useState } from 'react';
import { useStore } from 'react-redux';
import { useConfig } from '@molbench/ui/hooks/useConfig';
import useSequencingProjection from '@molbench/ui/hooks/useSequencingProjection';
import { createWorkbenchRuntime } from '../session/createRuntime.ts';
import { businessErrorData } from '@molbench/protocol/errors';
import { emptyRootsState } from '../library/browserRoots.ts';
import type { BrowserRootsState } from '../library/browserRoots.ts';
import { interactionView as projectInteractionView, invokeWorkbenchAction } from './workbenchPresentation';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { useDecisionDialog } from './DecisionDialog.tsx';
import BrowserPreferencesSync from '../preferences/BrowserPreferencesSync.tsx';
import type { RuntimeOptions, WorkbenchDocumentRuntime, WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';
import type { pinSequenceReference } from '../editor/sequenceContext.ts';
import type { DraftControls } from '../history/HistoryPanel';
import type ReplaceMaterialsPanel from '../materials/ReplaceMaterialsPanel.tsx';

export type WorkbenchConnectionState = {
  connected: boolean;
  connecting: boolean;
  takenOver: boolean;
  busy: boolean;
  error: string | (Pick<ReturnType<typeof businessErrorData>, 'code'> & Partial<Pick<ReturnType<typeof businessErrorData>, 'params' | 'details'>>);
  syncing: boolean;
  pendingEditCount: number;
  editSyncPaused: boolean;
  editResetPending: boolean;
  permissions: Awaited<ReturnType<typeof import('../session/sessionPermissions.ts').queryWorkspacePermissions>>['pending'];
  agentRequests?: import('../../../bridge/snapshot.ts').SessionBridgeEvents['agent-requests']['requests'];
};
type SetterValue<Setter> = Setter extends React.Dispatch<React.SetStateAction<infer Value>> ? Value : never;
type RuntimeState = SetterValue<RuntimeOptions['setState']>;
type ConnectionView = SetterValue<RuntimeOptions['setView']>;

type PrimerDraftEdit = Parameters<NonNullable<React.ComponentProps<typeof DraftControls>['onEditPrimer']>>[0];
type PrimerCandidate = Extract<NonNullable<NonNullable<RuntimeState>['preview']>['candidates'][number], { kind: 'primers' }>;
type PrimerCandidateEdit = {
  candidateId: PrimerCandidate['candidateId'];
  primer: PrimerCandidate['primers'][number];
  templateId: NonNullable<NonNullable<PrimerCandidate['templateRefs']>[number]>['sequenceId'];
};
type ReplacementStage = Parameters<React.ComponentProps<typeof ReplaceMaterialsPanel>['onStage']>;
export type WorkbenchReplacements = Record<string, ReplacementStage[2] & { pair: ReplacementStage[1] }>;

declare global {
  interface Window {
    __molbenchRuntimeCleanup?: ReturnType<typeof createWorkbenchRuntime> | null;
  }
}

const WorkbenchContext = React.createContext<ReturnType<typeof useWorkbenchValues>['context'] | null>(null);
const WorkbenchStatusContext = React.createContext<ReturnType<typeof useWorkbenchValues>['view'] | null>(null);
export function useWorkbench() { return React.useContext(WorkbenchContext); }
export function useWorkbenchStatus() {
  const status = React.useContext(WorkbenchStatusContext);
  if (!status) throw new Error('Workbench status requires WorkbenchProvider');
  return status;
}

function useWorkbenchValues() {
  useTranslation('collab');
  const store = useStore<ReturnType<ReturnType<typeof import('../store/createStore.ts').createWorkbenchStore>['getState']>, Parameters<ReturnType<typeof import('../store/createStore.ts').createWorkbenchStore>['dispatch']>[0]>();
  const { externalRequestsEnabled, excludedDirectoryNames } = useConfig();
  const runtime: RuntimeOptions['runtime'] = useRef(null);
  const prepareSequencing = useSequencingProjection();

  const initialView: WorkbenchConnectionState = { connected: false, connecting: true, takenOver: false, busy: false, error: '', syncing: false, pendingEditCount: 0, editSyncPaused: false, editResetPending: false, permissions: [] };
  const [view, setView] = useState<ConnectionView>(initialView);
  const [state, setState] = useState<RuntimeState>(null);
  const [candidateId, setCandidateId] = useState<SetterValue<RuntimeOptions['setCandidateId']>>(null);
  const [analysis, setAnalysis] = useState<Parameters<RuntimeOptions['setAnalysis']>[0]>(null);
  const [contextView, setContextView] = useState<string | null>('design');
  const [tool, setTool] = useState<SetterValue<RuntimeOptions['setTool']>>(null);
  const [rootState, setRootState] = useState<BrowserRootsState>(emptyRootsState);
  const libraryRoots = rootState.roots;
  const pickerAccess = rootState.activeRootId ? rootState.access[rootState.activeRootId] : libraryRoots.map(root => rootState.access[root.rootId]).find(access => access?.permission === 'granted');
  const pickerDirectory = pickerAccess?.permission === 'granted' ? pickerAccess.handle : null;
  const attachRoot = useLatestCallback(async (handle: FileSystemDirectoryHandle, options?: { expectedRootId?: string }) => {
    return await runtime.workspace?.library.attach(handle, options) ?? null;
  });
  const [replacements, setReplacements] = useState<SetterValue<RuntimeOptions['setReplacements']>>({});
  const [replayResult, setReplayResult] = useState<SetterValue<RuntimeOptions['setReplayResult']>>(null);
  const [nodeMenu, setNodeMenu] = useState<{ id: number; left: number; top: number; documentKey?: string; trigger?: HTMLElement; canExtend?: boolean } | null>(null);
  const [contextRequest, setContextRequest] = useState(0);
  const [reference, setReference] = useState<ReturnType<typeof pinSequenceReference> | null>(null);
  const [referenceReverse, setReferenceReverse] = useState(false);
  const [documents, setDocuments] = useState<SetterValue<RuntimeOptions['setDocuments']>>([]);
  const [activeDocument, setActiveDocument] = useState<SetterValue<RuntimeOptions['setActiveDocument']>>(null);
  const editorSequenceDataId = runtime.current?.getEditorSource()?.sequenceId;
  const descriptionDraft = runtime.workspace?.projectFor(activeDocument)?.c.getState().descriptionDraft ?? null;
  const setDescriptionDraft = useLatestCallback((value: Parameters<WorkbenchWorkspaceRuntime['setDescriptionDraft']>[1]) => {
    const workspace = runtime.workspace;
    if (workspace) {
      const project = workspace.projectFor(activeDocument);
      // Description input invalidates previews in the controller. Leave any pending review and the input intact.
      if (project && project.c.getState().preview?.status !== 'ready') workspace.setDescriptionDraft(project.key, value);
    }
  });
  const [verificationId, setVerificationId] = useState<Parameters<WorkbenchDocumentRuntime['openSequenceDocument']>[0] | null>(null);
  const [primerDialogEdit, setPrimerDialogEdit] = useState<PrimerDraftEdit | null>(null);
  const [primerCandidateEdit, setPrimerCandidateEdit] = useState<PrimerCandidateEdit | null>(null);
  const [activeSourceId, setActiveSourceId] = useState<SetterValue<RuntimeOptions['setActiveSourceId']>>(null);
  const [taskPrimerPair, setTaskPrimerPair] = useState<SetterValue<RuntimeOptions['setTaskPrimerPair']>>(null);
  // Row density is a portable browser preference, not project/history/command data.
  // The shown-Tm threshold has a single source in usePrimerDisplayProjection.
  const [minBasesPerRow, setMinBasesPerRow] = useEditorPreference('minBasesPerRow');
  const [maxBasesPerRow, setMaxBasesPerRow] = useEditorPreference('maxBasesPerRow');
  const { requestDecision, decisionDialog } = useDecisionDialog();
  const previewIdentity = state?.preview?.status === 'ready' && state.preview.presentation !== 'inline'
    && !runtime.current?.operationPresentation.isInlinePreview(state.preview)
    ? state.preview.previewId || state.preview.candidates.map(candidate => candidate.candidateId).join(':') : null;
  useEffect(() => {
    if (previewIdentity) { setContextView('results'); setContextRequest(value => value + 1); }
  }, [previewIdentity]);
  useEffect(() => {
    if (analysis) { setContextView('results'); setContextRequest(value => value + 1); }
  }, [analysis]);
  const [fileStatus, setFileStatus] = useState<SetterValue<RuntimeOptions['setFileStatus']>>({ state: 'unsaved', notice: 'startup' });
  const [projectSection, setProjectSectionValue] = useState('process');
  const setProjectSection = React.useCallback((section: Parameters<WorkbenchWorkspaceRuntime['setProjectSection']>[0]) => {
    if (runtime.workspace) runtime.workspace.setProjectSection(section);
    else setProjectSectionValue(section);
  }, []);
  // An action can arrive in the window between first paint and the runtime effect.
  // Report that as a visible error instead of leaving the click with no effect.
  const unavailable = React.useCallback(() => {
    const error = Object.assign(new Error('WORKBENCH_UNINITIALIZED'), { code: 'WORKBENCH_UNINITIALIZED', params: {} });
    setView(view => ({ ...view, error: businessErrorData(error) }));
    return error;
  }, []);
  const invoke = React.useCallback(<Value,>(fn: (runtime: WorkbenchDocumentRuntime) => Value | Promise<Value>, errorTarget?: 'global' | 'inline') => invokeWorkbenchAction(runtime, setView, fn, errorTarget), []);
  // New/open must work before any document exists; they belong to the workspace.
  const invokeWorkspace = React.useCallback(async <Value,>(fn: (workspace: WorkbenchWorkspaceRuntime) => Value | Promise<Value>) => {
    const workspace = runtime.workspace;
    if (!workspace) throw unavailable();
    if (workspace.busy || workspace.decisionPending) { const error = Object.assign(new Error('WORKBENCH_BUSY'), { code: 'WORKBENCH_BUSY', params: {} }); workspace.error(error); throw error; }
    workspace.busy = true; setView(v => ({ ...v, busy: true }));
    try {
      const result = await fn(workspace);
      setView(v => ({ ...v, error: '' }));
      return result;
    } catch (e) { workspace.error(e); throw e; }
    finally { workspace.busy = false; setView(v => ({ ...v, busy: false })); workspace.publish?.(); }
  }, [unavailable]);

  const prepareActiveEditor = useLatestCallback(prepareSequencing);
  const restoreRoots = useLatestCallback((value: BrowserRootsState) => setRootState({ ...value }));
  useEffect(() => {
    // Dispose the previous viewport subscription on a dev HMR re-mount.
    window.__molbenchRuntimeCleanup?.();
    const cleanup = createWorkbenchRuntime({ store, prepareSequencing: prepareActiveEditor, runtime, setView, setState, setCandidateId, setReplayResult, setDocuments, setActiveDocument, setTool, setContextView, setContextRequest, setProjectSection: setProjectSectionValue, setFileStatus, setAnalysis, setReplacements, setActiveSourceId, setTaskPrimerPair, setVerificationId, setPrimerDialogEdit, setPrimerCandidateEdit, requestDecision, restoreRoots, excludedDirectoryNames });
    window.__molbenchRuntimeCleanup = cleanup;
    return () => {
      if (window.__molbenchRuntimeCleanup === cleanup) window.__molbenchRuntimeCleanup = null;
      cleanup();
    };
  }, [store, prepareActiveEditor, requestDecision, restoreRoots, setActiveDocument, excludedDirectoryNames]);
  const interactionView = React.useMemo(() => projectInteractionView({
    connected: view.connected, busy: view.busy, takenOver: view.takenOver, editResetPending: view.editResetPending, error: view.error, documentNotice: view.documentNotice, referenceObservations: view.referenceObservations, recoveryFailures: view.recoveryFailures, sessionNotice: view.sessionNotice, pendingDocument: view.pendingDocument,
  }),
    [view.connected, view.busy, view.takenOver, view.editResetPending, view.error, view.documentNotice, view.referenceObservations, view.recoveryFailures, view.sessionNotice, view.pendingDocument]);
  const sharedContext = React.useMemo(() => ({ store, editorSequenceDataId, runtime, externalRequestsEnabled, requestDecision, invoke, invokeWorkspace, projectSection, setProjectSection, view: interactionView, setView, setState, descriptionDraft, setDescriptionDraft, candidateId, setCandidateId, analysis, setAnalysis, contextView, setContextView, tool, setTool, rootState, libraryRoots, pickerDirectory, attachRoot, replacements, setReplacements, replayResult, setReplayResult, nodeMenu, setNodeMenu, contextRequest, setContextRequest, reference, setReference, referenceReverse, setReferenceReverse, documents, setDocuments, activeDocument, setActiveDocument, verificationId, setVerificationId, primerDialogEdit, setPrimerDialogEdit, primerCandidateEdit, setPrimerCandidateEdit, activeSourceId, setActiveSourceId, taskPrimerPair, setTaskPrimerPair, minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, fileStatus, setFileStatus }), [store, editorSequenceDataId, runtime, externalRequestsEnabled, requestDecision,
    invokeWorkspace, invoke, projectSection, setProjectSection, interactionView, descriptionDraft, setDescriptionDraft, attachRoot, candidateId, analysis, contextView, tool, rootState, libraryRoots, pickerDirectory, replacements,
    replayResult, nodeMenu, contextRequest, reference, referenceReverse, documents, activeDocument, verificationId,
    primerDialogEdit, primerCandidateEdit, activeSourceId, taskPrimerPair, minBasesPerRow, maxBasesPerRow, setMinBasesPerRow, setMaxBasesPerRow, fileStatus, setActiveDocument]);
  // Mirror already shares immutable content references. Shell reads those fields,
  // not the changing viewport range; selection consumers keep their live owner port.
  const shellState = React.useMemo(() => state?.project ? ({
    project: state.project, draft: state.draft, taskDraft: state.taskDraft, history: state.history, preview: state.preview,
    baseState: state.baseState, dirty: state.dirty, warnings: state.warnings,

    // Runtime material getters also depend on the selected molecule, not its range.
    selectionSequenceId: state.selection?.sequenceId,
  }) : null, [state?.project, state?.draft, state?.taskDraft, state?.history, state?.preview, state?.baseState, state?.dirty,
    state?.warnings, state?.selection?.sequenceId]);
  const context = React.useMemo(() => ({ ...sharedContext, state: shellState }), [sharedContext, shellState]);
  return { context, view, decisionDialog };
}

export function WorkbenchProvider({ children }: React.PropsWithChildren) {
  const { context, view, decisionDialog } = useWorkbenchValues();
  return <WorkbenchStatusContext.Provider value={view}><WorkbenchContext.Provider value={context}><BrowserPreferencesSync />{children}{decisionDialog}</WorkbenchContext.Provider></WorkbenchStatusContext.Provider>;
}
