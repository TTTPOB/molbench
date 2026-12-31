import { isMolecularMethod } from '@molbench/core/molecularMethods';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

interface Props {
  id: ProjectSnapshotData['sources'][number]['id']; completed: boolean; onEditStep: () => void; editStepDisabledReason?: string;
  onReplaceMaterial?: () => void; disabled?: boolean;
}
import { Button, Menu, MenuItem, Tooltip } from '@mui/material';
import DownloadSequenceFileDialog from './DownloadSequenceFileDialog';
import EditSequenceNameDialog from './EditSequenceNameDialog';
import { useMaterialFiles, useProjectChanges, useProjectView, type SequenceFileExport } from './WorkbenchViewContext';
import VerificationFileDialog from './verification/VerificationFileDialog';

export function stepUnavailableReason(source: ProjectSnapshotData['sources'][number] | undefined, completed: boolean) {
  if (source?.project_reference) return t('collab:projectReferences.noEditableStep');
  // Imports fill placeholders, but would add a new material instead of replacing a completed one.
  const method = sourceTaskMethod(source?.type);
  return method && (!completed || isMolecularMethod(method)) ? '' : t('collab:documentMenu.noEditableStep');
}

export function RenameMaterialDialog({ id, onClose }: { id: Props['id']; onClose: () => void }) {
  const { commitProjectChange } = useProjectChanges();
  const { getMaterialDisplayName } = useProjectView();
  return <EditSequenceNameDialog currentName={getMaterialDisplayName(id) ?? ''}
    onRename={name => commitProjectChange({ operation: 'previewRenameMaterial', sequenceId: id, name })}
    dialogOpen setDialogOpen={open => { if (!open) onClose(); }} />;
}

// Keep the main editing actions visible and group occasional material actions.
function MaterialActions({ id, completed, onEditStep, editStepDisabledReason, onReplaceMaterial, disabled = false }: Props) {
  const { t } = useTranslation('ui');
  const { bindSequenceExport } = useMaterialFiles();
  const [renameOpen, setRenameOpen] = React.useState(false);
  const [downloadTarget, setDownloadTarget] = React.useState<SequenceFileExport | null>(null);
  const [verificationOpen, setVerificationOpen] = React.useState(false);
  const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null);
  const menuId = React.useId();
  const choose = (action: () => void) => { setMenuAnchor(null); action(); };
  return <>
    <div className="cloning-node-dialog-secondary">
      <Tooltip title={editStepDisabledReason ?? ''} describeChild><span tabIndex={editStepDisabledReason ? 0 : undefined}>
        <Button size="small" disabled={!!editStepDisabledReason} onClick={onEditStep}>{t('ui:processGraph.editStep')}</Button>
      </span></Tooltip>
      {completed && <Button variant="text" size="small" aria-haspopup="menu" aria-controls={menuAnchor ? menuId : undefined}
        aria-expanded={!!menuAnchor} onClick={event => setMenuAnchor(event.currentTarget)}>{t('ui:stepFacts.moreActions')}</Button>}
    </div>
    <Menu id={menuId} anchorEl={menuAnchor}
      anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      open={!!menuAnchor} onClose={() => setMenuAnchor(null)}>
      <MenuItem disabled={disabled} onClick={() => choose(() => setRenameOpen(true))}>{t('ui:processGraph.renameMaterial')}</MenuItem>
      <MenuItem disabled={disabled} onClick={() => choose(() => setVerificationOpen(true))}>{t('ui:verification_files')}</MenuItem>
      <MenuItem onClick={() => choose(() => setDownloadTarget(bindSequenceExport(id)))}>{t('ui:export_sequence')}</MenuItem>
      {onReplaceMaterial && <MenuItem disabled={disabled} onClick={() => choose(onReplaceMaterial)}>{t('ui:stepFacts.replaceMaterial')}</MenuItem>}
    </Menu>
    {renameOpen && <RenameMaterialDialog id={id} onClose={() => setRenameOpen(false)} />}
    {verificationOpen && <VerificationFileDialog id={id} dialogOpen setDialogOpen={setVerificationOpen} />}
    {downloadTarget && <DownloadSequenceFileDialog target={downloadTarget} dialogOpen setDialogOpen={open => { if (!open) setDownloadTarget(null); }} />}
  </>;
}

export default React.memo(MaterialActions);
