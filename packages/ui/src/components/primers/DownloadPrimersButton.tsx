import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Button } from '@mui/material';
import PrimerExportDialog from './PrimerExportDialog.tsx';
import { projectPrimerExportRows } from './primerTableExport.ts';

type Props = { primers: Parameters<typeof projectPrimerExportRows>[0]; pcrDetails?: Parameters<typeof projectPrimerExportRows>[1] };

export default function DownloadPrimersButton({ primers, pcrDetails = [] }: Props) {
  const { t } = useTranslation('ui');
  const [open, setOpen] = React.useState(false);
  return <>
    <Button disabled={!primers.length} onClick={() => setOpen(true)}>{t('ui:download_primers')}</Button>
    {open && <PrimerExportDialog scope="project" rows={projectPrimerExportRows(primers, pcrDetails)} onClose={() => setOpen(false)} />}
  </>;
}
