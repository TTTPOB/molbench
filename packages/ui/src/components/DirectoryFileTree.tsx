import React, { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Alert, Button, ListItemButton, Tooltip, Typography, type SxProps, type Theme } from '@mui/material';
import Check from '@mui/icons-material/Check';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import EntityTypeIcon from './EntityTypeIcon';
import CompactName from './CompactName';
import { t, useTranslation } from '@molbench/i18n';
import { entriesOf, supportedFile, DIRECTORY_MAX_ENTRIES } from '@molbench/utils/browserDirectory';

type DirectoryListing = Awaited<ReturnType<typeof entriesOf>>;
interface FolderWatch {
  versions: Partial<Record<string, number>>;
  readFailed?: (cause: unknown) => void;
  registerDirectory: (path: string, handle: FileSystemDirectoryHandle) => () => void;
  reportListing: (path: string, listing: DirectoryListing) => void;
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
    onDragStart: (entry: DirectoryTreeEntry, event: React.DragEvent) => void;
    /** Fires on the dragged element when the drag ends, including Escape and drops outside any target. */
    onDragEnd: () => void;
    onDrop: (entry: DirectoryTreeEntry) => void;
  };
}
const treeIconWidth = 16;
const treeEntrySx = { width: '100%', minWidth: 0, minHeight: 32, px: .5, py: .5, gap: .5, textAlign: 'left', fontSize: 13, borderRadius: .75, '& .MuiSvgIcon-root': { flexShrink: 0, fontSize: treeIconWidth } } satisfies SxProps<Theme>;
function sameListing(previous: DirectoryListing, next: DirectoryListing) {
  return previous.entries.length === next.entries.length && previous.entries.every((entry, index) => entry.name === next.entries[index].name && entry.handle.kind === next.entries[index].handle.kind)
    && previous.excluded.join('\0') === next.excluded.join('\0');
}


export const DirectoryBranch = React.memo(function DirectoryBranchView({ directory, path = '', onOpenFile, onSelectDirectory, selectedDirectory, selectedFilePaths, onEntryContextMenu, disabled, refresh, isFileSupported = supportedFile, hideUnsupported = false, excludedDirectoryNames, actionLabel = t('ui:localFilePicker.openFile'), reveal, stickyLevels, drag }: DirectoryBranchProps) {
  useTranslation('ui');
  const watch = useContext(FolderWatchContext);
  const [listing, setListing] = useState<DirectoryListing>({ entries: [], excluded: [] });
  const revealedRow = useRef<HTMLButtonElement>(null), scrolled = useRef<number>();
  const revealPath = reveal?.path, revealSequence = reveal?.sequence;
  useEffect(() => {
    if (!revealPath?.startsWith(path)) return;
    const remaining = revealPath.slice(path.length), first = remaining.split('/')[0];
    if (remaining.includes('/')) setExpanded(previous => previous[first] ? previous : { ...previous, [first]: true });
  }, [revealPath, revealSequence, path]);
  useEffect(() => {
    if (revealedRow.current && revealSequence !== undefined && scrolled.current !== revealSequence) {
      revealedRow.current.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }); scrolled.current = revealSequence;
    }
  }, [listing, revealPath, revealSequence]);
  const listedDirectory = useRef<FileSystemDirectoryHandle | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const collapsedRow = useRef<HTMLButtonElement>();
  useLayoutEffect(() => {
    // The original row can move above the viewport when its sticky subtree disappears.
    collapsedRow.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    collapsedRow.current = undefined;
  }, [expanded]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [childRefresh, setChildRefresh] = useState<Record<string, number>>({});
  const version = watch?.versions[path] ?? 0;
  const registerDirectory = watch?.registerDirectory;
  const reportListing = watch?.reportListing;
  const setAutoRefresh = watch?.setAutoRefresh;
  const readFailed = watch?.readFailed;
  useEffect(() => {
    if (!registerDirectory) return undefined;
    return registerDirectory(path, directory);
  }, [registerDirectory, path, directory]);
  useEffect(() => {
    let active = true;
    entriesOf(directory, excludedDirectoryNames).then(value => {
      if (!active) return;
      // Keep the previous array while the listing is unchanged so unchanged polls do not re-render the tree.
      const sameDirectory = listedDirectory.current === directory;
      listedDirectory.current = directory;
      setListing(previous => (sameDirectory && sameListing(previous, value) ? previous : value));
      setError('');
      reportListing?.(path, value);
    }, (cause: unknown) => { if (active) { setError(cause instanceof Error ? cause.message : String(cause)); readFailed?.(cause); } });
    return () => { active = false; };
  }, [directory, path, refresh, version, reportListing, retry, readFailed, excludedDirectoryNames]);
  const depth = path.split('/').length - 1;
  const sticky = stickyLevels !== undefined && depth < stickyLevels;
  const pinnedAncestors = stickyLevels === undefined ? 0 : Math.min(depth, stickyLevels) + 1;
  const scrollMarginBlockStart = pinnedAncestors ? `calc(${pinnedAncestors} * var(--workbench-folder-row-height, 32px))` : undefined;
  const { entries: listed, excluded } = listing;
  const tooLarge = listed.length > DIRECTORY_MAX_ENTRIES;
  useEffect(() => { setAutoRefresh?.(path, !tooLarge); }, [setAutoRefresh, path, tooLarge]);
  return <ul className="workbench-file-tree" style={{ listStyle: 'none', margin: 0, padding: 0, minWidth: 0 }}>
    {tooLarge && <li><Alert severity="info">{hideUnsupported ? t('ui:localFilePicker.truncated', { count: DIRECTORY_MAX_ENTRIES }) : t('ui:localFilePicker.autoRefreshPaused', { v1: DIRECTORY_MAX_ENTRIES })}</Alert></li>}
    {error && <li><Alert severity="error" action={<Button onClick={() => setRetry(value => value + 1)}>{t('ui:retry')}</Button>}>{t('ui:localFilePicker.folderReadFailed', { path: path || directory.name, reason: error })}</Alert></li>}
    {listed.filter(({ name, handle }) => !hideUnsupported || handle.kind === 'directory' || isFileSupported(name)).slice(0, hideUnsupported ? DIRECTORY_MAX_ENTRIES : undefined).map(({ name, handle }) => {
      const toggle = (row?: HTMLButtonElement) => {
        if (sticky && expanded[name]) collapsedRow.current = row;
        setExpanded(old => ({ ...old, [name]: !old[name] }));
      };
      const entry: DirectoryTreeEntry = {
        name, handle, parent: directory, path: path + name, supported: isFileSupported(name), expanded: !!expanded[name],
        toggle,
        refresh: () => { setExpanded(old => ({ ...old, [name]: true })); setChildRefresh(old => ({ ...old, [name]: (old[name] ?? 0) + 1 })); },
        refreshParent: () => setRetry(value => value + 1),
      };
      return <li key={name} onContextMenu={onEntryContextMenu ? event => { event.preventDefault(); event.stopPropagation(); if (!disabled) onEntryContextMenu({ left: event.clientX, top: event.clientY }, entry); } : undefined}
        onKeyDown={onEntryContextMenu ? event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) { event.preventDefault(); event.stopPropagation(); const rect = (event.target instanceof Element ? event.target : event.currentTarget).getBoundingClientRect(); if (!disabled) onEntryContextMenu({ left: rect.left, top: rect.bottom }, entry); } } : undefined}>
      {handle.kind === 'directory' ? <>
        <div className="workbench-folder-branch-heading" data-sticky={sticky && entry.expanded ? true : undefined} {...(drag ? dropTargetProps(drag, entry.path, () => drag.onDrop(entry)) : undefined)} style={sticky ? { '--workbench-folder-depth': depth } as React.CSSProperties : undefined}>
          <ListItemButton component="button" draggable={drag !== undefined} onDragStart={drag ? event => drag.onDragStart(entry, event) : undefined} onDragEnd={drag ? () => drag.onDragEnd() : undefined} sx={{ ...treeEntrySx, scrollMarginBlockStart }} aria-expanded={entry.expanded} title={name} disabled={disabled} selected={selectedDirectory === handle} onClick={event => {
            onSelectDirectory?.(handle, entry.path);
            toggle(event.currentTarget);
          }}>{entry.expanded ? <ExpandMore fontSize="small" /> : <ChevronRight fontSize="small" />}<EntityTypeIcon type="folder" /><CompactName name={name} /></ListItemButton>
        </div>
        {expanded[name] && <div style={{ paddingInlineStart: 'var(--directory-branch-indent, 20px)' }}><DirectoryBranch directory={handle} path={`${path}${name}/`} onOpenFile={onOpenFile} onSelectDirectory={onSelectDirectory} selectedDirectory={selectedDirectory} selectedFilePaths={selectedFilePaths} disabled={disabled} refresh={(refresh ?? 0) + (childRefresh[name] ?? 0)} onEntryContextMenu={onEntryContextMenu} isFileSupported={isFileSupported} hideUnsupported={hideUnsupported} excludedDirectoryNames={excludedDirectoryNames} actionLabel={actionLabel} reveal={reveal} stickyLevels={stickyLevels} drag={drag} /></div>}
      </> : <ListItemButton component="button" draggable={drag !== undefined} onDragStart={drag ? event => drag.onDragStart(entry, event) : undefined} onDragEnd={drag ? () => drag.onDragEnd() : undefined} aria-pressed={selectedFilePaths?.has(entry.path)} selected={selectedFilePaths?.has(entry.path)} data-testid={'directory-file-' + path + name} ref={reveal?.path === path + name ? revealedRow : undefined} aria-current={reveal?.path === path + name ? 'true' : undefined} sx={{ ...treeEntrySx, scrollMarginBlockStart, bgcolor: reveal?.path === path + name ? 'action.hover' : undefined }} disabled={disabled || !isFileSupported(name)} title={isFileSupported(name) ? `${actionLabel} ${name}` : t('ui:localFilePicker.unsupported')} onClick={() => onOpenFile(handle, `${path}${name}`, directory)}><span aria-hidden="true" style={{ flex: `0 0 ${treeIconWidth}px` }} />{selectedFilePaths?.has(entry.path) ? <Check /> : <EntityTypeIcon type={/\.mbproj$/i.test(name) ? 'project' : 'dna'} />}<CompactName name={name} /></ListItemButton>}
    </li>; })}
    {excluded.length > 0 && <li><Tooltip title={t('ui:localFilePicker.skippedDirectoriesDetail', { names: excluded.join(', ') })} describeChild><Typography component="span" tabIndex={0} variant="caption" color="text.secondary" noWrap sx={{ display: 'block', px: 1.25, py: .5 }}>{t('ui:localFilePicker.skippedDirectories', { count: excluded.length })}</Typography></Tooltip></li>}
    {!error && listed.length === 0 && excluded.length === 0 && <li className="workbench-tree-empty">{t('ui:localFilePicker.emptyFolder')}</li>}
  </ul>;
});
