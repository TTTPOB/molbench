import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import React from 'react';
import { Alert, Box, Button, Divider, Stack, Typography } from '@mui/material';
import SwapHorizOutlined from '@mui/icons-material/SwapHorizOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import { useTranslation } from '@molbench/i18n';
import type { WorkbenchRuntimeReference } from '../session/createRuntime.ts';
import { useWorkbenchStatus } from './WorkbenchContext.tsx';
import WorkspaceChooser from './WorkspaceChooser.tsx';
import { recordWorkspaceVisit } from './knownWorkspaces.ts';
import { enterWorkspace, WorkspaceSessionContext } from './WorkspaceGateway.tsx';

export default function WorkspaceSwitcher({ runtime }: { runtime: WorkbenchRuntimeReference }) {
  const { t } = useTranslation('collab');
  const info = React.useContext(WorkspaceSessionContext);
  const status = useWorkbenchStatus();
  const [open, setOpen] = React.useState(false), [copied, setCopied] = React.useState(false), [copyFailed, setCopyFailed] = React.useState(false);
  if (!info) return null;
  const id = info.sessionId.slice(0, 6);
  const named = info.label !== id;
  const instructions = t('workspaceSessions.agentInstructions', { sessionId: info.sessionId, url: window.location.origin });
  return <>
    <Button title={named ? `${info.label} · ${id}` : id} aria-label={t('workspaceSessions.switch')} sx={{ minWidth: 36, px: 1 }}
      onClick={() => { setOpen(true); setCopied(false); setCopyFailed(false); }} data-testid="workspace-switcher">
      <SwapHorizOutlined fontSize="small" />
      <Box component="span" sx={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        <Box component="span" sx={{ ml: 1 }}>{info.label}</Box>
        {named && <Box component="span" sx={{ ml: 1, color: 'text.secondary' }}>{id}</Box>}
      </Box>
    </Button>
    <WorkbenchDialog open={open} onClose={() => setOpen(false)} hideCloseButton closeOnBackdrop title={t('workspaceSessions.switch')}
      actions={<Button onClick={() => setOpen(false)}>{t('shared.close')}</Button>}>
      <Stack spacing={2}>
        <Typography sx={{ overflowWrap: 'anywhere' }}>{t(named ? 'workspaceSessions.current' : 'workspaceSessions.currentId', { label: info.label, id })}</Typography>
        <WorkspaceChooser currentId={info.sessionId} beforeEnter={async () => {
          const workspace = runtime.workspace;
          if (!workspace || status.busy || workspace.busy || workspace.decisionPending) throw new Error(t('workspaceSessions.waitForOperation'));
          await workspace.flush();
        }} onEnter={target => {
          // Another tab may have visited a different workspace since this one opened.
          recordWorkspaceVisit(info);
          return enterWorkspace(target);
        }} />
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
