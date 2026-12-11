import { useTranslation } from '@molbench/i18n';
import React from 'react';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import { Button, Tooltip, IconButton } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';

// Shared starting-material action for the graph empty state and canvas ghost.
function NewSourceBox({ inputSequencesIds = [], presentation = 'icon' }: { inputSequencesIds?: number[]; presentation?: 'icon' | 'ghost' | 'button' }) {
  const { t } = useTranslation('ui');
  const { openOperationTask, openStartingMaterial } = useWorkbenchView();
  const onClick = () => {
    if (!inputSequencesIds.length) { openStartingMaterial(); return; }
    openOperationTask({ method: '', inputIds: inputSequencesIds }).catch(() => {});

  };
  const label = inputSequencesIds.length === 0 ? t('ui:add_starting_material') : t('ui:add_cloning_step');
  if (presentation === 'ghost') return <Button type="button" variant="text" className="cloning-graph-ghost-button" onClick={onClick}><span aria-hidden="true">＋</span>{label}</Button>;
  if (presentation === 'button') return <Button type="button" variant="contained" color="primary" onClick={onClick}>{label}</Button>;
  const tooltipText = <div className="tooltip-text">{label}</div>;
  return (
    <IconButton type="submit" aria-label={label} sx={{ height: 'fit-content' }} onClick={onClick}>
      <Tooltip title={tooltipText} arrow placement="bottom">
        <AddCircleIcon sx={{ fontSize: '1.8em' }} className="node-corner-icon" color="primary" />
      </Tooltip>
    </IconButton>
  );
}

export default NewSourceBox;
