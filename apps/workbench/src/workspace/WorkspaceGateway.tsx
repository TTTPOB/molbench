import React from 'react';
import { Alert, Box, Stack, Typography } from '@mui/material';
import { bridgePath, parseWorkspaceLink, workspacePath, type SessionInfo } from '@molbench/protocol';
import { DEEP_LINK_PATH, parseDeepLink, type DeepLink } from '@molbench/protocol/deepLinks';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import LoadingState from '@molbench/ui/components/LoadingState';
import LanguageSelector from './LanguageSelector.tsx';
import WorkspaceChooser from './WorkspaceChooser.tsx';
import { forgetWorkspace, lastWorkspace, rememberWorkspace } from './knownWorkspaces.ts';
import { sessionRequest } from '../session/bridge.ts';

export const WorkspaceSessionContext = React.createContext<SessionInfo | null>(null);
export const WorkspaceDeepLinkContext = React.createContext<DeepLink | null>(null);

export async function enterWorkspace(info: SessionInfo) {
  rememberWorkspace(info);
  window.location.assign(workspacePath(info.sessionId));
}
export default function WorkspaceGateway({ children }: React.PropsWithChildren) {
  const { t } = useTranslation('collab');
  const [{ deep, explicit, href, hash }] = React.useState(() => ({
    deep: location.pathname === DEEP_LINK_PATH, explicit: location.pathname !== '/' && location.pathname !== DEEP_LINK_PATH,
    href: location.href, hash: location.hash,
  }));
  const [info, setInfo] = React.useState<SessionInfo | null>(null);
  const [target, setTarget] = React.useState<DeepLink | null>(null);
  const [checking, setChecking] = React.useState(true), [error, setError] = React.useState('');
  const open = React.useCallback(async (found: SessionInfo, signal?: AbortSignal) => {
    await sessionRequest(bridgePath('session', { sessionId: found.sessionId }), { browserOrigin: location.origin }, { signal });
    signal?.throwIfAborted();
    rememberWorkspace(found);
    if (deep) history.replaceState(null, '', workspacePath(found.sessionId));
    setInfo(found);
  }, [deep]);
  React.useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const id = explicit ? parseWorkspaceLink(href) : lastWorkspace();
      try {
        if (deep) {
          let link: DeepLink | null;
          try { link = parseDeepLink(hash); }
          catch (cause) {
            if (!(cause instanceof Error && 'code' in cause && cause.code === 'ROOT_PATH_INVALID')) throw cause;
            link = null;
          }
          if (!link) { setError(t('deepLinks.invalid')); return; }
          setTarget(link);
        }
        if (!id) { if (explicit) setError(t('workspaceSessions.invalidLink')); return; }
        const found = await sessionRequest<SessionInfo>(bridgePath('session', { sessionId: id }), undefined, { signal: controller.signal });
        controller.signal.throwIfAborted();
        if (!explicit && !deep) await enterWorkspace(found);
        else await open(found, controller.signal);
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (id && cause && typeof cause === 'object' && 'code' in cause && cause.code === 'SESSION_NOT_FOUND') forgetWorkspace(id);
        setError(errorDisplayMessage(cause));
      } finally { if (!controller.signal.aborted) setChecking(false); }
    }
    void load();
    return () => controller.abort();
  }, [deep, explicit, hash, href, open, t]);
  if (checking) return <LoadingState fullScreen label={t('workspaceSessions.opening')} />;
  if (info) return <WorkspaceSessionContext.Provider value={info}><WorkspaceDeepLinkContext.Provider value={target}>{children}</WorkspaceDeepLinkContext.Provider></WorkspaceSessionContext.Provider>;
  return <Box component="main" sx={{ minHeight: '100dvh', bgcolor: 'background.default', color: 'text.primary', p: { xs: 2, sm: 5 }, boxSizing: 'border-box' }}>
    <Stack spacing={3} sx={{ maxWidth: 480, mx: 'auto', pt: { xs: 2, sm: 5 } }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography component="h1" sx={{ fontSize: 30, fontWeight: 650 }}>{t('common:loadingState.product')}</Typography><LanguageSelector /></Stack>
      <Typography component="h2" variant="h5">{t('workspaceSessions.title')}</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <WorkspaceChooser onEnter={target ? open : enterWorkspace} />
    </Stack>
  </Box>;
}
