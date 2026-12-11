import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import React from 'react';
import { Alert, Box, Button, Divider, Stack, Typography } from '@mui/material';
import SwapHorizOutlined from '@mui/icons-material/SwapHorizOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { useTranslation } from '@molbench/i18n';
import type { WorkbenchRuntimeReference } from '../session/createRuntime.ts';
import { useWorkbenchStatus } from './WorkbenchContext.tsx';
import WorkspaceChooser from './WorkspaceChooser.tsx';
import { enterWorkspace, WorkspaceSessionContext } from './WorkspaceGateway.tsx';

export default function WorkspaceSwitcher({ runtime }: { runtime: WorkbenchRuntimeReference }) {
  const { t } = useTranslation('collab');
  const info = React.useContext(WorkspaceSessionContext);
  const status = useWorkbenchStatus();
  const [open, setOpen] = React.useState(false), [copied, setCopied] = React.useState(false), [copyFailed, setCopyFailed] = React.useState(false);
  if (!info) return null;
  const instructions = t('workspaceSessions.agentInstructions', { sessionId: info.sessionId, url: window.location.origin });
  return <>
    <Button startIcon={<SwapHorizOutlined />} aria-label={t('workspaceSessions.switch')} onClick={() => { setOpen(true); setCopied(false); setCopyFailed(false); }} data-testid="workspace-switcher">
      <Box component="span" sx={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{info.label}</Box>
      <Box component="span" sx={{ ml: 1, color: 'text.secondary' }}>{info.sessionId.slice(0, 6)}</Box>
    </Button>
    <WorkbenchDialog open={open} onClose={() => setOpen(false)} hideCloseButton closeOnBackdrop title={t('workspaceSessions.switch')}
      actions={<Button onClick={() => setOpen(false)}>{t('shared.close')}</Button>}>
      <Stack spacing={2}>
        <Typography>{t('workspaceSessions.current', { label: info.label, id: info.sessionId.slice(0, 6) })}</Typography>
        <WorkspaceChooser currentId={info.sessionId} beforeEnter={async () => {
          const workspace = runtime.workspace;
          if (!workspace || status.busy || workspace.busy || workspace.decisionPending) throw new Error(t('workspaceSessions.waitForOperation'));
          await workspace.flush();
        }} onEnter={enterWorkspace} />
        <Divider />
        <Typography component="h2" variant="subtitle1">{t('workspaceSessions.connectAgent')}</Typography>
        <Typography component="pre" sx={{ m: 0, p: 1.5, bgcolor: 'background.default', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 13 }}>{instructions}</Typography>
        <Button startIcon={<ContentCopyOutlined />} onClick={async () => {
          try { await navigator.clipboard.writeText(instructions); setCopied(true); setCopyFailed(false); }
          catch { setCopyFailed(true); setCopied(false); }
        }}>{t(copied ? 'workspaceSessions.copied' : 'workspaceSessions.copyAgent')}</Button>
        {copyFailed && <Alert severity="error">{t('workspaceSessions.copyFailed')}</Alert>}
      </Stack>
    </WorkbenchDialog>
  </>;
}
