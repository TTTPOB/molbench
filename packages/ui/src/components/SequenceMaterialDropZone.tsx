import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Tooltip } from '@mui/material';
import UploadFile from '@mui/icons-material/UploadFile';
import CancelIcon from '@mui/icons-material/Cancel';
import useDragAndDropFile from '../hooks/useDragAndDropFile';
import useCloningAlerts from '../hooks/useCloningAlerts';
import { useWorkbenchView } from './WorkbenchViewContext';

export default function SequenceMaterialDropZone({ children }: React.PropsWithChildren) {
  const { t } = useTranslation('ui');
  const { importMaterials } = useWorkbenchView();
  const { addAlert } = useCloningAlerts();
  const { isDragging, handleDragLeave, handleDragOver, handleDrop, files, clearFiles } = useDragAndDropFile();
  React.useEffect(() => {
    if (!files.length) return;
    const submitted = Array.from(files);
    clearFiles();
    if (submitted.some(file => /\.(json|zip)$/i.test(file.name))) {
      addAlert({ severity: 'error', message: t('ui:open_complete_projects_from_the_file_panel_above_only_the_current_schemaversion_1_env') });
      return;
    }
    // The application callback reads materials and creates one batch candidate, never commits.
    importMaterials(submitted).catch(error => addAlert({ severity: 'error', message: error.message }));
  }, [files, clearFiles, importMaterials, addAlert, t]);
  return <div data-testid="sequence-material-drop-zone" onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}
    className={`${isDragging ? 'dragging-file' : ''} cloning-history`}>
    {isDragging ? <div className="drag-file-wrapper"><div className="drag-file-container">
      <div className="drag-file-close"><Tooltip arrow title={t('ui:close_back_to_cloning')} placement="top">
        <CancelIcon type="button" onClick={handleDragLeave} className="cancel-icon" sx={{ cursor: 'pointer' }} />
      </Tooltip></div>
      <h2>{t('ui:drop_sequence_materials')}</h2>
      <UploadFile color="primary" sx={{ fontSize: 200 }} />
    </div></div> : children}
  </div>;
}
