import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, Tooltip, Typography } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { pickOpenFiles, supportsOpenFilePicker, supportsDirectoryPicker, pickDirectory, setBrowserFileDirectory } from '@molbench/utils/browserFileAccess';
import { BrowserFileContext } from './BrowserFileContext.tsx';
import FolderFileDialog from './FolderFileDialog.tsx';
import type { ButtonProps, SxProps, Theme } from '@mui/material';
import type { FilePickerOptions } from '@molbench/utils/browserFileAccess';

import WorkbenchDialog from './dialogs/WorkbenchDialog';

type NativeFileEntry = { file: File; handle: FileSystemFileHandle };
// Uploads have no native handle; directory selections keep their original handle.
export type FilePickerEntry = NativeFileEntry | { file: File; handle: null };
export interface LocalFilePickerProps {
  /** Document batches read each handle independently; imports still receive all files together. */
  onOpenHandles?: React.ComponentProps<typeof FolderFileDialog>['onOpenHandles'];
  label?: string;
  onFiles: (files: File[], entries: FilePickerEntry[]) => void | Promise<void>;
  multiple?: boolean;
  accept?: string;
  pickerOptions?: FilePickerOptions;
  beforePick?: () => void;
  disabled?: boolean;
  /** Explain an unavailable menu entry without replacing its focus target. */
  disabledReason?: string;
  size?: ButtonProps['size'];
  variant?: Exclude<ButtonProps['variant'], 'outlined'>;
  presentation?: 'buttons' | 'menu' | 'inline' | 'file' | 'action';
  description?: string;
  onFolderOpen?: () => void;
  folders?: readonly { label: string; handle: FileSystemDirectoryHandle }[];
  autoFocus?: boolean;

  tabIndex?: number;
  buttonProps?: Omit<React.HTMLAttributes<HTMLElement>, 'color'> & Pick<ButtonProps, 'color'> & { 'data-testid'?: string };
  inputProps?: React.InputHTMLAttributes<HTMLInputElement> & { "data-testid"?: string };
  sx?: SxProps<Theme>;
}
type PickerFailure = ReturnType<typeof businessErrorData> | { message: string; permissionDenied: boolean };
const LocalFilePicker = React.forwardRef<{ open: () => Promise<void> }, LocalFilePickerProps>(
function LocalFilePicker({ label, onFiles, onOpenHandles, multiple = false, accept, pickerOptions = {}, beforePick,
  disabled = false, disabledReason, size = 'small', variant = 'text', presentation = 'buttons', description, onFolderOpen, folders, autoFocus, tabIndex, buttonProps = {}, inputProps = {}, sx }, ref) {
  const { t } = useTranslation('ui');
  const input = React.useRef<HTMLInputElement>(null);
  const uploadButton = React.useRef<HTMLButtonElement>(null);
  const fileAccess = React.useContext(BrowserFileContext);
  const [localDirectory, setLocalDirectory] = React.useState<FileSystemDirectoryHandle | null>(null);
  const [folderOpen, setFolderOpen] = React.useState(false);
  const directory = fileAccess.directory || folders?.[0]?.handle || localDirectory;
  const native = !!directory || supportsDirectoryPicker();
  const mainLabel = t(directory ? 'ui:localFilePicker.fromFolder' : 'ui:localFilePicker.openFolder');
  const closeFolder = () => setFolderOpen(false);
  const [error, setError] = React.useState<PickerFailure | null>(null);
  const deliver = async (entries: FilePickerEntry[]) => {
    if (entries.length) await onFiles(entries.map(entry => entry.file), entries);
  };
  const report = (cause: unknown) => {
    const object = cause !== null && (typeof cause === 'object' || typeof cause === 'function') ? cause : null;
    if (object && 'code' in object && typeof object.code === 'string') setError(businessErrorData(cause));
    else setError({
      message: object && 'message' in object && typeof object.message === 'string' && object.message ? object.message : String(cause),
      permissionDenied: !!object && 'name' in object && (object.name === 'NotAllowedError' || object.name === 'SecurityError'),
    });
  };
  const pick = async (startIn = directory) => {
    setError(null);
    try {
      beforePick?.();
      const result = await pickOpenFiles({ accept, multiple, ...pickerOptions, ...(startIn ? { startIn } : {}) });
      if (result.status !== 'selected') return;
      if (onOpenHandles && result.handles.length > 1) {
        await onOpenHandles(result.handles.map(handle => ({ handle, path: handle.name })));
      } else {
        await deliver(await Promise.all(result.handles.map(async handle => ({ handle, file: await handle.getFile() }))));
      }
    } catch (cause) { report(cause); }
  };
  const upload = () => {
    setError(null);
    try { beforePick?.(); input.current?.click(); } catch (cause) { report(cause); }
  };
  const open = async () => {
    if (disabled) return;
    setError(null);
    try {
      beforePick?.();
      if (directory) { onFolderOpen?.(); setFolderOpen(true); return; }
      if (!supportsDirectoryPicker()) { upload(); return; }
      let selected;
      if (fileAccess.chooseDirectory) selected = await fileAccess.chooseDirectory();
      else {
        const result = await pickDirectory();
        if (result.status === 'unsupported') { upload(); return; }
        if (result.status === 'selected') selected = result.handle;
      }
      if (selected) { if (!fileAccess.chooseDirectory) { setLocalDirectory(selected); setBrowserFileDirectory(selected); } onFolderOpen?.(); setFolderOpen(true); }
    } catch (cause) { report(cause); }
  };
  React.useImperativeHandle(ref, () => ({ open }));
  const fileInput = <input data-testid="local-file-upload-input" {...inputProps} ref={input} type="file" hidden accept={accept} multiple={multiple} disabled={disabled}
    onClick={event => event.stopPropagation()} onChange={async event => {
      const files = Array.from(event.target.files || []);
      event.target.value = '';
      setError(null);
      try { await deliver(files.map(file => ({ file, handle: null }))); } catch (cause) { report(cause); }
    }} />;
  const failure = error && <Alert severity="error">{t('permissionDenied' in error && error.permissionDenied ? 'ui:localFilePicker.permissionDenied' : 'ui:localFilePicker.failed', { reason: errorDisplayMessage(error) })}</Alert>;
  const folderDialog = folderOpen && directory && <FolderFileDialog directory={directory} folders={folders} label={label || mainLabel} accept={accept} multiple={multiple} onFiles={deliver} onOpenHandles={onOpenHandles} onClose={closeFolder}
    onOtherLocation={supportsOpenFilePicker() ? selected => { closeFolder(); void pick(selected); } : undefined} onUpload={() => { closeFolder(); upload(); }} />;
  const compactUpload = native && <Button ref={uploadButton} type="button" color="primary" size="small" variant="text"
    disabled={disabled} aria-label={t('ui:localFilePicker.uploadFor', { name: label })}
    sx={{ ml: 'auto', minWidth: 'auto', flexShrink: 0 }} onClick={event => { event.stopPropagation(); upload(); }}>
    {t('ui:localFilePicker.uploadShort')}
  </Button>;
  if (presentation === 'file') return <><Button type="button" size={size} variant={variant} {...buttonProps} disabled={disabled} onClick={() => { if (supportsOpenFilePicker()) void pick(); else upload(); }}>{label || t('ui:localFilePicker.openFile')}</Button>{fileInput}{failure}</>;
  if (presentation === 'action') return <Box sx={sx}>
    <Button type="button" size={size} variant={variant} {...buttonProps} disabled={disabled} onClick={open} aria-label={description ? label : undefined}
      sx={description ? { width: '100%', p: 2, justifyContent: 'flex-start', textAlign: 'left', textTransform: 'none' } : undefined}>
      {description ? <Box><Typography component="span" display="block" fontWeight={600}>{label}</Typography>
        <Typography component="span" display="block" variant="body2" color="text.secondary">{description}</Typography></Box> : label || mainLabel}
    </Button>
    {fileInput}{failure}{folderDialog}
  </Box>;
  if (presentation === 'menu') {
    const reason = disabled ? disabledReason || '' : '';
    return <>
      <Tooltip describeChild title={reason} placement="right">
        <MenuItem {...buttonProps} disabled={disabled && !reason} autoFocus={autoFocus} tabIndex={tabIndex}
          aria-label={label} aria-disabled={disabled || undefined} aria-description={reason || undefined} onClick={open}
          sx={[{ gap: 2, py: .5 }, ...(Array.isArray(sx) ? sx : [sx]), ...(reason ? [{ color: 'text.disabled' }] : [])]} onKeyDown={disabled ? undefined : event => {
            if (event.target === uploadButton.current) {
              if (event.key === 'ArrowLeft') { event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); }
              else if (['ArrowUp', 'ArrowDown'].includes(event.key)) event.currentTarget.focus();
              else if (['Enter', ' '].includes(event.key)) event.stopPropagation();
            } else if (native && (event.key === 'ArrowRight' || event.key === 'Tab' && !event.shiftKey)) {
              event.preventDefault(); event.stopPropagation(); uploadButton.current?.focus();
            }
          }}>
          <Box component="span" sx={{ flex: 1 }}>{label}<Box component="span" sx={{ ml: 1, fontSize: '.85em', color: 'text.secondary' }}>{native ? mainLabel : t('ui:localFilePicker.uploadShort')}</Box></Box>
          {compactUpload}{fileInput}
        </MenuItem>
      </Tooltip>
      {folderDialog}
      {failure && <WorkbenchDialog title={label || mainLabel} onClose={() => setError(null)}>{failure}</WorkbenchDialog>}
    </>;
  }
  return <Stack spacing={1} sx={sx} role="group" aria-label={label}>
    {presentation === 'inline' ? <Stack direction="row" alignItems="center" spacing={.5}>
      <Button type="button" color="primary" size={size} variant="text" {...buttonProps} disabled={disabled} onClick={open}>{native ? mainLabel : t("ui:localFilePicker.upload")}</Button>
      {compactUpload}{fileInput}
    </Stack> : <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
      {native && <Button type="button" color="primary" size={size} variant={variant} {...buttonProps} disabled={disabled} onClick={open}>{mainLabel}</Button>}
      <Button type="button" color="primary" size={size} variant={native ? 'text' : variant} {...buttonProps} aria-keyshortcuts={native ? undefined : buttonProps?.['aria-keyshortcuts']} disabled={disabled} onClick={upload}>{t('ui:localFilePicker.upload')}</Button>
      {fileInput}
    </Stack>}
    {failure}{folderDialog}
  </Stack>;
});

export default LocalFilePicker;
