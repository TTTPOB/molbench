import { t } from '@molbench/i18n';
import type { DocumentData, WorkspaceTab } from '../session/viewportState.ts';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

type Project = DocumentData['snapshot']['project'];
export type MaterialRow = { name: string; choicePrefix?: string; length: number; id: Project['strategy']['sequences'][number]['id']; circular: boolean };

// Sidebar and tab material rows are derived from immutable project snapshots; cache per snapshot.
export type ProjectChoices = { materials: MaterialRow[]; sources: Project['strategy']['sources'] };
const choices = new WeakMap<Project, ProjectChoices>();
export function projectChoices(project: Project | null | undefined): ProjectChoices {
  if (!project) return { materials: [], sources: [] };
  const cached = choices.get(project);
  if (cached) return cached;
  const superseded = supersededMaterialIds({ ...project.strategy, target: project.target, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines });
  const counts = new Map<string, number>();
  const rows: MaterialRow[] = project.strategy.sequences
      .filter(sequence => sequence.type === 'TextFileSequence' && !superseded.has(sequence.id)).map(sequence => {
        const data = recordMolecule(sequence);
        const name = materialDisplayName(sequence.id, data, project);
        counts.set(name, (counts.get(name) ?? 0) + 1);
        return { id: sequence.id, name, length: data.sequence.length, circular: !!data.circular };
      });
  // A leading material ID is stable across tab reordering. Keep it out of names used by file actions.
  for (const row of rows) if ((counts.get(row.name) ?? 0) > 1) row.choicePrefix = `#${row.id} `;
  const result = { materials: rows, sources: project.strategy.sources.filter(source => !superseded.has(source.id)) };
  choices.set(project, result);
  return result;
}

type LabelDocument = Pick<DocumentData, 'binding' | 'snapshot'>;
function tabLabel(document: WorkspaceTab, session: LabelDocument | undefined, rootLabels: ReadonlyMap<string, string>) {
  const binding = session?.binding;
  const material = document.kind === 'project-node' ? projectChoices(session?.snapshot.project).materials.find(row => row.id === document.sequenceId) : undefined;
  const location = binding?.rootLocation;
  // An open file can keep its binding after the folder is removed from the sidebar.
  const rootLabel = location && rootLabels.get(location.rootId);
  // Use the same material identity before and after opening, without changing the source name.
  const materialLabel = material && (material.choicePrefix ?? '') + material.name;
  return {
    name: materialLabel || document.name || (document.kind === 'project' ? t('collab:workbenchShell.unnamedCloningProject')
      : document.kind === 'molecule' ? t('collab:workbenchShell.unnamedMoleculeDocument') : t('collab:workbenchShell.projectMaterial', { v1: document.sequenceId })),
    path: binding?.owner === 'cli' ? binding.cliPath : location ? (rootLabel ? rootLabel + '/' + location.relPath : location.relPath) : document.sourcePath,
  };
}

const segments = (path: string) => path.split(/[\\/]/);

/** Number of leading directories that every path shares. */
export function sharedDirectoryDepth(paths: readonly string[]) {
  const [first, ...rest] = paths.map(segments);
  if (!first) return 0;
  let depth = first.length - 1;
  for (const parts of rest) {
    let shared = 0;
    while (shared < depth && shared < parts.length - 1 && parts[shared] === first[shared]) shared++;
    depth = shared;
  }
  return depth;
}

/** Hides the shared directories except the last one, which stays as context. */
export function shortPath(path: string, depth: number) {
  if (depth <= 2) return path;
  return '…/' + segments(path).slice(depth - 1).join('/');
}

type PathEntry = { key: string; name: string; path?: string | null };

// Start duplicate names at their first differing directory, ignoring unrelated paths.
export function documentQualifiers(documents: readonly PathEntry[]) {
  const groups = new Map<string, PathEntry[]>();
  for (const entry of documents) {
    const group = groups.get(entry.name);
    if (group) group.push(entry);
    else groups.set(entry.name, [entry]);
  }
  const labels = new Map<string, { suffix: string; fullName: string; numbered?: boolean }>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const paths = group.flatMap(entry => entry.path ? [entry.path] : []);
    const depth = sharedDirectoryDepth(paths);
    for (const { key, name, path } of group) {
      const parts = path ? segments(path).slice(0, -1) : undefined;
      if (parts?.length) {
        const suffix = parts.slice(depth).join('/') || parts[parts.length - 1];
        labels.set(key, { suffix, fullName: suffix + '/' + name });
      }
    }
    // Paths cannot distinguish multiple unsaved documents or repeated uploads.
    const distinct = new Set(group.map(entry => labels.get(entry.key)?.suffix));
    if (distinct.size < group.length) group.forEach(({ key, name }, index) => {
      const suffix = '#' + (index + 1);
      labels.set(key, { suffix, fullName: name + ' · ' + suffix, numbered: true });
    });
  }
  return labels;
}

type TabDocument = LabelDocument & { selectedData: (id: WorkspaceTab['sequenceId']) => { circular?: boolean | null } };

/** The strip, project return link and close prompt must agree on duplicate names. */
export function openViewLabels(views: readonly WorkspaceTab[], sessions: ReadonlyMap<string, LabelDocument> | undefined, roots: ReadonlyMap<string, string>) {
  const tabs = views.map(view => ({ ...view, ...tabLabel(view, sessions?.get(view.sessionKey), roots) }));
  const qualifiers = documentQualifiers(tabs);
  return tabs.map(tab => ({ ...tab, fullName: qualifiers.get(tab.key)?.fullName ?? tab.name }));
}

export function openDocumentList(views: readonly WorkspaceTab[], sessions: ReadonlyMap<string, TabDocument> | undefined, roots: ReadonlyMap<string, string>) {
  const tabs = openViewLabels(views, sessions, roots).map(tab => {
    const session = sessions?.get(tab.sessionKey);
    return {
      ...tab,
      circular: tab.kind === 'project' ? undefined : session?.selectedData(tab.sequenceId)?.circular,
      identity: tab.kind === 'molecule' ? t('collab:documentSessions.independentDna')
        : tab.kind === 'project-node' ? t('collab:workbenchShell.projectMaterial', { v1: tab.sequenceId })
          : t('collab:workbenchShell.cloningProject'),
    };
  });
  // Material views are navigation entries, not additional files.
  const files = tabs.flatMap(tab => {
    if (tab.kind === 'project-node') return [];
    const project = tab.kind === 'project' ? sessions?.get(tab.sessionKey)?.snapshot.project : undefined;
    return [{ key: tab.sessionKey, kind: tab.kind, name: tab.fullName, circular: tab.circular, materials: projectChoices(project).materials }];
  });
  return { tabs, files };
}

type ProjectedTab = ReturnType<typeof openDocumentList>['tabs'][number];
export type TabEntry = Pick<ProjectedTab, 'key' | 'name'>
  & Partial<Pick<ProjectedTab, 'sessionKey' | 'kind' | 'sequenceId' | 'path' | 'identity' | 'circular' | 'dirty' | 'hasDraft'
    | 'agentModified' | 'uploadSource' | 'contentRevision' | 'historyEntryId' | 'lastChange'>>
  & { shortPath?: string; fileStatus?: Pick<NonNullable<ProjectedTab['fileStatus']>, 'binding'> };

// Unread changes belong to a session, unlike each material's dirty and draft state.
export function assignTabNotices(views: readonly TabEntry[]) {
  const owners = new Map<string, TabEntry>();
  for (const view of views) {
    if (!view.agentModified) continue;
    const key = view.sessionKey ?? view.key;
    if (view.kind === 'project' || !owners.has(key)) owners.set(key, view);
  }
  return views.map(view => view.agentModified && owners.get(view.sessionKey ?? view.key) !== view
    ? { ...view, agentModified: false } : view);
}
