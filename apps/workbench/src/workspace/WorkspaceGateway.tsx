import React from 'react';
import { Alert, Box, Button, Snackbar, Stack, Typography } from '@mui/material';
import { bridgePath, parseWorkspaceLink, workspacePath, type SessionInfo } from '@molbench/protocol';
import { DEEP_LINK_PATH, encodeDeepLink, type DeepLink } from '@molbench/protocol/deepLinks';
import { errorDisplayMessage, t as translate, useTranslation } from '@molbench/i18n';
import LoadingState from '@molbench/ui/components/LoadingState';
import LanguageSelector from './LanguageSelector.tsx';
import WorkspaceChooser from './WorkspaceChooser.tsx';
import { forgetWorkspace, lastWorkspace, rememberWorkspace } from './knownWorkspaces.ts';
import { sessionRequest } from '../session/bridge.ts';
import { matchDeepLink } from './matchDeepLink.ts';
import { consumeLaunches, createLinkInbox, forwardLink, readLink } from './deepLinkLaunch.ts';

type Workspace = { info: SessionInfo; inbox: ReturnType<typeof createLinkInbox> };
type Choice = { link: DeepLink; enter: (info: SessionInfo) => Promise<void> };
type Notice = { sent: string } | { url: string; path?: string } | { error: string; retry?: () => void };
export const WorkspaceSessionContext = React.createContext<SessionInfo | null>(null);
export const WorkspaceDeepLinkContext = React.createContext<Pick<Workspace['inbox'], 'subscribe'> | null>(null);

export async function enterWorkspace(info: SessionInfo) {
  rememberWorkspace(info);
  window.location.assign(workspacePath(info.sessionId));
}

function LaunchNotice({ notice, close }: { notice: Notice; close: () => void }) {
  const { t } = useTranslation('collab');
  const [blocked, setBlocked] = React.useState(false);
  const open = (url: string) => {
    // Create the browsing context in the click gesture, not through another captured app link.
    const page = window.open('about:blank', '_blank');
    if (!page) { setBlocked(true); return; }
    page.opener = null;
    page.location.replace(url);
    close();
  };
  return <Snackbar open anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
    <Alert severity={'error' in notice || blocked ? 'error' : 'info'} onClose={close} closeText={t('ui:close')} sx={{ overflowWrap: 'anywhere' }}>
      {'error' in notice ? <>
        {notice.error}
        {notice.retry && <Button onClick={notice.retry}>{t('common:loadingState.retry')}</Button>}
      </> : 'sent' in notice ? t('deepLinks.sent', { workspace: notice.sent }) : <>
        {blocked ? t('deepLinks.blocked') : notice.path ? t('deepLinks.other', { path: notice.path }) : t('deepLinks.otherWorkspace')}
        <Button onClick={() => open(notice.url)}>{t('deepLinks.openWindow')}</Button>
      </>}
    </Alert>
  </Snackbar>;
}

export default function WorkspaceGateway({ children }: React.PropsWithChildren) {
  const { t } = useTranslation('collab');
  const [initial] = React.useState(() => new URL(location.href));
  const [workspace, setWorkspace] = React.useState<Workspace>();
  const [choice, setChoice] = React.useState<Choice>();
  const [checking, setChecking] = React.useState(true), [error, setError] = React.useState('');
  const [forwarded, setForwarded] = React.useState('');
  const [notice, setNotice] = React.useState<Notice>();
  const [storageBlocked, setStorageBlocked] = React.useState(false);
  React.useEffect(() => {
    // Even direct links need site storage to remember the workspace before opening it.
    let last: string | null;
    try { last = lastWorkspace(); }
    catch (cause) {
      if (!(cause instanceof DOMException && cause.name === 'SecurityError')) throw cause;
      setStorageBlocked(true);
      return;
    }
    const controller = new AbortController(), { signal } = controller;
    let current: Workspace | undefined;
    async function open(info: SessionInfo, link?: DeepLink) {
      await sessionRequest(bridgePath('session', { sessionId: info.sessionId }), { browserOrigin: location.origin }, { signal });
      signal.throwIfAborted();
      rememberWorkspace(info);
      if (link) history.replaceState(null, '', workspacePath(info.sessionId));
      current = { info, inbox: createLinkInbox(info.sessionId) };
      if (link) current.inbox.deliver(link);
      setWorkspace(current);
    }
    async function route(link: DeepLink, info: SessionInfo | null, temporary: boolean) {
      signal.throwIfAborted();
      if (info && current?.info.sessionId === info.sessionId && current.inbox.deliver(link)) return;
      if (info && await forwardLink(info.sessionId, link, signal)) {
        if (!current) {
          setForwarded(info.label);
          if (temporary) window.close();
        }
        else setNotice({ sent: info.label });
        return;
      }
      signal.throwIfAborted();
      if (current) setNotice({ url: encodeDeepLink(link, location.origin), path: link.path });
      else if (info) await open(info, link);
    }
    async function launch(url: URL, initialPage: boolean) {
      signal.throwIfAborted();
      setNotice(undefined);
      if (url.pathname !== DEEP_LINK_PATH) {
        const id = parseWorkspaceLink(url.href);
        if (id && id !== current?.info.sessionId) setNotice({ url: workspacePath(id) });
        return;
      }
      const link = readLink(url.hash);
      if (!link) { setNotice({ error: translate('collab:deepLinks.invalid') }); return; }
      if (!current) {
        setForwarded('');
        setChoice({ link, enter: selected => route(link, selected, initialPage) });
      }
      await route(link, await matchDeepLink(link, signal), initialPage);
    }
    async function load() {
      const explicit = initial.pathname !== '/';
      const id = explicit ? parseWorkspaceLink(initial.href) : last;
      try {
        if (!id) { if (explicit) setError(translate('collab:workspaceSessions.invalidLink')); return; }
        const found = await sessionRequest<SessionInfo>(bridgePath('session', { sessionId: id }), undefined, { signal });
        signal.throwIfAborted();
        if (!explicit) await enterWorkspace(found);
        else await open(found);
      } catch (cause) {
        if (signal.aborted) return;
        if (id && cause && typeof cause === 'object' && 'code' in cause && cause.code === 'SESSION_NOT_FOUND') forgetWorkspace(id);
        setError(errorDisplayMessage(cause));
      } finally { if (!signal.aborted) setChecking(false); }
    }
    // Resolve incoming launches in order even when summary reads finish at different speeds.
    const deep = initial.pathname === DEEP_LINK_PATH;
    let processing = deep ? Promise.resolve() : load();
    function enqueue(url: URL, initialPage = false) {
      processing = processing.then(async () => {
        if (signal.aborted) return;
        if (!current) setChecking(true);
        try { await launch(url, initialPage); }
        catch (cause) {
          if (!signal.aborted) setNotice({ error: errorDisplayMessage(cause), retry: () => enqueue(url, initialPage) });
        } finally { if (!signal.aborted) setChecking(false); }
      });
    }
    if (deep) enqueue(initial, true);
    const stop = consumeLaunches(initial, enqueue);
    return () => { controller.abort(); stop(); };
  }, [initial]);
  if (storageBlocked) return <Alert severity="error">{t('workspaceSessions.storageBlocked')}</Alert>;
  if (checking) return <LoadingState fullScreen label={t('workspaceSessions.opening')} />;
  const feedback = notice && <LaunchNotice key={'url' in notice ? notice.url : undefined} notice={notice} close={() => setNotice(undefined)} />;
  if (workspace) return <WorkspaceSessionContext.Provider value={workspace.info}>
    <WorkspaceDeepLinkContext.Provider value={workspace.inbox}>{children}</WorkspaceDeepLinkContext.Provider>
    {feedback}
  </WorkspaceSessionContext.Provider>;
  if (forwarded) return <><Alert severity="info">{t('deepLinks.forwarded', { workspace: forwarded })}</Alert>{feedback}</>;
  return <Box component="main" sx={{ minHeight: '100dvh', bgcolor: 'background.default', color: 'text.primary', p: { xs: 2, sm: 5 }, boxSizing: 'border-box' }}>
    <Stack spacing={3} sx={{ maxWidth: 480, mx: 'auto', pt: { xs: 2, sm: 5 } }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between"><Typography component="h1" sx={{ fontSize: 30, fontWeight: 650 }}>{t('common:loadingState.product')}</Typography><LanguageSelector /></Stack>
      <Typography component="h2" variant="h5">{t('workspaceSessions.title')}</Typography>
      {choice && <Alert severity="info" sx={{ overflowWrap: 'anywhere' }}>{t('deepLinks.choose', { path: choice.link.path })}</Alert>}
      {feedback}
      {error && <Alert severity="error">{error}</Alert>}
      <WorkspaceChooser onEnter={choice?.enter ?? enterWorkspace} />
    </Stack>
  </Box>;
}
