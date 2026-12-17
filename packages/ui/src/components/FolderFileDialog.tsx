import WorkbenchDialog from './dialogs/WorkbenchDialog';
import React from 'react';
import { BrowserFileContext } from './BrowserFileContext.tsx';
import { Alert, Box, Button, Checkbox, List, ListItemButton, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import Close from '@mui/icons-material/Close';
import { useTranslation } from '@molbench/i18n';
import { DirectoryBranch } from './DirectoryFileTree.tsx';
import CompactName from './CompactName.tsx';
import LoadingState, { LoadingStateVisibleContext } from './LoadingState.tsx';
import { supportedFile, walkDirectory, DIRECTORY_MAX_ENTRIES } from '@molbench/utils/browserDirectory';

type WalkEntry = ReturnType<typeof walkDirectory> extends AsyncGenerator<infer Entry> ? Entry : never;
type FileSearchEntry = Omit<WalkEntry, 'handle'> & { handle: FileSystemFileHandle };
type SelectedFile = Pick<FileSearchEntry, 'path' | 'directory' | 'handle'>;
interface FolderFileDialogProps {
  onOpenHandles?: (entries: { handle: FileSystemFileHandle; path: string; directory?: FileSystemDirectoryHandle }[]) => Promise<void>;
  directory: FileSystemDirectoryHandle;
  label: string;
  accept?: string;
  multiple?: boolean;
  onFiles: (entries: (SelectedFile & { file: File })[]) => void | Promise<void>;
  onClose: () => void;
  folders?: readonly { label: string; handle: FileSystemDirectoryHandle }[];
  onOtherLocation?: (directory: FileSystemDirectoryHandle) => void;

  onUpload: () => void;
}
export default function FolderFileDialog({ directory: initialDirectory, folders, label, accept, multiple, onFiles, onOpenHandles, onClose, onOtherLocation, onUpload }: FolderFileDialogProps) {
  const { t } = useTranslation('ui');
  const { excludedDirectoryNames } = React.useContext(BrowserFileContext);
  const folderInputId = React.useId();
  const [folder, setFolder] = React.useState(folders?.find(item => item.handle === initialDirectory)?.handle ?? initialDirectory);
  const chosenFolder = folders?.find(item => item.handle === folder) ?? folders?.find(item => item.handle === initialDirectory) ?? folders?.[0];
  const directory = chosenFolder?.handle ?? initialDirectory;
  const isFileSupported = React.useCallback((name: string) => supportedFile(name, accept), [accept]);
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<FileSearchEntry[]>([]);
  const [selected, setSelected] = React.useState<SelectedFile[]>([]);
  const [truncated, setTruncated] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [delivering, setDelivering] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    if (!query.trim()) return undefined;
    const controller = new AbortController();
    setSearching(true); setError('');
    (async () => {
      const found: FileSearchEntry[] = []; let count = 0, limited = false;
      for await (const entry of walkDirectory(directory, { signal: controller.signal, excludedDirectoryNames })) {
        if (++count > DIRECTORY_MAX_ENTRIES) { limited = true; break; }
        if (entry.handle.kind === 'file' && isFileSupported(entry.name) && entry.name.toLowerCase().includes(query.trim().toLowerCase())) found.push({ ...entry, handle: entry.handle });
      }
      if (!controller.signal.aborted) { setResults(found); setTruncated(limited); setSearching(false); }
    })().catch((cause: unknown) => { if (!controller.signal.aborted) { setError(cause instanceof Error ? cause.message : String(cause)); setSearching(false); } });
    return () => controller.abort();
  }, [directory, query, isFileSupported, excludedDirectoryNames]);
  const choose: React.ComponentProps<typeof DirectoryBranch>['onOpenFile'] = (handle, path, parentDirectory) => {
    const entry = { handle, path, directory: parentDirectory };
    setSelected(current => multiple ? current.some(item => item.path === path) ? current.filter(item => item.path !== path) : [...current, entry] : [entry]);
  };
  const deliver = async () => {
    setDelivering(true); setError('');
    try {
      if (onOpenHandles && selected.length > 1) await onOpenHandles(selected);
      else await onFiles(await Promise.all(selected.map(async entry => ({ ...entry, file: await entry.handle.getFile() }))));
      onClose();
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setDelivering(false); }
  };
  const updateQuery = (value: string) => {
    setQuery(value);
    setResults([]);
    setTruncated(false);
    setError('');
    setSearching(!!value.trim());
  };
  const selectedPaths = React.useMemo(() => new Set(selected.map(entry => entry.path)), [selected]);
  return <WorkbenchDialog onClose={onClose} hideCloseButton closeOnBackdrop closeDisabled={delivering} title={label}
    data-folder-file-delivering={delivering || undefined}
    PaperProps={{ sx: { m: 2, width: 'calc(100% - 32px)', height: 'min(520px, calc(100dvh - 32px))', maxHeight: 'calc(100dvh - 32px)' } }}
    contentSx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', pb: 0 }}
    actions={<Stack direction="row" sx={{ flexWrap: 'wrap', justifyContent: 'flex-end', gap: 1 }}>
      {onOtherLocation && <Button variant="text" disabled={delivering} onClick={() => onOtherLocation(directory)}>{t('ui:localFilePicker.otherLocation')}</Button>}
      <Button variant="text" disabled={delivering} onClick={onUpload}>{t('ui:localFilePicker.upload')}</Button>
      <Button variant="text" disabled={delivering} onClick={onClose}>{t('ui:cancel')}</Button>
      <Button variant="contained" disabled={delivering || searching || !selected.length} aria-busy={delivering || undefined} onClick={deliver}>{t('ui:localFilePicker.choose')}</Button>
    </Stack>}>
      {folders && folders.length > 1 && chosenFolder ? <TextField id={folderInputId} select fullWidth size="small" disabled={delivering} sx={{ mb: 1, flexShrink: 0 }}
        label={t('collab:saveDestination.folder')} value={chosenFolder.label} onChange={event => {
          const next = folders.find(item => item.label === event.target.value);
          if (next) { setFolder(next.handle); updateQuery(''); setSelected([]); }
        }}>
        {folders.map(item => <MenuItem key={item.label} value={item.label}>{item.label}</MenuItem>)}
      </TextField> : <Typography variant="body2" noWrap sx={{ mb: 1, flexShrink: 0 }}>{chosenFolder?.label ?? directory.name}</Typography>}

      <TextField autoFocus fullWidth size="small" disabled={delivering} sx={{ flexShrink: 0 }} label={t('ui:localFilePicker.search')} value={query} onChange={event => updateQuery(event.target.value)} />
      {error && <Alert severity="error" sx={{ flexShrink: 0, maxHeight: '20dvh', overflow: 'auto' }}>{error}</Alert>}
      <Box sx={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', scrollbarGutter: 'stable' }}>
        {!!query.trim() && truncated && <Alert severity="info">{t('ui:localFilePicker.truncated', { count: DIRECTORY_MAX_ENTRIES })}</Alert>}
        {query.trim() ? <List disablePadding aria-label={t('ui:localFilePicker.searchResults')}>
          {results.map(entry => <ListItemButton key={entry.path} role="checkbox" disabled={delivering} aria-label={entry.path} selected={selectedPaths.has(entry.path)} aria-checked={selectedPaths.has(entry.path)} onClick={() => choose(entry.handle, entry.path, entry.directory)}>
            <Checkbox aria-hidden checked={selectedPaths.has(entry.path)} tabIndex={-1} disableRipple /><ListItemText primary={<CompactName name={entry.name} title={entry.name} />} secondary={entry.path !== entry.name ? entry.path : undefined} secondaryTypographyProps={{ noWrap: true, title: entry.path }} />
          </ListItemButton>)}
          {!searching && !results.length && <Typography>{t('ui:localFilePicker.noMatches')}</Typography>}
        </List> : <DirectoryBranch key={chosenFolder?.label} directory={directory} isFileSupported={isFileSupported} onOpenFile={choose} disabled={delivering} selectedFilePaths={selectedPaths} excludedDirectoryNames={excludedDirectoryNames} hideUnsupported />}
      </Box>
      <Box role="group" aria-label={t('ui:localFilePicker.selected')} sx={{ flex: '0 0 clamp(49px, 12dvh, 77px)', display: 'flex', minHeight: 0, flexDirection: 'column', borderTop: 1, borderColor: 'divider', pt: .5 }}>
        <Typography variant="caption" sx={{ flexShrink: 0 }}>{delivering
          ? <LoadingStateVisibleContext.Provider value={true}><span role="status"><LoadingState layout="text" label={t('ui:localFilePicker.opening')} /></span></LoadingStateVisibleContext.Provider>
          : t('ui:localFilePicker.selectedCount', { count: selected.length })}</Typography>
        <Box sx={{ flex: '1 1 0', minHeight: 0, overflow: 'auto', scrollbarGutter: 'stable' }}>
          {selected.map(entry => <Button key={entry.path} fullWidth variant="text" size="small" disabled={delivering} endIcon={<Close />} title={entry.path}
            aria-label={t('ui:localFilePicker.removeSelection', { name: entry.path })}
            sx={{ minWidth: 0, minHeight: 26, py: 0, justifyContent: 'flex-start', textTransform: 'none', '& .MuiButton-endIcon': { flexShrink: 0, ml: 'auto', pl: 1 } }}
            onClick={() => setSelected(current => current.filter(item => item.path !== entry.path))}>
            <CompactName name={entry.path} title={entry.path} />
          </Button>)}
        </Box>
      </Box>
  </WorkbenchDialog>;
}
