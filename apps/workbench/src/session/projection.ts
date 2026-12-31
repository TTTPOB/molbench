import type { NavigateContext, WorkbenchTool, WorkbenchToolParameters } from '../workspace/contextPanel.ts';
import { localizedError, t } from '@molbench/i18n';
import { documentQualifiers, projectChoices } from '../workspace/tabPaths.ts';
import { materialViewKey, viewFor } from './viewIdentity.ts';
import { unstable_batchedUpdates as batch } from 'react-dom';
import { projectSnapshotData, projectSequenceData } from '@molbench/core/sequenceProjection';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { usesOriginalSource } from '../files/fileBindings.ts';
import { createDraftBiology } from './draftBiology.ts';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { createSessionMirror } from './mirror.ts';
import type { DocumentData, WorkspaceTab } from './viewportState.ts';

type Controller = ReturnType<typeof createSessionMirror>;
type State = ReturnType<Controller['getState']>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type ViewKey = NonNullable<SessionSnapshot['activeDocument']>['viewKey'];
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
  origin: DocumentData['origin'];
  binding: OpenedDocument['binding'];
  handle: FileSystemFileHandle | null;
};
function searchOrigin(session: ProjectionPeer, roots: readonly { rootId: string; label: string }[]) {
  const { origin, binding, handle } = session;
  if (!binding || usesOriginalSource(session)) return { ...origin, path: origin.path ?? undefined };
  if (binding.owner === 'cli') return { path: binding.cliPath, fileName: binding.displayName, sourceHandle: null };
  const location = binding.rootLocation;
  const label = location && roots.find(root => root.rootId === location.rootId)?.label;
  const path = location ? [label, location.relPath].filter(Boolean).join('/')
    : (binding.bindingId === origin.sourceBindingId && origin.path) || binding.displayName;
  return { path, fileName: binding.displayName, sourceHandle: handle };
}

// A mounted panel can outlive its document. Keep subscriptions on the workspace,
// but read data only from the document selected by the viewport's scope.
export function createViewportSubscriptions() {
  let owner: string | undefined;
  const project = new Set<() => void>();
  const source = new Set<() => void>();
  const subscribe = (listeners: Set<() => void>) => (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  return {
    subscribeProject: subscribe(project),
    subscribeEditorSource: subscribe(source),
    publish(key: string, projectChanged: boolean, sourceChanged: boolean) {
      const switched = owner !== key;
      owner = key;
      if (switched || projectChanged) for (const listener of project) listener();
      if (switched || sourceChanged) for (const listener of source) listener();
    },
  };
}

type ProjectionRuntime = Parameters<typeof createDraftBiology>[0] & Pick<ProjectionPeer, 'key' | 'kind' | 'snapshot'> & {
  activeDocument: ViewKey | null; projectSection: unknown; projectedState?: State; paintAgentSelection?: () => unknown;
  currentSequenceId: (viewKey?: ViewKey | null) => number | null;
  workspace: {
    viewportSubscriptions: ReturnType<typeof createViewportSubscriptions>;
    activeDocument: ViewKey | null; documents: WorkspaceTab[];
    sessions: ReadonlyMap<string, ProjectionPeer>;
    library: { state: { roots: readonly { rootId: string; label: string }[] } };
    projectFor: (viewKey: ViewKey | null) => ProjectionPeer | null | undefined;
    documentSession: (viewKey: ViewKey | null) => object | null | undefined;
  };
};
type ViewOptions = { preserveSection?: boolean; viewKey?: ViewKey | null; force?: boolean };

export function installProjection<FileStatus extends { state: string }>({ r, c, fileStatus, navigateContext, setProjectSection }: {
  r: ProjectionRuntime; c: Controller; fileStatus: FileStatus;
  navigateContext: NavigateContext;
  setProjectSection: (section: 'process' | 'sequence') => unknown;
}) {
  const draftBiology = createDraftBiology(r);
  Object.assign(r, { draftBiology, fileStatus });
  const selectedData = createSelectedDataReader(r);
  let editorSource: { sequenceId: number; molecule: ReturnType<typeof selectedData> } | null = null;
  const getEditorSource = () => editorSource;
  let published = r.snapshot;
  const getPublishedContent = (): Pick<State, 'project' | 'draft'> => published;
  const getProjectSnapshot = () => projectSnapshotData(published.project);
  const publishProjectSnapshot = (state: State, id: number | null, molecule = id === null ? null : selectedData(id, state)) => {
    // The mirror may already contain the next revision while its view is still preparing.
    // Publish the material and its DNA together with the viewport's project projection.
    const changed = editorSource?.sequenceId !== (id ?? undefined) || editorSource?.molecule !== (molecule ?? undefined);
    if (changed) editorSource = id === null || molecule === null ? null : { sequenceId: id, molecule };
    const projectChanged = published.project !== state.project;
    published = state;
    r.workspace.viewportSubscriptions.publish(r.key, projectChanged, changed);
  };
  const prepareProjectView = ({ preserveSection = false, viewKey = r.activeDocument }: ViewOptions = {}) => {
    const s = c.getState(), view = viewFor(r.workspace.documents, viewKey, r.key);
    const id = r.currentSequenceId(viewKey);
    const data = id === null ? null : selectedData(id, s);
    return () => {
      draftBiology.update(s);
      publishProjectSnapshot(s, id, data);
      if (view?.kind === 'project' && id === null && r.projectSection === 'sequence') setProjectSection('process');
      else if (id !== null && !preserveSection) setProjectSection('sequence');
      r.paintAgentSelection?.();
      r.projectedState = s;
    };
  };
  Object.assign(r, { prepareProjectView });
  const projectView = async (options: ViewOptions = {}) => {
    if (r.workspace && r.workspace.documentSession(r.activeDocument) !== r) return;
    if (!options.force && r.projectedState === c.getState()) return;
    batch(prepareProjectView(options));
  };
  const toolRecords = () => {
    const w = r.workspace, projectSession = w.projectFor(w.activeDocument);
    const project = projectSession?.snapshot.project;
    const materials = projectChoices(project).materials;
    const projectRecords = projectSession ? materials.map(sequence => ({
      key: materialViewKey(projectSession.key, sequence.id), documentKey: projectSession.key, sequenceId: sequence.id, data: projectSession.selectedData(sequence.id),
      recordName: projectSession.selectedData(sequence.id).name, origin: 'project', recordIndex: 0 })) : [];
    const openedRecords = [...w.sessions.values()].filter(session => session.kind === 'molecule').map(session => {
      const id = session.nativeDocument.rootMoleculeId, data = session.selectedData(id);
      return { key: session.key, documentKey: session.key, sequenceId: id, data, recordName: data.name, origin: 'opened', ...searchOrigin(session, w.library.state.roots) };
    });
    const currentRecord = r.kind === 'molecule' ? openedRecords.find(record => record.key === r.key)
      : projectRecords.find(record => record.documentKey === r.key && record.sequenceId === r.currentSequenceId());
    const comparisonSources = (leftKey: string, rightKey: string) => {
      const sources = [...projectRecords, ...openedRecords].map(record => ({ key: record.key, documentKey: record.documentKey,
        sequenceId: record.sequenceId, label: record.recordName, sequenceData: record.data, kind: record.origin === 'project' ? 'node' : 'dna' }));
      const selected = new Set([leftKey, rightKey].filter(Boolean));
      for (const source of sources) selected.delete(source.key);
      // Keep the chosen pair resolvable after a context switch, without projecting every background molecule.
      for (const owner of w.sessions.values()) {
        const draft = owner.snapshot.draft;
        if (draft) {
          const key = owner.key + ':parent:' + draft.targetId;
          if (owner.key === r.key || selected.delete(key)) sources.push({ key, documentKey: owner.key, sequenceId: draft.targetId,
            label: t('collab:materialComparison.beforeDraft', { name: draft.baseSequenceData.name }), sequenceData: draft.baseSequenceData, kind: 'parent' });
        }
        if (!selected.size || owner.kind !== 'project' || owner === projectSession) continue;
        for (const { id } of projectChoices(owner.snapshot.project).materials) {
          const key = materialViewKey(owner.key, id);
          if (!selected.delete(key)) continue;
          const sequenceData = owner.selectedData(id);
          sources.push({ key, documentKey: owner.key, sequenceId: id, label: sequenceData.name, sequenceData, kind: 'node' });
        }
      }
      return sources;
    };
    const comparisonPrefixes = (sources: readonly { key: string; documentKey?: string }[]) => {
      const prefixes = new Map<string, string>();
      materials.forEach(({ choicePrefix }, index) => {
        if (choicePrefix) prefixes.set(projectRecords[index].key, choicePrefix);
      });
      const projects = w.documents.filter(tab => tab.kind === 'project').map(tab => ({ key: tab.key, name: tab.name || t('collab:workbenchShell.unnamedCloningProject') }));
      const projectNames = documentQualifiers(projects);
      for (const source of sources) {
        const owner = projects.find(tab => tab.key === source.documentKey);
        if (owner && owner.key !== projectSession?.key) {
          prefixes.set(source.key, `${projectNames.get(owner.key)?.fullName ?? owner.name} · `);
        }
      }
      const opened = new Map(openedRecords.map(record => [record.key, record]));
      const files = w.documents.filter(tab => tab.kind === 'molecule').map(tab => {
        const record = opened.get(tab.sessionKey);
        return { key: tab.sessionKey, name: tab.name || record?.fileName || record?.recordName || '', path: record?.path || tab.sourcePath };
      });
      const qualifiers = documentQualifiers(files);
      for (const { key, name } of files) {
        const qualifier = qualifiers.get(key);
        const file = qualifier?.numbered ? `${qualifier.suffix} ${name}` : qualifier?.fullName ?? name;
        if (file !== opened.get(key)?.recordName) prefixes.set(key, `${file} · `);
      }
      if (currentRecord) prefixes.set(currentRecord.key, `${prefixes.get(currentRecord.key) ?? ''}${t('collab:shared.currentDna')} · `);
      return prefixes;
    };
    return { currentRecord, openedRecords, projectRecords, comparisonSources, comparisonPrefixes };
  };
  const toolRuntime = Object.assign(r, { toolRecords });
  const openTool = (type: WorkbenchTool['type'], params: WorkbenchToolParameters = {}) => {
    const current = toolRuntime.toolRecords().currentRecord;
    if (type !== 'searchMaterials' && !current) throw localizedError('WORKBENCH_PROJECTION_OPEN_DNA_FIRST');
    navigateContext({ type: 'openTool', tool: { type, ...params, targetRecordKey: type === 'searchMaterials' || type === 'compareMaterials' ? undefined : current?.key } });
  };
  const toolActions = Object.assign(toolRuntime, { openTool });
  const openExistingPrimerBindings = ({ primerId }: { primerId: State['project']['strategy']['primers'][number]['id'] }) => {
    if (!c.getState().project.strategy.primers.some(primer => primer.id === primerId)) throw localizedError('WORKBENCH_PROJECTION_MISSING_PHYSICAL_PRIMER');
    toolActions.openTool('existingPrimer', { primerId });
  };
  Object.assign(toolActions, { openExistingPrimerBindings });
  return { draftBiology, fileStatus, projectView, selectedData, prepareProjectView, publishProjectSnapshot, getPublishedContent, getProjectSnapshot, getEditorSource,
    toolRecords, openTool, openExistingPrimerBindings };
}
