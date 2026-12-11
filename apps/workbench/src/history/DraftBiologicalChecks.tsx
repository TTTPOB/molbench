import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Alert, Typography } from '@mui/material';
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
  return <details data-testid="draft-biological-checks">
    <summary data-testid="draft-biological-checks-toggle">{t('collab:workbenchShell.editChecks')}{current.status === 'pending' && <span role="status"> · {t('collab:editChecks.checking')}</span>}</summary>
    {current.status === 'error' ? <Alert severity="error">{t('collab:editChecks.failed', { error: current.error })}</Alert>
      : current.status === 'ready' && (checks.length ? checks.map((check, index) => <details key={index}>
          <summary data-testid={'draft-check-toggle-' + index}>{check.label}</summary>
          <Typography data-testid={'draft-check-detail-' + index} variant="body2">{check.detail}</Typography>
        </details>)
        : <Typography variant="body2">{t('collab:workbenchShell.noAssociatedChecks')}</Typography>)}
  </details>;
}
