import { describeScheme, downstreamIds } from '@molbench/core/document/projectTarget';
import { t } from '@molbench/i18n';
import { fileActionReason } from '../files/fileActionReason.ts';
import type { WorkbenchDocumentRuntime, WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';
import { projectChoices } from '../workspace/tabPaths.ts';
import type { ViewportOutputs } from '../session/viewportState.ts';
import type { StageMetadata, StagedPair, WorkbenchReplacements } from './replacementStage.ts';

export function replacementSourceFor(runtime: WorkbenchDocumentRuntime | null, id: number): { handle: FileSystemFileHandle } | null {
  if (!runtime) return null;
  const project = runtime.workspace.projectFor(runtime.key);
  const origin = project?.snapshot.project.materialFiles.findLast(file => file.sequenceIds.includes(id) && 'documentKey' in file && file.documentKey);
  if (!origin || !('documentKey' in origin) || typeof origin.documentKey !== 'string') return null;
  const source = runtime.workspace.documentSession(origin.documentKey);
  return source?.origin.sourceHandle ? { handle: source.origin.sourceHandle } : null;
}

export function designateTarget(owner: WorkbenchDocumentRuntime, sequenceId: number | null) {
  return owner.commitProjectChange({ operation: 'previewDesignateTarget', content: 'full', sequenceId });
}

/** File reads can finish after the originating project's replacement tool has gone away. */
export function replacementActions(
  owner: WorkbenchDocumentRuntime,
  current: () => WorkbenchDocumentRuntime | null,
  replacements: WorkbenchReplacements,
  update: ViewportOutputs['setReplacements'],
  run: (command: Parameters<WorkbenchDocumentRuntime['run']>[0]) => unknown,
) {
  return {
    onStage(id: number | undefined, pair: StagedPair, metadata: StageMetadata) {
      if (owner !== current() || id === undefined) return;
      owner.clearReplayPreview();
      owner.replacementStrategy = owner.c.getState().project.strategy;
      update(previous => ({ ...previous, [id]: { pair, ...metadata } }));
    },
    onRemove(id: number) {
      if (owner !== current()) return;
      owner.clearReplayPreview();
      update(previous => Object.fromEntries(Object.entries(previous).filter(([key]) => Number(key) !== id)));
    },
    onPreview() {
      if (owner !== current()) return;
      return run({ operation: 'previewReplay', content: 'full', replacements: Object.fromEntries(Object.entries(replacements).map(([id, entry]) => [id, entry.pair])) });
    },
  };
}

/** A sidebar hit may be in an inactive project. Resolve once for both availability and execution. */
export function projectMaterialActions(
  workspace: WorkbenchWorkspaceRuntime | null | undefined,
  { documentKey, id }: { documentKey: string; id: number },
  busy: boolean,
  run: (action: (current: WorkbenchDocumentRuntime) => Promise<unknown>) => unknown,
  close: () => void,
) {
  const owner = workspace?.documentSession(documentKey);
  const state = owner?.c.getState();
  const material = projectChoices(state?.project).materials.find(row => row.id === id);
  const scheme = state && describeScheme(state.project);
  const missing = material ? '' : t('collab:documentMenu.materialUnavailable');
  const browseReason = fileActionReason({ busy, noDocument: !owner }) || missing;
  const editReason = fileActionReason({ busy, hasDraft: !!state?.draft, noDocument: !owner }) || missing;
  const schemeReason = state?.draft ? t('collab:scheme.resolveDraft') : busy ? t('common:loadingState.working') : '';
  const activate = (action: (owner: WorkbenchDocumentRuntime, id: number) => unknown) => {
    if (!owner) return;
    close();
    return run(async current => {
      if (current !== owner) await current.workspace.activate(owner.key);
      return action(owner, id);
    });
  };
  return {
    id, owner, material, browseReason, editReason, activate,
    source: state?.project.strategy.sources.find(source => source.id === id),
    reloadReason: editReason || (replacementSourceFor(owner ?? null, id) ? '' : t('collab:documentMenu.noSourceFile')),
    designateReason: editReason || (scheme?.target?.sequenceId === id ? t('collab:documentMenu.alreadyTarget') : ''),
    designate: () => activate(designateTarget),
    markReason: schemeReason || (!state || !downstreamIds(state.project, [id]).length ? t('collab:scheme.noDownstream') : ''),
    markDownstream: () => activate(document => document.commitProjectChange({ operation: 'previewMarkDownstreamPending', content: 'full', sequenceId: id })),
    keepReason: schemeReason || (!scheme?.pending.includes(id) ? t('collab:scheme.notPending')
      : !material ? t('collab:scheme.keepCurrentNeedsProduct') : ''),
    // Only the authoritative preview can verify whether inputs still match the retained baseline.
    keepCurrent: (onSuccess: () => void) => activate(async document => {
      await document.commitProjectChange({ operation: 'previewKeepCurrentVersion', content: 'full', sequenceId: id });
      onSuccess();
    }),
  };
}
