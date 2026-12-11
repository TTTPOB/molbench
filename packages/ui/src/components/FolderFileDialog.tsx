import WorkbenchDialog from './dialogs/WorkbenchDialog';
import React from 'react';
import { BrowserFileContext } from './BrowserFileContext.tsx';
import { Alert, Button, Checkbox, List, ListItemButton, ListItemText, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { DirectoryBranch } from './DirectoryFileTree.tsx';
import { supportedFile, walkDirectory, DIRECTORY_MAX_ENTRIES } from '@molbench/utils/browserDirectory';

type WalkEntry = ReturnType<typeof walkDirectory> extends AsyncGenerator<infer Entry> ? Entry : never;
type FileSearchEntry = Omit<WalkEntry, 'handle'> & { handle: FileSystemFileHandle };
type SelectedFile = Pick<FileSearchEntry, 'path' | 'directory' | 'handle'>;
interface FolderFileDialogProps {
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
export default function FolderFileDialog({ directory: initialDirectory, folders, label, accept, multiple, onFiles, onClose, onOtherLocation, onUpload }: FolderFileDialogProps) {
  const { t } = useTranslation('ui');
  const { excludedDirectoryNames } = React.useContext(BrowserFileContext);
  const folderInputId = React.useId();
  const [folder, setFolder] = React.useState(folders?.find(item => item.handle === initialDirectory)?.handle ?? initialDirectory);
  const chosenFolder = folders?.find(item => item.handle === folder) ?? folders?.find(item => item.handle === initialDirectory) ?? folders?.[0];
  const directory = chosenFolder?.handle ?? initialDirectory;
  const [query, setQuery] = React.useState('');
  const [results, setResults] = React.useState<FileSearchEntry[]>([]);
  const [selected, setSelected] = React.useState<SelectedFile[]>([]);
  const [truncated, setTruncated] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    if (!query.trim()) return undefined;
    const controller = new AbortController();
    setBusy(true); setError('');
    (async () => {
      const found: FileSearchEntry[] = []; let count = 0, limited = false;
      for await (const entry of walkDirectory(directory, { signal: controller.signal, excludedDirectoryNames })) {
        if (++count > DIRECTORY_MAX_ENTRIES) { limited = true; break; }
        if (entry.handle.kind === 'file' && supportedFile(entry.name, accept) && entry.name.toLowerCase().includes(query.trim().toLowerCase())) found.push({ ...entry, handle: entry.handle });
      }
      if (!controller.signal.aborted) { setResults(found); setTruncated(limited); setBusy(false); }
    })().catch((cause: unknown) => { if (!controller.signal.aborted) { setError(cause instanceof Error ? cause.message : String(cause)); setBusy(false); } });
    return () => controller.abort();
  }, [directory, query, accept, excludedDirectoryNames]);
  const choose: React.ComponentProps<typeof DirectoryBranch>['onOpenFile'] = (handle, path, parentDirectory) => {
    const entry = { handle, path, directory: parentDirectory };
    setSelected(current => multiple ? current.some(item => item.path === path) ? current.filter(item => item.path !== path) : [...current, entry] : [entry]);
  };
  const deliver = async () => {
    setBusy(true); setError('');
    try { await onFiles(await Promise.all(selected.map(async entry => ({ ...entry, file: await entry.handle.getFile() })))); onClose(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <WorkbenchDialog onClose={onClose} hideCloseButton closeOnBackdrop title={label}
    actions={<Stack direction="row" sx={{ flexWrap: 'wrap', justifyContent: 'flex-end', gap: 1 }}>
      {onOtherLocation && <Button variant="text" onClick={() => onOtherLocation(directory)}>{t('ui:localFilePicker.otherLocation')}</Button>}
      <Button variant="text" onClick={onUpload}>{t('ui:localFilePicker.upload')}</Button>
      <Button variant="text" onClick={onClose}>{t('ui:cancel')}</Button>
      <Button variant="contained" disabled={busy || !selected.length} onClick={deliver}>{t('ui:localFilePicker.choose')}</Button>
    </Stack>}>
      {folders && folders.length > 1 && chosenFolder ? <TextField id={folderInputId} select fullWidth size="small" sx={{ mb: 1 }}
        label={t('collab:saveDestination.folder')} value={chosenFolder.label} onChange={event => {
          const next = folders.find(item => item.label === event.target.value);
          if (next) { setFolder(next.handle); setQuery(''); setResults([]); setSelected([]); setError(''); }
        }}>
        {folders.map(item => <MenuItem key={item.label} value={item.label}>{item.label}</MenuItem>)}
      </TextField> : <Typography variant="body2" sx={{ mb: 1 }}>{chosenFolder?.label ?? directory.name}</Typography>}

      <TextField autoFocus fullWidth size="small" label={t('ui:localFilePicker.search')} value={query} onChange={event => setQuery(event.target.value)} />
      {truncated && <Alert severity="info">{t('ui:localFilePicker.truncated', { count: DIRECTORY_MAX_ENTRIES })}</Alert>}
      {error && <Alert severity="error">{error}</Alert>}
      {query.trim() ? <List aria-label={t('ui:localFilePicker.searchResults')}>
        {results.map(entry => <ListItemButton key={entry.path} role="checkbox" aria-checked={selected.some(item => item.path === entry.path)} onClick={() => choose(entry.handle, entry.path, entry.directory)}>
          <Checkbox aria-hidden checked={selected.some(item => item.path === entry.path)} tabIndex={-1} disableRipple /><ListItemText primary={entry.name} secondary={entry.path} />
        </ListItemButton>)}
        {!busy && !results.length && <Typography>{t('ui:localFilePicker.noMatches')}</Typography>}
      </List> : <DirectoryBranch key={chosenFolder?.label} directory={directory} isFileSupported={name => supportedFile(name, accept)} onOpenFile={choose} excludedDirectoryNames={excludedDirectoryNames} hideUnsupported />}
      {!!selected.length && <Stack spacing={.5} sx={{ mt: 1 }} aria-label={t('ui:localFilePicker.selected')}>
        {selected.map(entry => <Button key={entry.path} variant="text" onClick={() => setSelected(current => current.filter(item => item.path !== entry.path))}>{entry.path}</Button>)}
      </Stack>}
  </WorkbenchDialog>;
}
