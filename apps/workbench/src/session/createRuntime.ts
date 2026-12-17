import { editorViews } from '../editor/controllerPort.ts';
import { t } from '@molbench/i18n';
import { isOperation, OPERATIONS, commandOutcome } from '@molbench/protocol/operations';
import { BRIDGE_HTTP_PATHS } from '@molbench/protocol';
import { mergeSessionState, sessionPreviewMetadata, EDIT_ACTIONS } from '@molbench/protocol/session';
import { resolveTaskConflict } from '../workspace/resolveTaskConflict.ts';
import { businessErrorData } from '@molbench/protocol/errors';
import { equal } from '@molbench/core/document/shared';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import { createSessionMirror } from './mirror.ts';
import { createStateReceipts } from './stateReceipts.ts';
import { createEditBatch, isSessionRejection } from './editBatch.ts';
import { file2base64 } from '@molbench/utils/browserFileReaders';
import { registerBoundHandleCheck } from '@molbench/utils/browserFileAccess';
import { commandScope } from '@molbench/protocol/revisions';
import { applyAnnotationViewSettings } from '../preferences/annotationVisibility.ts';
import { initializeFileBindings, readFileHandle } from '../files/fileBindings.ts';
import { BrowserRootsClient } from '../library/browserRoots.ts';
import type { BrowserRootsState } from '../library/browserRoots.ts';
import { installDocuments, installDocumentWorkspace } from './documents.ts';
import { installProjection } from './projection.ts';
import { installEdits } from './edits.ts';
import { installCommands } from './commands.ts';
import { installCommandUiEffects, installWorkspaceCommandUiEffects } from './uiHooks.ts';
import { createOperationPresentation } from './operationPresentation.ts';
import { installFiles } from './files.ts';
import { prepareBrowserReferenceRead } from './projectReferences.ts';

import { connectBridge, sessionRequest, sessionError } from './bridge.ts';
import { assertEditorCompositionAllowsCommand, bindEditorCompositionEvents, hasUncommittedSequenceInput } from '../editor/editorComposition.ts';
import { clone } from '@molbench/core/runtime/values';
import { initializeCompression } from '@molbench/core/document/compression';
import { queryWorkspacePermissions } from './sessionPermissions.ts';
import type { PermissionHandle } from '../files/fileSystemProbe.ts';
import { installHistoryDecision, assertDecisionIdle, isHistoryDecisionCancelled } from './historyDecision.ts';

import type { WorkspaceRun } from './workspaceCommands.ts';
import type { Dispatch, SetStateAction } from 'react';
import type { SessionSnapshot, SessionReply, SessionBridgeEvents } from '../../../bridge/snapshot.ts';
import type { CommandResult } from '../../../bridge/session.ts';
import type { Command } from '@molbench/protocol';
import type { ViewIntent, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { ViewportSelection } from '@molbench/protocol/session';
import { validateSelection } from '@molbench/protocol/session';
import type { SessionEditReceipt } from '../../../bridge/snapshot.ts';
import type { WorkspaceCommandInput } from './workspaceCommands.ts';
import type { fileDescriptor } from '@molbench/core/operations/materialRequests';
import type { PrimerDesignPair } from '@molbench/protocol/schema';
import type { TabReading } from '@molbench/ui/components/MainSequenceEditor';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import type { WorkbenchConnectionState, WorkbenchReplacements } from '../workspace/WorkbenchContext.tsx';
import type usePrimerDisplayProjection from '../primers/usePrimerDisplayProjection.ts';
import { getSessionId } from '../workspace/sessionContext.ts';

import type { AgentAnalysisOperation, OperationOutcome } from '@molbench/protocol/operations';
type Operation = Command['operation'];
type BrowserCommand<Op extends Operation> = WorkspaceCommandInput<Command<Op>>;
type ResultMap = { [Op in Operation]: CommandResult<Op> };
type MappedHandlers = { [Op in Operation]: (command: BrowserCommand<Op>) => Promise<ResultMap[Op]> };
function invoke<Op extends Operation>(table: MappedHandlers, operation: Op, command: BrowserCommand<Op>): Promise<ResultMap[Op]> {
  return table[operation](command);
}
type QueuedStep = Parameters<ReturnType<typeof createEditBatch>['add']>[0];
function isQueuedStep(value: unknown): value is QueuedStep {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && 'type' in value
    && (EDIT_ACTIONS.some(type => type === value.type) || value.type === 'setDescriptionDraft' || value.type === 'cancelDescriptionDraft');
}
export type RuntimeSelection = Omit<ViewSelection, 'sequenceId'> & { sequenceId?: ViewSelection['sequenceId'] | null };
type Controller = ReturnType<typeof createSessionMirror>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type Setter<Value> = Dispatch<SetStateAction<Value>>;
type WorkspaceTab = Omit<SessionSnapshot['views'][number], 'viewKey' | 'documentKey' | 'name'> & {
  name?: string | null; key: string; sessionKey: string; dirty?: boolean; hasDraft?: boolean; fileStatus?: WorkbenchFileStatus; agentModified?: boolean;
  contentRevision?: OpenedDocument['contentRevision']; historyEntryId?: string; lastChange?: { timestamp: number; actor?: string };
  uploadSource?: string;
  sourcePath?: string | null;
  tabReading?: TabReading;
};
export type WorkspaceData = {
  sessionId: string;
  sessions: Map<string, WorkbenchDocumentRuntime>; documents: WorkspaceTab[];
  activeDocument: string | null; activeProjectKey: string | null;
  pendingOpen: SessionSnapshot['workspace']['pendingDocument'] | null;
  browserId: string; initialized: boolean; disposed: boolean; revision: number; workspaceRevision: number;
  dirty: boolean; busy: boolean; disconnected: boolean; requestDecision: WorkbenchView['requestDecision'];
  receivingState?: boolean; applyingState?: boolean; activating?: boolean; roundTripMs?: number;
  snapshot?: SessionSnapshot; decisionPending?: boolean;
};
type FileHandle = FileSystemFileHandle & PermissionHandle;
type DirectoryHandle = FileSystemDirectoryHandle & PermissionHandle;
type MaterialOrigin = Partial<ReturnType<typeof fileDescriptor>> & {
  sourceBindingId?: string; sourceHandle?: FileHandle | null; nativeHandle?: FileHandle | null;
  directory?: DirectoryHandle | null; suggestedName?: string; path?: string | null;
  recordIndex?: number; recordCount?: number; recordName?: string; fileName?: string; warning?: string;
};
export type DocumentData = {
  c: Controller; key: OpenedDocument['documentKey']; kind: OpenedDocument['kind']; workspace: WorkbenchWorkspaceRuntime;
  selectionVersion: number; agentModified: boolean; snapshot: ReturnType<Controller['getState']>;
  handle: FileHandle | null; binding: OpenedDocument['binding']; contentRevision: OpenedDocument['contentRevision'];
  nativeDocument: NonNullable<OpenedDocument['recovery']['document']>; fileStatus: WorkbenchFileStatus;
  origin: MaterialOrigin; replayResult: OpenedDocument['replayResult'] | null;
  unsavedContent: boolean; operationPresentation: ReturnType<typeof createOperationPresentation>;
  pendingSelection?: { selection: ReturnType<Controller['getState']>['selection'] } | null;
  primerPaint?: ReturnType<typeof usePrimerDisplayProjection>;
  selectionPending?: Promise<void> | null; replaceRejectedMirror?: boolean; pendingRecord?: OpenedDocument | null;
  projectedState?: ReturnType<Controller['getState']>; dirty?: boolean;
  replayBaseState?: OpenedDocument['replayBaseState']; agentAnalysis?: OpenedDocument['agentAnalysis'];
  replacementStrategy?: ReturnType<Controller['getState']>['project']['strategy'] | null;
  loadedBinding?: string; lastSavedTime?: Date; pendingSaveTarget?: { handle: FileHandle; cliBindingId?: string; descriptionHistoryCandidateId?: string };
  agentSelection?: SessionBridgeEvents['selection']['selection']; agentSelectionVersion?: number;
};
export type WorkbenchFileStatus = Partial<OpenedDocument['fileStatus']> & {
  state: string; notice?: string; time?: Date; previous?: WorkbenchFileStatus; downloadNotice?: string;
  messages?: { severity: string; message: string }[];
  importFormat?: string[];
};
type ConnectionView = WorkbenchConnectionState & Partial<Pick<SessionSnapshot, 'revision' | 'workspaceRevision'>> & {
  pendingDocument?: SessionSnapshot['workspace']['pendingDocument'];
  recoveryFailures?: SessionSnapshot['workspace']['recoveryFailures'];
  editWarning?: { code: string; params: { count: number } } | null;
  sessionNotice?: SessionSnapshot['workspace']['notice'] | null; documentNotice?: string | null;
  referenceObservations?: OpenedDocument['referenceObservations'];
};
export interface WorkbenchDocumentRuntime extends DocumentData, DocumentState, DocumentCoreActions, DocumentActions, ReturnType<typeof installDocuments>, ReturnType<typeof installProjection<WorkbenchFileStatus>>, ReturnType<typeof installEdits>, ReturnType<typeof installCommands>, ReturnType<typeof installFiles> { commandUiEffects: ReturnType<typeof installCommandUiEffects> }
type WorkspaceActions = ReturnType<typeof createWorkbenchWorkspace>['actions'];
type DocumentState = DocumentData & Pick<WorkspaceData, 'initialized' | 'disposed' | 'revision' | 'busy' | 'disconnected' | 'documents' | 'activeDocument'> & { projectSection: unknown };
type DocumentCoreActions = ReturnType<typeof createDocumentCoreActions>['actions'];
type DocumentActions = ReturnType<typeof createDocumentViewActions>;
export interface WorkbenchWorkspaceRuntime extends WorkspaceData, ReturnType<typeof installDocumentWorkspace>, WorkspaceActions {}
export type WorkbenchRuntimeReference = { current: WorkbenchDocumentRuntime | null; workspace?: WorkbenchWorkspaceRuntime };
export type RuntimeOptions = Pick<Parameters<typeof installProjection>[0], 'store'> & {
  runtime: WorkbenchRuntimeReference; setView: Setter<ConnectionView>;
  setState: Setter<ReturnType<Controller['getState']> | null>; setCandidateId: Setter<string | null>;
  setReplayResult: Setter<OpenedDocument['replayResult'] | null>;
  setDocuments: Setter<WorkspaceData['documents']>; setActiveDocument: Setter<string | null>;
  setTool: Setter<Parameters<Parameters<typeof installProjection>[0]['setTool']>[0] | null>;
  setContextView: Setter<string | null>; setContextRequest: Setter<number>; setProjectSection: Setter<string>;
  setFileStatus: Setter<WorkbenchFileStatus>; setAnalysis: (value: OperationOutcome<ResultMap, AgentAnalysisOperation> | null) => void;
  setReplacements: Setter<WorkbenchReplacements>; setActiveSourceId: Setter<number | null>;
  setTaskPrimerPair: Setter<PrimerDesignPair | null>;
  setVerificationId: (value: null) => void; setPrimerDialogEdit: (value: null) => void; setPrimerCandidateEdit: (value: null) => void;
  requestDecision: WorkbenchView['requestDecision'];
  restoreRoots?: (state: BrowserRootsState) => unknown;
  excludedDirectoryNames: readonly string[];
  onDocumentClosed?: (key: OpenedDocument['documentKey']) => unknown;
};

// One transport and one OVE projection; each file owns its controller and handlers.
export function createWorkbenchRuntime(options: RuntimeOptions) {
  return createWorkbenchWorkspace(options).dispose;
}

export function createWorkbenchWorkspace(options: RuntimeOptions) {
  const { store, runtime, setView, setState, setCandidateId, setReplayResult,
    setDocuments, setActiveDocument, setTool, setContextView, setProjectSection,
    setFileStatus, setAnalysis, setReplacements, setActiveSourceId, setTaskPrimerPair, setVerificationId, setPrimerDialogEdit, setPrimerCandidateEdit, requestDecision } = options;
  let w: WorkbenchWorkspaceRuntime;
  const state: WorkspaceData = { sessions: new Map(), documents: [], activeDocument: null, activeProjectKey: null, pendingOpen: null,
    sessionId: getSessionId(), browserId: crypto.randomUUID(), initialized: false, disposed: false, revision: 0, workspaceRevision: 0, dirty: false, busy: false, disconnected: false, requestDecision };
  const assertViewportActive = () => { if (w.disconnected) throw sessionError({ code: 'VIEWPORT_TAKEN_OVER' }); };
  const actionIsBoundHandle: Parameters<typeof registerBoundHandleCheck>[0] = async (handle, savingDocumentKey) => {
    for (const session of w.sessions.values()) {
      if (session.key === savingDocumentKey || session.binding?.owner !== 'browser') continue;
      const bound = await readFileHandle(session.binding.bindingId);
      if (bound && (handle === bound || handle.isSameEntry && await handle.isSameEntry(bound))) return true;
    }
    return false;
  };
  const unregisterBoundHandleCheck = registerBoundHandleCheck(actionIsBoundHandle);
  const library = new BrowserRootsClient(state.sessionId, value => {
    options.restoreRoots?.(value);
    scheduleReferenceChecks();
  }, requestDecision, options.excludedDirectoryNames);
  const error = (e: unknown) => {
    if (isHistoryDecisionCancelled(e)) return;
    // This recoverable transport failure is already visible in the sync-status slot.
    if (businessErrorData(e).code !== 'BROWSER_EDITS_UNCONFIRMED') setView(v => ({ ...v, error: businessErrorData(e) }));
  };
  const actionError = error;
  const workspaceCommandUiEffects = installWorkspaceCommandUiEffects({ setView });
  const clearOperationError = () => setView(v => ({ ...v, error: '' }));
  const workspaceDocuments: ReturnType<typeof installDocumentWorkspace> = installDocumentWorkspace({ getWorkspace: () => w, runtime, setDocuments, setActiveDocument, setState, setFileStatus,
    setCandidateId, setReplayResult, setAnalysis, setReplacements, setView });
  // A pinned comparison is workspace-wide, unlike the tools tied to the previous target.
  const actionResetTransientTools = (): void => { setTool(null); setVerificationId(null); setPrimerDialogEdit(null); setPrimerCandidateEdit(null); setActiveSourceId(null); setTaskPrimerPair(null); setContextView(current => current === 'reference' ? current : 'design'); };
  const actionSetProjectSection = (section: string, { intent = 'user' }: { intent?: import('@molbench/core/editor/viewTypes').ViewIntent } = {}): void => {
    runtime.current?.viewState.write('projectSection', section, w.activeDocument, intent);
    setProjectSection(section);
  };
  let unbindComposition = () => {};
  const actionBindEditor = (r: WorkbenchDocumentRuntime): void => { unbindComposition(); unbindComposition = bindEditorCompositionEvents(r.compositionGate); };
  let documentView: WorkspaceTab[] = [];
  const actionRefreshDocuments = (): void => {
    if (w.receivingState) return;
    const next = w.documents.flatMap(document => {
      const session = w.sessions.get(document.sessionKey);
      if (!session) return [];
      const s = session.c.getState();
      const name = document.kind === 'molecule' ? session.fileStatus?.fileName || document.name || null
        : document.kind === 'project' ? session.fileStatus?.fileName || s.project.name || document.name || null
        : document.name || session.selectedData(document.sequenceId)?.name;
      // Upload origin belongs to this browser viewport, not to the saved binding.
      const uploadedName = document.kind === 'project' && !session.binding && !session.origin.sourceHandle ? session.origin.suggestedName : undefined;
      const uploadSource = uploadedName && uploadedName !== name ? uploadedName : undefined;
      // Temporary folders have no durable root location. Save As replaces the binding, even for the same filename.
      const sourcePath = session.origin.sourceHandle && (!session.binding || session.binding.owner === 'browser' && session.binding.bindingId === session.origin.sourceBindingId)
        ? session.origin.path : undefined;
      const material = document.kind === 'project-node' && document.sequenceId != null ? session.c.materialStatus(document.sequenceId) : null;
      const dirty = material ? material.dirty || session.unsavedContent
        || runtime.current === session && session.currentSequenceId() === document.sequenceId && hasUncommittedSequenceInput()
        : session.unsavedInput().any;
      const hasDraft = material ? material.hasDraft : !!s.draft;
      const agentModified = session.agentModified === true;
      const { contentRevision } = session;
      const { id: historyEntryId, timestamp, actor } = s.history.entries[s.history.cursor];
      const lastChange = { timestamp, actor };
      if (document.dirty === dirty && document.hasDraft === hasDraft && document.fileStatus === session.fileStatus && document.name === name && document.agentModified === agentModified
        && document.sourcePath === sourcePath && document.uploadSource === uploadSource && document.contentRevision === contentRevision && document.historyEntryId === historyEntryId && document.lastChange?.timestamp === timestamp && document.lastChange.actor === actor) return [document];
      const next = { ...document, sourcePath, uploadSource, dirty, hasDraft, fileStatus: session.fileStatus, name, agentModified, contentRevision, historyEntryId, lastChange };
      const previous = documentView.find(item => item.key === document.key);
      return [previous && equal(previous, next) ? previous : next];
    });
    // The tab summary is not a transaction subscription. Selection is already
    // published by c.subscribe; unchanged tabs must not invalidate OVE paint.
    if (next.length === documentView.length && next.every((document, index) => document === documentView[index])) { w.documents = documentView; return; }
    w.documents = documentView = next;
    setDocuments(next);
  };
  const actionDisposeSession = (r: WorkbenchDocumentRuntime): void => {  r.edits.dispose(); r.unsubscribe(); r.c.dispose(); r.draftBiology.dispose(); r.compositionGate.dispose(); };
  const actionUpdateEditStatus = (): void => {
    const sessions = [...w.sessions.values()];
    const status = { syncing: sessions.some(r => r.edits.pending()), pendingEditCount: sessions.reduce((sum, r) => sum + r.edits.count(), 0),
      editSyncPaused: sessions.some(r => r.edits.pending() && r.edits.isPaused()), editResetPending: sessions.some(r => r.replaceRejectedMirror) };
    setView(value => (['syncing', 'pendingEditCount', 'editSyncPaused', 'editResetPending'] satisfies (keyof typeof status)[]).every(field => value[field] === status[field]) ? value : { ...value, ...status });
  };
  const actionCreateSession = (record: OpenedDocument): WorkbenchDocumentRuntime => createDocumentRuntime(record, w, options, { assertViewportActive, error, clearOperationError });
  const actionRequest = async <Reply = unknown>(path: string, body?: object, options?: RequestInit): Promise<Reply> => {
    assertViewportActive();
    const started = performance.now();
    const receipt = await sessionRequest<Reply>(path, body === undefined ? undefined : { ...body, browserId: w.browserId }, options);
    w.roundTripMs = Math.ceil(performance.now() - started);
    return receipt;
  };
  const actionPublish = (): void => w.refreshDocuments();
  const actionFlushLiveSelection = async (): Promise<void> => {
    await selectionActivity;
    await Promise.all([...w.sessions.values()].map(r => r.flushSelection()));
  };
  let selectionActivity: Promise<unknown> = Promise.resolve();
  const actionSetSelectionPending = (pending: boolean): void => {
    // Publish only pending-state transitions, never pointermove coordinates.
    selectionActivity = selectionActivity.then(() => w.request(BRIDGE_HTTP_PATHS.selectionPending, { pending })).catch(error);
  };
  const actionFlush = async (): Promise<void> => {
    for (const r of w.sessions.values()) {
      const receipt = await r.edits.flush();
      if (receipt) await w.stateReceipts.wait(receipt.stateSeq);
    }
    await Promise.all([...w.sessions.values()].map(r => r.flushSelection()));
  };
  let initialPermissionChecks: Promise<void>[] | null = [];
  const adoptedRecoveries = new WeakMap<WorkbenchDocumentRuntime, OpenedDocument['recovery']>();
  const actionApplyRecord = (r: WorkbenchDocumentRuntime, record: OpenedDocument, targetId?: number): Promise<void> | undefined => {
    r.contentRevision = record.contentRevision;
    r.binding = record.binding;
    const previous = r.snapshot, resumed = record.recovery.recovery;
    // Do not rebuild the content mirror for a saved receipt or a selection echo.
    if (r.replaceRejectedMirror || adoptedRecoveries.get(r) !== record.recovery && (!equal(previous.baseState, resumed.baseState) || !equal(sessionPreviewMetadata(previous.preview), sessionPreviewMetadata(resumed.preview))
      || previous.descriptionDraft !== resumed.descriptionDraft || previous.dirty !== resumed.dirty || !equal(previous.savedBaseState, resumed.savedBaseState))) {
      w.applyingState = true;
      try { r.c.replace(record, targetId); r.viewState.reconcileMaterials(); r.replaceRejectedMirror = false; } finally { w.applyingState = false; }
    }
    adoptedRecoveries.set(r, record.recovery);
    r.nativeDocument = record.recovery.document || { kind: r.kind };
    r.unsavedContent = record.unsavedContent;
    r.commandUiEffects.receiveRecord(record, previous);
    const saved = !record.dirty && record.binding && resumed.savedBaseState;
    r.updateFileStatus({ ...record.fileStatus, state: r.unsavedContent && !record.binding ? 'unwritten' : saved ? 'saved' : record.dirty ? 'unsaved' : 'clean',
      notice: r.unsavedContent && !record.binding ? 'new' : record.dirty ? 'modified' : saved ? 'saved' : 'opened',
      ...(r.lastSavedTime ? { time: r.lastSavedTime } : {}) });
    r.agentSelection = record.selections?.agent?.selection ?? null;
    if (record.binding?.owner === 'browser' && r.loadedBinding !== record.binding.bindingId) {
      const { bindingId } = record.binding;
      r.loadedBinding = bindingId;
      return readFileHandle(bindingId).then(handle => {
        if (!w.disposed && r.loadedBinding === bindingId) r.handle = handle?.kind === 'file' ? handle : null;
      });
    }
  };
  let shownJournalNoticePath: string | null = null;
  let referenceChecksActive = false, referenceCheckQueued = false;
  let observedCapabilities: { rootId: string; handle?: FileSystemDirectoryHandle | null; permission?: PermissionState }[] = [];
  const checkedReferences = new Map<string, Pick<OpenedDocument, 'binding' | 'referenceEdges'>>();
  const checkingReferences = new Set<string>();
  function scheduleReferenceChecks() {
    if (!referenceChecksActive || referenceCheckQueued) return;
    referenceCheckQueued = true;
    queueMicrotask(() => {
      referenceCheckQueued = false;
      if (!referenceChecksActive || w.disposed) return;
      const { roots, access } = library.state;
      if (roots.some(root => !access[root.rootId])) return; // Wait for capabilities restored from IndexedDB.
      const capabilities = roots.map(({ rootId }) => ({ rootId, handle: access[rootId]?.handle, permission: access[rootId]?.permission }));
      if (capabilities.length !== observedCapabilities.length || capabilities.some(({ rootId, handle, permission }, i) =>
        rootId !== observedCapabilities[i].rootId || handle !== observedCapabilities[i].handle || permission !== observedCapabilities[i].permission)) {
        observedCapabilities = capabilities;
        checkedReferences.clear();
      }
      const records = w.snapshot?.workspace.openedDocuments.filter(record => record.referenceEdges.length && record.binding?.owner !== 'cli') ?? [];
      for (const key of checkedReferences.keys()) if (!records.some(record => record.documentKey === key)) checkedReferences.delete(key);
      for (const { documentKey, binding, referenceEdges, referenceObservations } of records) {
        const previous = checkedReferences.get(documentKey);
        if (checkingReferences.has(documentKey) || previous?.binding?.bindingId === binding?.bindingId && equal(previous?.referenceEdges, referenceEdges)) continue;
        checkedReferences.set(documentKey, { binding, referenceEdges });
        if (previous?.binding?.bindingId === binding?.bindingId && referenceObservations) continue;
        // A history change (including Undo of a move) must not silently reapply it.
        const followMoves = !previous || previous.binding?.bindingId !== binding?.bindingId;
        checkingReferences.add(documentKey);
        void remote('inspectProjectReferences')({ operation: 'inspectProjectReferences', documentKey, followMoves }).catch(cause => {
          if (referenceChecksActive && w.sessions.has(documentKey) && businessErrorData(cause).code !== 'SESSION_RECEIPT_INTERRUPTED') error(cause);
        }).finally(() => {
          checkingReferences.delete(documentKey);
          scheduleReferenceChecks();
        });
      }
    });
  }
  const applySnapshot = async (update: SessionBridgeEvents['state'], signal: AbortSignal): Promise<void> => {
    // Lazily read native documents arrive with compressed history and attachments; mirrors unpack them synchronously.
    await initializeCompression();
    if (w.disposed) return;
    const snapshot = mergeSessionState<SessionSnapshot>(update, w.snapshot);
    const oldActive = w.activeDocument;
    w.snapshot = snapshot; w.revision = snapshot.revision; w.workspaceRevision = snapshot.workspaceRevision;
    library.adopt(snapshot.roots);
    const records = snapshot.workspace.openedDocuments;
    const pendingKeys = new Set([...w.sessions].filter(([, r]) => r.edits.pending()).map(([key]) => key));
    const previousTabs = w.documents;
    const tabs = snapshot.views.map(({ viewKey, documentKey, ...metadata }) => {
      const previous = previousTabs.find(tab => tab.key === viewKey && tab.sessionKey === documentKey);
      if (previous && pendingKeys.has(documentKey)) return previous;
      const tab: WorkspaceTab = { ...metadata, key: viewKey, sessionKey: documentKey };
      // Reading state belongs to this open tab and material, not to the mounted editor or persisted view.
      const reading = previous?.kind === tab.kind && previous.sequenceId === tab.sequenceId ? previous.tabReading : undefined;
      tab.tabReading = reading ?? { sequencing: new WeakMap(), properties: tab.kind === 'project' ? undefined : { features: {}, primers: {} } };
      return tab;
    });
    for (const tab of previousTabs) if (pendingKeys.has(tab.sessionKey) && !tabs.some(next => next.key === tab.key)) tabs.push(tab);
    w.receivingState = true;
    const keys = new Set(records.map(record => record.documentKey));
    for (const [key, r] of w.sessions) if (!keys.has(key) && !r.edits.pending()) { w.disposeSession(r); w.sessions.delete(key); options.onDocumentClosed?.(key); }
    for (const tab of tabs) {
      const previous = w.documents.find(item => item.key === tab.key);
      const r = w.sessions.get(tab.sessionKey);
      if (r && previous && previous.sequenceId !== tab.sequenceId && tab.sequenceId != null) r.viewState.remap(tab.key, previous?.sequenceId, tab.sequenceId);
    }
    const restoredHandles: Promise<void>[] = [], preparedViews: Promise<void>[] = [];
    for (const record of records) {
      const r = w.sessions.get(record.documentKey) || w.createSession(record);
      if (r.edits.pending()) r.pendingRecord = record;
      else {
        const previousBinding = r.binding;
        const previousView = previousTabs.find(tab => tab.key === oldActive && tab.sessionKey === r.key);
        const currentView = tabs.find(tab => tab.key === oldActive && tab.sessionKey === r.key);
        // Pending tabs retain the actually displayed target, even when this same raw snapshot is replayed.
        const targetId = previousView?.sequenceId != null && currentView?.sequenceId != null
          && previousView.sequenceId !== currentView.sequenceId && r.snapshot.selection?.sequenceId === previousView.sequenceId
          ? currentView.sequenceId : undefined;
        r.pendingRecord = null;
        const restoredHandle = w.applyRecord(r, record, targetId);
        if (restoredHandle) restoredHandles.push(restoredHandle.catch(error));
        if (!r.viewState.key || !equal(previousBinding, r.binding)) preparedViews.push(r.viewState.prepare(r.key));
      }
    }
    if (restoredHandles.length) {
      const permissions = Promise.all(restoredHandles).then(() => w.refreshPermissions());
      initialPermissionChecks?.push(permissions);
      void permissions.catch(error);
    }
    // Probe file identities in parallel without suspending snapshots that need no probe.
    if (preparedViews.length) await Promise.all(preparedViews);
    w.documents = tabs;
    for (const tab of tabs) w.sessions.get(tab.sessionKey)?.viewState.register(tab);
    w.pendingOpen = snapshot.workspace.pendingDocument;
    w.receivingState = false;
    const referenceObservations = records.find(record => record.documentKey === snapshot.activeDocument?.documentKey)?.referenceObservations ?? null;
    const status = { revision: snapshot.revision, workspaceRevision: snapshot.workspaceRevision,
      pendingDocument: snapshot.workspace.pendingDocument || null, recoveryFailures: snapshot.workspace.recoveryFailures, referenceObservations };
    setView(value => {
      if ((Object.keys(status) as (keyof typeof status)[]).every(field => equal(value[field], status[field]))) return value;
      const moved = !equal(value.referenceObservations, referenceObservations) && referenceObservations?.references.some(reference => reference.locationUpdated);
      const message = t('collab:projectReferences.locationUpdated');
      const clearMove = !referenceObservations && value.referenceObservations?.references.some(reference => reference.locationUpdated) && value.documentNotice === message;
      return { ...value, ...status, ...(moved ? { documentNotice: message } : clearMove ? { documentNotice: null } : {}) };
    });
    const pendingActive = previousTabs.find(tab => tab.key === oldActive && pendingKeys.has(tab.sessionKey));
    const key = pendingActive ? oldActive : snapshot.activeDocument?.viewKey ?? null;
    await w.applyActiveDocument(key, { changed: oldActive !== key, signal });
    w.commandUiEffects?.receiveSnapshot(snapshot);
    w.refreshDocuments(); w.initialized = true;
    runtime.current?.paintAgentSelection();
    if (!signal.aborted) {
      w.updateEditStatus();
      scheduleReferenceChecks();
      const notice = snapshot.workspace.notice;
      if (notice?.code === 'SESSION_JOURNAL_INCOMPATIBLE' && shownJournalNoticePath !== notice.params.path) {
        shownJournalNoticePath = notice.params.path;
        setView(value => ({ ...value, sessionNotice: notice }));
      }
    }
  };
  const actionStateReceipts = createStateReceipts<SessionBridgeEvents['state']>({
    read: signal => actionRequest<SessionSnapshot>(BRIDGE_HTTP_PATHS.state, undefined, { signal }), apply: applySnapshot,
    interrupted: () => sessionError({ code: 'SESSION_RECEIPT_INTERRUPTED' }),
  });
  const actionResumeEdits = async (): Promise<void> => {
    await w.stateReceipts.wait(0);
    for (const r of w.sessions.values()) {
      await r.edits.resume();
      if (!r.pendingSelection && !r.selectionPending) r.pendingSelection = { selection: r.c.getState().selection };
      await r.flushSelection();
    }
  };
  const actionOpenState = async (): Promise<boolean> => {
    const adopted = await w.stateReceipts.open();
    if (adopted) {
      await w.resumeEdits();
      library.reconnect();
      referenceChecksActive = true;
      checkedReferences.clear();
      scheduleReferenceChecks();
    }
    return adopted;
  };
  const actionCloseState = (): void => { referenceChecksActive = false; for (const r of w.sessions.values()) r.edits.pause(); w.stateReceipts.close(); };
  const actionReceiveState = (snapshot: SessionBridgeEvents['state']): Promise<boolean> => w.stateReceipts.receive(snapshot);
  const actionRunViewportCommand = (command: SessionBridgeEvents['viewport-command']['command']) => {
    if (command.operation === 'setAnnotationViewSettings') {
      const target = w.documentSession(command.documentKey || w.activeDocument);
      if (target !== runtime.current) throw sessionError({ code: 'ANNOTATION_VISIBILITY_WRONG_SEQUENCE',
        params: { v1: runtime.current?.key, v2: command.documentKey } });
      const sequenceId = target.currentSequenceId();
      const source = sequenceId == null ? null : { sequenceId, molecule: target.selectedData(sequenceId) };
      return applyAnnotationViewSettings(source, target.viewState.read('display'), command, (patch: Parameters<typeof target.viewState.write>[1]) => {
        target.viewState.write('display', patch, target.activeDocument, 'user');
        return target.viewState.read('display');
      });
    }
    throw sessionError({ code: 'UNKNOWN_VIEWPORT_COMMAND' });
  };
  const actionReceiveSave = (command: Extract<SessionBridgeEvents['viewport-command']['command'], { operation: 'save' }>): Promise<unknown> => {
    const r = w.documentSession(command.documentKey);
    if (!r) throw sessionError({ code: 'DOCUMENT_NOT_OPEN' });
    return r.receiveSave(command);
  };
  const remote = <Op extends Exclude<Operation, 'setAnnotationViewSettings'>>(_operation: Op) => async (command: BrowserCommand<Op>): Promise<ResultMap[Op]> => {
    const receipt = await w.stateReceipts.run(async signal => {
      await w.flush(); signal.throwIfAborted();
      const file = command.file instanceof Blob ? { file: { name: command.file.name, type: command.file.type, lastModified: command.file.lastModified, contentBase64: await file2base64(command.file) } } : {};
      const target = w.documentSession(command.documentKey || w.activeDocument);
      let baseRevision = command.baseRevision;
      if (baseRevision === undefined) {
        const snapshot = w.snapshot;
        if (!snapshot) throw sessionError({ code: 'SESSION_RECEIPT_INTERRUPTED' });
        if (commandScope(snapshot, command) === 'workspace') baseRevision = w.workspaceRevision;
        else {
          if (!target) throw sessionError({ code: 'DOCUMENT_NOT_OPEN' });
          baseRevision = target.contentRevision;
        }
      }
      // These fields belong to the viewport, not the HTTP business command.
      const { humanConfirmation: _humanConfirmation, referenceFile, ...wireCommand } = command;
      let referenceFields;
      if (OPERATIONS[command.operation].readsProjectReferences && target) {
        const document = w.snapshot?.workspace.openedDocuments.find(record => record.documentKey === target.key);
        if (!document) throw sessionError({ code: 'DOCUMENT_NOT_OPEN' });
        // Pin both baselines before awaiting any filesystem operation.
        const baseState = command.baseState ?? document.baseState;
        referenceFields = { baseState, ...await prepareBrowserReferenceRead(command, referenceFile as FileSystemFileHandle | undefined, document, library) };
        signal.throwIfAborted();
      }
      return actionRequest<SessionReply<CommandResult<Op>>>(BRIDGE_HTTP_PATHS.commands, { ...wireCommand, ...file, ...referenceFields, baseRevision, viewport: 'browser', actor: command.actor || 'human' }, { signal });
    });
    return receipt.result;
  };
  // Explicit routing makes every new operation require a compile-time handler.
  const handlers = {
    setAnnotationViewSettings: async (command: BrowserCommand<'setAnnotationViewSettings'>) => actionRunViewportCommand(command),
    open: remote('open'),
    searchLibrary: remote('searchLibrary'),
    save: remote('save'),
    export: remote('export'),
    closeDocument: remote('closeDocument'),
    activateDocument: remote('activateDocument'),
    analyzeJunctions: remote('analyzeJunctions'),
    applyEdit: remote('applyEdit'),
    beginDraft: remote('beginDraft'),
    cancelDraft: remote('cancelDraft'),
    checkDesign: remote('checkDesign'),
    commitCandidate: remote('commitCandidate'),
    compareSequences: remote('compareSequences'),
    confirmDraft: remote('confirmDraft'),
    discardPreview: remote('discardPreview'),
    duplicateProject: remote('duplicateProject'),
    exportNativeFile: remote('exportNativeFile'),
    inspectPreview: remote('inspectPreview'),
    inspectSequence: remote('inspectSequence'),
    inspectVerification: remote('inspectVerification'),
    inspectWorkspace: remote('inspectWorkspace'),
    jump: remote('jump'),
    previewAnnotationChange: remote('previewAnnotationChange'),
    previewCopyBranch: remote('previewCopyBranch'),
    previewCreateStep: remote('previewCreateStep'),
    previewDeleteBranch: remote('previewDeleteBranch'),
    previewMarkDownstreamPending: remote('previewMarkDownstreamPending'),
    previewKeepCurrentVersion: remote('previewKeepCurrentVersion'),
    previewDesignateTarget: remote('previewDesignateTarget'),
    previewDraft: remote('previewDraft'),
    previewEdit: remote('previewEdit'),
    previewEditPrimerCandidate: remote('previewEditPrimerCandidate'),
    previewImportMaterials: remote('previewImportMaterials'),
    previewInsertStep: remote('previewInsertStep'),
    previewMaterial: remote('previewMaterial'),
    previewNewProject: remote('previewNewProject'),
    previewOpenFile: remote('previewOpenFile'),
    previewOpenProject: remote('previewOpenProject'),
    previewSelectionMaterial: remote('previewSelectionMaterial'),
    previewOperation: remote('previewOperation'),
    previewPrimerDesign: remote('previewPrimerDesign'),
    previewPrimerLibraryChange: remote('previewPrimerLibraryChange'),
    updateTaskDraft: remote('updateTaskDraft'),
    discardTaskDraft: remote('discardTaskDraft'),
    previewTaskDraft: remote('previewTaskDraft'),
    setDescriptionDraft: remote('setDescriptionDraft'),
    cancelDescriptionDraft: remote('cancelDescriptionDraft'),
    previewProjectDetails: remote('previewProjectDetails'),
    inspectProjectReferences: remote('inspectProjectReferences'),
    previewAddProjectReference: remote('previewAddProjectReference'),
    previewAdoptProjectReference: remote('previewAdoptProjectReference'),
    previewRelocateProjectReference: remote('previewRelocateProjectReference'),
    previewDetachProjectReference: remote('previewDetachProjectReference'),
    previewRecompute: remote('previewRecompute'),
    previewReplay: remote('previewReplay'),
    previewRemoveAttachment: remote('previewRemoveAttachment'),
    previewRenameMaterial: remote('previewRenameMaterial'),
    previewUpdateStep: remote('previewUpdateStep'),
    previewUseMaterial: remote('previewUseMaterial'),
    previewVerificationImport: remote('previewVerificationImport'),
    realignVerification: remote('realignVerification'),
    searchSequence: remote('searchSequence'),
    setAnnotationsHidden: remote('setAnnotationsHidden'),
  } satisfies MappedHandlers;
  const actionRun: WorkspaceRun = async <Input extends Command>(command: WorkspaceCommandInput<Input>) => {
    assertViewportActive();
    if (command.operation !== 'save') assertDecisionIdle(w);
    if (command.operation === 'closeDocument' && !command.discard && (command.viewKey || command.documentKey) === w.activeDocument) {
      assertEditorCompositionAllowsCommand(runtime.current?.compositionGate, 'closeDocument');
    }
    if (!isOperation(command.operation)) throw sessionError({ code: 'UNKNOWN_OPERATION' });
    return invoke<Input['operation']>(handlers, command.operation, command);
  };
  const actionSetDescriptionDraft = (key: string, text: string | null): void => {
    const r = w.sessions.get(key);
    if (!r) return;
    r.dispatch(text === null ? { type: 'cancelDescriptionDraft' } : { type: 'setDescriptionDraft', description: text });
  };
  let permissionCheck = 0;
  const actionRefreshPermissions = async (): Promise<void> => {
    if (w.disposed) return;
    const check = ++permissionCheck;
    const status = await queryWorkspacePermissions({ sessions: [...w.sessions.values()] });
    if (!w.disposed && check === permissionCheck) setView(value => ({ ...value, permissions: status.pending }));
  };
  const actionReceiveSelection = ({ documentKey, viewport, selection, selectionVersion }: SessionBridgeEvents['selection']): void => {
    const r = w.sessions.get(documentKey);
    if (!r || viewport !== 'agent') return;
    r.agentSelection = selection; r.agentSelectionVersion = selectionVersion;
    if (runtime.current === r) r.paintAgentSelection();
  };
  const actionOnDocumentClosed = options.onDocumentClosed;
  const workspaceActions = {
    commandUiEffects: workspaceCommandUiEffects, isBoundHandle: actionIsBoundHandle, error: actionError,
    resetTransientTools: actionResetTransientTools, setProjectSection: actionSetProjectSection,
    bindEditor: actionBindEditor, refreshDocuments: actionRefreshDocuments, disposeSession: actionDisposeSession,
    updateEditStatus: actionUpdateEditStatus, createSession: actionCreateSession, request: actionRequest,
    publish: actionPublish, flushLiveSelection: actionFlushLiveSelection, setSelectionPending: actionSetSelectionPending,
    flush: actionFlush, applyRecord: actionApplyRecord, stateReceipts: actionStateReceipts, resumeEdits: actionResumeEdits,
    openState: actionOpenState, closeState: actionCloseState, receiveState: actionReceiveState,
    runViewportCommand: actionRunViewportCommand, receiveSave: actionReceiveSave, run: actionRun,
    setDescriptionDraft: actionSetDescriptionDraft, library,
    refreshPermissions: actionRefreshPermissions, receiveSelection: actionReceiveSelection, onDocumentClosed: actionOnDocumentClosed,
  };
  const composed = Object.assign(state, workspaceDocuments, workspaceActions);
  const connection = connectBridge({ w: composed, error, setView });
  // Startup includes the first applied baseline/resume and bounded permission checks.
  const actionStartup = (async () => {
    try { await connection.startup; await initializeFileBindings(); await Promise.all(initialPermissionChecks); }
    finally { initialPermissionChecks = null; }
  })();
  // Producers retain their existing UI recovery; optional readiness consumers observe the original rejection.
  const workspace: WorkbenchWorkspaceRuntime = Object.assign(composed, { startup: actionStartup });
  w = workspace; runtime.workspace = workspace;
  actionStartup.catch(error);
  const unsubscribeView = editorViews(store).selectionListener(selection => runtime.current?.c.select(validateSelection({ documentKey: runtime.current.key, viewport: 'browser', selection }).selection));
  const beforeUnload = (event: BeforeUnloadEvent) => {
    const pending = [...w.sessions.values()].some(r => r.edits.pending());
    if (pending || hasUncommittedSequenceInput()) { event.preventDefault(); event.returnValue = ''; }
    w.flush().catch(error);
  };
  const hidden = () => { if (document.visibilityState === 'hidden') w.flush().catch(error); };
  const pageHide = () => w.flush().catch(error);
  window.addEventListener('beforeunload', beforeUnload);
  document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', pageHide);
  const dispose = () => {
    w.flush().catch(error);
    w.disposed = true; library.dispose(); unregisterBoundHandleCheck(); unsubscribeView(); unbindComposition(); connection.dispose(); window.removeEventListener('beforeunload', beforeUnload);
    document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', pageHide);
    for (const r of w.sessions.values()) w.disposeSession(r);
    runtime.current = null;
  };
  return { workspace, dispose, actions: Object.assign(workspaceActions, { startup: actionStartup }) };
}

export function createDocumentRuntime(record: OpenedDocument, w: WorkbenchWorkspaceRuntime, options: RuntimeOptions,
  { assertViewportActive, error, clearOperationError }: { assertViewportActive: () => void; error: (cause: unknown) => void; clearOperationError: () => void }) {
  const { store, runtime, setCandidateId, setReplayResult,
    setTool, setContextView, setContextRequest, setAnalysis, setReplacements } = options;
  const key = record.documentKey;
  let r: WorkbenchDocumentRuntime;
  const getRuntime = () => r;
  const c: Controller = createSessionMirror(record, {
    onAction: action => { if (!isQueuedStep(action)) throw sessionError({ code: 'INVALID_EDIT_KIND' }); r.edits.add(action); },
    onSelection: selection => {
      if (!w.applyingState) {
        r.pendingSelection = { selection };
        if (!r.edits.pending() && !r.edits.isPaused()) r.flushSelection().catch(error);
      }
    },
  });
  const data: DocumentData = { c, key, kind: record.kind, workspace: w, selectionVersion: 0, agentModified: false,
    snapshot: c.getState(), handle: null, binding: record.binding, contentRevision: record.contentRevision,
    nativeDocument: record.recovery.document || { kind: record.kind }, fileStatus: record.fileStatus,
    origin: {}, replayResult: null, unsavedContent: false, operationPresentation: createOperationPresentation(c.getState()) };
  const base: DocumentState = { ...data,
    get initialized() { return w.initialized; }, set initialized(value: boolean) { w.initialized = value; },
    get disposed() { return w.disposed; }, set disposed(value: boolean) { w.disposed = value; },
    get revision() { return w.revision; }, set revision(value: number) { w.revision = value; },
    get busy() { return w.busy; }, set busy(value: boolean) { w.busy = value; },
    get disconnected() { return w.disconnected; }, set disconnected(value: boolean) { w.disconnected = value; },
    get documents() { return w.documents; }, set documents(value: WorkspaceTab[]) { w.documents = value; },
    get activeDocument() { return w.activeDocument; }, set activeDocument(value: string | null) { w.activeDocument = value; },
    get projectSection(): unknown { return documents.readProjectSection(); },
  };
  for (const name of ['initialized', 'disposed', 'revision', 'busy', 'disconnected', 'documents', 'activeDocument']) Object.defineProperty(base, name, { enumerable: false });
  Object.defineProperty(base, 'projectSection', { enumerable: false, configurable: false });
  const { actions: coreActions, activeOnly, runWithHistoryConsent, assertDescriptionCommitted } = createDocumentCoreActions(record, w, options, base, c, getRuntime, { assertViewportActive, error });
  const guardedDispatch = coreActions.dispatch;
  const core = Object.assign(base, coreActions);
  const documents: ReturnType<typeof installDocuments> = installDocuments({ getRuntime, c, w, runtime, store });
  const withDocuments = Object.assign(core, documents);
  const projection: ReturnType<typeof installProjection<WorkbenchFileStatus>> = installProjection({ r: withDocuments, c, store, fileStatus: data.fileStatus,
    setTool: activeOnly(setTool), setContextView: activeOnly(setContextView), setContextRequest: activeOnly(setContextRequest), setProjectSection: activeOnly((section: string) => w.setProjectSection(section, { intent: 'projection' })) });
  const { projectView, selectedData } = projection;
  const withProjection = Object.assign(withDocuments, projection);
  const editParts: ReturnType<typeof installEdits> = installEdits({ getRuntime, c, store, selectedData, guardedDispatch, isActive: () => runtime.current === r,
    assertDescriptionCommitted, projectView, clearOperationError, error });
  const withEdits = Object.assign(withProjection, editParts);
  const commands = installCommands({ getRuntime, c });
  const files: ReturnType<typeof installFiles> = installFiles({ getRuntime, c, selectedData, assertDescriptionCommitted });
  const documentActions = createDocumentViewActions(record, w, options, c, getRuntime, projection, { activeOnly, runWithHistoryConsent, assertDescriptionCommitted }, { assertViewportActive });
  const ready = Object.assign(withEdits, commands, files, documentActions);
  // UI callbacks run after construction and receive the complete set of document actions.
  const commandUiEffects = installCommandUiEffects({ r: ready, w, c,
    setCandidateId: activeOnly(setCandidateId), setAnalysis: activeOnly(setAnalysis), setReplayResult: activeOnly(setReplayResult),
    setContextView: activeOnly(setContextView), setContextRequest: activeOnly(setContextRequest), setReplacements: activeOnly(setReplacements) });
  const complete: WorkbenchDocumentRuntime = Object.assign(ready, { commandUiEffects });
  r = complete;
  w.sessions.set(key, complete);
  return complete;
}


type ViewDocumentInput = Pick<DocumentData, 'kind' | 'key' | 'snapshot' | 'selectionVersion' | 'pendingSelection' | 'replayBaseState' | 'replayResult' | 'replacementStrategy' | 'fileStatus' | 'agentSelection'> & {
  viewState: ReturnType<typeof installDocuments>['viewState'];
  currentSequenceId: DocumentCoreActions['currentSequenceId']; updateFileStatus: DocumentCoreActions['updateFileStatus'];
  openSequenceDocument: ReturnType<typeof installDocuments>['openSequenceDocument']; showDocument: ReturnType<typeof installDocuments>['showDocument'];
  compositionGate: ReturnType<typeof installEdits>['compositionGate'];
  commandUiEffects: ReturnType<typeof installCommandUiEffects>;
  updateTaskDraft: ReturnType<typeof installCommands>['updateTaskDraft'];
  discardTaskDraft: ReturnType<typeof installCommands>['discardTaskDraft'];
};
type ViewWorkspaceInput = Pick<WorkspaceData, 'documents' | 'activeDocument' | 'receivingState' | 'activating'> & {
  run: WorkspaceRun; refreshDocuments: () => void;
};
function createDocumentViewActions(record: OpenedDocument, w: ViewWorkspaceInput, options: RuntimeOptions, c: Controller, getRuntime: () => ViewDocumentInput,
  projection: ReturnType<typeof installProjection<WorkbenchFileStatus>>,
  { activeOnly, runWithHistoryConsent, assertDescriptionCommitted }: Pick<ReturnType<typeof createDocumentCoreActions>, 'activeOnly' | 'runWithHistoryConsent' | 'assertDescriptionCommitted'>,
  { assertViewportActive }: { assertViewportActive: () => void }) {
  const { store, runtime, setReplayResult, setContextView, setContextRequest, setReplacements, setActiveSourceId, setTaskPrimerPair, setState } = options;
  const { projectView, publishProjectSnapshot } = projection;
  const key = record.documentKey;
  const select = (selection: RuntimeSelection | null) => {
    const candidate = selection == null ? null : { sequenceId: getRuntime().currentSequenceId(), ...clone(selection) };
    return c.select(validateSelection({ documentKey: key, viewport: 'browser', selection: candidate }).selection);
  };
  const actionSelectRange = (selection: RuntimeSelection | null, intent: ViewIntent = 'user'): ReturnType<Controller['select']> => {
    const result = select(selection);
    // Tool and form selections publish the owner's overlay, never a content projection.
    getRuntime().viewState.select(c.getState().selection, intent);
    return result;
  };
  const actionUpdateMaterialSelection = async (id: number, selection?: Omit<ViewportSelection, 'sequenceId'> | null, intent: ViewIntent = 'user'): Promise<ReturnType<Controller['getState']>['selection']> => {
    const view = w.documents.find(tab => tab.key === w.activeDocument && tab.sessionKey === getRuntime().key);
    if (view?.sequenceId != null && view.sequenceId !== id) {
      await getRuntime().openSequenceDocument(id);
      const opened = w.documents.find(tab => tab.key === w.activeDocument && tab.sessionKey === getRuntime().key);
      if (opened && opened.sequenceId !== id) {
        // Parent coordinates have no mapping to the resolved DNA; restore that view's own overlay.
        const remembered = opened.key === view.key ? c.getState().selection : getRuntime().viewState.read('selection', opened.key);
        const own = validateSelection({ documentKey: key, viewport: 'browser', selection: remembered }).selection;
        c.select(own?.sequenceId === opened.sequenceId ? own : null);
        await projectView({ preserveSection: true });
        return c.getState().selection;
      }
    }
    const sameSequence = c.getState().selection?.sequenceId === id;
    if (selection || !sameSequence) c.select(selection ? { ...selection, sequenceId: id } : { sequenceId: id, location: null, boundary: null });
    getRuntime().viewState.select(c.getState().selection, intent);
    if (!sameSequence) {
      const views = editorViews(store); views.state.navigate(views.key('mainEditor'), null);
      await projectView({ preserveSection: !!selection });
    }
    return c.getState().selection;
  };
  const actionSelectSequence = async (id: number, selection?: Omit<ViewportSelection, 'sequenceId'> | null): Promise<void> => {
    const view = await actionUpdateMaterialSelection(id, selection);
    if (view?.location || view?.boundary) getRuntime().viewState.navigate(view, { edge: 'start' });
  };
  const actionFinishMaterialSelection = async (id: number, selection?: Omit<ViewportSelection, 'sequenceId'> | null): Promise<void> => {
    const view = await actionUpdateMaterialSelection(id, selection);
    // Release reveals the active handle; explicit navigation reveals the start.
    if (view?.location || view?.boundary) getRuntime().viewState.navigate(view, { edge: 'active' });
  };
  const actionRun: WorkspaceRun = async <Input extends Command>(command: WorkspaceCommandInput<Input>) => {
    assertViewportActive();
    return runWithHistoryConsent(command, async consented => {
      assertEditorCompositionAllowsCommand(getRuntime().compositionGate, consented.operation);
      const policy = OPERATIONS[consented.operation];
      if (policy && !policy.skipsDescriptionGate && !['previewProjectDetails', 'commitCandidate'].includes(consented.operation)) assertDescriptionCommitted();
      const before = c.getState();
      const singleTarget = policy && Object.hasOwn(policy.params, 'sequenceId') && consented.sequenceIds === undefined
        && consented.sequenceId === undefined && consented.viewport !== 'agent' && consented.actor !== 'agent';
      const autoSequenceId = singleTarget ? getRuntime().currentSequenceId() : null;
      const result = await w.run<Input>({ ...consented, ...(autoSequenceId != null ? { sequenceId: autoSequenceId } : {}), documentKey: key });
      await getRuntime().commandUiEffects.afterCommand(commandOutcome<ResultMap, Command['operation']>(consented.operation, result), consented, before);
      return result;
    });
  };
  const stepHistory = (delta: -1 | 1) => {
    // The document mirror can advance while its editor/alignment projection is still preparing.
    const { cursor, canUndo, canRedo } = c.getState().history;
    if (delta < 0 ? canUndo : canRedo) return actionRun({ operation: 'jump', cursor: cursor + delta });
  };
  const actionOpenSource = async (sourceId: number, pair?: PrimerDesignPair | null): Promise<boolean> => {
    if (getRuntime().kind !== 'project') throw Object.assign(new Error(t('collab:documentSessions.selectProject')), { code: 'DOCUMENT_SESSIONS_SELECT_PROJECT' });
    if (c.getState().draft) throw Object.assign(new Error(t('collab:shared.resolveDraft')), { code: 'SHARED_RESOLVE_DRAFT' });
    const source = c.getState().project.strategy.sources.find(source => source.id === sourceId);
    if (!source) throw Object.assign(new Error(t('collab:workbenchCreateRuntime.missingStep')), { code: 'WORKBENCH_CREATE_RUNTIME_MISSING_STEP' });
    if (c.getState().taskDraft?.targetSourceId !== sourceId) {
      const request = { targetSourceId: sourceId, method: sourceTaskMethod(source.type),
        inputIds: source.input.map(ref => ref.sequence).filter(id => c.getState().project.strategy.sequences.some(sequence => sequence.id === id)),
        parameters: { sourceType: source.type, source } };
      const choice = await resolveTaskConflict(getRuntime(), request, options.requestDecision);
      if (choice === 'cancel') return false;
      if (choice === 'continue') { setContextView('design'); setContextRequest(value => value + 1); return true; }
      await getRuntime().updateTaskDraft(request);
    }
    await getRuntime().showDocument(getRuntime().key);
    setActiveSourceId(sourceId); setTaskPrimerPair(pair ? { ...pair } : null); setContextView('design'); setContextRequest(value => value + 1);
    return true;
  };
  const actionUnsubscribe = c.subscribe(next => {
    const document = getRuntime();
    // The mirror shares all non-selection fields. Range/caret motion belongs only to S0.
    const documentChanged = next.selection?.sequenceId !== document.snapshot.selection?.sequenceId
      || (Object.keys(next) as (keyof typeof next)[]).some(key => key !== 'selection' && next[key] !== document.snapshot[key]);
    // Selection/view changes get their own per-document version; they never reach baseState.
    if (!equal(next.selection, document.snapshot.selection)) {
      document.selectionVersion += 1;
      document.viewState.captureSelection(next.selection);
      if (document.pendingSelection) document.pendingSelection = { selection: next.selection };
    }
    document.snapshot = next;
    document.viewState.reconcileFocus();
    if (runtime.current === document) {
      if (!w.receivingState && !w.activating && documentChanged) { publishProjectSnapshot(next, document.currentSequenceId()); setState(next); }
    }
    if (document.replayBaseState && !equal(document.replayBaseState, next.baseState)) { document.replayResult = null; document.replayBaseState = null; activeOnly(setReplayResult)(null); }
    if (document.replacementStrategy && !equal(document.replacementStrategy, next.project.strategy)) { document.replacementStrategy = null; activeOnly(setReplacements)({}); }
    if (next.dirty && document.fileStatus?.state === 'saved') document.updateFileStatus({ state: 'unsaved', notice: 'modified', previous: document.fileStatus });
    else if (!next.dirty && document.fileStatus?.notice === 'modified' && document.fileStatus.previous) document.updateFileStatus(document.fileStatus.previous);
    w.refreshDocuments();
  });
  const actionCommitCandidate = async (id: string): Promise<CommandResult<'commitCandidate'>> => actionRun<Command<'commitCandidate'>>({ operation: 'commitCandidate', candidateId: id, baseState: c.getState().preview?.baseState });
  const actionPaintAgentSelection = (): void => {
    // All native panes read actor locations through the canonical viewport port.
    editorViews(store).state.invalidate();
  };
  const documentActions = {
    selectRange: actionSelectRange, updateMaterialSelection: actionUpdateMaterialSelection,
    selectSequence: actionSelectSequence, finishMaterialSelection: actionFinishMaterialSelection,
    run: actionRun, stepHistory, openSource: actionOpenSource, unsubscribe: actionUnsubscribe,
    commitCandidate: actionCommitCandidate, paintAgentSelection: actionPaintAgentSelection,
  };

  return documentActions;
}

type CoreDocumentInput = Pick<DocumentData, 'contentRevision' | 'replaceRejectedMirror' | 'pendingSelection' | 'pendingRecord' | 'selectionPending' | 'unsavedContent' | 'fileStatus' | 'replayResult' | 'replayBaseState' | 'key'> & {
  edits: ReturnType<typeof createEditBatch<SessionEditReceipt>>; flushSelection: () => Promise<void>;
  save: ReturnType<typeof installFiles>['save']; viewState: ReturnType<typeof installDocuments>['viewState'];
};
type CoreWorkspaceInput = Pick<WorkspaceData, 'browserId' | 'roundTripMs' | 'activeDocument' | 'documents' | 'requestDecision' | 'decisionPending'> & {
  request: <Reply = unknown>(path: string, body?: object, options?: RequestInit) => Promise<Reply>; stateReceipts: ReturnType<typeof createStateReceipts<SessionBridgeEvents['state']>>;
  updateEditStatus: () => void; refreshDocuments: () => void; publish?: () => void; run: WorkspaceRun;
};
function createDocumentCoreActions(record: OpenedDocument, w: CoreWorkspaceInput, options: RuntimeOptions, base: DocumentState, c: Controller, getRuntime: () => CoreDocumentInput,
  { assertViewportActive, error }: { assertViewportActive: () => void; error: (cause: unknown) => void }) {
  const { runtime, setView, setFileStatus, setReplayResult, setCandidateId } = options;
  const key = record.documentKey;
  const actionEdits: ReturnType<typeof createEditBatch<SessionEditReceipt>> = createEditBatch({ documentKey: key, browserId: w.browserId,
    // The existing connection token aborts unknown attempts and waits for their canonical snapshot.
    request: (path, body) => { assertViewportActive(); return w.stateReceipts.run(signal => w.request<SessionEditReceipt>(path, body, { signal })); },
    revision: () => base.contentRevision, roundTrip: () => w.roundTripMs ?? 0, onError: error,
    onAccepted: receipt => { getRuntime().contentRevision = receipt.result.baseState.revision; },
    onRejected: async (steps, cause) => {
      getRuntime().replaceRejectedMirror = true; getRuntime().pendingSelection = null;
      setView(value => ({ ...value, editWarning: { code: 'BROWSER_EDITS_REJECTED', params: { count: steps.length } } }));
      w.updateEditStatus();
      if (cause === null || typeof cause !== 'object' || !('stateSeq' in cause) || typeof cause.stateSeq !== 'number') throw cause;
      await w.stateReceipts.wait(cause.stateSeq);
      await w.stateReceipts.refresh();
    },
    onPending: async pending => {
      w.updateEditStatus();
      try {
        if (!pending && getRuntime().pendingRecord && await w.stateReceipts.refresh()) getRuntime().flushSelection().catch(error);
      } finally { w.updateEditStatus(); }
    },
  });
  const actionFlushSelection = (): Promise<void> => {
    const document = getRuntime();
    if (document.selectionPending) return document.selectionPending;
    if (!document.pendingSelection) return Promise.resolve();
    const send = async () => {
      while (document.pendingSelection && !document.edits.pending() && !document.edits.isPaused()) {
        const next = document.pendingSelection;
        try { assertViewportActive(); await w.stateReceipts.run(signal => w.request<SessionReply<null>>(BRIDGE_HTTP_PATHS.selection, { viewport: 'browser', documentKey: key, selection: next.selection }, { signal })); }
        catch (cause) {
          if (isSessionRejection(cause)) document.pendingSelection = null;
          throw cause;
        }
        if (document.pendingSelection === next) document.pendingSelection = null;
      }
    };
    document.selectionPending = send().finally(() => { document.selectionPending = null; });
    return document.selectionPending;
  };
  const actionUnsavedInput = (): { description: boolean; any: boolean } => {
    const state = c.getState(), description = state.descriptionDraft !== null;
    // An unchanged restored overlay is not new input; dirty tracks effective DNA edits.
    return { description, any: !!state.dirty || getRuntime().unsavedContent || runtime.current === getRuntime() && hasUncommittedSequenceInput() };
  };
  // Transport flags are workspace-scoped, never document dirty/save receipts.

  const actionPublish = (): void => w.publish?.(); const actionError = error;
  const actionUpdateFileStatus = (status: WorkbenchFileStatus): void => {
    status = { importFormat: getRuntime().fileStatus.importFormat, ...status };
    if (equal(getRuntime().fileStatus, status)) return;
    getRuntime().fileStatus = status; if (runtime.current === getRuntime()) setFileStatus(status);
    w.refreshDocuments();
  };
  const activeOnly = <Arguments extends unknown[]>(callback: (...args: Arguments) => unknown) => (...args: Arguments): void => { if (runtime.current === getRuntime()) callback(...args); };
  const actionClearReplayPreview = (): void => { getRuntime().replayResult = null; getRuntime().replayBaseState = null; activeOnly(setReplayResult)(null); activeOnly(setCandidateId)(null); w.run({ operation: 'discardPreview', documentKey: key }).catch(error); };
  const { dispatch: guardedDispatch, run: runWithHistoryConsent } = installHistoryDecision({ r: { save: (candidateId?: string): ReturnType<ReturnType<typeof installFiles>['save']> => getRuntime().save(false, undefined, candidateId) }, c, w });
  const actionDispatch = guardedDispatch;
  const assertDescriptionCommitted = () => c.assertDescriptionCommitted();
  const actionAssertDescriptionCommitted = assertDescriptionCommitted;
  function actionCurrentSequenceId(viewKey: string | null = w.activeDocument): number | null {
    const view = w.documents.find(tab => tab.key === viewKey && tab.sessionKey === getRuntime().key);
    const remembered = getRuntime().viewState.read('materialId', viewKey);
    return view?.sequenceId ?? c.getState().selection?.sequenceId ?? (typeof remembered === 'number' ? remembered : null);
  }
  const coreActions = { edits: actionEdits, flushSelection: actionFlushSelection, unsavedInput: actionUnsavedInput,
    publish: actionPublish, error: actionError, updateFileStatus: actionUpdateFileStatus, clearReplayPreview: actionClearReplayPreview,
    dispatch: actionDispatch, assertDescriptionCommitted: actionAssertDescriptionCommitted, currentSequenceId: actionCurrentSequenceId };
  return { actions: coreActions, activeOnly, runWithHistoryConsent, assertDescriptionCommitted };
}

