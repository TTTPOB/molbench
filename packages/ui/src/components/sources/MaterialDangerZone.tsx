import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Button } from '@mui/material';
import VerifyDeleteDialog from './VerifyDeleteDialog';
import { useProjectChanges, useProjectView } from '../WorkbenchViewContext';

// List the affected materials before confirming deletion.
function MaterialDangerZone({ sourceId, onDeleted, onError }: { sourceId: number; onDeleted?: () => void; onError?: (error: Error) => void }) {
  const { t } = useTranslation('ui');
  const { commitProjectChange } = useProjectChanges();
  const { branchImpact, getMaterialDisplayName, getConfirmedSequenceData } = useProjectView();
  const [confirmation, setConfirmation] = React.useState<Pick<React.ComponentProps<typeof VerifyDeleteDialog>, 'impact' | 'materials' | 'name'> | null>(null);
  const closeConfirmation = () => setConfirmation(null);
  const confirmDeletion = () => {
    const impact = branchImpact(sourceId);
    const materials = impact?.sequenceIds.map(id => ({
      id, name: getMaterialDisplayName(id) || `#${id}`,
      length: getConfirmedSequenceData(id)?.sequence?.length,
    }));
    // Keep the confirmed list available while the deletion updates the store.
    const name = getMaterialDisplayName(sourceId) || `#${sourceId}`;
    setConfirmation({ impact, materials, name });
  };
  const deleteMaterial = () => {
    Promise.resolve(commitProjectChange({ operation: 'previewDeleteBranch', sourceId }))
      .then(() => { closeConfirmation(); onDeleted?.(); })
      .catch(error => { closeConfirmation(); onError?.(error); });
  };
  return <>
    <div className="cloning-node-dialog-danger">
      <Button color="error" size="small" onClick={confirmDeletion}>
        {t('ui:processGraph.deleteBranch')}
      </Button>
    </div>
    <VerifyDeleteDialog dialogOpen={!!confirmation} setDialogOpen={closeConfirmation} impact={confirmation?.impact} materials={confirmation?.materials} name={confirmation?.name} onClickDelete={deleteMaterial} />
  </>;
}

export default React.memo(MaterialDangerZone);
