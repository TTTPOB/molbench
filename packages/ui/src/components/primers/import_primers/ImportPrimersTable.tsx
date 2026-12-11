import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Table, TableCell, TableRow, TableHead, TableBody, Tooltip } from '@mui/material';
import CancelIcon from '@mui/icons-material/Cancel';
import WarningIcon from '@mui/icons-material/Warning';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';

import type { primersFromTextFile } from '@molbench/utils/fileParsers';

type ImportedPrimer = Awaited<ReturnType<typeof primersFromTextFile>>[number];
interface PrimersImportTableProps {
  importedPrimers: readonly ImportedPrimer[];
}

function CustomTableRow({ primer }: { primer: ImportedPrimer }) {
  const { t } = useTranslation('ui');
  const { name, sequence, error } = primer;

  let msg = t('ui:valid_primer');
  let icon = <CheckCircleIcon color="success" />;
  if (error === 'PRIMER_SEQUENCE_REQUIRED') {
    msg = t('ui:inputErrors.primerRow', { line: primer.sourceLine, message: t('collab:business.PRIMER_SEQUENCE_REQUIRED') });
    icon = <CancelIcon color="error" />;
  } else if (error === 'existing') {
    msg = t('ui:primer_already_exists');
    icon = <WarningIcon color="warning" />;
  }

  return (
    <TableRow>
      <TableCell align="center">
        <Tooltip title={msg} placement="top">{icon}</Tooltip>
        {error === 'PRIMER_SEQUENCE_REQUIRED' && <span>{msg}</span>}
      </TableCell>
      <TableCell>{name}</TableCell>
      <TableCell className="sequence-cell">{sequence}</TableCell>
    </TableRow>
  );
}

function PrimersImportTable({ importedPrimers }: PrimersImportTableProps) {
  const { t } = useTranslation('ui');
  return (
    <Table className="primers-table">
      <TableHead>
        <TableRow>
          <TableCell align="center">{t('ui:status')}</TableCell>
          <TableCell>{t('ui:name')}</TableCell>
          <TableCell>{t('ui:sequence')}</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {importedPrimers.map((primer, index) => (
          <CustomTableRow key={index} primer={primer} />
        ))}
      </TableBody>
    </Table>
  );
}

export default PrimersImportTable;
