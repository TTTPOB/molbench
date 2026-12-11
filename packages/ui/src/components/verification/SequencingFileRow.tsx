import React from 'react';
import { useTranslation } from '@molbench/i18n';
import DeleteIcon from '@mui/icons-material/Delete';
import DownloadIcon from '@mui/icons-material/Download';
import {
  TableCell,
  TableRow,
  IconButton, Button,
} from '@mui/material';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type FileName = ProjectSnapshotData['files'][number]['file_name'];
interface Props {
  fileName: FileName;
  removeFile: (name: FileName) => void | Promise<void>;
  downloadFile: (name: FileName) => void | Promise<void>;
  onSelectRead?: (name: FileName) => unknown;
}

function SequencingFileRow({ fileName, removeFile, downloadFile, onSelectRead }: Props) {
  const { t } = useTranslation('ui');

  return (
    <TableRow>
      <TableCell sx={{ display: 'flex', alignItems: 'center' }}>
        <IconButton color="error" aria-label={t('ui:delete_named_file', { file: fileName })} onClick={() => removeFile(fileName)}>
          <DeleteIcon />
        </IconButton>
        <IconButton aria-label={t('ui:download_named_file', { file: fileName })} onClick={() => downloadFile(fileName)} color="inherit">
          <DownloadIcon />
        </IconButton>
      </TableCell>
      <TableCell>
        {onSelectRead ? <Button onClick={() => onSelectRead(fileName)} aria-label={t('ui:view_sequencing_read', { file: fileName })}>{fileName}</Button> : fileName}
      </TableCell>
      <TableCell>
        {t('ui:sequencing_file')}
      </TableCell>
    </TableRow>
  );
}

export default SequencingFileRow;
