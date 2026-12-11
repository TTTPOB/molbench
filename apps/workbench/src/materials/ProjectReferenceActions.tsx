import React from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import LoadingState from '@molbench/ui/components/LoadingState';
import { BrowserFileContext } from '@molbench/ui/components/BrowserFileContext.tsx';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { referencePositionKey, type ReferenceObservation } from '@molbench/core/document/index';
import type { Command } from '@molbench/protocol';
import type { WorkspaceCommandInput } from '../session/workspaceCommands.ts';
import ReferenceFilePicker from './ReferenceFilePicker.tsx';

type ReferenceAction = WorkspaceCommandInput<Command<'inspectProjectReferences' | 'previewAdoptProjectReference' | 'previewRelocateProjectReference' | 'previewDetachProjectReference'>>;

export default function ProjectReferenceActions({ sourceId, observation, busy, hasDraft, run, onClose }: {
  sourceId: number; observation?: ReferenceObservation; busy: boolean; hasDraft: boolean; run: (command: ReferenceAction) => Promise<unknown>; onClose: () => void;
}) {
  const { t } = useTranslation('collab');
  const { chooseDirectory } = React.useContext(BrowserFileContext);
  const reason = observation?.issue?.params;
  const missingRoot = observation?.issue?.code === 'REFERENCE_FILE_INACCESSIBLE' && reason && typeof reason === 'object'
    && 'reason' in reason && (reason.reason === 'root-not-attached' || reason.reason === 'root-marker-mismatch') ? observation.locator.rooted : undefined;
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<ReturnType<typeof businessErrorData> | null>(null);
  const handle = async (command: ReferenceAction) => {
    setPending(true); setError(null);
    try {
      await run(command);
      if (command.operation !== 'inspectProjectReferences') onClose();
    } catch (cause) { setError(businessErrorData(cause)); }
    finally { setPending(false); }
  };
  const disabled = busy || pending;
  return <Stack spacing={.5}>
    {pending && <LoadingState label={t('common:loadingState.working')} />}
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{errorDisplayMessage(error)}</Alert>}
    {observation?.relocationCandidates?.length ? <Stack alignItems="flex-start" spacing={.25}>
      <Typography variant="body2">{t('projectReferences.chooseLocation')}</Typography>
      {observation.relocationCandidates.map(target => <Button key={referencePositionKey(target)} size="small" disabled={disabled || hasDraft}
        onClick={() => handle({ operation: 'previewRelocateProjectReference', sourceId, target })}>
        {target.rootLabel ?? target.rootId} / {target.path}
      </Button>)}
    </Stack> : null}
    <Stack direction="row" alignItems="center" flexWrap="wrap" gap={.5}>
      <Button size="small" disabled={disabled} onClick={() => handle({ operation: 'inspectProjectReferences' })}>{t('projectReferences.check')}</Button>
      {missingRoot && chooseDirectory && window.showDirectoryPicker && <Button size="small" disabled={disabled}
        onClick={() => void chooseDirectory({ expectedRootId: missingRoot.root_id })}>{t('projectReferences.mountFolder')}</Button>}
      <ReferenceFilePicker label={t('projectReferences.relocate')} disabled={disabled || hasDraft}
        onPick={({ handle: referenceFile }) => handle({ operation: 'previewRelocateProjectReference', sourceId, referenceFile })} />
      <Button size="small" disabled={disabled || hasDraft} onClick={() => handle({ operation: 'previewDetachProjectReference', sourceId })}>{t('projectReferences.detach')}</Button>
      {observation?.direct === 'changed' && !observation.relocationCandidates?.length && <Button size="small" variant="contained" disabled={disabled || hasDraft || observation.chain === 'invalid'}
        onClick={() => handle({ operation: 'previewAdoptProjectReference', sourceId })}>{t('projectReferences.adopt')}</Button>}
    </Stack>
  </Stack>;
}
