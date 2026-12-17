import React from 'react';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { Typography } from '@mui/material';
import LoadingState from '@molbench/ui/components/LoadingState';
import { editCheckDisplayRows } from '../annotations/analysisLabels.ts';

import type { createDraftBiology } from '../session/draftBiology.ts';
type Biology = ReturnType<typeof createDraftBiology>;
export default function DraftBiologicalChecks({ biology, state }: { biology: Pick<Biology, 'read' | 'subscribe'>; state: Parameters<Biology['read']>[0] }) {
  const { t } = useTranslation('collab');
  const getSnapshot = React.useCallback(() => biology.read(state), [biology, state]);
  const current = React.useSyncExternalStore(biology.subscribe, getSnapshot);
  if (current === null) return null;
  // Label builders read the active language; recompute on the translation subscription's render.
  const checks = current.status === 'ready' ? editCheckDisplayRows(current.checks) : [];
  return <div data-testid="draft-biological-checks">
    <details>
      <summary data-testid="draft-biological-checks-toggle">{t('collab:workbenchShell.editChecks')}{current.status === 'pending' && <span role="status"> · {t('collab:editChecks.checking')}</span>}</summary>
      {current.status === 'ready' && (checks.length ? checks.map((check, index) => <details key={index}>
        <summary data-testid={'draft-check-toggle-' + index}>{check.label}</summary>
        <Typography data-testid={'draft-check-detail-' + index} variant="body2">{check.detail}</Typography>
      </details>) : <Typography variant="body2">{t('collab:workbenchShell.noAssociatedChecks')}</Typography>)}
    </details>
    {current.status === 'error' && <LoadingState variant="inline" layout="inline" error={errorDisplayMessage(current.error)} onRetry={current.retry} />}
  </div>;
}
