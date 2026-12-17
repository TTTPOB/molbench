import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, ListItemButton, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import Check from '@mui/icons-material/Check';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import EntityTypeIcon from './EntityTypeIcon';
import CompactName from './CompactName';
import { errorDisplayMessage, t, useTranslation } from '@molbench/i18n';
import { supportedFile, DIRECTORY_MAX_ENTRIES } from '@molbench/utils/browserDirectory';
import LoadingState from './LoadingState';
import { DirectoryPagination } from './directory/DirectoryPagination';
import { createDirectoryListingReader, type DirectoryListing } from './directory/directoryListing';

export { createDirectoryListingReader };
interface FolderWatch {
  versions: Partial<Record<string, number>>;
  readFailed?: (cause: unknown) => void;
  registerDirectory: (path: string, handle: FileSystemDirectoryHandle) => () => void;
  reportListing: (path: string, signature: string) => void;
  setAutoRefresh: (path: string, enabled: boolean) => void;
}
export const FolderWatchContext = createContext<FolderWatch | null>(null);
export interface DirectoryTreeDropTarget {
  dropState: (path: string) => 'allowed' | 'forbidden' | undefined;
  /** True only for the folder currently under the pointer, so exactly one target highlights. */
  isDropHovered: (path: string) => boolean;
  onDragOver: (path: string) => void;
  onDragLeave: (path: string) => void;
}
/** HTML5 drag/drop bindings for one folder row; the sidebar root heading reuses the same set so every legal
 * drop target highlights identically. */
export const dropTargetProps = (target: DirectoryTreeDropTarget, path: string, onDrop: (event: React.DragEvent) => void) => ({
  'data-drop-state': target.dropState(path),
  'data-drop-hover': target.isDropHovered(path) ? 'true' : undefined,
  onDragOver: (event: React.DragEvent) => {
    const state = target.dropState(path);
    if (state === undefined) return;
    event.preventDefault();
    if (state === 'allowed') event.dataTransfer.dropEffect = 'move';
    // Track every same-root target under the pointer, forbidden ones included, so the highlight and the
    // not-allowed cursor stay on the row the pointer actually occupies.
    target.onDragOver(path);
  },
  onDragLeave: () => target.onDragLeave(path),
  onDrop: (event: React.DragEvent) => { event.preventDefault(); onDrop(event); },
});
export interface DirectoryTreeEntry {
  name: string;
  handle: FileSystemFileHandle | FileSystemDirectoryHandle;
  parent: FileSystemDirectoryHandle;
  path: string;
  supported: boolean;
  expanded: boolean;
  toggle: () => void;
  refresh: () => void;
  refreshParent: () => void;
}
interface DirectoryBranchProps {
  directory: FileSystemDirectoryHandle;
  path?: string;
  onOpenFile: (handle: FileSystemFileHandle, path: string, directory: FileSystemDirectoryHandle) => unknown;
  onSelectDirectory?: (handle: FileSystemDirectoryHandle, path: string) => void;
  selectedDirectory?: FileSystemDirectoryHandle;
  selectedFilePaths?: ReadonlySet<string>;
  onEntryContextMenu?: (position: { left: number; top: number }, entry: DirectoryTreeEntry) => void;
  disabled?: boolean;
  refresh?: number;
  isFileSupported?: typeof supportedFile;
  hideUnsupported?: boolean;
  excludedDirectoryNames: readonly string[];
  actionLabel?: string;
  reveal?: { path: string; sequence: number };
  stickyLevels?: number;
  /** Optional HTML5 drag metadata; only a host that can move entries passes it. */
  drag?: DirectoryTreeDropTarget & {
    isDragging?: () => boolean;
    onDragStart: (entry: DirectoryTreeEntry, event: React.DragEvent) => void;
    /** Fires on the dragged element when the drag ends, including Escape and drops outside any target. */
    onDragEnd: () => void;
    onDrop: (entry: DirectoryTreeEntry) => void;
  };
}
const treeIconWidth = 16;
const treeEntrySx = { width: '100%', minWidth: 0, minHeight: 32, px: .5, py: .5, gap: .5, textAlign: 'left', fontSize: 13, borderRadius: .75, '& .MuiSvgIcon-root': { flexShrink: 0, fontSize: treeIconWidth } } satisfies SxProps<Theme>;
const pageSize = 60;
const emptyEntries: DirectoryListing['entries'] = [];

export const DirectoryBranch = React.memo(function DirectoryBranchView({ directory, path = '', onOpenFile, onSelectDirectory, selectedDirectory, selectedFilePaths, onEntryContextMenu, disabled, refresh, isFileSupported = supportedFile, hideUnsupported = false, excludedDirectoryNames, actionLabel = t('ui:localFilePicker.openFile'), reveal, stickyLevels, drag }: DirectoryBranchProps) {
  useTranslation('ui');
  const watch = useContext(FolderWatchContext);
  const [result, setResult] = useState<{ directory: FileSystemDirectoryHandle; listing: DirectoryListing }>();
  const listing = result?.directory === directory ? result.listing : undefined;
  const reader = useMemo(createDirectoryListingReader, []);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [childRefresh, setChildRefresh] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState(0);
  const focusedName = useRef<string>();
  const [draggedName, setDraggedName] = useState<string>();
  const pageButtons = useRef(new Map<number, HTMLButtonElement>());
  const pagination = useRef<HTMLLIElement>(null);
  const pageFocus = useRef<-1 | 1>();
  const revealedRow = useRef<HTMLButtonElement | null>(null);
  const revealed = useRef<number>();
  const scrolled = useRef<number>();
  const collapsedRow = useRef<HTMLButtonElement>();
  const version = watch?.versions[path] ?? 0;
  const registerDirectory = watch?.registerDirectory;
  const reportListing = watch?.reportListing;
  const setAutoRefresh = watch?.setAutoRefresh;
  const readFailed = watch?.readFailed;
  useEffect(() => registerDirectory?.(path, directory), [registerDirectory, path, directory]);
  useEffect(() => () => reader.dispose(), [reader]);
  useEffect(() => {
    const controller = new AbortController();
    reader.read(directory, excludedDirectoryNames, controller.signal).then(value => {
      if (controller.signal.aborted) return;
      // Keep the previous handles while the listing is unchanged, so selection survives a poll.
      setResult(previous => previous?.directory === directory && previous.listing.signature === value.signature ? previous : { directory, listing: value });
      setError('');
      reportListing?.(path, value.signature);
    }, (cause: unknown) => {
      if (controller.signal.aborted) return;
      setError(errorDisplayMessage(cause));
      readFailed?.(cause);
    });
    return () => controller.abort();
  }, [reader, directory, path, refresh, version, reportListing, retry, readFailed, excludedDirectoryNames]);

  const listed = listing?.entries ?? emptyEntries;
  const excluded = listing?.excluded;
  const tooLarge = listed.length > DIRECTORY_MAX_ENTRIES;
  useEffect(() => { setAutoRefresh?.(path, !tooLarge); }, [setAutoRefresh, path, tooLarge]);
  const fileFilter = hideUnsupported ? isFileSupported : undefined;
  const { visible, indexByName } = useMemo(() => {
    const visible = fileFilter ? listed.filter(({ name, handle }) => handle.kind === 'directory' || fileFilter(name)) : listed;
    return { visible, indexByName: new Map(visible.map((entry, index) => [entry.name, index])) };
  }, [listed, fileFilter]);
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);


  const revealPath = reveal?.path, revealSequence = reveal?.sequence;
  const remaining = revealPath?.startsWith(path) ? revealPath.slice(path.length) : undefined;
  const revealName = remaining?.split('/')[0];
  const revealIndex = revealName === undefined ? undefined : indexByName.get(revealName);
  useLayoutEffect(() => {
    if (revealSequence === undefined || revealName === undefined || revealIndex === undefined || revealed.current === revealSequence) return;
    revealed.current = revealSequence;
    setPage(Math.floor(revealIndex / pageSize));
    if (remaining?.includes('/')) setExpanded(previous => previous.has(revealName) ? previous : new Set(previous).add(revealName));
  }, [revealSequence, revealName, revealIndex, remaining]);
  useLayoutEffect(() => {
    if (revealedRow.current && revealSequence !== undefined && revealIndex !== undefined && currentPage === Math.floor(revealIndex / pageSize) && scrolled.current !== revealSequence) {
      revealedRow.current.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      scrolled.current = revealSequence;
    }
  }, [listing, revealPath, revealSequence, revealIndex, currentPage]);
  useLayoutEffect(() => {
    // A pinned folder row may move above the viewport when its subtree disappears.
    collapsedRow.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    collapsedRow.current = undefined;
  }, [expanded]);
  useLayoutEffect(() => {
    if (!pageFocus.current) return;
    const buttons = [...pageButtons.current].filter(([, button]) => !button.disabled).sort(([a], [b]) => a - b);
    const target = (pageFocus.current === 1 ? buttons[0] : buttons.at(-1))?.[1] ?? pagination.current;
    pageFocus.current = undefined;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [currentPage]);

  const depth = path.split('/').length - 1;
  const sticky = stickyLevels !== undefined && depth < stickyLevels;
  const pinnedAncestors = stickyLevels === undefined ? 0 : Math.min(depth, stickyLevels) + 1;
  const scrollMarginBlockStart = pinnedAncestors ? `calc(${pinnedAncestors} * var(--workbench-folder-row-height, 32px))` : undefined;
  const start = currentPage * pageSize, end = Math.min(visible.length, start + pageSize);
  // Page only the siblings. Keep existing sticky subtrees, native focus and the HTML5 drag source mounted.
  const shown = new Set(Array.from({ length: end - start }, (_, index) => start + index));
  for (const name of [...expanded, focusedName.current, draggedName, revealName]) {
    const index = name === undefined ? undefined : indexByName.get(name);
    if (index !== undefined) shown.add(index);
  }

  return <ul className="workbench-file-tree" style={{ listStyle: 'none', margin: 0, padding: 0, minWidth: 0 }}>
    {watch && tooLarge && <li><Alert severity="info">{t('ui:localFilePicker.autoRefreshPaused', { v1: DIRECTORY_MAX_ENTRIES })}</Alert></li>}
    {error && <li><Alert severity="error" action={<Button onClick={() => setRetry(value => value + 1)}>{t('ui:retry')}</Button>}>{t('ui:localFilePicker.folderReadFailed', { path: path || directory.name, reason: error })}</Alert></li>}
    {!listing && !error && <li><LoadingState variant="inline" layout="inline" align="start" /></li>}
    {[...shown].sort((a, b) => a - b).map(index => {
      const { name, handle } = visible[index];
      const isExpanded = expanded.has(name);
      const toggle = (row?: HTMLButtonElement) => {
        if (sticky && isExpanded) collapsedRow.current = row;
        setExpanded(old => {
          const next = new Set(old);
          if (next.has(name)) next.delete(name);
          else next.add(name);
          return next;
        });
      };
      const entry: DirectoryTreeEntry = {
        name, handle, parent: directory, path: path + name, supported: isFileSupported(name), expanded: isExpanded,
        toggle,
        refresh: () => { setExpanded(old => new Set(old).add(name)); setChildRefresh(old => new Map(old).set(name, (old.get(name) ?? 0) + 1)); },
        refreshParent: () => setRetry(value => value + 1),
      };
      const rowProps = {
        ref: (button: HTMLButtonElement | null) => {
          if (revealPath === entry.path) revealedRow.current = button;
          if (button && index >= start && index < end) pageButtons.current.set(index, button);
          else pageButtons.current.delete(index);
        },
        onFocus: () => { focusedName.current = name; },
        onBlur: () => { focusedName.current = undefined; },
        draggable: drag !== undefined,
        onDragStart: drag ? (event: React.DragEvent) => { drag.onDragStart(entry, event); if (!event.defaultPrevented) setDraggedName(name); } : undefined,
        onDragEnd: drag ? () => { setDraggedName(undefined); drag.onDragEnd(); } : undefined,
      };
      return <li key={name} onContextMenu={onEntryContextMenu ? event => { event.preventDefault(); event.stopPropagation(); if (!disabled) onEntryContextMenu({ left: event.clientX, top: event.clientY }, entry); } : undefined}
        onKeyDown={onEntryContextMenu ? event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); event.stopPropagation(); const rect = (event.target instanceof Element ? event.target : event.currentTarget).getBoundingClientRect(); if (!disabled) onEntryContextMenu({ left: rect.left, top: rect.bottom }, entry); } } : undefined}>
        {handle.kind === 'directory' ? <>
          <div className="workbench-folder-branch-heading" data-sticky={sticky && isExpanded ? true : undefined} {...(drag ? dropTargetProps(drag, entry.path, () => drag.onDrop(entry)) : undefined)} style={sticky ? { '--workbench-folder-depth': depth } as React.CSSProperties : undefined}>
            <ListItemButton component="button" {...rowProps} sx={{ ...treeEntrySx, scrollMarginBlockStart }} aria-expanded={isExpanded} title={name} disabled={disabled} selected={selectedDirectory === handle} onClick={event => {
              onSelectDirectory?.(handle, entry.path);
              toggle(event.currentTarget);
            }}>{isExpanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}<EntityTypeIcon type="folder" /><CompactName name={name} /></ListItemButton>
          </div>
          {isExpanded && <div style={{ paddingInlineStart: 'var(--directory-branch-indent, 20px)' }}><DirectoryBranch directory={handle} path={`${path}${name}/`} onOpenFile={onOpenFile} onSelectDirectory={onSelectDirectory} selectedDirectory={selectedDirectory} selectedFilePaths={selectedFilePaths} disabled={disabled} refresh={(refresh ?? 0) + (childRefresh.get(name) ?? 0)} onEntryContextMenu={onEntryContextMenu} isFileSupported={isFileSupported} hideUnsupported={hideUnsupported} excludedDirectoryNames={excludedDirectoryNames} actionLabel={actionLabel} reveal={reveal} stickyLevels={stickyLevels} drag={drag} /></div>}
        </> : <ListItemButton component="button" {...rowProps} aria-pressed={selectedFilePaths?.has(entry.path)} selected={selectedFilePaths?.has(entry.path)} data-testid={'directory-file-' + entry.path} aria-current={revealPath === entry.path ? 'true' : undefined} sx={{ ...treeEntrySx, scrollMarginBlockStart, bgcolor: revealPath === entry.path ? 'action.hover' : undefined }} disabled={disabled || !entry.supported} title={entry.supported ? `${actionLabel} ${name}` : t('ui:localFilePicker.unsupported')} onClick={() => onOpenFile(handle, entry.path, directory)}><span aria-hidden="true" style={{ flex: `0 0 ${treeIconWidth}px` }} />{selectedFilePaths?.has(entry.path) ? <Check /> : <EntityTypeIcon type={/\.mbproj$/i.test(name) ? 'project' : 'dna'} />}<CompactName name={name} /></ListItemButton>}
      </li>;
    })}
    {pageCount > 1 && <li ref={pagination} tabIndex={-1}><DirectoryPagination page={currentPage} total={pageCount} disabled={disabled} isDragging={drag?.isDragging} changePage={(direction, focus) => {
      pageFocus.current = focus ? direction : undefined;
      setPage(currentPage + direction);
    }} /></li>}
    {!!excluded?.length && <li><Tooltip title={t('ui:localFilePicker.skippedDirectoriesDetail', { names: excluded.join(', ') })} describeChild><Typography component="span" tabIndex={0} variant="caption" color="text.secondary" noWrap sx={{ display: 'block', px: 1.25, py: .5 }}>{t('ui:localFilePicker.skippedDirectories', { count: excluded.length })}</Typography></Tooltip></li>}
    {listing && !error && listed.length === 0 && !excluded?.length && <li className="workbench-tree-empty">{t('ui:localFilePicker.emptyFolder')}</li>}
  </ul>;
});
