import { t, useTranslation } from '@molbench/i18n';
import { fileActionReason } from './fileActionReason.ts';
import React, { useRef, useState } from 'react';
import { LocalFilePicker } from '@molbench/ui/components';
import { DOCUMENT_FILE_ACCEPT, SEQUENCE_FILE_ACCEPT } from '@molbench/utils/sequenceFileSelection';
import { Alert, Box, Button, Divider, Menu, MenuItem, Snackbar, Tooltip, type MenuItemProps } from '@mui/material';

import { BrowserFileContext } from '@molbench/ui/components/BrowserFileContext.tsx';
import useFileShortcuts from './useFileShortcuts.ts';
import { SequenceFileCommands } from '../editor/SequenceFileCommands';
import { hasUncommittedSequenceInput } from '../editor/editorComposition.ts';
import { fileShortcuts } from '../workspace/workbenchShortcuts.ts';

type PickerProps = React.ComponentProps<typeof LocalFilePicker>;
type Severity = NonNullable<React.ComponentProps<typeof Alert>['severity']>;
type Action<Args extends unknown[] = []> = (...args: Args) => void | Promise<unknown>;
type Props = {
  dirty?: boolean; busy?: boolean; commandPending?: boolean; hasDraft?: boolean; requiresDraftResolution?: boolean; documentKind?: 'project' | 'molecule'; noDocument?: boolean;
  onNewProject?: Action; onDuplicateProject?: Action; onOpenFolder?: Action;
  onOpenFiles?: Action<Parameters<PickerProps['onFiles']>>; onOpenHandles?: PickerProps['onOpenHandles']; beforePickOpen?: PickerProps['beforePick'];
  openPickerOptions?: PickerProps['pickerOptions']; onSave?: Action; onSaveAs?: Action; onSaveMolecule?: Action;
  onExportProject?: Action; onExportSequence?: Action<['genbank' | 'fasta']>; onExportPrimers?: Action;
  onImportMaterials?: Action<[File[]]>; status?: unknown; fileLocation?: string; historyNavigation?: React.ReactNode; editorCommands?: React.ReactNode;
  onError?: (cause: unknown, context: string) => void;
};
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
const SEVERITIES: Severity[] = ['info', 'success', 'warning', 'error'];
const isSeverity = (value: unknown): value is Severity => SEVERITIES.some(item => item === value);
const toMessages = (status: unknown, fallback: Severity = 'info'): { severity: Severity; message: string | undefined }[] => {
  if (!status) return [];
  if (typeof status === 'string') return [{ severity: fallback, message: status }];
  if (Array.isArray(status)) return status.flatMap((item: unknown) => toMessages(item, fallback));
  if (!isRecord(status)) return [{ severity: fallback, message: String(status) }];
  const severity = isSeverity(status.severity) ? status.severity : status.state === 'error' ? 'error' : fallback;
  return [
    ...(status.message ? [{ severity, message: String(status.message) }] : []),
    ...toMessages(status.messages, severity),
    ...(Array.isArray(status.details) ? status.details.map((detail: unknown) => ({ severity,
      message: typeof detail === 'string' ? detail : isRecord(detail) && detail.message != null ? String(detail.message) : JSON.stringify(detail) })) : []),
  ];
};

export function FileStatusNotices({ status }: Pick<Props, 'status'>) {
  return <>{toMessages(status).filter(({ severity }) => severity === 'warning' || severity === 'error').map(({ severity, message }, index) =>
    <Alert key={index} severity={severity} data-testid={`files-status-message-${index}`}>{message}</Alert>)}</>;
}

// Keep the actual MenuItem in place when a command changes availability.
const FileMenuItem = React.forwardRef<HTMLLIElement, MenuItemProps & { reason: string }>(
  function FileMenuItem({ reason, disabled, onClick, onKeyDown, ...props }, ref) {
    return <Tooltip describeChild title={reason} placement="right">
      <MenuItem {...props} ref={ref} aria-disabled={disabled || undefined} aria-description={reason || undefined}
        sx={disabled ? { color: 'text.disabled' } : undefined} onClick={disabled ? undefined : onClick} onKeyDown={disabled ? undefined : onKeyDown} />
    </Tooltip>;
  },
);

// File contents, transactions and save receipts belong to the integration.
export default function ProjectFilesPanel({
  dirty = false, busy = false, commandPending, hasDraft = false, requiresDraftResolution = hasDraft, documentKind = 'project', noDocument = false,
  onNewProject, onDuplicateProject, onOpenFolder,
  onOpenFiles, onOpenHandles, beforePickOpen, openPickerOptions, onSave, onSaveAs, onSaveMolecule, onExportProject, onExportSequence, onExportPrimers, onImportMaterials, status, fileLocation, historyNavigation, editorCommands, onError,
}: Props) {
  useTranslation('collab');
  const fileAccess = React.useContext(BrowserFileContext);
  const addFolder = onOpenFolder ?? fileAccess.chooseDirectory;
  const openRef = useRef<React.ComponentRef<typeof LocalFilePicker>>(null);
  const exportTriggerRef = useRef<HTMLLIElement>(null);
  const fileMenuRef = useRef<HTMLButtonElement>(null);
  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  const closeMenu = () => { setExportAnchor(null); setMenuAnchor(null); };
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const shortcutLabel = (id: string) => <kbd aria-hidden="true" style={{ marginLeft: 'auto', paddingLeft: 24 }}>{fileShortcuts.find(item => item.id === id)?.label}</kbd>;
  const invoke = <Args extends unknown[],>(handler: Action<Args> | undefined, context: string, ...args: Args) => {
    closeMenu();
    if (typeof handler !== 'function') return;
    const report = (cause: unknown) => {
      if (isRecord(cause) && cause.name === 'AbortError' && ['open', 'browse'].includes(context)) return;
      onError?.(cause, context);
    };
    try {
      const result = handler(...args);
      if (result?.then) return result.then(undefined, report);
      return result;
    } catch (cause) { report(cause); }
  };
  const open = () => openRef.current?.open();
  const openFiles = async (...args: Parameters<PickerProps['onFiles']>) => { await invoke(onOpenFiles, 'open', ...args); };
    const shortcutReason = (command: string, event: KeyboardEvent) => event.isComposing || event.keyCode === 229 || hasUncommittedSequenceInput() ? t('collab:projectFiles.finishInput') : busy ? t('collab:workbenchContext.busy') : noDocument && command !== 'open' ? t('collab:documentSessions.noDocument') : requiresDraftResolution && command !== 'open' ? t('collab:projectFiles.resolveDraft')
      : document.querySelector('[role="dialog"], [role="alertdialog"]') ? t('collab:projectFiles.finishDialog') : null;
  useFileShortcuts((command, event) => {
    const reason = shortcutReason(command, event);
    if (reason) { setShortcutError(reason); return; }
    setShortcutError(null);
    if (command === 'open') open();
    else invoke(command === 'saveAs' ? onSaveAs : onSave, command);
  }, (id, event) => !shortcutReason(id, event));
  const messages = toMessages(status);
  const statusState = isRecord(status) && !Array.isArray(status) ? status.state : undefined;
  // Only a disk-save receipt is saved; a backup download never clears dirty state.
  const time = isRecord(status) ? status.time : undefined;
  const savedTime = time && (time instanceof Date || typeof time === 'number' || typeof time === 'string') ? new Date(time instanceof Date ? time.getTime() : time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  const label = statusState === 'unwritten' ? t('collab:projectFiles.notOnDisk')
    : dirty ? t('collab:projectFiles.unsaved')
      : statusState === 'clean' ? t('collab:projectFiles.clean')
        : statusState === 'saved' ? savedTime ? t('collab:projectFiles.savedAt', { time: savedTime }) : t('collab:projectFiles.saved')
          : t('collab:projectFiles.notOnDisk');
  const draftReason = fileActionReason({ busy, hasDraft, noDocument });
  const saveReason = fileActionReason({ busy, hasDraft: requiresDraftResolution, noDocument });
  const fileAction = (labelKey: string, handler: Action | undefined, context: string, shortcut?: string, reason = draftReason) =>
    <FileMenuItem key={context} reason={reason} disabled={!!reason} onClick={() => invoke(handler, context)}>{t(labelKey)}{shortcut && shortcutLabel(shortcut)}</FileMenuItem>;
  const sequenceCommands = React.useContext(SequenceFileCommands);
  const sequenceReason = (id: 'print' | 'exportLocalSequence') => noDocument ? t('collab:documentSessions.noDocument')
    : sequenceCommands?.[id].isDisabled() ?? t('collab:sequenceToolCommands.openDnaForOutput');
  const sequenceAction = (id: 'print' | 'exportLocalSequence', label: string) => fileAction(label, async () => {
    if (!sequenceReason(id)) await sequenceCommands?.[id].handler();
  }, id, undefined, sequenceReason(id) || '');
  const exportReason = sequenceReason('exportLocalSequence') ? saveReason : '';
  const statusDetails = [fileLocation || (isRecord(status) ? status.fileName : undefined), ...messages.map(message => message.message)].filter(Boolean).join('\n');
  return <Box className="workbench-file-actions" data-testid="files-panel">
    <Button ref={fileMenuRef} aria-haspopup="menu" aria-expanded={Boolean(menuAnchor)} disabled={busy} onClick={event => setMenuAnchor(event.currentTarget)}>{t('collab:projectFiles.file')}</Button>
    {editorCommands}
    <Tooltip title={saveReason}><span><Button variant="text" data-shortcut="save" aria-keyshortcuts="Control+S Meta+S" aria-description={saveReason || undefined} data-testid="files-save" disabled={!!saveReason} onClick={() => invoke(onSave, 'save')}>{t('collab:projectFiles.save')}</Button></span></Tooltip>
    {historyNavigation}
    {!noDocument && <span className="workbench-save-status" data-testid="files-status" aria-busy={commandPending} data-dirty={dirty} title={statusDetails} role="status">{label}</span>}
    <Snackbar autoHideDuration={6000} open={!!shortcutError} anchorOrigin={{ vertical: 'top', horizontal: 'center' }} onClose={() => setShortcutError(null)}><Alert severity="warning" onClose={() => setShortcutError(null)}>{shortcutError}</Alert></Snackbar>
    <Menu keepMounted autoFocus={false} anchorEl={menuAnchor} open={Boolean(menuAnchor)} onClose={closeMenu} disableEnforceFocus={Boolean(exportAnchor)}
      TransitionProps={{
        onEntering: paper => {
          // Focus the first action on open, not every time availability changes.
          const list = paper.querySelector<HTMLElement>('[role="menu"]');
          (list?.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? list)?.focus();
        },
        onExited: menu => {
          // Return focus the closing menus dropped (e.g. after a nested export), never focus the user moved elsewhere.
          const active = document.activeElement;
          if ((active === document.body || menu.contains(active)) && !document.querySelector('[role="dialog"], [role="alertdialog"]')) fileMenuRef.current?.focus();
        },
      }}>
      {onNewProject && <MenuItem disabled={busy} onClick={() => invoke(onNewProject, 'newProject')}>{t('collab:projectFiles.newProject')}</MenuItem>}
      <LocalFilePicker presentation="menu" onFolderOpen={closeMenu} ref={openRef} label={t('collab:projectFiles.open')} accept={DOCUMENT_FILE_ACCEPT} multiple disabled={busy}
        onFiles={openFiles} onOpenHandles={onOpenHandles} beforePick={beforePickOpen} pickerOptions={openPickerOptions}
        buttonProps={{ 'aria-keyshortcuts': 'Control+O Meta+O' }} inputProps={{ 'data-testid': 'files-open-input' }} />
      {addFolder && <MenuItem disabled={busy || !window.showDirectoryPicker} onClick={() => invoke(addFolder, 'openFolder')}>{t('collab:library.roots.attach')}</MenuItem>}
      <Divider />
      {fileAction('collab:projectFiles.save', onSave, 'save', 'save', saveReason)}
      {onSaveAs && fileAction('collab:projectFiles.saveAs', onSaveAs, 'saveAs', 'saveAs', saveReason)}
      {onDuplicateProject && fileAction('collab:projectFiles.duplicateProject', onDuplicateProject, 'duplicateProject')}
      <Divider />
      <FileMenuItem ref={exportTriggerRef} reason={exportReason} disabled={!!exportReason} aria-haspopup="menu" aria-expanded={Boolean(exportAnchor)}
        onClick={event => setExportAnchor(event.currentTarget)} onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); setExportAnchor(event.currentTarget); } }}>
        {t('collab:projectFiles.standardExports')}<span aria-hidden="true" style={{ marginLeft: 'auto', paddingLeft: 24 }}>▸</span>
      </FileMenuItem>
      {sequenceAction('print', 'collab:sequenceToolCommands.print')}
      <LocalFilePicker presentation="menu" onFolderOpen={closeMenu} label={t('collab:projectFiles.importMaterials')} accept={SEQUENCE_FILE_ACCEPT} multiple disabled={!!draftReason} disabledReason={draftReason}
        onFiles={async files => { await invoke(onImportMaterials, 'importMaterials', files); }} inputProps={{ 'data-testid': 'files-import-input' }} />
    </Menu>
    <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor && menuAnchor)} onClose={() => setExportAnchor(null)} disableRestoreFocus
      anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      TransitionProps={{ onEntered: element => element.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus(),
        onExited: () => { if (menuAnchor) exportTriggerRef.current?.focus(); } }}
      MenuListProps={{ 'aria-label': t('collab:projectFiles.standardExports'), onKeyDown: event => { if (event.key === 'ArrowLeft') { event.preventDefault(); setExportAnchor(null); } } }}>
      {fileAction('collab:projectFiles.exportGenbank', () => onExportSequence?.('genbank'), 'exportGenbank')}
      {fileAction('collab:projectFiles.exportFasta', () => onExportSequence?.('fasta'), 'exportFasta')}
      {fileAction('collab:projectFiles.exportPrimers', onExportPrimers, 'exportPrimers')}
      {sequenceAction('exportLocalSequence', 'collab:sequenceToolCommands.exportImage')}
      <Divider />
      {fileAction(documentKind === 'molecule' ? 'collab:projectFiles.moleculeBackup' : 'collab:projectFiles.downloadBackup', onExportProject, 'exportProject', undefined, saveReason)}
      {documentKind !== 'molecule' && onSaveMolecule && fileAction('collab:projectFiles.saveMolecule', onSaveMolecule, 'saveMolecule')}
    </Menu>
  </Box>;
}
