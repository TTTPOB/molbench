import { editorViews } from '../editor/controllerPort.ts';
import { mapLayoutPanels } from '@molbench/ui/config/sequenceViewPanels';
import { projectViewPatch } from '../editor/viewPatch.ts';
import { focusedAnnotationEvents } from '@molbench/core/editor/annotationFocus';
import { validateSelection } from '@molbench/protocol/session';
import { normalizeEditEvent } from '@molbench/core/document/editAdapter';
import { annotationList } from '@molbench/core/document/sequenceDataAnnotations';
import { contiguousSpan } from '@molbench/protocol/coordinates';
import { flushSync } from 'react-dom';
import { viewActions } from '@molbench/ui/state/workbenchView';
import { t } from '@molbench/i18n';
import { assertEditorCompositionAllowsCommand, hasUncommittedSequenceInput } from '../editor/editorComposition.ts';
import { isNativeArchiveName } from '@molbench/core/document/projectArchive';
import { createTimeline } from '@molbench/core/document/timeline';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { project as buildProject } from '@molbench/core/builders';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import { currentMaterialDocument } from '@molbench/core/document/materialDocument';
import { readMaterialFile } from '../files/readMaterialFile.ts';
import { extractLocation } from '@molbench/core/biologicalChecks';
import { clone } from '@molbench/core/runtime/values';
import { equal } from '@molbench/core/document/shared';
import { readDocumentDisplayPreferences, rebindDocumentDisplayPreferences, readDocumentSelectionPreference } from '../preferences/documentDisplayPreferences.ts';
import { viewStateKey } from '../preferences/viewStateKey.ts';
import type { ConfiguredDisplaySettings } from '@molbench/core/editor/viewTypes';
import { defaultAnnotationView } from '../preferences/annotationVisibility.ts';
import { file2base64 } from '@molbench/utils/browserFileReaders';
import { bindFileHandle } from '../files/fileBindings.ts';
import { documentQualifiers, projectMaterials, tabLabel } from '../workspace/tabPaths.ts';
import { locateLibraryFile } from '../library/browserRoots.ts';
import type { WorkspaceData, RuntimeSelection, RuntimeOptions, DocumentData, WorkbenchDocumentRuntime } from './createRuntime.ts';
import type { installProjection } from './projection.ts';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import type { Command } from '@molbench/protocol';
import { businessError } from '@molbench/protocol/errors';
type CommandFields<Input extends Command> = { [Key in keyof Input as Key extends 'operation' ? never : Key]: Input[Key] };
import type { CommandResult } from '../../../bridge/session.ts';
import type { LibraryLocatedHit } from '../materials/search/LibrarySearchResults.tsx';
import type { searchRecords } from '@molbench/core/materialSearch/search';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { ViewSelection, ViewIntent, AnnotationFocusTarget, FocusOptions, Camera, FindState } from '@molbench/core/editor/viewTypes';
import type { createSessionMirror } from './mirror.ts';
type Controller = ReturnType<typeof createSessionMirror>;
function isRecord(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function viewFields(value: unknown): Record<string, unknown> { if (!isRecord(value)) throw businessError('INVALID_REQUEST'); return value; }
function isCamera(value: unknown): value is Camera {
  return isRecord(value) && (value.base === undefined || typeof value.base === 'number') && (value.viewportY === undefined || typeof value.viewportY === 'number')
    && (value.inlineColumn === undefined || typeof value.inlineColumn === 'number') && (value.inlineOffset === undefined || typeof value.inlineOffset === 'number')
    && (value.zoom === undefined || typeof value.zoom === 'number') && (value.rotation === undefined || typeof value.rotation === 'number') && (value.traceScale === undefined || typeof value.traceScale === 'number');
}
function isFindState(value: unknown): value is FindState {
  return isRecord(value) && typeof value.isOpen === 'boolean' && typeof value.focusInput === 'boolean' && typeof value.isInline === 'boolean'
    && typeof value.highlightAll === 'boolean' && typeof value.matchNumber === 'number' && typeof value.searchText === 'string'
    && (value.dnaOrAA === 'DNA' || value.dnaOrAA === 'AA') && (value.ambiguousOrLiteral === 'LITERAL' || value.ambiguousOrLiteral === 'AMBIGUOUS') && typeof value.mismatchesAllowed === 'number';
}
type SearchHit = ReturnType<typeof searchRecords>['hits'][number] | LibraryLocatedHit;
type DocumentContext = Pick<DocumentData, 'kind' | 'key' | 'binding' | 'pendingSelection' | 'selectionVersion'> & {
  currentSequenceId: (viewKey?: string | null) => number | null;
  selectedData: ReturnType<typeof installProjection>['selectedData'];
  prepareProjectView: ReturnType<typeof installProjection>['prepareProjectView'];
  recordEditorEdit: NonNullable<ReturnType<WorkbenchView['getRecordEditorEdit']>>;
  selectRange: (selection: RuntimeSelection | null, intent?: ViewIntent) => unknown;
};
type WorkspaceDocumentInput = WorkspaceData & { run: import('./workspaceCommands.ts').WorkspaceRun; refreshDocuments: () => void; bindEditor: (target: WorkbenchDocumentRuntime) => void; resetTransientTools: () => void };
type WorkspaceOptions = Pick<RuntimeOptions, 'runtime' | 'store' | 'setDocuments' | 'setActiveDocument' | 'setState' | 'setFileStatus' | 'setCandidateId' | 'setReplayResult' | 'setAnalysis' | 'setReplacements' | 'setView'> & { getWorkspace: () => WorkspaceDocumentInput };

export function installDocumentWorkspace({ getWorkspace, runtime, store, setDocuments, setActiveDocument, setState, setFileStatus,
  setCandidateId, setReplayResult, setAnalysis, setReplacements, setView }: WorkspaceOptions) {
  function actionDocumentSession(key: string | null | undefined): WorkbenchDocumentRuntime | undefined {
    if (key == null) return;
    const direct = getWorkspace().sessions.get(key);
    if (direct) return direct;
    const tab = getWorkspace().documents.find(document => document.key === key);
    return tab ? getWorkspace().sessions.get(tab.sessionKey) : undefined;
  }
  const markReady = () => setView(value => {
    const error = typeof value.error !== 'string' && value.error?.code === 'SESSION_DISCONNECTED' ? '' : value.error;
    return value.connected && !value.connecting && !value.takenOver && error === value.error ? value
      : { ...value, connected: true, connecting: false, takenOver: false, error };
  });
  // Document drafts stay with their controller; only unfinished IME input blocks a
  // visible tab switch. Description input stays in the owning controller.
  function actionAssertCanLeave(): void { if (runtime.current) assertEditorCompositionAllowsCommand(runtime.current.compositionGate, 'activateDocument'); }
  function actionProjectFor(key: string | null): WorkbenchDocumentRuntime | null | undefined {
    const document = getWorkspace().documents.find(item => item.key === key);
    const session = document ? getWorkspace().sessions.get(document.sessionKey) : undefined;
    if (session?.kind === 'project') return session;
    const projectKey = getWorkspace().activeProjectKey;
    return (projectKey ? getWorkspace().sessions.get(projectKey) : null) || null;
  }
  function actionActiveProjectSession(): WorkbenchDocumentRuntime | null | undefined { return actionProjectFor(getWorkspace().activeDocument); }
  async function actionApplyActiveDocument(key: string | null, { changed = false, signal }: { changed?: boolean; signal?: AbortSignal } = {}): Promise<void> {
    signal?.throwIfAborted();
    const target = key ? actionDocumentSession(key) : null;
    const previous = runtime.current;
    if (!target) {
      flushSync(() => {
        store.dispatch(viewActions.publishSequencing(null));
        markReady();
        previous?.endInputPromotion();
        getWorkspace().activeDocument = key; runtime.current = null;
        setDocuments(getWorkspace().documents); setState(null); setActiveDocument(null); setFileStatus({ state: 'unsaved', notice: 'empty' });
        setCandidateId(null); setReplayResult(null); setAnalysis(null); setReplacements({});
      });
      return;
    }
    if (!changed && previous === target && target.projectedState === target.snapshot) { markReady(); return; }
    let commit;
    getWorkspace().activating = true;
    try {
      if (changed && key) commit = await target.prepareView(key);
      else commit = await target.prepareProjectView({ preserveSection: true });
    } finally { getWorkspace().activating = false; }
    signal?.throwIfAborted();
    // Publish one complete viewport. No render may pair a new owner with the old tab.
    flushSync(() => {
      markReady();
      if (changed) previous?.endInputPromotion();
      getWorkspace().activeDocument = key; runtime.current = target;
      if (target.kind === 'project') getWorkspace().activeProjectKey = target.key;
      setState(target.c.getState()); setDocuments(getWorkspace().documents); setActiveDocument(key); setFileStatus(target.fileStatus);
      if (previous !== target) {
        getWorkspace().bindEditor(target); getWorkspace().resetTransientTools(); setCandidateId(null); setReplayResult(target.replayResult); setAnalysis(null); setReplacements({});
      }
      commit();
      if (previous !== target) target.commandUiEffects?.activate();
    });
  }
  async function actionActivate(key: string): Promise<void> {
    actionAssertCanLeave();
    if (key === getWorkspace().activeDocument) return;
    const item = getWorkspace().documents.find(item => item.key === key);
    if (!item) throw Object.assign(new Error(t('collab:workbenchDocuments.closedDocument')), { code: 'WORKBENCH_DOCUMENTS_CLOSED_DOCUMENT' });
    await getWorkspace().run<Command<'activateDocument'>>({ operation: 'activateDocument', documentKey: item.sessionKey, ...(item.kind === 'project-node' && item.sequenceId != null ? { sequenceId: item.sequenceId, viewKey: item.key } : {}) });
  }
  async function actionFindOpenNativeFile(handle: FileSystemFileHandle | null): Promise<WorkbenchDocumentRuntime | null> {
    if (!handle) return null;
    for (const session of getWorkspace().sessions.values()) if (session.handle && await handle.isSameEntry(session.handle)) return session;
    return null;
  }
  async function openEnvelope(envelope: unknown, origin: DocumentData['origin'], name?: string, handle?: FileSystemFileHandle | null, unsavedContent = false): Promise<WorkbenchDocumentRuntime> {
    actionAssertCanLeave();
    const binding = handle ? await bindFileHandle(handle, undefined, await handle.getFile(), await locateLibraryFile(handle, { durable: true }) ?? undefined) : undefined;
    if (!isRecord(envelope)) throw businessError('INVALID_REQUEST', {}, { field: 'envelope', expectedType: 'object' });
    const result = await getWorkspace().run<Command<'open'>>({ operation: 'open', envelope, name, unsavedContent, ...(binding ? { binding } : {}) });
    const r = actionDocumentSession(result.documentKey);
    if (!r) throw businessError('DOCUMENT_NOT_OPEN');
    r.origin = origin; r.handle = handle || null;
    return r;
  }
  function actionAddMolecule(envelope: unknown, origin: DocumentData['origin'], name?: string): Promise<WorkbenchDocumentRuntime> { return openEnvelope(envelope, origin, name, origin.nativeHandle, true); }
  async function actionOpenMaterials(files: readonly File[], handle: FileSystemFileHandle | null = null, path: string | null = null, recordIndex = 0, directory: FileSystemDirectoryHandle | null = null): Promise<void> {
    actionAssertCanLeave();
    for (const file of files) {
      if (isNativeArchiveName(file.name)) { await actionOpenFile(file, handle, directory, path); continue; }
      if (handle) {
        const existing = [];
        for (const r of getWorkspace().sessions.values()) if (r.origin.sourceHandle && await handle.isSameEntry(r.origin.sourceHandle)) existing.push(r);
        if (existing.length) {
          const r = existing.find(item => item.origin.recordIndex === recordIndex);
          if (!r) throw Object.assign(new Error(t('collab:workbenchDocuments.missingRecord')), { code: 'WORKBENCH_DOCUMENTS_MISSING_RECORD' });
          await actionActivate(r.key); continue;
        }
      }
      const result = await readMaterialFile(file);
      const stem = file.name.replace(/\.[^.]+$/, '');
      // Prepare all records before changing the workspace; a corrupt record opens nothing.
      const prepared = result.sequences.map((sequence, index) => {
        const data = { ...sequence, id: 1 };
        const root = moleculeRecord(data);
        const source = { ...result.sources[index], id: 1, input: [] };
        const project = buildProject({ materials: [{ molecule: root, source }] });
        const safeName = Array.from(data.name || 'record', character => character.charCodeAt(0) < 32 ? '-' : character).join('').replace(/[<>:"/\\|?*]/g, '-');
        const nativeName = result.sequences.length > 1 ? stem + '-' + (index + 1) + '-' + safeName + '.mbmol' : stem + '.mbmol';
        return { envelope: { schemaVersion: 1, document: { kind: 'molecule', rootMoleculeId: 1 }, project,
          history: createTimeline(project), attachments: [] }, origin: { sourceHandle: handle, directory,
          path: path || file.name, fileName: file.name, recordIndex: index, recordName: data.name,
          warning: result.warning, suggestedName: nativeName, recordCount: result.sequences.length },
          importFormat: source.sequence_file_dialect,
          name: result.sequences.length > 1 ? file.name + ' / ' + (index + 1) + ': ' + data.name : file.name };
      });
      if (!prepared[recordIndex]) throw Object.assign(new Error(t('collab:workbenchDocuments.staleFileHit')), { code: 'WORKBENCH_DOCUMENTS_STALE_FILE_HIT' });
      const opened = [];
      for (const item of prepared) {
        const r = await actionAddMolecule(item.envelope, item.origin, item.name);
        r.updateFileStatus({ ...r.fileStatus, importFormat: item.importFormat ? [item.importFormat] : [] });
        const notices = metadataLossNotices(result.metadataLosses);
        if (notices.length || result.warning) r.updateFileStatus({ ...r.fileStatus, messages: [
          ...(result.warning ? [{ severity: 'warning', message: result.warning }] : []),
          ...notices.map(notice => ({ severity: 'warning', message: errorDisplayMessage(notice) })),
        ] });
        opened.push(r);
      }
      await actionActivate(opened[recordIndex].key);
    }
  }
  async function actionOpenHandle(handle: FileSystemFileHandle, path?: string | null, directory?: FileSystemDirectoryHandle | null): Promise<WorkbenchDocumentRuntime | null> {
    let file;
    try { file = await handle.getFile(); }
    catch (cause) {
      const reason = isRecord(cause) && typeof cause.message === 'string' ? cause.message : String(cause);
      throw Object.assign(new Error(t('collab:workbenchFiles.openFailed', { name: handle.name, reason }), { cause }), { code: 'WORKBENCH_FILES_OPEN_FAILED', params: { name: handle.name, reason } });
    }
    return actionOpenFile(file, handle, directory, path);
  }
  async function actionOpenFile(file: File, handle: FileSystemFileHandle | null = null, directory: FileSystemDirectoryHandle | null = null, path: string | null = null): Promise<WorkbenchDocumentRuntime | null> {
    if (!isNativeArchiveName(file.name)) { await actionOpenMaterials([file], handle, path, 0, directory); return null; }
    const existing = await actionFindOpenNativeFile(handle);
    if (existing) { await actionActivate(existing.key); return existing; }
    actionAssertCanLeave();
    const binding = handle ? await bindFileHandle(handle, undefined, file, await locateLibraryFile(handle, { durable: true }) ?? undefined) : undefined;
    const result = await getWorkspace().run<Command<'open'>>({ operation: 'open', file: { name: file.name, contentBase64: await file2base64(file) }, ...(binding ? { binding } : {}) });
    const r = actionDocumentSession(result.documentKey);
    if (!r) throw businessError('DOCUMENT_NOT_OPEN');
    r.handle = handle; r.origin = { directory, sourceHandle: handle, sourceBindingId: binding?.bindingId, path: path || file.name, suggestedName: file.name };
    getWorkspace().refreshDocuments();
    return r;
  }
  function actionAssertCanPickOpen(): void {
    if (hasUncommittedSequenceInput()) throw Object.assign(new Error(t('collab:projectFiles.finishInput')), { code: 'PROJECT_FILES_FINISH_INPUT' });
    actionAssertCanLeave();
  }
  // Both browser selection paths preserve native handles only when one was granted.
  async function actionPickOpen(entries: readonly { file: File; handle?: FileSystemFileHandle | null; directory?: FileSystemDirectoryHandle | null; path?: string | null }[]): Promise<void> {
    actionAssertCanPickOpen();
    for (const { file, handle, directory, path } of entries) await actionOpenFile(file, handle, directory, path);
  }
  async function actionAddProject({ envelope, origin = {}, name, handle }: { envelope?: unknown; origin?: DocumentData['origin']; name?: string; handle?: FileSystemFileHandle | null } = {}): Promise<WorkbenchDocumentRuntime | undefined> { return envelope
    ? openEnvelope(envelope, origin, name, handle) : actionNewProject(); }
  async function actionNewProject(): Promise<WorkbenchDocumentRuntime | undefined> {
    actionAssertCanLeave();
    const preview = await getWorkspace().run<Command<'previewNewProject'>>({ operation: 'previewNewProject', content: 'full' });
    const result = await getWorkspace().run<Command<'commitCandidate'>>({ operation: 'commitCandidate', candidateId: preview.candidates[0].candidateId });
    if (!('documentKey' in result) || typeof result.documentKey !== 'string') throw businessError('DOCUMENT_NOT_OPEN');
    return actionDocumentSession(result.documentKey);
  }
  function actionOpenProjectDocument({ envelope, name, handle = null, directory = null, path = null }: { envelope: unknown; name: string; handle?: FileSystemFileHandle | null; directory?: FileSystemDirectoryHandle | null; path?: string | null }): Promise<WorkbenchDocumentRuntime> { return openEnvelope(envelope,
    { fileName: name, path: path || name, directory, sourceHandle: handle, suggestedName: name }, name, handle); }
  async function actionDuplicateProject(source?: WorkbenchDocumentRuntime | null): Promise<WorkbenchDocumentRuntime | undefined> {
    const session = source || actionActiveProjectSession();
    if (!session) throw businessError('DOCUMENT_NOT_OPEN');
    const result = await getWorkspace().run<Command<'duplicateProject'>>({ operation: 'duplicateProject', documentKey: session.key });
    return actionDocumentSession(result.documentKey);
  }
  function actionPreviewOpenProject(envelope: unknown): Promise<CommandResult<'previewOpenProject'>> {
    if (!isRecord(envelope)) throw businessError('INVALID_REQUEST', {}, { field: 'envelope', expectedType: 'object' });
    return getWorkspace().run<Command<'previewOpenProject'>>({ operation: 'previewOpenProject', content: 'full', envelope });
  }
  async function actionPreviewOpenFile(file: File): Promise<CommandResult<'previewOpenFile'>> { return getWorkspace().run<Command<'previewOpenFile'>>({ operation: 'previewOpenFile', content: 'full', file: { name: file.name, contentBase64: await file2base64(file) } }); }
  function actionPreviewNewProject(): Promise<CommandResult<'previewNewProject'>> { return getWorkspace().run<Command<'previewNewProject'>>({ operation: 'previewNewProject', content: 'full' }); }
  function actionPendingOpenCandidate(candidateId: string): boolean { return getWorkspace().pendingOpen?.candidateId === candidateId; }
  function actionCommitPendingOpen(command: CommandFields<Command<'commitCandidate'>>): Promise<CommandResult<'commitCandidate'>> { return getWorkspace().run<Command<'commitCandidate'>>({ ...command, operation: 'commitCandidate' }); }
  function actionDiscardPendingOpen(): Promise<CommandResult<'discardPreview'>> { return getWorkspace().run<Command<'discardPreview'>>({ operation: 'discardPreview' }); }
  async function actionCloseDocument(key: string, { discard = false } = {}): Promise<'activated' | 'cancelled' | void> {
    const r = actionDocumentSession(key);
    if (!r) return;
    const owner = key === r.key;
    const closeName = () => {
      const roots = new Map(r.workspace.library.state.roots.map(root => [root.rootId, root.label]));
      const tabs = getWorkspace().documents.map(tab => ({ key: tab.key, ...tabLabel(tab, actionDocumentSession(tab.key), roots) }));
      return documentQualifiers(tabs).get(key)?.fullName ?? tabs.find(tab => tab.key === key)?.name ?? r.fileStatus.fileName;
    };
    const draft = r.c.getState().draft;
    if (!discard && owner && draft && r.c.getState().history.requiresDraftResolution) {
      const target = r.kind === 'project' ? projectMaterials(r.c.getState().project).find(row => row.id === draft.targetId) : undefined;
      const material = target ? (target.choicePrefix ?? '') + target.name : r.selectedData(draft.targetId).name || '#' + draft.targetId;
      const choice = await getWorkspace().requestDecision({ title: t('collab:documentMenu.draftCloseTitle'),
        message: t('collab:documentMenu.draftDetails', { name: closeName(), material, steps: draft.events.length, actor: draft.actor === 'human' ? t('collab:documentMenu.humanActor') : draft.actor === 'agent' ? t('collab:documentMenu.agentActor') : draft.actor }),
        options: [{ value: 'activate', label: t('collab:documentMenu.switchDocument'), primary: true },
          { value: 'discardDraft', label: t('collab:documentMenu.discardDraftClose'), destructive: true },
          { value: 'cancel', label: t('ui:cancel') }] });
      if (choice === 'activate') {
        if (r.kind === 'project') await r.openSequenceDocument(draft.targetId);
        else await actionActivate(key);
        return 'activated';
      }
      if (choice !== 'discardDraft') return 'cancelled';
      await getWorkspace().run<Command<'cancelDraft'>>({ operation: 'cancelDraft', documentKey: r.key });
    }
    if (owner && !discard && r.c.getState().taskDraft) {
      const choice = await getWorkspace().requestDecision({ title: t('ui:taskDraft.closeTitle'), message: t('ui:taskDraft.closeWarning', { name: closeName() }),
        options: [{ value: 'discard', label: t('ui:taskDraft.discard'), destructive: true }, { value: 'cancel', label: t('ui:cancel'), primary: true }] });
      if (choice !== 'discard') return 'cancelled';
      await r.discardTaskDraft();
    }
    if (owner && !discard && r.unsavedInput().any) {
      const importedWithoutBinding = !r.binding && r.origin.recordIndex != null;
      const name = closeName();
      const choice = await getWorkspace().requestDecision({
        title: importedWithoutBinding
          ? t('collab:documentSessions.closeImportedTitle', { name })
          : t('collab:documentSessions.closeTitle', { name }),
        message: importedWithoutBinding ? t('collab:documentSessions.closeImportedWarning') : undefined,
        options: ['save', 'discard', 'cancel'].map(value => ({ value, label: t('collab:documentSessions.' + value), primary: value === 'save', destructive: value === 'discard' })) });
      if (choice !== 'save' && choice !== 'discard') return 'cancelled';
      if (choice === 'save' && !await r.save()) return 'cancelled';
      discard = choice === 'discard';
    }
    await getWorkspace().run<Command<'closeDocument'>>({ operation: 'closeDocument', documentKey: r.key, viewKey: key, discard });
  }
  async function actionLocateSearchHit(hit: SearchHit): Promise<void> {
    const changedHit = () => Object.assign(new Error(t('collab:workbenchDocuments.changedHit')), { code: 'WORKBENCH_DOCUMENTS_CHANGED_HIT' });
    if (hit.kind === 'library') {
      const document = await actionOpenFile(await hit.handle.getFile(), hit.handle);
      if (!document) return;
      let sequenceId: number | undefined;
      if (hit.recordIndex !== null) {
        const sequence = document.c.getState().project.strategy.sequences[hit.recordIndex];
        if (!sequence) throw changedHit();
        sequenceId = sequence.id;
        if (document.kind === 'project') await document.openSequenceDocument(sequenceId);
        // An old index may still refer to a retained precursor until the next directory scan.
        else if (sequenceId !== document.nativeDocument.rootMoleculeId) throw changedHit();
      }
      const current = document.toolRecords().currentRecord;
      if (!hit.location) return;
      if (runtime.current !== document || !current || (sequenceId !== undefined && current.sequenceId !== sequenceId)) throw changedHit();
      await document.locateToolRange({ source: current, location: hit.location });
      return;
    }
    // Sequence IDs are local to a document, including imported molecules with the same root ID.
    const document = hit.documentKey && getWorkspace().sessions.get(hit.documentKey);
    if (!document) throw Object.assign(new Error(t('collab:workbenchDocuments.closedDocument')), { code: 'WORKBENCH_DOCUMENTS_CLOSED_DOCUMENT' });
    if (document.kind === 'project') {
      if (typeof hit.sequenceId !== 'number') throw businessError('DNA_NOT_FOUND', { v0: hit.sequenceId });
      await document.openSequenceDocument(hit.sequenceId);
    } else {
      await actionActivate(document.key);
    }
    const current = document.toolRecords().currentRecord;
    if (runtime.current !== document || !current || current.key !== hit.key || current.sequenceId !== hit.sequenceId) throw changedHit();
    if (hit.kind !== 'motif') return;
    if (extractLocation(current.data, hit.location) !== hit.matchedSequence) throw changedHit();
    await document.locateToolRange({ source: current, location: hit.location });
  }
  return { documentSession: actionDocumentSession, assertCanLeave: actionAssertCanLeave, projectFor: actionProjectFor, activeProjectSession: actionActiveProjectSession, applyActiveDocument: actionApplyActiveDocument, activate: actionActivate, findOpenNativeFile: actionFindOpenNativeFile, addMolecule: actionAddMolecule, openMaterials: actionOpenMaterials, openHandle: actionOpenHandle, openFile: actionOpenFile, assertCanPickOpen: actionAssertCanPickOpen, pickOpen: actionPickOpen, addProject: actionAddProject, newProject: actionNewProject, openProjectDocument: actionOpenProjectDocument, duplicateProject: actionDuplicateProject, previewOpenProject: actionPreviewOpenProject, previewOpenFile: actionPreviewOpenFile, previewNewProject: actionPreviewNewProject, pendingOpenCandidate: actionPendingOpenCandidate, commitPendingOpen: actionCommitPendingOpen, discardPendingOpen: actionDiscardPendingOpen, closeDocument: actionCloseDocument, locateSearchHit: actionLocateSearchHit };
}

type DocumentWorkspaceInput = Pick<WorkspaceData, 'documents' | 'activeDocument' | 'activating' | 'disposed'> & Pick<ReturnType<typeof installDocumentWorkspace>, 'activate' | 'assertCanLeave' | 'pickOpen' | 'assertCanPickOpen' | 'openMaterials' | 'openFile' | 'openHandle' | 'locateSearchHit' | 'closeDocument'> & {
  run: import('./workspaceCommands.ts').WorkspaceRun; setProjectSection: (section: string, options?: { intent?: ViewIntent }) => void;
};
export function installDocuments({ getRuntime, c, w, runtime, store }: Pick<RuntimeOptions, 'runtime' | 'store'> & { getRuntime: () => DocumentContext; c: Controller; w: DocumentWorkspaceInput }) {
  const viewKey = (id: number | string) => getRuntime().kind === 'molecule' ? getRuntime().key : getRuntime().key + ':sequence:' + id;
  const views = editorViews(store), owner = views.state;
  // Map shape is transient tab state; layout preferences only decide which panels are open.
  type MapChoice = { sequenceId: number; circular: boolean; value: 'linear' | 'circular' };
  const projectedDisplays = new Map<string, { source: ReturnType<typeof owner.display>; layout: string; value: ReturnType<typeof owner.display> }>();
  const rootKey = (key: string | null) => getRuntime().key + '::view:' + key;
  const materialKey = (id: unknown) => getRuntime().key + '::material:' + String(id ?? 'none');
  const materialIds = () => {
    const state = c.getState();
    const ids = new Set(state.project.strategy.sequences.filter(sequence => sequence.type === 'TextFileSequence').map(sequence => sequence.id));
    if (state.draft) ids.add(state.draft.targetId);
    return ids;
  };
  const focusBases = new Map<string, { sequenceId: AnnotationFocusTarget['sequenceId']; data: ReturnType<DocumentContext['selectedData']> }>();
  const reconcileFocus = (): void => {
    const ids = materialIds();
    for (const key of owner.keys()) {
      if (!key.startsWith(getRuntime().key + '::view:')) continue;
      const choice = owner.read(key).fields.mapLayout as MapChoice | undefined;
      if (choice && (typeof choice.sequenceId !== 'number' || !ids.has(choice.sequenceId) || !!getRuntime().selectedData(choice.sequenceId).circular !== choice.circular)) owner.fields(key, { mapLayout: undefined }, 'projection');
    }
    for (const [key, basis] of focusBases) {
      if (!owner.read(key).focus?.items.length) { focusBases.delete(key); continue; }
      if (typeof basis.sequenceId !== 'number' || !ids.has(basis.sequenceId) || getRuntime().selectedData(basis.sequenceId) !== basis.data) {
        focusBases.delete(key); owner.focus(key, null);
      }
    }
  };
  const reconcileMaterials = (): void => {
    const ids = materialIds();
    for (const key of owner.keys()) {
      if (!key.startsWith(getRuntime().key + '::view:')) continue;
      const id = owner.read(key).fields.materialId;
      if (id != null && (typeof id !== 'number' || !ids.has(id))) owner.fields(key, { materialId: null }, 'correction');
    }
  };
  const documentId = (key: string | null) => {
    const id = w.documents.find(item => item.key === key)?.sequenceId ?? owner.read(rootKey(key)).fields.materialId ?? c.getState().selection?.sequenceId;
    return typeof id === 'number' || typeof id === 'string' ? id : undefined;
  };
  const sceneKey = (key: string | null) => materialKey(documentId(key));
  const subkey = (key: string | null) => w.documents.find(item => item.key === key)?.kind === 'project-node' ? 'sequence:' + documentId(key) : 'root';
  let displayKey: string | undefined, preparedBinding: DocumentContext['binding'];
  const restoredScenes = new Set<string>(), restoredRoots = new Set<string>();
  const readView = (key: string | null): ReturnType<typeof views.snapshot> & Record<string, unknown> => {
    const scene = owner.read(sceneKey(key)), root = owner.read(rootKey(key));
    const snapshot = views.snapshot(sceneKey(key));
    return { ...snapshot, ...root.fields, ...(scene.selection ? { selection: scene.selection } : {}) };
  };
  const prepareMaterial = (id: number | string | null | undefined, restore = true): void => {
    if (!displayKey) return;
    const scene = materialKey(id), address = 'material:' + String(id ?? 'none');
    views.persist(scene, displayKey, address);
    if (!restoredScenes.has(scene)) {
      restoredScenes.add(scene);
      const saved = restore && readDocumentDisplayPreferences(displayKey, address);
      if (saved) owner.restore(owner.beginRestore(scene), {
        display: saved.annotationView ?? {}, panes: saved.panes ?? owner.read(scene).panes,
      });
    }
  };
  const captureSelection = (selection: ViewSelection | null): void => {
    const key: string | null = w.activeDocument;
    if (!w.activating && key && runtime.current === getRuntime() && selection?.sequenceId != null) owner.fields(rootKey(key), { materialId: selection.sequenceId }, 'replica');
    owner.select(materialKey(selection?.sequenceId ?? documentId(key)), selection, 'replica');
  };
  const beginInteraction = (key: string | null = w.activeDocument, materialId?: number | string): void => {
    if (runtime.current !== getRuntime() || w.activeDocument !== key) return;
    owner.beginInteraction(rootKey(key)); owner.beginInteraction(materialId === undefined ? sceneKey(key) : materialKey(materialId));
  };
  function readViewField(field: 'display', key?: string | null, pane?: string, materialId?: number | string): ConfiguredDisplaySettings;
  function readViewField(field: string, key?: string | null, pane?: string, materialId?: number | string): unknown;
  function readViewField(field: string, key: string | null = w.activeDocument, pane = 'sequence', materialId?: number | string): unknown {
    const target = materialId === undefined ? sceneKey(key) : materialKey(materialId);
    if (field === 'selection') { const own = owner.read(sceneKey(key)).selection; return own === undefined ? c.getState().selection : own; }
    if (field === 'camera') return owner.read(target).panes[pane];
    if (field === 'findTool') return owner.read(target).fields.findTool;
    if (field === 'navigation') return owner.read(target).fields.navigation ?? null;
    if (field === 'display') {
      const source = owner.display(target), id = materialId ?? documentId(key);
      if (typeof id !== 'number' || !materialIds().has(id)) return source;
      const circular = !!getRuntime().selectedData(id).circular;
      const choice = owner.read(rootKey(key)).fields.mapLayout as MapChoice | undefined;
      const layout = choice?.sequenceId === id && choice.circular === circular ? choice.value : circular ? 'circular' : 'linear';
      const cacheKey = rootKey(key) + ':' + target, cached = projectedDisplays.get(cacheKey);
      if (cached?.source === source && cached.layout === layout) return cached.value;
      const value = { ...source, panelsShown: mapLayoutPanels(source.panelsShown as ConfiguredDisplaySettings['panelsShown'], layout) };
      projectedDisplays.set(cacheKey, { source, layout, value });
      return value;
    }
    if (field === 'sequenceViewport') {
      const scene = owner.read(sceneKey(key)), camera = scene.panes[pane] ?? (pane === 'sequence' ? Object.values(scene.panes).find(value => value.base !== undefined) : undefined);
      return camera?.base !== undefined ? { sequenceId: scene.selection?.sequenceId ?? documentId(key), anchor: { bp: camera.base, viewportY: camera.viewportY }, inline: { column: camera.inlineColumn, offset: camera.inlineOffset } } : undefined;
    }
    return readView(key)?.[field];
  }

  const actionViewState = {
    get key(): string | undefined { return displayKey; },
    subscribe: owner.subscribe, getSnapshot: owner.getSnapshot,
    register: ({ key, kind, sequenceId }: Pick<SessionSnapshot['views'][number], 'kind' | 'sequenceId'> & { key: string }): void => {
      if (kind === 'project-node') owner.fields(rootKey(key), { materialId: sequenceId }, 'projection');
    },
    captureSelection, reconcileMaterials, reconcileFocus, snapshot: readView, prepareMaterial,
    pendingNavigation: (pane: string, key: string | null = w.activeDocument) => owner.pendingNavigation(sceneKey(key), pane),
    consumeNavigation: (pane: string, requestId: number, key: string | null = w.activeDocument) => owner.consumeNavigation(sceneKey(key), pane, requestId),
    beginInteraction,
    navigate: (selection: ViewSelection | null, options: Parameters<typeof owner.navigate>[2], key: string | null = w.activeDocument): void => {
      if (runtime.current !== getRuntime() || w.activeDocument !== key) return;
      beginInteraction(key);
      owner.navigate(sceneKey(key), selection, options);
    },
    select: (selection: ViewSelection | null, intent: ViewIntent = 'user'): void => {
      const active = w.activeDocument, id = selection?.sequenceId ?? documentId(active), key = materialKey(id);
      if (runtime.current === getRuntime()) {
        views.bind('mainEditor', key);
        if (id != null) owner.fields(rootKey(active), { materialId: id }, intent);
      }
      if (displayKey) views.persist(key, displayKey, 'material:' + String(id ?? 'none'));
      owner.select(key, selection, intent);
    },
    deleteFocusedAnnotations: async (deleteSequence = false): Promise<boolean> => {
      const focus = owner.read(sceneKey(w.activeDocument)).focus;
      const first = focus?.items[0];
      if (!first) return false;
      if (focus.items.some(item => !item.stored)) throw new Error(t('ove:computedAnnotationNotDeletable'));
      const targetId = first.sequenceId, data = getRuntime().selectedData(targetId), events = focusedAnnotationEvents(focus);
      const selection = owner.read(sceneKey(w.activeDocument)).selection;
      const span = deleteSequence && selection?.location ? contiguousSpan(selection.location, { length: data.sequence.length, circular: !!data.circular }) : null;
      if (span) events.push(normalizeEditEvent({ kind: 'splice', span, insert: '' }, { length: data.sequence.length, circular: !!data.circular }));
      await getRuntime().recordEditorEdit({ targetId, baseSequenceData: data, events });
      return true;
    },
    focusAnnotation: (target: AnnotationFocusTarget | null, options: FocusOptions = {}): void => {
      if (runtime.current !== getRuntime()) return;
      if (!target) { const key = sceneKey(w.activeDocument); focusBases.delete(key); owner.focus(key, null); return; }
      if (target.sequenceId !== getRuntime().currentSequenceId()) return;
      const data = getRuntime().selectedData(target.sequenceId);
      const collection = Object.entries(data).find(([name]) => name === target.collection)?.[1];
      const stored = !!target.collection && annotationList(collection).some(annotation => annotation !== null && typeof annotation === 'object' && 'id' in annotation && annotation.id === target.id);
      const item = { ...target, stored };
      const items = [...(options.previous?.items ?? []).filter(previous => previous.sequenceId === target.sequenceId && (previous.collection !== target.collection || previous.id !== target.id)), item];
      if (options.selection) getRuntime().selectRange(options.selection, 'user');
      owner.beginInteraction(rootKey(w.activeDocument)); owner.beginInteraction(materialKey(target.sequenceId));
      focusBases.set(materialKey(target.sequenceId), { sequenceId: target.sequenceId, data });
      owner.focus(materialKey(target.sequenceId), { items });
    },
    prepare: async (key: string = w.activeDocument ?? getRuntime().key): Promise<void> => {
      const first = displayKey === undefined, version = getRuntime().selectionVersion;
      const materialTicket = owner.beginRestore(sceneKey(key)), rootTicket = owner.beginRestore(rootKey(key));
      const binding = getRuntime().binding;
      // A timed-out identity is stable for this binding on this page. Tab
      // activation must not probe it again or reopen a stale restore window.
      const sameFile = binding?.owner === 'browser' && preparedBinding?.owner === 'browser'
        && binding.bindingId === preparedBinding.bindingId;
      const nextKey = displayKey && (sameFile || equal(preparedBinding, binding)) ? displayKey
        : await viewStateKey({ documentKey: getRuntime().key, binding });
      if (w.disposed) return;
      if (displayKey && nextKey !== displayKey) rebindDocumentDisplayPreferences(displayKey, nextKey);
      displayKey = nextKey;
      preparedBinding = binding;
      const canRestore = version === getRuntime().selectionVersion && owner.restore(materialTicket, {}) && owner.restore(rootTicket, {});
      if (first && canRestore) {
        const saved = readDocumentSelectionPreference(displayKey);
        c.select(validateSelection({ documentKey: getRuntime().key, viewport: 'browser', selection: saved && typeof saved.sequenceId === 'number' && materialIds().has(saved.sequenceId) ? saved : null }).selection);
        captureSelection(c.getState().selection);
        getRuntime().pendingSelection ||= { selection: c.getState().selection };
      }
      const root = rootKey(key);
      views.persist(root, displayKey, 'view:' + subkey(key));
      if (!restoredRoots.has(root)) {
        restoredRoots.add(root);
        const saved = canRestore && readDocumentDisplayPreferences(displayKey, 'view:' + subkey(key));
        if (saved) owner.restore(owner.beginRestore(root), { fields: { ...owner.read(root).fields, ...saved } });
      }
      reconcileMaterials();
      prepareMaterial(documentId(key), canRestore);
      reconcileMaterials();
    },
    read: readViewField,
    write: (field: string, value: unknown, key: string | null = w.activeDocument, intent: ViewIntent = 'projection', pane = 'sequence', materialId?: number | string): void => {
      if (runtime.current !== getRuntime() || w.activeDocument !== key) return;
      const target = materialId === undefined ? sceneKey(key) : materialKey(materialId);
      if (intent === 'user' || intent === 'correction') owner.beginInteraction(rootKey(key));
      if (field === 'display') {
        const display = viewFields(value);
        owner.displayChange(target, { ...display, ...projectViewPatch(owner.display(target), display) }, intent);
      } else if (field === 'mapLayout') {
        if (value !== 'linear' && value !== 'circular') throw businessError('INVALID_REQUEST');
        const sequenceId = materialId ?? documentId(key);
        if (typeof sequenceId !== 'number') throw businessError('DNA_NOT_FOUND');
        const circular = !!getRuntime().selectedData(sequenceId).circular;
        owner.fields(rootKey(key), { mapLayout: { sequenceId, circular, value } }, 'projection');
      } else if (field === 'camera') {
        if (!isCamera(value)) throw businessError('INVALID_REQUEST');
        owner.camera(target, pane, value, intent);
      } else if (field === 'sequenceViewport') {
        const viewport = viewFields(value), anchor = viewFields(viewport.anchor), inline = viewFields(viewport.inline);
        const camera = { base: anchor.bp, viewportY: anchor.viewportY, inlineColumn: inline.column, inlineOffset: inline.offset };
        if (!isCamera(camera)) throw businessError('INVALID_REQUEST');
        owner.camera(sceneKey(key), pane, camera, intent);
      } else if (field === 'findTool') {
        if (value !== undefined && !isFindState(value)) throw businessError('INVALID_REQUEST');
        owner.fields(target, { findTool: value }, intent);
      } else owner.fields(rootKey(key), { [field]: value }, intent);
    },
    remap: (key: string, oldId: number | string | null | undefined, newId: number): void => {
      oldId ??= documentId(key);
      const previous = owner.read(materialKey(oldId));
      owner.restore(owner.beginRestore(materialKey(newId)), { ...previous, focus: null,
        selection: previous.selection ? { ...previous.selection, sequenceId: newId } : previous.selection });
      if (oldId != null) views.retarget(materialKey(oldId), materialKey(newId), oldId, newId);
      owner.fields(rootKey(key), { materialId: newId }, 'projection');
      if (key === w.activeDocument) views.bind('mainEditor', materialKey(newId));
    },
    dispose: (): void => views.releaseScope(getRuntime().key),
  };
  const readProjectSection = (): unknown => actionViewState.read('projectSection', runtime.current === getRuntime() ? w.activeDocument : getRuntime().key);
  // Startup and tab activation consume the same canonical controller coordinates.
  const actionPrepareView = async (key: string): Promise<() => void> => {
    const document = w.documents.find(item => item.key === key);
    await actionViewState.prepare(key);
    if (document) actionViewState.register(document);
    let remembered = readView(key);
    const state = c.getState();
    const promotingCurrentView = state.draft && w.activeDocument === getRuntime().key && document?.kind === 'project-node'
      && document.sequenceId === state.draft.targetId;
    if (promotingCurrentView) {
      const previousFields = owner.read(rootKey(w.activeDocument)).fields;
      const targetRoot = rootKey(key);
      owner.fields(targetRoot, { ...previousFields, ...owner.read(targetRoot).fields }, 'projection');
      remembered = readView(key);
    }
    if (promotingCurrentView && !remembered?.sequenceViewport) {
      // Promotion changes the tab binding, not the DNA being read. RowView owns
      // these coordinates; transfer its latest captured scene without converting it.
      const position = readView(w.activeDocument)?.sequenceViewport;
      if (position?.sequenceId === document.sequenceId) remembered = { ...remembered, sequenceViewport: clone(position) };
    }
    const rememberedSelection = owner.read(sceneKey(key)).selection;
    if (rememberedSelection === undefined) delete remembered.selection;
    if (state.draft && document?.sequenceId === state.draft.targetId && state.selection?.sequenceId !== state.draft.targetId) {
      c.select({ sequenceId: state.draft.targetId });
    }
    if (!state.draft) {
      let selection: ViewSelection | null = state.selection;
      if (document?.sequenceId != null && selection?.sequenceId !== document.sequenceId) selection = { sequenceId: document.sequenceId };
      // Candidate previews do not own a material tab's private viewport overlay.
      if (remembered?.selection !== undefined && (document?.sequenceId == null || remembered.selection === null || remembered.selection?.sequenceId === document.sequenceId)) {
        selection = remembered.selection;
      }
      if (JSON.stringify(selection) !== JSON.stringify(state.selection)) c.select(validateSelection({ documentKey: getRuntime().key, viewport: 'browser', selection }).selection);
    }
    const selection = c.getState().selection;
    // A remembered scene owns its position. Without one, reveal the remembered coordinates.
    const target = views.key('mainEditor') !== sceneKey(key) && remembered && !remembered.sequenceViewport && !state.draft && !state.preview
      ? selection : null;
    // Draft promotion keeps the live canvas; it is not a newly opened view to reset from preferences.
    if (!promotingCurrentView) owner.displayChange(sceneKey(key), { ...defaultAnnotationView(), ...remembered?.annotationView }, 'projection');
    const commit = await getRuntime().prepareProjectView({ preserveSection: true, viewKey: key });
    const defaultSection = document?.kind === 'project' && !selection ? 'process' : 'sequence';
    const section = typeof remembered.projectSection === 'string' && ['sequence', 'process', 'primers', 'description', 'settings'].includes(remembered.projectSection) ? remembered.projectSection : defaultSection;
    return () => {
      views.state.navigate(views.key('mainEditor'), null);
      views.bind('mainEditor', sceneKey(key));
      commit();
      captureSelection(c.getState().selection);
      w.setProjectSection(section, { intent: 'projection' });
      if (target) owner.navigate(sceneKey(key), target, { edge: 'start' });
    };
  };
  const actionShowDocument = (key: string): Promise<void> => w.activate(key);
  const actionOpenSequenceDocument = async (id: number, { intent = 'user' }: { intent?: ViewIntent } = {}): Promise<void> => {
    if (intent === 'user') w.assertCanLeave();
    getRuntime().selectedData(id);
    const current = getRuntime().kind === 'project' ? currentMaterialDocument({ kind: 'project-node', sequenceId: id }, c.getState().project) : null;
    const sequenceId = current?.sequenceId ?? id;
    const existing = w.documents.find(document => document.sessionKey === getRuntime().key && document.sequenceId === sequenceId);
    if (existing?.key === w.activeDocument) return;
    await w.run<Command<'activateDocument'>>({ operation: 'activateDocument', documentKey: getRuntime().key, sequenceId, viewKey: existing?.key || viewKey(sequenceId) });
  };
  const actionActivateDraftDocument = async (): Promise<void> => {
    const draft = c.getState().draft;
    if (draft) await actionOpenSequenceDocument(draft.targetId, { intent: 'projection' });
  };
  return { viewState: actionViewState, readProjectSection, prepareView: actionPrepareView, showDocument: actionShowDocument,
    openSequenceDocument: actionOpenSequenceDocument, activateDraftDocument: actionActivateDraftDocument,
    pickOpen: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['pickOpen']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['pickOpen']> => w.pickOpen(...args),
    assertCanPickOpen: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['assertCanPickOpen']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['assertCanPickOpen']> => w.assertCanPickOpen(...args),
    openMaterials: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['openMaterials']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['openMaterials']> => w.openMaterials(...args),
    openFile: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['openFile']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['openFile']> => w.openFile(...args),
    openHandle: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['openHandle']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['openHandle']> => w.openHandle(...args),
    locateSearchHit: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['locateSearchHit']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['locateSearchHit']> => w.locateSearchHit(...args),
    closeDocument: (...args: Parameters<ReturnType<typeof installDocumentWorkspace>['closeDocument']>): ReturnType<ReturnType<typeof installDocumentWorkspace>['closeDocument']> => w.closeDocument(...args) };
}
