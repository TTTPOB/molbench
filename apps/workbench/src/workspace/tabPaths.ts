import { t } from '@molbench/i18n';
import type { DocumentData, WorkspaceData } from '../session/createRuntime.ts';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

type Project = DocumentData['snapshot']['project'];
export type MaterialRow = { name: string; choicePrefix?: string; length: number; id: Project['strategy']['sequences'][number]['id']; circular: boolean };

// Sidebar and tab material rows are derived from immutable project snapshots; cache per snapshot.
const materialRows = new WeakMap<Project, MaterialRow[]>();
export function projectMaterials(project: Project | null | undefined): MaterialRow[] {
  if (!project) return [];
  const cached = materialRows.get(project);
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
  materialRows.set(project, rows);
  return rows;
}

export function tabLabel(document: WorkspaceData['documents'][number], session: DocumentData | null | undefined, rootLabels: ReadonlyMap<string, string>) {
  const binding = session?.binding;
  const material = document.kind === 'project-node' ? projectMaterials(session?.snapshot.project).find(row => row.id === document.sequenceId) : undefined;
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
