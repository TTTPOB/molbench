import React from 'react';
import { Alert, AlertTitle, Box, Button, Snackbar } from '@mui/material';
import { deepLinkDigest, deepLinkMaterial, resolveDeepLinkTarget } from '@molbench/core/document/deepLinks';
import { type DeepLink } from '@molbench/protocol/deepLinks';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { mainEditorPanels, openSequencePanel } from '@molbench/ui/config/sequenceViewPanels';
import { resolveDeepLinkFile } from '../session/projectReferences.ts';
import type { WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';
import { WorkspaceDeepLinkContext } from './WorkspaceGateway.tsx';

type FileFailure = Extract<Awaited<ReturnType<typeof resolveDeepLinkFile>>, { reason: string }>;
type Outcome = FileFailure | { reason: 'material' | 'target' } | { key: string; sourceId?: number; changed: boolean };
type GraphLocation = { key: string; sourceId: number };

async function navigate(workspace: WorkbenchWorkspaceRuntime, link: DeepLink): Promise<Outcome> {
  workspace.assertCanPickOpen();
  const existing = (rootId: string, path: string) => [...workspace.sessions.values()].find(({ binding }) =>
    binding?.rootLocation?.rootId === rootId && binding.rootLocation.relPath === path);
  let owner = existing(link.rootId, link.path);
  if (!owner) {
    const found = await resolveDeepLinkFile(workspace.library, link);
    if ('reason' in found) return found;
    workspace.assertCanPickOpen();
    owner = existing(found.rootId, found.path) ?? (await workspace.openFile(found.file, found.handle, null, found.path)) ?? undefined;
  }
  if (!owner) return { reason: 'missing' };
  const { project, draft } = owner.c.getState();
  const material = deepLinkMaterial(project, owner.nativeDocument, link.material);
  if (!material) return { reason: 'material' };
  const resolved = resolveDeepLinkTarget(project, material, link.target, draft?.targetId === material.id ? draft.sequenceData : undefined);
  if (!resolved) return { reason: 'target' };
  const graph = owner.kind === 'project' && (link.view === 'process' || (!link.view && resolved.sourceId !== undefined));
  if (owner.kind === 'project' && !graph) await owner.openSequenceDocument(material.id);
  else await workspace.activate(owner.key);
  if (owner.kind === 'project') workspace.setProjectSection(graph ? 'process' : 'sequence');
  if (!graph) {
    const panels = owner.viewState.read('display').panelsShown ?? mainEditorPanels;
    const mode = !link.view || link.view === 'process' ? 'sequence' : link.view;
    const [map, rows] = mainEditorPanels[0];
    const panel = mode === 'sequence' ? rows : map;
    const opened = openSequencePanel(panels, panel);
    if (mode !== 'sequence') owner.viewState.write('mapLayout', mode, workspace.activeDocument, 'user', 'map', material.id);
    owner.viewState.write('display', { panelsShown: opened }, workspace.activeDocument, 'user');
  }
  const selection = { sequenceId: material.id, location: resolved.location, boundary: null };
  owner.selectRange(selection);
  if (resolved.location && !graph) owner.viewState.navigate(selection, { edge: 'start' });
  await owner.flushSelection();
  return { key: owner.key, sourceId: graph ? resolved.sourceId ?? material.id : undefined, changed: await deepLinkDigest(project, material, draft) !== link.digest };
}

export function useDeepLink(workspace: WorkbenchWorkspaceRuntime | undefined, ready: boolean) {
  const inbox = React.useContext(WorkspaceDeepLinkContext);
  const { t } = useTranslation('collab');
  const [failure, setFailure] = React.useState<Extract<Outcome, { reason: string }> | null>(null);
  const [error, setError] = React.useState('');
  const [changed, setChanged] = React.useState(false);
  const [graphLocation, setGraphLocation] = React.useState<GraphLocation>();
  const [queue, setQueue] = React.useState<DeepLink[]>([]);
  const [retryLink, setRetryLink] = React.useState<DeepLink>();
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (!ready || !workspace || workspace.disconnected || !inbox) return;
    return inbox.subscribe(link => setQueue(pending => [...pending, link]));
  }, [inbox, ready, workspace]);

  const follow = React.useCallback(async (link: DeepLink, authorize?: string) => {
    if (!workspace || workspace.disconnected || workspace.disposed || !ready || busy) return;
    setBusy(true);
    setRetryLink(undefined); setFailure(null); setError(''); setChanged(false); setGraphLocation(undefined);
    try {
      // Request permission directly from the retry gesture, never from a launch.
      if (authorize) await workspace.library.reauthorize(authorize, { reindex: false, activate: false });
      const result = await navigate(workspace, link);
      if ('reason' in result) {
        const needsLocalFolder = result.reason === 'root-not-authorized' && result.rootId && !workspace.library.state.access[result.rootId]?.handle;
        setFailure(needsLocalFolder ? { reason: 'root-not-attached' } : result);
        setRetryLink(link);
        return;
      }
      if (result.sourceId !== undefined) setGraphLocation({ key: result.key, sourceId: result.sourceId });
      setChanged(result.changed);
    } catch (cause) {
      setError(errorDisplayMessage(cause)); setRetryLink(link);
    } finally {
      setBusy(false);
    }
  }, [busy, ready, workspace]);
  React.useEffect(() => {
    if (!ready || busy || !queue.length) return;
    setQueue(pending => pending.slice(1));
    void follow(queue[0]);
  }, [busy, follow, queue, ready]);
  const deniedRoot = failure?.reason === 'root-not-authorized' ? failure.rootId : undefined;
  const retry = (error || deniedRoot || failure?.reason === 'root-not-attached' || failure?.reason === 'missing');
  const close = () => { setFailure(null); setError(''); setChanged(false); };
  const clearGraphLocation = React.useCallback(() => setGraphLocation(undefined), []);
  return {
    graphLocation, clearGraphLocation,
    notice: <Snackbar open={!!(failure || error || changed)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      onClose={(_, reason) => { if (reason !== 'clickaway') close(); }}>
      <Alert severity={failure || error ? 'error' : 'warning'} closeText={t('ui:close')} onClose={close}
        sx={{ maxWidth: 480, minWidth: 0, overflowWrap: 'anywhere' }}>
        {(failure || error) && <AlertTitle>{t('deepLinks.notReached')}</AlertTitle>}
        {failure ? t('deepLinks.' + failure.reason) : error || (changed ? t('deepLinks.changed') : '')}
        {retryLink && retry && <Box sx={{ mt: 0.5 }}>
          <Button variant="text" size="small" disabled={!ready || busy} onClick={() => void follow(retryLink, deniedRoot)}>
            {t(deniedRoot ? 'library.roots.reauthorize' : 'common:loadingState.retry')}
          </Button>
        </Box>}
      </Alert>
    </Snackbar>,
  };
}
