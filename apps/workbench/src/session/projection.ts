import { t } from '@molbench/i18n';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import { unstable_batchedUpdates as batch } from 'react-dom';
import { projectSnapshotData, projectSequenceData } from '@molbench/core/sequenceProjection';
import { projectSnapshotReplaced } from '@molbench/ui/state/cloning';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { createDraftBiology } from './draftBiology.ts';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { createSessionMirror } from './mirror.ts';
import type { createSequencingProjection } from '@molbench/ui/hooks/useSequencingProjection';
import type { createWorkbenchStore } from '../store/createStore.ts';
import type { ComponentProps } from 'react';
import type ReplaceMaterialsPanel from '../materials/ReplaceMaterialsPanel.tsx';
import type MaterialSearchPanel from '../materials/MaterialSearchPanel.tsx';
type WorkbenchToolParameters = Pick<ComponentProps<typeof ReplaceMaterialsPanel>, 'targetId' | 'reloadRequest'> & { roots?: string[]; folder?: string; scope?: ComponentProps<typeof MaterialSearchPanel>['initialScope']; primerId?: State['project']['strategy']['primers'][number]['id'] };
export type WorkbenchTool = WorkbenchToolParameters & { type: string; targetRecordKey?: string };

type Controller = ReturnType<typeof createSessionMirror>;
type State = ReturnType<Controller['getState']>;
type Store = ReturnType<typeof createWorkbenchStore>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type ViewKey = NonNullable<SessionSnapshot['activeDocument']>['viewKey'];
type PrepareSequencing = ReturnType<typeof createSequencingProjection>;
const namedSequenceData = (project: State['project'], targetId: Parameters<typeof materialDisplayName>[0]) => {
  const data = projectSequenceData(project, targetId);
  return { ...data, name: materialDisplayName(targetId, data, project) };
};
function createSelectedDataReader(runtime: { snapshot: State }) {
  const sequenceDataCache = new WeakMap<State['project']['strategy'], {
    data: Map<Parameters<typeof materialDisplayName>[0], ReturnType<typeof namedSequenceData>>;
  }>();
  return (targetId: Parameters<typeof materialDisplayName>[0], state = runtime.snapshot) => {
    if (state.draft && state.draft.targetId === targetId) return state.draft.sequenceData;
    let cached = sequenceDataCache.get(state.project.strategy);
    if (!cached) {
      cached = { data: new Map() };
      sequenceDataCache.set(state.project.strategy, cached);
    }
    const previous = cached.data.get(targetId);
    if (previous) return previous;
    const projected = namedSequenceData(state.project, targetId);
    cached.data.set(targetId, projected);
    return projected;
  };
}
type ProjectionPeer = {
  key: OpenedDocument['documentKey']; kind: OpenedDocument['kind']; snapshot: State;
  selectedData: ReturnType<typeof createSelectedDataReader>;
  nativeDocument: Pick<NonNullable<OpenedDocument['recovery']['document']>, 'rootMoleculeId'>;
  origin: object;
};
type ProjectionRuntime = Parameters<typeof createDraftBiology>[0] & Pick<ProjectionPeer, 'key' | 'kind' | 'snapshot'> & {
  activeDocument: ViewKey | null; projectSection: unknown; projectedState?: State; paintAgentSelection?: () => unknown;
  currentSequenceId: (viewKey?: ViewKey | null) => number | null;
  workspace: {
    activeDocument: ViewKey | null; documents: readonly { key: ViewKey; kind: string }[];
    sessions: ReadonlyMap<string, ProjectionPeer>;
    projectFor: (viewKey: ViewKey | null) => ProjectionPeer | null | undefined;
    documentSession: (viewKey: ViewKey | null) => object | null | undefined;
  };
};
type ViewOptions = { preserveSection?: boolean; viewKey?: ViewKey | null; force?: boolean };

export function installProjection<FileStatus extends { state: string }>({ r, c, store, prepareSequencing, fileStatus, setTool, setContextView, setContextRequest, setProjectSection }: {
  r: ProjectionRuntime; c: Controller; store: Store; prepareSequencing: PrepareSequencing; fileStatus: FileStatus;
  setTool: (tool: WorkbenchTool) => unknown;
  setContextView: (value: 'tools') => unknown;
  setContextRequest: (update: (value: number) => number) => unknown;
  setProjectSection: (section: 'process' | 'sequence') => unknown;
}) {
  const draftBiology = createDraftBiology(r);
  Object.assign(r, { draftBiology, fileStatus });
  const selectedData = createSelectedDataReader(r);
  let editorSource: { sequenceId: number; molecule: ReturnType<typeof selectedData> } | null = null;
  const editorSourceListeners = new Set<() => void>();
  const getEditorSource = () => editorSource;
  const subscribeEditorSource = (listener: () => void) => {
    editorSourceListeners.add(listener);
    return () => { editorSourceListeners.delete(listener); };
  };
  const publishProjectSnapshot = (state: State, id: number | null, molecule = id === null ? null : selectedData(id, state)) => {
    // The mirror may already contain the next revision while its view is still preparing.
    // Publish the material and its DNA together with the viewport's project projection.
    const changed = editorSource?.sequenceId !== (id ?? undefined) || editorSource?.molecule !== (molecule ?? undefined);
    if (changed) editorSource = id === null || molecule === null ? null : { sequenceId: id, molecule };
    const { project } = state;
    store.dispatch(projectSnapshotReplaced({ ...projectSnapshotData(project),
      // Recorded operation parameters are read by the process graph summary and never edited here.
      replayRecipes: project.replayRecipes || {},
      target: project.target,
      mainSequenceId: id }));
    if (changed) for (const listener of editorSourceListeners) listener();
  };
  const prepareProjectView = async ({ preserveSection = false, viewKey = r.activeDocument }: ViewOptions = {}) => {
    const s = c.getState(), view = r.workspace.documents.find(item => item.key === viewKey);
    const id = r.currentSequenceId(viewKey);
    const data = id === null ? null : selectedData(id, s);
    const commitSequencing = await prepareSequencing({ documentKey: r.key, sequenceId: id, molecule: data,
      files: projectSnapshotData(s.project).files, readAttachment: (attachmentId: Parameters<Controller['getAttachment']>[0]) => c.getAttachment(attachmentId) });
    return () => {
      draftBiology.update(s);
      publishProjectSnapshot(s, id, data);
      if (view?.kind === 'project' && id === null && r.projectSection === 'sequence') setProjectSection('process');
      else if (id !== null && !preserveSection) setProjectSection('sequence');
      commitSequencing();
      r.paintAgentSelection?.();
      r.projectedState = s;
    };
  };
  Object.assign(r, { prepareProjectView });
  const projectView = async (options: ViewOptions = {}) => {
    if (r.workspace && r.workspace.documentSession(r.activeDocument) !== r) return;
    if (!options.force && r.projectedState === c.getState()) return;
    const commit = await prepareProjectView(options);
    batch(commit);
  };
  const toolRecords = () => {
    const s = r.snapshot;
    const w = r.workspace, projectSession = w?.projectFor(w.activeDocument);
    const project = projectSession?.snapshot.project;
    const superseded = project ? supersededMaterialIds({ ...project.strategy, target: project.target, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines }) : new Set();
    const projectRecords = project ? project.strategy.sequences.filter(sequence => sequence.type === 'TextFileSequence' && !superseded.has(sequence.id)).map(sequence => ({
      key: projectSession.key + ':sequence:' + sequence.id, documentKey: projectSession.key, sequenceId: sequence.id, data: projectSession.selectedData(sequence.id),
      recordName: projectSession.selectedData(sequence.id).name, origin: 'project', recordIndex: 0 })) : [];
    const openedRecords = [...w.sessions.values()].filter(session => session.kind === 'molecule').map(session => {
      const id = session.nativeDocument.rootMoleculeId, data = session.selectedData(id);
      return { key: session.key, documentKey: session.key, sequenceId: id, data, recordName: data.name, origin: 'opened', ...session.origin };
    });
    const currentRecord = r.kind === 'molecule' ? openedRecords.find(record => record.key === r.key)
      : projectRecords.find(record => record.documentKey === r.key && record.sequenceId === r.currentSequenceId());
    const comparisonSources = [...projectRecords, ...openedRecords].map(record => ({ key: record.key, documentKey: record.documentKey,
      sequenceId: record.sequenceId, label: record.recordName, sequenceData: record.data, kind: record.origin === 'project' ? 'node' : 'dna' }));
    if (s.draft) comparisonSources.push({ key: r.key + ':parent:' + s.draft.targetId, documentKey: r.key, sequenceId: s.draft.targetId,
      label: t('collab:materialComparison.beforeDraft', { name: s.draft.baseSequenceData.name }), sequenceData: s.draft.baseSequenceData, kind: 'parent' });
    return { currentRecord, openedRecords, projectRecords, comparisonSources };
  };
  const toolRuntime = Object.assign(r, { toolRecords });
  const openTool = (type: WorkbenchTool['type'], params: WorkbenchToolParameters = {}) => {
    const current = toolRuntime.toolRecords().currentRecord;
    if (type !== 'searchMaterials' && !current) throw Object.assign(new Error(t('collab:workbenchProjection.openDnaFirst')), { code: 'WORKBENCH_PROJECTION_OPEN_DNA_FIRST' });
    setTool({ type, ...params, targetRecordKey: type === 'searchMaterials' ? undefined : current?.key });
    setContextView('tools'); setContextRequest(value => value + 1);
  };
  const toolActions = Object.assign(toolRuntime, { openTool });
  const openExistingPrimerBindings = ({ primerId }: { primerId: State['project']['strategy']['primers'][number]['id'] }) => {
    if (!c.getState().project.strategy.primers.some(primer => primer.id === primerId)) throw Object.assign(new Error(t('collab:workbenchProjection.missingPhysicalPrimer')), { code: 'WORKBENCH_PROJECTION_MISSING_PHYSICAL_PRIMER' });
    toolActions.openTool('existingPrimer', { primerId });
  };
  Object.assign(toolActions, { openExistingPrimerBindings });
  return { draftBiology, fileStatus, projectView, selectedData, prepareProjectView, publishProjectSnapshot, getEditorSource, subscribeEditorSource,
    toolRecords, openTool, openExistingPrimerBindings };
}
