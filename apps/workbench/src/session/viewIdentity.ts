import type { DocumentData, WorkspaceData, WorkspaceTab } from './viewportState.ts';

type Views = readonly WorkspaceTab[];
type ViewOwner = Pick<DocumentData, 'kind' | 'key'>;

// The same local material ID can occur in every open document.
export function viewFor(views: Views, viewKey: string | null, documentKey?: string) {
  return views.find(view => view.key === viewKey && (documentKey === undefined || view.sessionKey === documentKey));
}

export function materialViewKey(documentKey: string, sequenceId: number) {
  return documentKey + ':sequence:' + sequenceId;
}

function target<Owner extends ViewOwner>(view: Views[number], owner: Owner) {
  const independentDNA = owner.kind === 'molecule';
  return {
    view, owner, documentKey: owner.key, viewKey: view.key,
    fileKind: independentDNA ? 'molecule' : 'project', independentDNA,
    materialView: view.kind === 'project-node',
  } as const;
}

/** Resolve a live view for activation, saving or closing. A closed view has no fallback. */
export function resolveView<Owner extends ViewOwner>(workspace: Pick<WorkspaceData<Owner>, 'documents' | 'sessions'>, key: string | null) {
  const view = viewFor(workspace.documents, key);
  const owner = view && workspace.sessions.get(view.sessionKey);
  return view && owner ? target(view, owner) : undefined;
}

/** Render only the published owner and tabs, not the next receipt being prepared. */
export function publishedView<Owner extends ViewOwner>(views: Views, key: string | null, owner: Owner | null, selectedId: number | undefined, projectSection: string) {
  const view = owner && viewFor(views, key, owner.key);
  if (!view || !owner) return;
  const sequenceId = view.sequenceId ?? selectedId;
  return {
    ...target(view, owner), sequenceId,
    currentMaterialId: view.kind === 'project-node' || (view.kind === 'project' && projectSection === 'sequence') ? sequenceId : undefined,
    layoutKind: view.kind === 'project' ? 'project' : 'dna',
  } as const;
}

export type PublishedView<Owner extends ViewOwner = ViewOwner> = NonNullable<ReturnType<typeof publishedView<Owner>>>;
