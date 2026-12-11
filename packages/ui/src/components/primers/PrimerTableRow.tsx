import { useTranslation } from '@molbench/i18n';
import { IconButton, TableCell, TableRow, Tooltip } from '@mui/material';
import React from 'react';
import type { usePCRDetails } from './primer_details/usePCRDetails';
import type { WorkbenchView } from '../WorkbenchViewContext';

import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import SearchIcon from '@mui/icons-material/Search';
import PrimerDetailsTds from './primer_details/PrimerDetailsTds';
import PrimerInfoIcon from './primer_details/PrimerInfoIcon';

type RowPrimer = React.ComponentProps<typeof PrimerInfoIcon>['primerDetails'];
interface Props {
  primerDetails: RowPrimer;
  deletePrimer: (id: RowPrimer['id']) => unknown;
  canBeDeleted: boolean;
  onEditClick: (id: RowPrimer['id']) => void;
  pcrDetails: ReturnType<typeof usePCRDetails>['pcrDetails'];
  onFindBindingSites?: WorkbenchView['openExistingPrimerBindings'];
}

function PrimerTableRow({ primerDetails, deletePrimer, canBeDeleted, onEditClick, pcrDetails, onFindBindingSites }: Props) {
  const { t } = useTranslation('ui');
  const deleteMessage = canBeDeleted ? t('ui:delete') : t('ui:cannot_delete_primer_in_use');

  return (
    <TableRow hover data-primer-id={primerDetails.id}>
      <TableCell sx={{ width: '1%', whiteSpace: 'nowrap' }}>
        <Tooltip arrow title={deleteMessage} placement="top">
          <span><IconButton aria-label={t('ui:delete')} color="error" disabled={!canBeDeleted} onClick={() => deletePrimer(primerDetails.id)}>
            <DeleteIcon />
          </IconButton></span>
        </Tooltip>
        <Tooltip arrow title={t('ui:edit')} placement="top">
          <IconButton aria-label={t('ui:edit')} onClick={() => onEditClick(primerDetails.id)}>
            <EditIcon />
          </IconButton>
        </Tooltip>
        <PrimerInfoIcon primerDetails={primerDetails} pcrDetails={pcrDetails} />
        {onFindBindingSites && <Tooltip arrow title={t('ui:find_binding_sites_on_the_current_template_preserve_primer_identity')} placement="top">
          <IconButton aria-label={t('ui:find_primer_binding_sites', { name: primerDetails.name, id: primerDetails.id })} onClick={() => onFindBindingSites({ primerId: primerDetails.id })}><SearchIcon /></IconButton>
        </Tooltip>}
      </TableCell>
      <TableCell>{primerDetails.name}</TableCell>
      <PrimerDetailsTds
        primerDetails={primerDetails}
        pcrDetails={pcrDetails}
      />
      <TableCell sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere', minWidth: 180 }}>{primerDetails.sequence}</TableCell>
    </TableRow>
  );
}

export default PrimerTableRow;
