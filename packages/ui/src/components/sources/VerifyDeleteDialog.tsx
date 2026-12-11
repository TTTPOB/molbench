import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import { useTranslation } from '@molbench/i18n';
import { Button } from '@mui/material';
import React from 'react';
import type { WorkbenchView } from '../WorkbenchViewContext';

type BranchImpact = ReturnType<WorkbenchView['branchImpact']>;
type Props = {
  dialogOpen: boolean;
  setDialogOpen: (open: boolean) => void;
  onClickDelete: React.ComponentProps<typeof Button>['onClick'];
  impact?: Pick<NonNullable<BranchImpact>, 'sourceIds' | 'sequenceIds'>;
  materials?: readonly {
    id: NonNullable<BranchImpact>['sequenceIds'][number];
    name: NonNullable<ReturnType<WorkbenchView['getMaterialDisplayName']>>;
    length?: number;
  }[];
  name?: ReturnType<WorkbenchView['getMaterialDisplayName']>;
};

function VerifyDeleteDialog({ dialogOpen, setDialogOpen, onClickDelete, impact, materials = [], name = materials[0]?.name }: Props) {
  const { t } = useTranslation('ui');
  return (
    <WorkbenchDialog
      title={t('ui:delete_this_source_and_all_its_children', { name })}
      actions={
        <>
          <Button variant="contained" color="error" onClick={onClickDelete}>
            {t('ui:processGraph.deleteBranch')}
          </Button>
          <Button variant="text" autoFocus
            onClick={() => {
              setDialogOpen(false);
            }}
          >
            {t('ui:cancel')}
          </Button>
        </>
      }
      open={dialogOpen}
      onClose={() => setDialogOpen(false)}
      className="verify-delete-dialog"
    >{impact && <>
      <p>{t(impact.sourceIds.length > 1 ? 'ui:affected_branch' : impact.sequenceIds.length ? 'ui:affected_material_only' : 'ui:affected_step_only', { steps: impact.sourceIds.length, materials: impact.sequenceIds.length })}</p>
      <ul>{materials.map(material => <li key={material.id}>{material.name}
        {material.length !== undefined && <> · {t('ui:processGraph.lengthBp', { length: material.length })}</>}
      </li>)}</ul>
      <p>{t('ui:stepFacts.deleteUndo')}</p>
    </>}</WorkbenchDialog>
  );
}

export default VerifyDeleteDialog;
