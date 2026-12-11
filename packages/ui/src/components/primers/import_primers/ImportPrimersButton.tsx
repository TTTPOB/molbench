import { useTranslation } from '@molbench/i18n';
import React, { useState } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { Button } from '@mui/material';
import LocalFilePicker from '../../LocalFilePicker.tsx';
import WorkbenchDialog from '../../dialogs/WorkbenchDialog';
import useCloningAlerts from '../../../hooks/useCloningAlerts';
import './styles.css';

import { primersFromTextFile } from '@molbench/utils/fileParsers';
import PrimersImportTable from './ImportPrimersTable';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type ImportedPrimer = Awaited<ReturnType<typeof primersFromTextFile>>[number];
interface ImportPrimersButtonProps {
  addPrimers: (primers: Pick<ImportedPrimer, 'name' | 'sequence'>[]) => unknown;
}

function ImportPrimersButton({ addPrimers }: ImportPrimersButtonProps) {
  const { t } = useTranslation('ui');
  const { addAlert } = useCloningAlerts();
  const existingNames = useSelector((state: { cloning: Pick<ProjectSnapshotData, 'primers'> }) => state.cloning.primers.map((p) => p.name), shallowEqual);

  const [openModal, setOpenModal] = useState(false);
  const [importedPrimers, setImportedPrimers] = useState<ImportedPrimer[]>([]);
  const [saving, setSaving] = useState(false);
  const importButtonDisabled = importedPrimers.every((primer) => primer.error !== '');

  // Function to handle file selection
  const handleFileUpload: React.ComponentProps<typeof LocalFilePicker>['onFiles'] = async ([fileUploaded]) => {
    try {
      const uploadedPrimers = await primersFromTextFile(fileUploaded, existingNames);
      const seenNames = new Set(existingNames), clashes = new Set<string>();
      for (const primer of uploadedPrimers) {
        const name = primer.name.trim();
        if (seenNames.has(name)) clashes.add(name);
        seenNames.add(name);
      }
      if (clashes.size) throw new Error(t('collab:business.PRIMER_NAMES_CLASH', { names: [...clashes].join(', ') }));
      setImportedPrimers(uploadedPrimers);
      setOpenModal(true);
    } catch (error) {
      addAlert({
        message: error instanceof Error ? error.message : String(error),
        severity: 'error',
      });
    }
  };

  const handleImportClick = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await addPrimers(importedPrimers.filter(primer => primer.error === '').map(({ name, sequence }) => ({ name, sequence })));
      setOpenModal(false);
    } catch (error) { addAlert({ message: error instanceof Error ? error.message : String(error), severity: 'error' }); }
    finally { setSaving(false); }
  };

  return (
    <>
      <LocalFilePicker label={t('ui:import_from_file')} accept=".csv,.tsv" onFiles={handleFileUpload}
        buttonProps={{ title: t('ui:upload_a_csv_or_tsv_file_with_headers_name_and_sequence') }} />

      <WorkbenchDialog
        open={openModal}
        title={t('ui:import_primers_preview')}
        onClose={() => setOpenModal(false)}
        maxWidth="md"
        PaperProps={{ sx: { maxWidth: 800, maxHeight: '80vh' } }}
        actions={
          <>
            <Button variant="text" onClick={() => setOpenModal(false)}>
              {t('ui:cancel')}
            </Button>
            <Button variant="contained" color="primary" disabled={importButtonDisabled || saving} onClick={handleImportClick}>
              {t('ui:import_valid_primers')}
            </Button>
          </>
        }
      >
        <PrimersImportTable importedPrimers={importedPrimers} />
      </WorkbenchDialog>
    </>
  );
}

export default ImportPrimersButton;
