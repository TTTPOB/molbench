import { sessionPreviewMetadata } from '@molbench/protocol';
import type { ValidatedProject } from '@molbench/core/document/projectModel';
import type { RevisionSnapshot } from '@molbench/protocol/revisions';
import type { Viewport } from '@molbench/protocol/session';
import type { SessionRuntime } from './load-runtime.ts';
import type { ProjectReferenceObservations } from './project-references.ts';
import { createViewportSelections, dirty, displayName, fileStatus } from './session-state.ts';
import type { AgentAnalysis, Capture, Controller, DocumentView, FailedRecord, SessionRecord } from './session-state.ts';

type SnapshotController = Pick<Controller, 'getState' | 'captureRecovery' | 'getContentVersion' | 'materialStatus'>;
type SnapshotRecord = Readonly<Pick<SessionRecord, 'key' | 'kind' | 'name' | 'binding' | 'selections' | 'unsavedContent' | 'replayResult' | 'replayBaseState'> & {
  c: SnapshotController;
}>;
export type SnapshotSource = Readonly<Pick<Capture, 'roots' | 'workspaceRevision' | 'activeDocument'> & {
  stateSeq: number;
  documents: readonly DocumentView[];
  records: ReadonlyMap<unknown, SnapshotRecord>;
  failedRecords: ReadonlyMap<string, FailedRecord>;
  pendingOpen: Pick<NonNullable<Capture['pendingOpen']>, 'previewId' | 'candidateId' | 'kind' | 'name'> | null;
  activeDocumentChange: { by: Viewport; viewKey: string | null; seq: number } | null;
  notice: Pick<import('@molbench/protocol/errors').BusinessErrorData<'SESSION_JOURNAL_INCOMPATIBLE'>, 'code' | 'params'> | null;
  agentAnalyses: ReadonlyMap<string, AgentAnalysis>;
  agentModified: ReadonlySet<string>;
  referenceObservations: Pick<ProjectReferenceObservations, 'current'>;
  documentSession(): SnapshotRecord | undefined;
  requireRecord(key: string): SnapshotRecord;
}>;
export type ProjectedSession = ReturnType<ReturnType<typeof createSnapshotReader>>;
type ControllerState = ReturnType<Controller['getState']>;

function viewportRecovery(controller: SnapshotController) {
  const recovery = controller.captureRecovery({ includePreview: true });
  return recovery.recovery.preview && recovery.recovery.preview.status !== 'ready'
    ? { ...recovery, recovery: { ...recovery.recovery, preview: sessionPreviewMetadata(recovery.recovery.preview) } }
    : recovery;
}

export function createSnapshotReader(runtime: SessionRuntime) {
  const recoveries = new WeakMap<ControllerState, ReturnType<typeof viewportRecovery>>();
  const recoveryFor = (controller: SnapshotController) => {
    const state = controller.getState();
    let recovery = recoveries.get(state);
    if (!recovery) { recovery = viewportRecovery(controller); recoveries.set(state, recovery); }
    return recovery;
  };
  const summaries = new WeakMap<ControllerState['project'], ReturnType<typeof materialSummary>>();
  const replaySummary = (result: SessionRecord['replayResult']) => {
    if (!result) return null;
    if ('project' in result) {
      const { project: _project, ...summary } = result;
      return summary;
    }
    return { ...result };
  };
  function materialSummary(state: ControllerState) {
    const project = state.project;
    const superseded = runtime.supersededMaterialIds({ ...project.strategy,
      target: project.target, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines });
    const records: ValidatedProject['strategy']['sequences'] = project.strategy.sequences;
    const primerRecords: ValidatedProject['strategy']['primers'] = project.strategy.primers;
    const sequences = records.filter(sequence => sequence.type === 'TextFileSequence').map(sequence => {
      const data = runtime.projectBaseSequenceData(project, sequence.id);
      return { id: sequence.id, name: runtime.lookupMaterialName(sequence.id, data, project), length: data.sequence.length,
        topology: data.circular ? 'circular' : 'linear', superseded: superseded.has(sequence.id) };
    });
    const value = { sequences, primers: primerRecords.map(primer => ({ id: primer.id, name: primer.name, length: primer.sequence.length })) };
    return value;
  }
  function summarize(state: ControllerState) {
    const cached = summaries.get(state.project);
    if (cached) return cached;
    const value = materialSummary(state);
    summaries.set(state.project, value);
    return value;
  }
  return (session: SnapshotSource) => {
    const record = session.documentSession(), state = record?.c.getState();
    const tab = session.documents.find(document => document.key === session.activeDocument);
    const openedDocuments = [...session.records.values()].map(current => {
      const state = current.c.getState(), analysis = session.agentAnalyses.get(current.key);
      return { documentKey: current.key, kind: current.kind, name: displayName(current),
        contentRevision: state.baseState.revision, baseState: state.baseState,
        referenceEdges: runtime.projectReferenceEdges(state.project), referenceObservations: session.referenceObservations.current(current),
        recovery: recoveryFor(current.c), warnings: state.warnings,
        history: { cursor: state.history.cursor, limit: state.history.limit, trimmedCount: state.history.trimmedCount,
          entries: state.history.entries.map(({ id, title, system_title, actor, timestamp, hasDraft }) => ({ id, ...(title !== undefined ? { title } : system_title ? { system_title } : {}), actor, timestamp, hasDraft })) },
        preview: state.preview ? { previewId: state.preview.previewId, status: state.preview.status, baseState: state.preview.baseState,
          candidates: state.preview.candidates.map(({ candidateId, kind, label }) => ({ candidateId, kind, label })) } : null,
        binding: current.binding, taskDraft: state.taskDraft, selections: current.selections,
        dirty: dirty(current), hasDraft: !!state.draft, fileStatus: fileStatus(current), unsavedContent: current.unsavedContent,
        agentModified: session.agentModified.has(current.key), agentAnalysis: analysis && analysis.contentVersion === current.c.getContentVersion() ? analysis.value : null,
        replayResult: replaySummary(current.replayResult), replayBaseState: current.replayBaseState ?? null };
    });
    const viewName = (document: DocumentView | undefined, current: SnapshotRecord) => document?.kind === 'project-node'
      ? summarize(current.c.getState()).sequences.find(sequence => sequence.id === document.sequenceId)?.name ?? null
      : displayName(current);
    const activeDocument = record ? { documentKey: record.key, viewKey: session.activeDocument,
      kind: tab?.kind === 'project' ? 'project' : 'dna',
      name: viewName(tab, record), readOnly: false, inProject: record.kind !== 'molecule',
      ...(tab?.sequenceId != null ? { sequenceId: tab.sequenceId } : {}) } : null;
    const snapshot = { stateSeq: session.stateSeq, revision: state?.baseState.revision ?? session.workspaceRevision,
      roots: session.roots, workspaceRevision: session.workspaceRevision, activeDocumentChange: session.activeDocumentChange,
      baseState: state?.baseState ?? null, savedBaseState: state?.savedBaseState ?? null, savedRevision: state?.savedRevision ?? null,
      savedHistoryEntryId: state?.savedHistoryEntryId ?? null, scheme: state ? runtime.describeScheme(state.project) : null,
      dirty: record ? dirty(record) : false, mode: state?.draft ? 'draft' : record ? 'committed' : 'empty',
      canUndo: state?.history.canUndo ?? false, canRedo: state?.history.canRedo ?? false,
      hasUnsavedAnnotations: !!state?.draft || state?.descriptionDraft != null,
      selectedSequenceId: tab?.sequenceId ?? record?.selections.browser.selection?.sequenceId ?? null,
      selections: record?.selections ?? createViewportSelections(), selectionVersion: record?.selections.browser.selectionVersion ?? 0,
      activeDocument, views: session.documents.map(document => {
        const { key: viewKey, sessionKey: documentKey, ...metadata } = document;
        const current = session.requireRecord(documentKey);
        const material = document.kind === 'project-node' && document.sequenceId != null ? current.c.materialStatus(document.sequenceId) : null;
        return { ...metadata, viewKey, documentKey, name: viewName(document, current),
          agentModified: session.agentModified.has(current.key),
          dirty: material ? material.dirty || current.unsavedContent : dirty(current),
          hasDraft: material ? material.hasDraft : !!current.c.getState().draft };
      }), fileStatus: record ? fileStatus(record) : { state: 'unwritten' },
      workspace: { openedDocuments, recoveryFailures: [...session.failedRecords.values()].map(({ record, error }) => ({
        documentKey: record.key, name: record.binding?.displayName || record.name, error })), ...(session.notice ? { notice: session.notice } : {}), pendingDocument: session.pendingOpen
        ? { previewId: session.pendingOpen.previewId, candidateId: session.pendingOpen.candidateId, kind: session.pendingOpen.kind, name: session.pendingOpen.name } : null,
      ...(record && state ? summarize(state) : { sequences: [], primers: [] }),
      coordinateConvention: '0-based half-open unrolled Span; ordered Location; interbase Boundary', coordinateSystem: runtime.coordinateSystem } };
    return snapshot satisfies RevisionSnapshot;
  };
}
