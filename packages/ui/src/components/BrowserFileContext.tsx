import React from 'react';
import { Alert, Box, Button, Snackbar, Typography } from '@mui/material';
import { t, errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import type { Source } from '@molbench/protocol/schema';
import LoadingState from './LoadingState';
import useLatestCallback from '../hooks/useLatestCallback';
import { pickDirectory, setBrowserFileDirectory, getBrowserFileDirectory } from '@molbench/utils/browserFileAccess';

// Uploads have no native handle; directory selections keep their original handle.
export type FilePickerEntry = { file: File; handle: FileSystemFileHandle | null };
export interface FileSelectionInput {
  accept?: string;
  onFiles: (files: File[], entries: FilePickerEntry[]) => void | Promise<void>;
}
type FileSelection = FileSelectionInput & { sourceId: Source['id']; name?: Source['output_name'] };
type FolderSelection = { expectedRootId?: string };
type BrowserFiles = {
  directory: ReturnType<typeof getBrowserFileDirectory>;
  pending: FileSelection | null;
  // Child directory names that trees, pickers and searches do not enter.
  excludedDirectoryNames: readonly string[];
  chooseDirectory: (options?: FolderSelection) => Promise<FileSystemDirectoryHandle | null>;
  beginSelection: (selection: FileSelection) => () => void;
  cancelSelection: () => void;
};
type UnprovidedBrowserFiles = { directory: null; pending: null; excludedDirectoryNames: readonly string[]; chooseDirectory?: never; beginSelection?: never; cancelSelection?: never };
interface BrowserFileProviderProps extends Pick<BrowserFiles, 'directory' | 'excludedDirectoryNames'> {
  onDirectory: (directory: FileSystemDirectoryHandle, options?: FolderSelection) => void | FileSystemDirectoryHandle | null | Promise<void | FileSystemDirectoryHandle | null>;
  children?: React.ReactNode;
}
const directoryDiagnostic = (cause: unknown) => {
  if (cause && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string'
    && (!('code' in cause) || typeof cause.code !== 'string')) return ('name' in cause ? String(cause.name) + ': ' : '') + cause.message;
  return errorDisplayMessage(cause);
};
const noExcludedDirectories: readonly string[] = [];
export const BrowserFileContext = React.createContext<BrowserFiles | UnprovidedBrowserFiles>({ directory: null, pending: null, excludedDirectoryNames: noExcludedDirectories });
export function BrowserFileProvider({ directory, excludedDirectoryNames, onDirectory, children }: BrowserFileProviderProps) {
  useTranslation('collab');
  const attaching = React.useRef(false);
  const [adding, setAdding] = React.useState(false);
  const [pending, setPending] = React.useState<FileSelection | null>(null);
  const [waiting, setWaiting] = React.useState(false);
  const [notice, setNotice] = React.useState<{ severity: 'info' | 'error'; key: string; reason?: string; options?: FolderSelection; retry?: false } | null>(null);
  const picker = React.useRef<{ settled: boolean; timer?: ReturnType<typeof setTimeout>; finish: () => void } | null>(null);
  React.useLayoutEffect(() => {
    setBrowserFileDirectory(directory);
    return () => { if (getBrowserFileDirectory() === directory) setBrowserFileDirectory(null); };
  }, [directory]);
  React.useEffect(() => () => picker.current?.finish(), []);
  const chooseDirectory = useLatestCallback(async (options?: FolderSelection) => {
    if (picker.current || attaching.current) return null;
    setNotice(null);
    const focused = () => {
      if (!operation.settled && operation.timer === undefined) operation.timer = setTimeout(() => { if (!operation.settled) setWaiting(true); }, 2000);
    };
    const operation = { settled: false, timer: undefined as ReturnType<typeof setTimeout> | undefined, finish: () => {
      operation.settled = true; clearTimeout(operation.timer); window.removeEventListener('focus', focused);
      if (picker.current === operation) picker.current = null;
    } };
    picker.current = operation;
    window.addEventListener('focus', focused);
    let result;
    try { result = await pickDirectory(); }
    catch (cause) {
      const name = cause && typeof cause === 'object' && 'name' in cause ? String(cause.name) : '';
      setNotice({ severity: 'error', key: name === 'NotAllowedError' || name === 'SecurityError' ? 'collab:library.roots.accessFailed' : 'collab:library.roots.addFailed', reason: directoryDiagnostic(cause), options });
      return null;
    } finally { operation.finish(); setWaiting(false); }
    if (result.status === 'cancelled') { setNotice({ severity: 'info', key: 'collab:library.roots.noAccess', options }); return null; }
    if (result.status !== 'selected') return null;
    attaching.current = true; setAdding(true);
    try {
      const attached = await onDirectory(result.handle, options);
      return attached === null ? null : result.handle;
    } catch (cause) {
      const { code, params } = businessErrorData(cause);
      if (code === 'ROOT_MARKER_INVALID') {
        const readOnly = typeof params === 'object' && 'readOnly' in params && params.readOnly === true;
        setNotice({ severity: 'error', key: readOnly ? 'collab:library.roots.invalidMarkerReadOnly' : 'collab:libraryApi.ROOT_MARKER_INVALID', retry: false });
      } else setNotice({ severity: 'error', key: 'collab:library.roots.addFailed', reason: directoryDiagnostic(cause), options });
      return null;
    }
    finally { attaching.current = false; setAdding(false); }
  });
  const beginSelection = React.useCallback((selection: FileSelection) => {
    setPending(selection);
    return () => setPending(current => current === selection ? null : current);
  }, []);
  const cancelSelection = React.useCallback(() => setPending(null), []);
  const value = React.useMemo(() => ({ directory, excludedDirectoryNames, chooseDirectory, pending, beginSelection, cancelSelection }), [directory, excludedDirectoryNames, chooseDirectory, pending, beginSelection, cancelSelection]);
  return <BrowserFileContext.Provider value={value}>
    {children}
    {(waiting || adding) && <Box sx={{ position: 'fixed', bottom: 24, left: 24, zIndex: 'snackbar', bgcolor: 'background.paper', boxShadow: 3, borderRadius: 1, p: 2, maxWidth: 400 }}>
      <LoadingState variant="inline" label={t(waiting ? 'collab:library.roots.waitingPermission' : 'collab:library.roots.adding')} />
      {waiting && <Typography variant="body2">{t('collab:library.roots.waitingHint')}</Typography>}
    </Box>}
    <Snackbar open={!!notice} autoHideDuration={notice?.severity === 'info' ? 6000 : null} onClose={(_, reason) => { if (reason !== 'clickaway') setNotice(null); }}>
      <Alert data-testid={notice ? (notice.severity === 'info' ? 'folder-access-notice' : 'folder-access-error') : undefined} severity={notice?.severity} onClose={() => setNotice(null)} action={notice?.retry !== false ? <Button color="primary" onClick={() => void chooseDirectory(notice?.options)}>{t('ui:retry')}</Button> : undefined}>{notice && t(notice.key, { reason: notice.reason })}</Alert>
    </Snackbar>
  </BrowserFileContext.Provider>;
}
