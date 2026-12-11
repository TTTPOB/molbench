import { t, useTranslation, errorDisplayMessage } from '@molbench/i18n';
import { LocalFilePicker } from '@molbench/ui/components';
import { DOCUMENT_FILE_ACCEPT } from '@molbench/utils/sequenceFileSelection';
import React, { useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, IconButton, ListItemButton, Menu, MenuItem, Snackbar, TextField, Tooltip, Typography } from '@mui/material';
import { useDecisionDialog } from '../workspace/DecisionDialog.tsx';
import type { DirectoryTreeEntry } from '@molbench/ui/components/DirectoryFileTree.tsx';
import Add from '@mui/icons-material/Add';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import Refresh from '@mui/icons-material/Refresh';
import Search from '@mui/icons-material/Search';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import FileSidebarContext from './FileSidebarContext.ts';
import { contextMenuEvents } from '../workspace/useDocumentContextMenu.tsx';
import { DirectoryBranch, dropTargetProps, FolderWatchContext, type DirectoryTreeDropTarget } from '@molbench/ui/components/DirectoryFileTree.tsx';
import { BrowserFileContext } from '@molbench/ui/components/BrowserFileContext.tsx';
import { entriesOf, DIRECTORY_MAX_ENTRIES, supportedFile, validEntryName } from '@molbench/utils/browserDirectory';

import type { Molecule } from '@molbench/protocol/schema';
import type { BrowserRootsState, DirectoryChange } from '../library/browserRoots.ts';
import { useRootProgress, useRootProgressStatus, useRootCoverage, type LibraryProgressSource } from '../library/useLibraryProgress.ts';
import LoadingState from '@molbench/ui/components/LoadingState';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import useDragCursor from '@molbench/ui/hooks/useDragCursor';
import AttentionDot from '@molbench/ui/components/AttentionDot';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { SxProps, Theme } from '@mui/material';

type LocalPickerProps = React.ComponentProps<typeof LocalFilePicker>;
type OpenDocumentEntry = { key: string; name: string; active: boolean; kind: 'project' | 'molecule'; circular?: Molecule['circular']; materials: readonly { id: ValidatedProject['strategy']['sequences'][number]['id']; name?: Molecule['name']; length: number; circular?: Molecule['circular'] }[] };
type SidebarProps = { beforeModifyEntry?: (handle: FileSystemFileHandle | FileSystemDirectoryHandle) => Promise<void>; onOpenFile: (handle: FileSystemFileHandle, path: string, directory: FileSystemDirectoryHandle) => unknown; onOpenFiles: LocalPickerProps['onFiles']; beforePickOpen?: LocalPickerProps['beforePick']; openPickerOptions?: LocalPickerProps['pickerOptions']; onOpenDocument?: (key: string) => unknown; documents?: readonly OpenDocumentEntry[]; onOpenMaterial?: (key: string, id: ValidatedProject['strategy']['sequences'][number]['id']) => unknown; onMaterialContextMenu?: (position: { left: number; top: number }, key: string, id: ValidatedProject['strategy']['sequences'][number]['id'], name: string) => unknown; onDocumentContextMenu?: (position: { left: number; top: number }, key: string) => unknown; onClearReveal?: () => void; rootState?: BrowserRootsState; progressSource?: LibraryProgressSource; onSearchLibrary?: () => unknown; onSearchRoot: (rootId: string, folder?: string) => unknown; onReauthorize?: (rootId: string) => Promise<unknown>; onWriteRootMarker?: (rootId: string) => Promise<unknown>; onRemoveRoot?: (rootId: string) => Promise<unknown>; onReindex?: (rootId: string) => Promise<unknown>; onRootChanges?: (rootId: string, changes: readonly DirectoryChange[]) => Promise<unknown>; onEntryMoved?: (rootId: string, oldPath: string, newPath: string) => Promise<unknown>; onAttachRoot?: () => Promise<unknown>; onRenameRoot?: (rootId: string) => Promise<unknown>; onActivateRoot?: (rootId: string) => void; onRootReadError?: (rootId: string, cause: unknown) => Promise<unknown>; disabled?: boolean };
type MenuEntry = Omit<DirectoryTreeEntry, 'parent'> & { parent?: FileSystemDirectoryHandle; rootId?: string };
type MovableHandle = FileSystemHandle & { move?: (destination: FileSystemDirectoryHandle, name?: string) => Promise<void> };
const isMovable = (handle: FileSystemHandle): handle is MovableHandle => typeof (handle as MovableHandle).move === 'function';

type DirectoryObserver = { observe: (directory: FileSystemDirectoryHandle, options: { recursive: boolean }) => Promise<void> | void; disconnect: () => void };
type ObserverWindow = Window & { FileSystemObserver?: new (callback: (records: DirectoryChange[]) => void) => DirectoryObserver };

const pickerInputProps: NonNullable<LocalPickerProps['inputProps']> & { 'data-testid': string } = { 'data-testid': 'files-browse-input' };
const treeEntrySx = { width: '100%', minHeight: 32, px: 1.25, py: 0.5, gap: 0.75, textAlign: 'left', fontSize: 13, borderRadius: 0.75 } satisfies SxProps<Theme>;

// Hardcoded while the folder sidebar is the only automatic consumer; refine once real folders demand different values.
export const FOLDER_AUTO_REFRESH = Object.freeze({ debounceMs: 300, pollMs: 5000, maxEntries: DIRECTORY_MAX_ENTRIES });

function listingSignature({ entries, excluded }: Awaited<ReturnType<typeof entriesOf>>) {
  return [...entries.map(({ name, handle }) => `${handle.kind}:${name}`), ...excluded.map(name => `excluded:${name}`)].join('\n');
}

// A change record names the changed entry; the tree renders its containing directory.
function parentDirectory(components: string[] | undefined) {
  if (!Array.isArray(components) || components.length === 0) return null;
  return components.slice(0, -1).map(part => `${part}/`).join('');
}


function useFolderAutoRefresh(directory: FileSystemDirectoryHandle | null, onChanges?: (records: DirectoryChange[]) => void, onReadFailure?: (cause: unknown) => void, generation = 0) {
  const { excludedDirectoryNames } = useContext(BrowserFileContext);
  const onChangesRef = useRef(onChanges);
  onChangesRef.current = onChanges;
  const readFailureRef = useRef(onReadFailure);
  readFailureRef.current = onReadFailure;
  const readFailed = useCallback((cause: unknown) => readFailureRef.current?.(cause), []);
  const observerWindow: ObserverWindow = window;
  const [versions, setVersions] = useState<Partial<Record<string, number>>>({});
  const [source, setSource] = useState(() => (typeof observerWindow.FileSystemObserver === 'function' ? 'observer' : 'polling'));
  useEffect(() => { setSource(typeof observerWindow.FileSystemObserver === 'function' ? 'observer' : 'polling'); }, [generation, observerWindow.FileSystemObserver]);
  const directoriesRef = useRef(new Map<string, FileSystemDirectoryHandle>());
  const pausedRef = useRef(new Set<string>());
  const snapshotsRef = useRef(new Map<string, string>());
  const pendingRef = useRef(new Set<string>());
  const recordsRef = useRef<DirectoryChange[]>([]);

  const bump = useCallback((paths: Iterable<string | null>) => {
    const unique = [...new Set(paths)].filter(path => path !== null);
    if (unique.length === 0) return;
    setVersions(previous => {
      const next = { ...previous };
      for (const path of unique) next[path] = (next[path] ?? 0) + 1;
      return next;
    });
  }, []);

  // Every mounted branch owns one visible directory listing; collapsed branches unregister on unmount.
  const registerDirectory = useCallback((path: string, handle: FileSystemDirectoryHandle) => {
    directoriesRef.current.set(path, handle);
    return () => {
      if (directoriesRef.current.get(path) === handle) directoriesRef.current.delete(path);
    };
  }, []);

  const reportListing = useCallback((path: string, listing: Awaited<ReturnType<typeof entriesOf>>) => {
    snapshotsRef.current.set(path, listingSignature(listing));
  }, []);

  const setAutoRefresh = useCallback((path: string, enabled: boolean) => {
    if (enabled) pausedRef.current.delete(path);
    else pausedRef.current.add(path);
  }, []);

  useEffect(() => {
    pendingRef.current.clear(); recordsRef.current = [];
    if (!directory || source !== 'observer' || typeof observerWindow.FileSystemObserver !== 'function') return undefined;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const flush = () => {
      timer = null;
      if (disposed) return;
      const paths = [...pendingRef.current];
      pendingRef.current.clear();
      bump(paths);
      const records = recordsRef.current.splice(0);
      if (records.length) onChangesRef.current?.(records);
    };
    const fallBackToPolling = () => {
      if (disposed) return;
      disposed = true;
      setSource('polling');
    };
    let observer: DirectoryObserver;
    try {
      observer = new observerWindow.FileSystemObserver(records => {
        if (disposed) return;
        if (!Array.isArray(records) || records.some(record => !record || (record.type !== 'appeared' && record.type !== 'disappeared' && record.type !== 'moved' && record.type !== 'modified'))) {
          fallBackToPolling();
          return;
        }
        recordsRef.current.push(...records);
        for (const record of records) {
          if (record.type === 'modified') continue;
          for (const components of [record.relativePathComponents, record.relativePathMovedFrom]) {
            const path = parentDirectory(components);
            if (path !== null && !pausedRef.current.has(path)) pendingRef.current.add(path);
          }
        }
        if ((pendingRef.current.size > 0 || recordsRef.current.length > 0) && timer === null) timer = setTimeout(flush, FOLDER_AUTO_REFRESH.debounceMs);
      });
    } catch {
      fallBackToPolling();
      return undefined;
    }
    try {
      const observed = observer.observe(directory, { recursive: true });
      if (observed && typeof observed.catch === 'function') observed.catch(fallBackToPolling);
    } catch {
      fallBackToPolling();
    }
    return () => {
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      try { observer.disconnect(); } catch { /* An errored observation may already be closed. */ }
    };
  }, [directory, source, bump, observerWindow.FileSystemObserver, generation]);

  useEffect(() => {
    if (!directory || source !== 'polling') return undefined;
    let disposed = false;
    const poll = async () => {
      if (disposed || document.hidden) return;
      const changed: string[] = [];
      for (const [path, handle] of [...directoriesRef.current]) {
        if (pausedRef.current.has(path)) continue;
        let entries;
        try { entries = await entriesOf(handle, excludedDirectoryNames); } catch {
          // Re-read through the visible branch so permission/read failures are shown.
          snapshotsRef.current.delete(path); changed.push(path); continue;
        }
        const signature = listingSignature(entries);
        if (snapshotsRef.current.get(path) !== signature) {
          snapshotsRef.current.set(path, signature);
          changed.push(path);
        }
      }
      if (!disposed && changed.length > 0) bump(changed);
    };
    const interval = setInterval(poll, FOLDER_AUTO_REFRESH.pollMs);
    const onVisibilityChange = () => { if (!document.hidden) poll(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [directory, source, bump, excludedDirectoryNames]);

  return useMemo(() => ({ versions, registerDirectory, reportListing, setAutoRefresh, readFailed }), [versions, registerDirectory, reportListing, setAutoRefresh, readFailed]);
}

type RootGroupProps = {
  root: BrowserRootsState['roots'][number]; access?: BrowserRootsState['access'][string]; progress?: BrowserRootsState['progress'][string]; progressSource?: LibraryProgressSource; coverage?: BrowserRootsState['coverage'][number]; focus?: number; reveal?: { path: string; sequence: number };
  disabled: boolean; stickyLevels: number; onOpenFile: SidebarProps['onOpenFile']; onEntryContextMenu: (position: { left: number; top: number }, entry: MenuEntry) => void;
  onDragStartEntry: (rootId: string, entry: MenuEntry, event: React.DragEvent) => void;
  dropState: (rootId: string, path: string) => 'allowed' | 'forbidden' | undefined;
  hoverDrag: (rootId: string, path: string | null) => void;
  isDropHovered: (path: string) => boolean;
  onDragEnd: () => void;
  onDropFolder: (rootId: string, destination: MenuEntry & { handle: FileSystemDirectoryHandle }) => void;
  isFileSupported?: (name: string) => boolean; onReauthorize: SidebarProps['onReauthorize']; onWriteMarker: SidebarProps['onWriteRootMarker']; onRemove: SidebarProps['onRemoveRoot']; onReindex: SidebarProps['onReindex']; onChanges: SidebarProps['onRootChanges']; onSearch: SidebarProps['onSearchRoot']; onRename: SidebarProps['onRenameRoot']; onActivate: SidebarProps['onActivateRoot']; onReadError: SidebarProps['onRootReadError']; reportError: (cause: unknown) => void;
};
function RootIndexFailureDetails({ failures }: { failures: BrowserRootsState['coverage'][number]['failed'] }) {
  if (!failures.length) return null;
  return <Box sx={{ textAlign: 'left' }}>
    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', maxHeight: 240, overflow: 'auto', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 1 }}>
      {failures.map(file => <li key={file.relPath}>
        <Typography variant="caption" component="span" title={file.relPath} sx={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{file.relPath}</Typography>
        <Typography variant="caption" component="span" color="text.secondary" sx={{ display: 'block', overflowWrap: 'anywhere' }}>{file.code === 'INVALID_PROJECT_ARCHIVE' || file.code === 'INVALID_ARCHIVE_INPUT' ? t('collab:library.roots.invalidFile') : errorDisplayMessage({ code: file.code, params: { name: file.relPath } })}</Typography>
      </li>)}
    </Box>
  </Box>;
}

function RootScanProgress({ rootId, source, fallback }: { rootId: string; source?: LibraryProgressSource; fallback?: BrowserRootsState['progress'][string] }) {
  const progress = useRootProgress(rootId, source, fallback);
  return <LoadingState variant="inline" layout="inline" align="start" label={t(progress?.phase === 'walking' ? 'collab:library.roots.scanning' : progress?.total ? 'collab:library.roots.indexing' : 'collab:library.roots.updating', { completed: progress?.completed, total: progress?.total })} slowLabel={progress?.phase === 'walking' || progress?.total ? undefined : t('collab:library.roots.updatingSlow')} />;
}

function RootGroup({ root, access, progress: fallbackProgress, progressSource, coverage: fallbackCoverage, focus, reveal, disabled, stickyLevels, onOpenFile, onEntryContextMenu, onDragStartEntry, dropState, hoverDrag, isDropHovered, onDragEnd, onDropFolder, isFileSupported, onReauthorize, onWriteMarker, onRemove, onReindex, onChanges, onSearch, onRename, onActivate, onReadError, reportError }: RootGroupProps) {
  const { excludedDirectoryNames } = useContext(BrowserFileContext);
  const coverage = useRootCoverage(root.rootId, progressSource, fallbackCoverage);
  const previouslyIndexed = !!(coverage?.lastCompleteWalkAt || coverage?.indexed);
  const progress = useRootProgressStatus(root.rootId, progressSource, fallbackProgress, previouslyIndexed);
  const [expanded, setExpanded] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [showFailures, setShowFailures] = useState(false);
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const heading = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!expanded) heading.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [expanded]);
  const openFile = useLatestCallback(onOpenFile);
  const entryMenu = useLatestCallback(onEntryContextMenu);
  const revealPath = reveal?.path, revealSequence = reveal?.sequence;
  const stableReveal = useMemo(() => revealPath !== undefined && revealSequence !== undefined ? { path: revealPath, sequence: revealSequence } : undefined, [revealPath, revealSequence]);
  const directory = access?.permission === 'granted' ? access.handle : null;
  const watch = useFolderAutoRefresh(directory, records => { void onChanges?.(root.rootId, records).catch(reportError); }, cause => { void onReadError?.(root.rootId, cause).catch(reportError); }, access?.generation);
  useEffect(() => {
    if (focus !== undefined) { setExpanded(true); heading.current?.focus(); heading.current?.scrollIntoView?.({ block: 'nearest' }); }
  }, [focus]);
  const dropTarget: DirectoryTreeDropTarget = {
    dropState: path => dropState(root.rootId, path),
    isDropHovered,
    onDragOver: path => hoverDrag(root.rootId, path),
    onDragLeave: () => hoverDrag(root.rootId, null),
  };
  const dragMeta: NonNullable<React.ComponentProps<typeof DirectoryBranch>['drag']> = {
    ...dropTarget,
    onDragStart: (entry, event) => onDragStartEntry(root.rootId, { ...entry, rootId: root.rootId }, event),
    onDragEnd: () => onDragEnd(),
    onDrop: entry => onDropFolder(root.rootId, { ...entry, handle: entry.handle as FileSystemDirectoryHandle, rootId: root.rootId }),
  };
  const run = (action: (() => Promise<unknown> | undefined)) => { onActivate?.(root.rootId); setMenu(null); void action()?.catch(reportError); };
  const refreshRoot = () => { setRefresh(value => value + 1); run(() => onReindex?.(root.rootId)); };
  const busy = progress?.phase === 'walking' || progress?.phase === 'uploading';
  const showProgress = busy && (!previouslyIndexed || progress?.phase === 'uploading' && progress.total > 0);
  const failures = coverage?.failed ?? [];
  // Persisted failures come from the worker's parser. Retrying the same bytes cannot repair them.
  const fileError = progress?.errorCode && failures.some(file => file.code === progress.errorCode);
  const operationError = progress?.phase === 'failed' && !fileError ? progress.error : undefined;
  const failureMessage = operationError || (failures.length ? t('collab:library.roots.filesFailed', { count: failures.length }) : undefined);
  const [seenAnomalies, setSeenAnomalies] = useBrowserPreference('seenLibraryAnomalies');
  const anomalyPrefix = JSON.stringify(root.rootId) + ':';
  const anomalyKeys = failures.map(file => anomalyPrefix + JSON.stringify(['file', file.relPath, file.code]));
  if (operationError) anomalyKeys.push(anomalyPrefix + JSON.stringify(['operation', progress?.errorCode ?? operationError]));
  const anomalySignature = JSON.stringify(anomalyKeys.sort());
  const hasUnseenAnomalies = anomalyKeys.some(key => !seenAnomalies.includes(key));
  useEffect(() => {
    const currentKeys: string[] = JSON.parse(anomalySignature);
    setSeenAnomalies(previous => {
      // Coverage may not have arrived after a reload; do not forget persisted file failures then.
      const retained = coverage ? previous.filter(key => !key.startsWith(anomalyPrefix) || currentKeys.includes(key)) : previous;
      // Keep resolved/removed roots from accumulating indefinitely across workspaces.
      return [...new Set(menu || showFailures ? [...retained, ...currentKeys] : retained)].slice(-1000);
    });
  }, [anomalyPrefix, anomalySignature, coverage, menu, showFailures, setSeenAnomalies]);
  const failureLabel = failures.length ? t('collab:library.roots.filesFailed', { count: failures.length }) : t('collab:library.roots.indexFailed');
  const actionsLabel = t(failures.length ? 'collab:library.roots.actionsWithFailures' : operationError ? 'collab:library.roots.actionsWithError' : 'collab:library.roots.actions', { name: root.label, count: failures.length });
  const searchHint = disabled ? t('collab:workbenchContext.busy') : t('collab:folderSidebar.searchFolder');
  useEffect(() => { if (!busy && !failureMessage) setShowFailures(false); }, [busy, failureMessage]);
  const coverageLabel = coverage?.status === 'ready' ? t('collab:library.search.ready')
    : coverage?.status === 'indexing' ? t('collab:library.search.indexing', { indexed: coverage.indexed, total: coverage.total })
      : t('collab:library.search.absent');
  const search = () => { setMenu(null); onActivate?.(root.rootId); onSearch(root.rootId); };
  return <section aria-label={root.label}>
    <Box className="workbench-folder-root-heading" sx={{ display: 'flex', alignItems: 'center', minHeight: 'var(--workbench-folder-row-height, 32px)', minWidth: 0 }}
      {...(directory ? dropTargetProps(dropTarget, '', () => onDropFolder(root.rootId, { name: root.label, handle: directory, parent: directory, path: '', supported: true, expanded, toggle: () => {}, refresh: () => setRefresh(value => value + 1), refreshParent: () => {}, rootId: root.rootId })) : undefined)}
      onContextMenu={event => { event.preventDefault(); if (!disabled) setMenu({ left: event.clientX, top: event.clientY }); }}>
      <ListItemButton ref={heading} component="button" sx={{ ...treeEntrySx, flex: 1, minWidth: 0, pr: 0 }} aria-expanded={expanded} aria-label={t(expanded ? 'collab:library.roots.collapse' : 'collab:library.roots.expand', { name: root.label })}
        onClick={() => { onActivate?.(root.rootId); setExpanded(value => !value); }} onKeyDown={event => {
          if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) { event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect(); setMenu({ left: rect.left, top: rect.bottom }); }
        }}>
        {expanded ? <ExpandMore sx={{ fontSize: 20 }} /> : <ChevronRight sx={{ fontSize: 20 }} />}<EntityTypeIcon type="folder" />
        <Typography component="span" fontWeight={600} variant="body2" noWrap title={root.label} sx={{ minWidth: 0, flex: 1 }}>{root.label}</Typography>
      </ListItemButton>
      <Box sx={{ display: 'flex', flexShrink: 0 }}>
        {!root.ephemeral && <Tooltip title={t('collab:library.roots.reindex')}><span><IconButton data-testid="folder-refresh" size="small" aria-label={t('collab:library.roots.reindex')} disabled={disabled || busy || !directory} onClick={refreshRoot}><Refresh fontSize="small" /></IconButton></span></Tooltip>}
        {!root.ephemeral && <Tooltip title={searchHint}><span><IconButton size="small" aria-label={t('collab:folderSidebar.searchFolder')} disabled={disabled} onClick={search}><Search fontSize="small" /></IconButton></span></Tooltip>}
        <Tooltip title={actionsLabel}><span><IconButton size="small" aria-label={actionsLabel} disabled={disabled} onClick={event => { const rect = event.currentTarget.getBoundingClientRect(); setMenu({ left: rect.left, top: rect.bottom }); }}><MoreHoriz fontSize="small" />{hasUnseenAnomalies && <AttentionDot label={failureLabel} />}</IconButton></span></Tooltip>
      </Box>
    </Box>
    <Menu open={!!menu} anchorReference="anchorPosition" anchorPosition={menu ?? undefined} onClose={() => setMenu(null)}>
      {failureMessage && <MenuItem onClick={() => { setMenu(null); setShowFailures(true); }}>{failureLabel}</MenuItem>}
      {!root.ephemeral && <MenuItem disabled={disabled || busy || !directory} onClick={refreshRoot}>{t('collab:library.roots.reindex')}</MenuItem>}
      {!root.ephemeral && <MenuItem disabled={disabled} onClick={search}>{t('collab:folderSidebar.searchFolder')}</MenuItem>}
      <MenuItem disabled={disabled || !onRename} onClick={() => run(() => onRename?.(root.rootId))}>{t('collab:library.roots.rename')}</MenuItem>
      <MenuItem disabled={disabled} onClick={() => run(() => onRemove?.(root.rootId))}>{t('collab:library.roots.remove')}</MenuItem>
    </Menu>
    {root.ephemeral && <Box sx={{ ml: 7.75, mr: 1.25 }}>
      <Typography display="block" variant="caption" color="text.secondary">{t(access?.markerStatus === 'temporary' || access?.markerStatus === 'needs-write' ? 'collab:library.roots.temporary' : 'collab:library.roots.writeDenied')}</Typography>
      {directory && access?.markerStatus === 'needs-write' && <Button size="small" disabled={disabled} onClick={() => run(() => onWriteMarker?.(root.rootId))}>{t('collab:library.roots.writeMarker')}</Button>}
    </Box>}
    {expanded && <>
      {!directory && <Button size="small" disabled={disabled} onClick={() => run(() => onReauthorize?.(root.rootId))}>{t('collab:library.roots.reauthorize')}</Button>}
      {directory && <FolderWatchContext.Provider value={watch}><DirectoryBranch directory={directory} onOpenFile={openFile} onEntryContextMenu={entryMenu} disabled={disabled} refresh={refresh} isFileSupported={isFileSupported} reveal={stableReveal} stickyLevels={stickyLevels} excludedDirectoryNames={excludedDirectoryNames} drag={dragMeta} /></FolderWatchContext.Provider>}
    </>}
    {/* Match the tree's label column: inset, chevron, icon, and two gaps. */}
    {!root.ephemeral && <Box sx={{ minHeight: 32, ml: 7.75, mr: 1.25 }}>
      {showProgress
        ? <RootScanProgress rootId={root.rootId} source={progressSource} fallback={progress} />
        : !failureMessage && <Typography role="status" variant="caption" color="text.secondary" noWrap title={coverageLabel} sx={{ display: 'block', lineHeight: '32px' }}>{coverageLabel}</Typography>}
    </Box>}
    <WorkbenchDialog open={showFailures} title={failureLabel} onClose={() => setShowFailures(false)} contentSx={{ textAlign: 'left' }}
      actions={operationError && directory && !disabled && !busy ? <Button variant="contained" onClick={() => { setShowFailures(false); refreshRoot(); }}>{t('common:loadingState.retry')}</Button> : undefined}>
      <Typography variant="caption" color="text.secondary" noWrap title={root.label} sx={{ display: 'block', mb: 1 }}>{root.label}</Typography>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere', mb: 1 }}>{operationError || t('collab:library.roots.repairFiles')}</Typography>
      <RootIndexFailureDetails failures={failures} />
    </WorkbenchDialog>
  </section>;
}

// Documents share one row; only projects have an expandable material list.
function OpenDocumentGroup({ project, expanded, onToggle, disabled, onOpenDocument, onOpenMaterial, onMaterialContextMenu, onDocumentContextMenu }: Pick<SidebarProps, 'onOpenDocument' | 'onOpenMaterial' | 'onMaterialContextMenu' | 'onDocumentContextMenu'> & { project: OpenDocumentEntry; expanded: boolean; onToggle: () => void; disabled: boolean }) {
  const listId = useId();
  const contextMenu = onMaterialContextMenu;
  return <div className="workbench-project-group" data-active={project.active ? 'true' : undefined}>
    <div className="workbench-project-header" {...(onDocumentContextMenu ? contextMenuEvents(position => onDocumentContextMenu(position, project.key)) : {})}>
      {project.kind !== 'molecule' ? <IconButton size="small" aria-label={t(expanded ? 'collab:folderSidebar.collapseProject' : 'collab:folderSidebar.expandProject', { v1: project.name })} aria-expanded={expanded} aria-controls={listId} onClick={onToggle}>
        {expanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}
      </IconButton> : <Box sx={{ width: 28, flexShrink: 0 }} />}
      <ListItemButton component="button" sx={{ ...treeEntrySx, pl: 0 }} selected={project.active} disabled={disabled} title={project.name} onClick={() => onOpenDocument?.(project.key)}>
        <span className="workbench-entry-icon"><EntityTypeIcon type={project.kind === 'molecule' ? 'dna' : 'project'} circular={project.circular} /></span>
        <Typography component="span" variant="body2" noWrap fontWeight={600} sx={{ minWidth: 0, flex: 1 }}>{project.name}</Typography>
      </ListItemButton>
    </div>
    {expanded && <ul id={listId} className="workbench-file-tree workbench-project-materials">{project.materials.map(item => <li key={item.id}>
      <ListItemButton component="button" sx={treeEntrySx} disabled={disabled} {...(contextMenu ? contextMenuEvents(position => contextMenu(position, project.key, item.id, item.name || '')) : {})} onClick={() => onOpenMaterial?.(project.key, item.id)}>
        <span className="workbench-entry-icon"><EntityTypeIcon type="dna" circular={item.circular} /></span>
        <Typography component="span" variant="body2" noWrap sx={{ minWidth: 0, flex: 1 }}>{item.name}</Typography>
        <Typography component="small" variant="caption" color="text.secondary" sx={{ ml: 'auto', whiteSpace: 'nowrap', flexShrink: 0 }}>{item.length} bp</Typography>
      </ListItemButton>
    </li>)}</ul>}
  </div>;
}

export default function FolderSidebar({ beforeModifyEntry, onOpenFile, onOpenFiles, beforePickOpen, openPickerOptions, onOpenDocument, documents = [], onOpenMaterial, onMaterialContextMenu, onDocumentContextMenu, onClearReveal, rootState, progressSource, onSearchLibrary, onSearchRoot, onReauthorize, onWriteRootMarker, onRemoveRoot, onReindex, onRootChanges, onEntryMoved, onAttachRoot, onRenameRoot, onActivateRoot, onRootReadError, disabled = false }: SidebarProps) {
  useTranslation('collab');
  // Explicit user folds win; otherwise only the active project is expanded.
  const [expandedOverride, setExpandedOverride] = useState<Partial<Record<string, boolean>>>({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => { if (rootState?.notice) setNotice(rootState.notice); }, [rootState?.notice, rootState?.focusRoot?.sequence]);

  const scrollport = useRef<HTMLDivElement>(null);
  const [stickyLevels, setStickyLevels] = useState(0);
  useEffect(() => {
    const element = scrollport.current;
    if (!element) return;
    const rowHeight = Number.parseFloat(getComputedStyle(element).getPropertyValue('--workbench-folder-row-height'));
    if (!rowHeight) return;
    const update = () => {
      // Leave at least half of the scrollport for the actual listing.
      setStickyLevels(Math.max(0, Math.floor(element.clientHeight / (2 * rowHeight)) - 1));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const collapseSidebar = useContext(FileSidebarContext);
  const fileAccess = useContext(BrowserFileContext);
  const pendingSelection = fileAccess.pending;
  const isFileSupported = useCallback((name: string) => supportedFile(name, pendingSelection?.accept), [pendingSelection?.accept]);
  const { requestDecision, decisionDialog } = useDecisionDialog();
  const [menu, setMenu] = useState<{ position: { left: number; top: number }; entry: MenuEntry } | null>(null);
  const [nameDialog, setNameDialog] = useState<{ entry: MenuEntry; create: boolean } | null>(null);
  const [name, setName] = useState('');
  const [operationError, setOperationError] = useState('');
  const [operating, setOperating] = useState(false);
  const operatingRef = useRef(false);
  const setBusy = (next: boolean) => { operatingRef.current = next; setOperating(next); };
  // HTML5 drag-to-move within a root: the dragged entry lives in a reference (drop handlers read it
  // synchronously, so a drag that starts and ends within one frame still sees its source) and the
  // pointer's current target is state so exactly one folder highlights.
  const dragSourceRef = useRef<{ rootId: string; entry: MenuEntry } | null>(null);
  const [dragOver, setDragOver] = useState<{ rootId: string; path: string } | null>(null);
  // Moves whose reference record failed to persist queue in move order until they commit; new moves and
  // renames stay blocked while any entry waits, because the bridge records reference moves in write order.
  const [pendingRecords, setPendingRecords] = useState<readonly { rootId: string; oldPath: string; newPath: string; name: string }[]>([]);
  const dragCursor = useDragCursor();
  const openEntryMenu = (position: { left: number; top: number }, entry: MenuEntry) => {
    if (!disabled && !operating && !operatingRef.current) setMenu({ position, entry });
  };
  const runEntryAction = async (entry: MenuEntry, action: () => unknown) => {
    setMenu(null); setError(''); setBusy(true);
    try { await action(); }
    catch (cause) { setError(t('ui:directoryMenu.operationFailed', { name: entry.path || entry.name, reason: errorDisplayMessage(cause) })); }
    finally { setBusy(false); }
  };
  const askName = (entry: MenuEntry, create: boolean) => {
    setMenu(null); setOperationError(''); setName(create ? '' : entry.name); setNameDialog({ entry, create });
  };
  // Replay queued records in move order; drop each entry only when it commits, and stop ordering-safe
  // after the first failure. Missing onEntryMoved means nothing to record, so the queue clears like a move.
  const retryPendingRecords = async () => {
    setBusy(true);
    try {
      for (const queued of pendingRecords) {
        if (!onEntryMoved) { setPendingRecords([]); break; }
        try { await onEntryMoved(queued.rootId, queued.oldPath, queued.newPath); }
        catch (cause) { setError(t('collab:projectReferences.moveRecordFailed', { name: queued.name, reason: errorDisplayMessage(cause) })); break; }
        setPendingRecords(previous => previous[0] === queued ? previous.slice(1) : previous);
      }
    } finally { setBusy(false); }
  };
  // Shared rename and drag-to-folder move: relocate inside the root, then record the move for references.
  // destination is the target folder entry (undefined renames in place); newPath is the root-relative path after the move.
  const moveEntry = async (entry: MenuEntry, nextName: string, destination: (MenuEntry & { handle: FileSystemDirectoryHandle }) | undefined, newPath: string) => {
    const parent = destination?.handle ?? entry.parent;
    if (!parent) return;
    await beforeModifyEntry?.(entry.handle);
    const handle: MovableHandle = entry.handle;
    if (!handle.move) throw new Error(t('ui:directoryMenu.moveUnsupported'));
    const oldPath = entry.path.replace(/\/$/, '');
    if ((await entriesOf(parent, [])).entries.some(child => child.name === nextName)) throw new Error(t('ui:directoryMenu.nameExists'));
    await handle.move(parent, nextName);
    entry.refreshParent();
    destination?.refresh();
    const rootId = entry.rootId;
    if (!rootId || !onEntryMoved || newPath === oldPath) return;
    try { await onEntryMoved(rootId, oldPath, newPath); }
    catch (cause) { setPendingRecords(previous => [...previous, { rootId, oldPath, newPath, name: nextName }]); }
  };

  const clearDrag = () => { dragSourceRef.current = null; setDragOver(null); dragCursor.release(); };
  const startDrag = (rootId: string, entry: MenuEntry, event: React.DragEvent) => {
    if (disabled || operating || operatingRef.current || pendingRecords.length) { event.preventDefault(); return; }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', entry.path);
    dragSourceRef.current = { rootId, entry }; setDragOver(null);
    dragCursor.lock(event.currentTarget as HTMLElement, 'move');
  };
  const hoverDrag = (rootId: string, path: string | null) => setDragOver(previous => path === null ? null : previous?.rootId === rootId && previous.path === path ? previous : { rootId, path });
  // Drop validity: the dragged entry's own tree and current parent are never targets; other folders in the same root are.
  const dropStateFor = (rootId: string, path: string): 'allowed' | 'forbidden' | undefined => {
    const source = dragSourceRef.current;
    if (!source || source.rootId !== rootId) return undefined;
    if (path === source.entry.path || path.startsWith(source.entry.path + '/')) return 'forbidden';
    const sourceParent = source.entry.path.includes('/') ? source.entry.path.slice(0, source.entry.path.lastIndexOf('/')) : '';
    if (path === sourceParent) return 'forbidden';
    return 'allowed';
  };
  const dropIntoFolder = async (rootId: string, destination: MenuEntry & { handle: FileSystemDirectoryHandle }) => {
    const source = dragSourceRef.current;
    // Reuse the hover validity so a self/descendant/original-parent drop is inert: judge it before
    // clearDrag() nulls the live source, then clear and touch no file, exactly like the not-allowed cursor.
    const allowed = !!source && source.rootId === rootId && dropStateFor(rootId, destination.path) === 'allowed';
    clearDrag();
    if (!source || !allowed || disabled || operating || operatingRef.current || pendingRecords.length) return;
    const nextName = source.entry.name;
    const path = destination.path;
    // Hold operating from drop until onEntryMoved settles (or queues into pendingRecords),
    // preventing a second move or rename from racing ahead of an in-flight move record.
    setBusy(true);
    setMenu(null);
    setError('');
    try { await moveEntry(source.entry, nextName, destination, path === '' ? nextName : path + '/' + nextName); }
    catch (cause) { setError(t('ui:directoryMenu.operationFailed', { name: source.entry.path || source.entry.name, reason: errorDisplayMessage(cause) })); }
    finally { setBusy(false); }
  };
  const submitName = async () => {
    if (!nameDialog) return;
    const { entry, create } = nameDialog;
    const nextName = name.trim();
    if (!validEntryName(nextName)) { setOperationError(t('ui:directoryMenu.invalidName')); return; }
    if (!create && nextName === entry.name) { setNameDialog(null); return; }
    setBusy(true); setOperationError('');
    try {
      const parent = create && entry.handle.kind === 'directory' ? entry.handle : entry.parent;
      if (!parent) return;
      if (create) {
        if ((await entriesOf(parent, [])).entries.some(child => child.name === nextName)) throw new Error(t('ui:directoryMenu.nameExists'));
        await parent.getDirectoryHandle(nextName, { create: true });
        entry.refresh();
      } else {
        const oldPath = entry.path.replace(/\/$/, '');
        const newPath = oldPath.slice(0, oldPath.lastIndexOf('/') + 1) + nextName;
        await moveEntry(entry, nextName, undefined, newPath);
      }
      setNameDialog(null);
    } catch (cause) { setOperationError(t('ui:directoryMenu.operationFailed', { name: entry.path || entry.name, reason: errorDisplayMessage(cause) })); }
    finally { setBusy(false); }
  };
  const deleteEntry = (entry: MenuEntry) => runEntryAction(entry, async () => {
    if (!entry.parent) return;
    await beforeModifyEntry?.(entry.handle);
    const choice = await requestDecision({
      title: t('ui:directoryMenu.deleteTitle', { name: entry.name }),
      message: t(entry.handle.kind === 'directory' ? 'ui:directoryMenu.deleteDirectoryMessage' : 'ui:directoryMenu.deleteFileMessage'),
      options: [{ value: 'cancel', label: t('ui:cancel') }, { value: 'delete', label: t('ui:directoryMenu.delete'), destructive: true, primary: true }],
    });
    if (choice !== 'delete') return;
    await beforeModifyEntry?.(entry.handle);
    await entry.parent.removeEntry(entry.name, { recursive: entry.handle.kind === 'directory' });
    entry.refreshParent();
  });
  const openFile = async (handle: FileSystemFileHandle, path: string, parentDirectory: FileSystemDirectoryHandle, rootId?: string) => {
    setError('');
    try {
      if (fileAccess.pending) {
        const pending = fileAccess.pending;
        const file = await handle.getFile();
        await pending.onFiles([file], [{ handle, file }]);
        fileAccess.cancelSelection();
      } else await onOpenFile(handle, path, parentDirectory);
    }
    catch (cause) { if (rootId) await onRootReadError?.(rootId, cause); if (!(cause && typeof cause === 'object' && 'name' in cause && cause.name === 'AbortError')) setError(errorDisplayMessage(cause)); }
  };
  const clearReveal = (event: React.SyntheticEvent<HTMLElement>) => {
    if (!(event.target instanceof Element && event.target.closest('[aria-current="true"]'))) onClearReveal?.();
  };
  return <aside className="workbench-folder-sidebar" aria-label={t('collab:folderSidebar.label')} onPointerDownCapture={clearReveal} onClickCapture={clearReveal}>
      <div className="workbench-sidebar-heading"><Typography component="h2" fontWeight={600}>{t('collab:folderSidebar.localFiles')}</Typography><Box sx={{ display: 'flex', alignItems: 'center', ml: 'auto' }}>
        {onSearchLibrary && <Tooltip title={t('collab:folderSidebar.searchLibrary')}><IconButton size="small" aria-label={t('collab:folderSidebar.searchLibrary')} onClick={onSearchLibrary}><Search fontSize="small" /></IconButton></Tooltip>}
        {!!rootState?.roots.length && <Tooltip title={t('collab:library.roots.attach')}><span><IconButton size="small" aria-label={t('collab:library.roots.attach')} disabled={disabled || !window.showDirectoryPicker} onClick={() => { void (onAttachRoot?.() ?? fileAccess.chooseDirectory?.())?.catch(cause => setError(errorDisplayMessage(cause))); }}><Add fontSize="small" /></IconButton></span></Tooltip>}
        {collapseSidebar && <Tooltip title={t('common:collapseResources')}><IconButton size="small" aria-label={t('common:collapseResources')} aria-expanded={true} aria-controls="workbench-resources" onClick={collapseSidebar}><ChevronLeft fontSize="small" /></IconButton></Tooltip>}</Box></div>
    <div className="workbench-folder-scrollport" ref={scrollport}>
      {fileAccess.pending && <Alert severity="info" action={<Button variant="text" sx={{ whiteSpace: 'nowrap', minWidth: 'auto', px: .5 }} onClick={fileAccess.cancelSelection}>{t('ui:cancel')}</Button>}>{t('ui:localFilePicker.pending', { id: fileAccess.pending.sourceId, name: fileAccess.pending.name })}</Alert>}
      {!rootState?.roots.length && <>
        {!window.showDirectoryPicker && <Typography variant="caption">{t('collab:folderSidebar.unsupportedBrowser')}</Typography>}
        <Button variant="contained" size="small" disabled={disabled || !window.showDirectoryPicker} onClick={() => { void (onAttachRoot?.() ?? fileAccess.chooseDirectory?.())?.catch(cause => setError(errorDisplayMessage(cause))); }}>{t('collab:library.roots.attach')}</Button>
        <LocalFilePicker presentation="file" label={t('collab:folderSidebar.openDna')} accept={fileAccess.pending?.accept || DOCUMENT_FILE_ACCEPT} multiple={!fileAccess.pending} disabled={disabled}
          onFiles={fileAccess.pending?.onFiles || onOpenFiles} beforePick={fileAccess.pending ? undefined : beforePickOpen} pickerOptions={openPickerOptions} inputProps={pickerInputProps} />
      </>}
      {rootState?.roots.map(root => <RootGroup key={root.rootId} root={root} access={rootState.access[root.rootId]} progress={rootState.progress[root.rootId]} progressSource={progressSource} coverage={rootState.coverage.find(coverage => coverage.rootId === root.rootId)} disabled={disabled || operating} stickyLevels={stickyLevels}
        onOpenFile={(handle, path, parent) => { onActivateRoot?.(root.rootId); return openFile(handle, path, parent, root.rootId); }} onEntryContextMenu={(position, entry) => openEntryMenu(position, { ...entry, rootId: root.rootId })} onDragStartEntry={startDrag} dropState={dropStateFor} hoverDrag={hoverDrag} isDropHovered={path => dragOver?.rootId === root.rootId && dragOver.path === path} onDragEnd={clearDrag} onDropFolder={dropIntoFolder} isFileSupported={isFileSupported}
        reveal={rootState.focusRoot?.rootId === root.rootId && rootState.focusRoot.relPath ? { path: rootState.focusRoot.relPath, sequence: rootState.focusRoot.sequence } : undefined} focus={rootState.focusRoot?.rootId === root.rootId ? rootState.focusRoot.sequence : undefined} onRename={onRenameRoot} onActivate={onActivateRoot} onReadError={onRootReadError} onReauthorize={onReauthorize} onWriteMarker={onWriteRootMarker} onRemove={onRemoveRoot} onReindex={onReindex} onChanges={onRootChanges} onSearch={onSearchRoot} reportError={cause => setError(errorDisplayMessage(cause))} />)}
      <Snackbar open={!!notice} autoHideDuration={6000} onClose={() => setNotice(null)}><Alert severity="info" onClose={() => setNotice(null)}>{notice}</Alert></Snackbar>
      {pendingRecords.length > 0 && <Alert data-testid="folder-move-record-pending" severity="warning" action={<Button data-testid="folder-move-record-retry" color="inherit" size="small" disabled={operating} onClick={() => void retryPendingRecords()}>{t('collab:projectReferences.retryRecord')}</Button>}>{t('collab:projectReferences.moveRecordPending', { count: pendingRecords.length, name: pendingRecords[0].name })}</Alert>}
      {error && <Alert data-testid="folder-operation-error" severity="error" onClose={() => setError('')}>{error}</Alert>}
      <Menu open={!!menu && !disabled && !operating} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu?.position}>
        {menu && (() => {
          const { entry } = menu;
          const handle = entry.handle, rootId = entry.rootId;
          return [
            handle.kind === 'file' && <MenuItem key="open" disabled={!entry.supported} onClick={() => { setMenu(null); if (entry.parent) void openFile(handle, entry.path, entry.parent); }}>{t('ui:localFilePicker.openFile')}</MenuItem>,
            handle.kind === 'file' && <MenuItem key="copyName" onClick={() => void runEntryAction(entry, () => navigator.clipboard.writeText(entry.name))}>{t('ui:directoryMenu.copyName')}</MenuItem>,
            handle.kind === 'directory' && entry.parent && <MenuItem key="toggle" onClick={() => { setMenu(null); entry.toggle(); }}>{t(entry.expanded ? 'ui:directoryMenu.collapse' : 'ui:directoryMenu.expand')}</MenuItem>,
            handle.kind === 'directory' && rootState?.roots.some(root => root.rootId === rootId && !root.ephemeral) && rootId && <MenuItem key="search" onClick={() => { setMenu(null); onSearchRoot(rootId, entry.path.replace(/\/$/, '') || undefined); }}>{t('collab:folderSidebar.searchFolder')}</MenuItem>,
            handle.kind === 'directory' && <MenuItem key="refresh" onClick={() => { setMenu(null); entry.refresh(); }}>{t('collab:folderSidebar.refresh')}</MenuItem>,
            handle.kind === 'directory' && <MenuItem key="create" onClick={() => askName(entry, true)}>{t('ui:directoryMenu.newFolder')}</MenuItem>,
            <MenuItem key="path" onClick={() => void runEntryAction(entry, () => navigator.clipboard.writeText(entry.path || '.'))}>{t('ui:directoryMenu.copyPath')}</MenuItem>,
            entry.parent && <Tooltip key="rename" title={pendingRecords.length ? t('collab:projectReferences.moveRecordBlocked') : isMovable(handle) ? '' : t('ui:directoryMenu.renameUnsupported')}><span><MenuItem disabled={pendingRecords.length > 0 || !isMovable(handle)} onClick={() => askName(entry, false)}>{t('ui:directoryMenu.rename')}</MenuItem></span></Tooltip>,
            entry.parent && <MenuItem key="delete" sx={{ color: 'error.main' }} onClick={() => void deleteEntry(entry)}>{t('ui:directoryMenu.delete')}</MenuItem>,
          ];
        })()}
      </Menu>
      <WorkbenchDialog open={!!nameDialog} onClose={() => setNameDialog(null)} closeDisabled={operating} hideCloseButton closeOnBackdrop fullWidth={false}
        title={t(nameDialog?.create ? 'ui:directoryMenu.newFolder' : 'ui:directoryMenu.rename')}
        PaperProps={{ component: 'form', onSubmit: (event: React.FormEvent) => { event.preventDefault(); void submitName(); } }}
        actions={<><Button disabled={operating} onClick={() => setNameDialog(null)}>{t('ui:cancel')}</Button><Button variant="contained" type="submit" disabled={operating}>{t(nameDialog?.create ? 'ui:directoryMenu.create' : 'ui:directoryMenu.rename')}</Button></>}>
        <TextField autoFocus fullWidth margin="dense" label={t('ui:directoryMenu.name')} value={name} disabled={operating} onChange={event => setName(event.target.value)} />
        {operationError && <Alert severity="error">{operationError}</Alert>}
      </WorkbenchDialog>
      {decisionDialog}
      {documents.length > 0 && <section className="workbench-sidebar-projects" aria-label={t('collab:documentMenu.openDocuments')}>
        <div className="workbench-sidebar-heading"><Typography component="h2" fontWeight={600}>{t('collab:documentMenu.openDocuments')}</Typography></div>
        {documents.map(project => {
          const expanded = expandedOverride[project.key] ?? project.active;
          return <OpenDocumentGroup key={project.key} project={project} expanded={expanded} disabled={disabled}
            onToggle={() => setExpandedOverride(previous => ({ ...previous, [project.key]: !expanded }))}
            onOpenDocument={onOpenDocument} onOpenMaterial={onOpenMaterial} onMaterialContextMenu={onMaterialContextMenu} onDocumentContextMenu={onDocumentContextMenu} />;
        })}
      </section>}
    </div>
  </aside>;
}
