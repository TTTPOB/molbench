import React from 'react';
import { useTranslation } from '@molbench/i18n';
import DeleteIcon from '@mui/icons-material/Delete';
import DownloadIcon from '@mui/icons-material/Download';
import {
  Box,
  Button,
  IconButton,
  TableCell,
  TableRow,
  Tooltip,
} from '@mui/material';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type FileName = ProjectSnapshotData['files'][number]['file_name'];
interface Props {
  fileName: FileName;
  visibility?: React.ReactNode;
  removeFile: (name: FileName) => void | Promise<void>;
  downloadFile: (name: FileName) => void | Promise<void>;
  onSelectRead?: (name: FileName) => unknown;
}

function SequencingFileRow({ fileName, visibility, removeFile, downloadFile, onSelectRead }: Props) {
  const { t } = useTranslation('ui');
  const name = <Box component="span" tabIndex={onSelectRead ? undefined : 0} sx={{ display: 'block', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fileName}</Box>;

  return (
    <TableRow>
      <TableCell sx={{ px: .5, py: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          {visibility}
          <IconButton size="small" color="error" aria-label={t('ui:delete_named_file', { file: fileName })} onClick={() => removeFile(fileName)}>
            <DeleteIcon />
          </IconButton>
          <IconButton size="small" aria-label={t('ui:download_named_file', { file: fileName })} onClick={() => downloadFile(fileName)}>
            <DownloadIcon />
          </IconButton>
        </Box>
      </TableCell>
      <TableCell sx={{ py: .5 }}>
        <Tooltip title={fileName} describeChild slotProps={{ tooltip: { sx: { overflowWrap: 'anywhere' } } }}>
          {onSelectRead ? <Button sx={{ maxWidth: '100%', minWidth: 0, px: .5 }} onClick={() => onSelectRead(fileName)} aria-label={t('ui:view_sequencing_read', { file: fileName })}>{name}</Button> : name}
        </Tooltip>
      </TableCell>
      {!onSelectRead && <TableCell>{t('ui:sequencing_file')}</TableCell>}
    </TableRow>
  );
}

export default SequencingFileRow;
