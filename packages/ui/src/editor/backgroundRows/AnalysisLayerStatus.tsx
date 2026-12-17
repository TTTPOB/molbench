import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import LoadingState, { useDelayedProgress } from '../../components/LoadingState';
import type { RequestedFacts } from '../../background/index.ts';

/** Show the analysis layer's state without covering or replacing the interactive viewport. */
export default function AnalysisLayerStatus({ layers, bottom }: { layers: readonly (RequestedFacts<unknown> | undefined)[]; bottom?: boolean }) {
  useTranslation('common');
  const failed = layers.find(layer => layer?.phase === 'error');
  const showProgress = useDelayedProgress(layers.some(layer => layer?.phase === 'pending'));
  if (!failed && !showProgress) return null;
  return <div style={{ position: 'absolute', ...(bottom ? { bottom: 0 } : { top: 0 }), right: 0, zIndex: 2, width: 'min(18rem, 100%)', pointerEvents: failed ? undefined : 'none' }}>
    <LoadingState variant="inline" layout="inline" error={failed?.phase === 'error' ? errorDisplayMessage(failed.error) : undefined}
      onRetry={failed?.phase === 'error' ? failed.retry : undefined} />
  </div>;
}
