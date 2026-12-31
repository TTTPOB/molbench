import type { Preview } from '@molbench/core/document/controller';
import { t } from '@molbench/i18n';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';

type Sources = WorkbenchDocumentRuntime['snapshot']['project']['strategy']['sources'];

/** A changed checkbox revises the displayed import, not the latest document baseline. */
export function selectImportRecords(preview: Preview, candidateId: string, selectedRecords: number[]) {
  return { operation: 'previewImportMaterials', content: 'full', candidateId, selectedRecords, baseState: preview.baseState } as const;
}

/** Keep each recovery label with the action it describes. Only visible, derived steps can be reopened. */
export function staleCandidateRecovery(preview: Preview | undefined, sources: Sources, actions: {
  run: (command: Parameters<WorkbenchDocumentRuntime['run']>[0]) => unknown;
  replaceMaterials: () => void;
  openStep: (id: number) => unknown;
  openDesign: () => void;
}) {
  if (preview?.method === 'recompute') return {
    staleActionLabel: t('collab:candidate.recalculate'),
    onResolveStale: () => actions.run({ operation: 'previewRecompute', content: 'full' }),
  };
  if (preview?.method === 'replay_project') return {
    staleActionLabel: t('collab:candidate.replaceMaterials'), onResolveStale: actions.replaceMaterials,
  };
  return {
    staleActionLabel: t('collab:candidate.openStep'),
    onResolveStale() {
      const ids = preview?.candidates.flatMap(candidate => [candidate.targetSourceId, candidate.source?.id, ...(candidate.pairs || []).map(pair => pair.sourceId)]);
      const step = sources.find(source => source.input.length > 0 && ids?.includes(source.id));
      return step ? actions.openStep(step.id) : actions.openDesign();
    },
  };
}
