import React from 'react';
import { Alert, Box, Button, List, ListItemButton, ListItemText, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { bridgePath, BRIDGE_HTTP_PATHS, parseWorkspaceLink, type SessionInfo } from '@molbench/protocol';
import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import LoadingState from '@molbench/ui/components/LoadingState';
import { sessionRequest } from '../session/bridge.ts';
import { forgetWorkspace, knownWorkspaces } from './knownWorkspaces.ts';

type Props = { currentId?: string; beforeEnter?: () => Promise<void>; onEnter: (info: SessionInfo) => Promise<void> };
export default function WorkspaceChooser({ currentId, beforeEnter, onEnter }: Props) {
  const { t } = useTranslation('collab');
  const [mode, setMode] = React.useState<'new' | 'join'>('new');
  const [label, setLabel] = React.useState(''), [input, setInput] = React.useState('');
  const [busy, setBusy] = React.useState(false), [error, setError] = React.useState('');
  const [recent, setRecent] = React.useState(() => knownWorkspaces());
  const enter = async (id: string) => {
    try { await onEnter(await sessionRequest<SessionInfo>(bridgePath('session', { sessionId: id }))); }
    catch (cause) {
      if (cause && typeof cause === 'object' && 'code' in cause && cause.code === 'SESSION_NOT_FOUND') {
        forgetWorkspace(id); setRecent(knownWorkspaces());
      }
      throw cause;
    }
  };
  const run = async (action: () => Promise<void>) => {
    setBusy(true); setError('');
    try { await beforeEnter?.(); await action(); }
    catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setBusy(false); }
  };
  const submit = () => run(async () => {
    if (mode === 'new') await onEnter(await sessionRequest<SessionInfo>(BRIDGE_HTTP_PATHS.sessions, label.trim() ? { label: label.trim() } : {}));
    else {
      const id = parseWorkspaceLink(input);
      if (!id) { setError(t('workspaceSessions.invalidLink')); return; }
      await enter(id);
    }
  });
  const otherWorkspaces = recent.filter(info => info.sessionId !== currentId);
  return <Stack spacing={2} data-testid="workspace-chooser">
    {otherWorkspaces.length > 0 && <Box>
      <Typography component="h3" variant="subtitle1">{t('workspaceSessions.recent')}</Typography>
      <List disablePadding sx={{ maxHeight: 200, overflowY: 'auto' }}>{otherWorkspaces.map(info => <ListItemButton key={info.sessionId} disabled={busy} onClick={() => void run(() => enter(info.sessionId))}>
          <ListItemText primary={info.label} secondary={info.label !== info.sessionId.slice(0, 6) ? info.sessionId.slice(0, 6) : null} />
        </ListItemButton>)}</List>
    </Box>}
    <Tabs value={mode} onChange={(_, value: 'new' | 'join') => { setMode(value); setError(''); }} aria-label={t('workspaceSessions.actions')}>
      <Tab value="new" label={t('workspaceSessions.create')} disabled={busy} />
      <Tab value="join" label={t('workspaceSessions.join')} disabled={busy} />
    </Tabs>
    <Box component="form" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <Stack spacing={2}>
        {mode === 'new' ? <TextField fullWidth label={t('workspaceSessions.name')} value={label} onChange={event => setLabel(event.target.value)} inputProps={{ maxLength: 64, 'data-testid': 'workspace-name' }} disabled={busy} />
          : <TextField fullWidth label={t('workspaceSessions.link')} value={input} onChange={event => setInput(event.target.value)} inputProps={{ 'data-testid': 'workspace-link' }} disabled={busy} />}
        <Button type="submit" variant="contained" disabled={busy || (mode === 'join' && !input.trim())}>{t(mode === 'new' ? 'workspaceSessions.create' : 'workspaceSessions.join')}</Button>
      </Stack>
    </Box>
    {busy && <LoadingState label={t('workspaceSessions.opening')} />}
    {error && <Alert severity="error">{error}</Alert>}
  </Stack>;
}
