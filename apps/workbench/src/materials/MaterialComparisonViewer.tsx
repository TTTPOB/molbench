import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { useMemo } from 'react';
import { defineTask, useBackgroundTask } from '@molbench/ui/background';
import LoadingState from '@molbench/ui/components/LoadingState';
import AlignmentView from '@molbench/ui/editor/alignment/AlignmentView';
import { createComparisonModelExecutor, type ComparisonModelInput } from './MaterialComparisonModel.ts';

const createClient = defineTask(
  () => new Worker(new URL('./MaterialComparisonModel.worker.ts', import.meta.url), { type: 'module' }),
  createComparisonModelExecutor,
);

/** Material comparisons own no editor state; all source mapping remains in the scientific producer. */
export default function MaterialComparisonViewer({ result, selectedColumn = null }: { result?: ComparisonModelInput | null; selectedColumn?: number | null }) {
  const { t } = useTranslation();
  const input = useMemo(() => {
    if (!result?.alignment) return null;
    const { alignment, left, right, leftMappings, rightMappings, differenceGroups } = result;
    return { alignment, left, right, leftMappings, rightMappings, differenceGroups };
  }, [result]);
  const facts = useBackgroundTask(createClient, input);
  const model = facts.phase === 'ready' ? facts.value : null;
  const unnamed = t('collab:business.MATERIAL_LABEL');
  const tracks = useMemo(() => model?.tracks.map(track => track.name ? track : { ...track, name: unnamed }), [model, unnamed]);
  if (!input) return null;
  if (facts.phase === 'error') return <LoadingState variant="inline" error={errorDisplayMessage(facts.error)} onRetry={facts.retry} />;
  if (!model || !tracks) return <LoadingState variant="inline" />;
  return <AlignmentView reference={model.reference} tracks={tracks} differences={model.differences} selectedColumn={selectedColumn}
    label={t('collab:materialComparisonViewer.alignmentLabel')} height={520} />;
}
