import React, { useEffect, useState } from 'react';
import { Divider, Menu, MenuItem, Tooltip } from '@mui/material';
import { errorDisplayMessage, t, useTranslation } from '@molbench/i18n';
import { fileActionReason } from '../files/fileActionReason.ts';
import { readFileHandle } from '../files/fileBindings.ts';
import { locateLibraryFile } from '../library/browserRoots.ts';
import type { BrowserRootsState } from '../library/browserRoots.ts';
import type { WorkbenchRuntimeReference, WorkbenchWorkspaceRuntime } from '../session/createRuntime.ts';
import { resolveView } from '../session/viewIdentity.ts';

type Position = { left: number; top: number; trigger?: HTMLElement };
type MenuTarget = { position: Position; key: string };
export function contextMenuEvents(open: (position: Position) => void) {
  return {
    onContextMenu(event: React.MouseEvent<HTMLElement>) { event.preventDefault(); event.stopPropagation(); open({ left: event.clientX, top: event.clientY }); },
    onKeyDown(event: React.KeyboardEvent<HTMLElement>) {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault(); event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect(); open({ left: rect.left, top: rect.bottom, trigger: event.target instanceof HTMLElement ? event.target : event.currentTarget });
    },
  };
}

export function renderContextMenuItem(key: string, reason: string, action: () => void, hint = reason) {
  const entry = <MenuItem key={key} disabled={!!reason} aria-description={reason || undefined} onClick={action}>{t(key)}</MenuItem>;
  return hint ? <Tooltip describeChild key={key} title={hint} placement="right">{reason ? <span>{entry}</span> : entry}</Tooltip> : entry;
}

type Props = { runtime: WorkbenchRuntimeReference; roots: BrowserRootsState; busy: boolean;
  onMaterialMenu: (position: Position, key: string, id: number) => void;
  run: (action: (workspace: WorkbenchWorkspaceRuntime) => Promise<unknown>) => unknown; onReveal: () => void };
export default function useDocumentContextMenu({ runtime, roots, busy, run, onMaterialMenu, onReveal }: Props) {
  useTranslation('collab');
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [location, setLocation] = useState<Awaited<ReturnType<typeof locateLibraryFile>>>();
  const [handle, setHandle] = useState<FileSystemFileHandle | null>(null);
  const [locationError, setLocationError] = useState('');
  const selected = menu && runtime.workspace && resolveView(runtime.workspace, menu.key);
  const owner = selected?.owner;
  const binding = owner && owner.binding;
  const cliBinding = binding?.owner === 'cli' ? binding : null;
  const cliLocation = cliBinding?.rootLocation;
  useEffect(() => {
    let active = true; setLocation(undefined); setHandle(null); setLocationError('');
    if (!menu || binding?.owner !== 'browser') return;
    const { bindingId } = binding;
    const find = async () => {
      const bound = await readFileHandle(bindingId);
      if (active) setHandle(bound?.kind === 'file' ? bound : null);
      return bound?.kind === 'file' ? await locateLibraryFile(bound) : null;
    };
    void find().then(value => { if (active) setLocation(value); }, cause => { if (active) setLocationError(errorDisplayMessage(cause)); });
    return () => { active = false; };
  }, [menu, binding, roots]);
  const choose = (action: (workspace: WorkbenchWorkspaceRuntime) => Promise<unknown>) => { setMenu(null); run(action); };
  const busyReason = busy ? t('collab:workbenchContext.busy') : '';
  const saveReason = fileActionReason({ busy, hasDraft: owner?.c.getState().history.requiresDraftResolution, noDocument: !owner });
  const fileName = owner?.binding?.displayName || owner?.fileStatus.fileName || owner?.origin.fileName;
  const needsAuthorization = cliLocation ? roots.access[cliLocation.rootId]?.permission !== 'granted'
    : !location && roots.roots.some(root => roots.access[root.rootId]?.permission !== 'granted');
  const revealReason = busyReason || (cliBinding
    ? !cliLocation ? t('collab:documentMenu.outsideFolders')
      : roots.roots.some(root => root.rootId === cliLocation.rootId) ? '' : t('collab:libraryApi.ROOT_NOT_ATTACHED')
    : !owner?.binding ? t('collab:documentMenu.notYetSaved')
      : locationError || (location === undefined ? t('common:loadingState.working') : !handle ? t('collab:documentMenu.unbound') : location || needsAuthorization ? '' : t('collab:documentMenu.outsideFolders')));
  const item = (key: string, reason: string, action: (workspace: WorkbenchWorkspaceRuntime) => Promise<unknown>, hint = reason) => {
    return renderContextMenuItem(key, reason, () => choose(action), hint);
  };
  const target = (workspace: WorkbenchWorkspaceRuntime) => {
    const document = menu && resolveView(workspace, menu.key)?.owner;
    if (!document) throw new Error(t('collab:workbenchDocuments.closedDocument'));
    return document;
  };
  const materialId = selected?.materialView ? selected.view.sequenceId : undefined;
  const documentItems = menu && [
    selected && materialId != null && renderContextMenuItem('collab:scheme.materialActions', busyReason, () => {
      setMenu(null);
      onMaterialMenu(menu.position, selected.documentKey, materialId);
    }),
    item('collab:projectFiles.save', saveReason, async workspace => target(workspace).save()),
    item('collab:projectFiles.saveAs', saveReason, async workspace => target(workspace).save(true)),
    <Divider key="navigation" />,
    item('collab:documentMenu.reveal', revealReason, async workspace => {
      if (cliLocation) {
        onReveal(); await workspace.library.revealFile(cliLocation.rootId, cliLocation.relPath);
      } else if (handle) {
        onReveal(); await workspace.library.revealHandle(handle);
      }
    }, revealReason || (needsAuthorization ? t('collab:documentMenu.authorizeFirst') : '')),
    item('collab:documentMenu.copyFileName', busyReason || (!fileName ? t('collab:documentMenu.unbound') : !navigator.clipboard?.writeText ? t('collab:documentMenu.clipboardUnavailable') : ''), async workspace => {
      target(workspace); await navigator.clipboard.writeText(fileName ?? '');
    }),
    <Divider key="closing" />,
    item('collab:documentMenu.close', busyReason, async workspace => workspace.closeDocument(menu.key)),
    item('collab:documentMenu.closeOthers', busyReason || ((runtime.workspace?.sessions.size ?? 0) < 2 ? t('collab:documentMenu.noOthers') : ''), async workspace => {
      const keep = target(workspace).key;
      for (const key of [...workspace.sessions.keys()]) {
        if (key !== keep && await workspace.closeDocument(key)) break;
      }
    }),
  ];
  return {
    openDocument: (position: Position, key: string) => setMenu({ position, key }),
    element: <Menu open={!!menu} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu?.position}>{documentItems}</Menu>,
  };
}
