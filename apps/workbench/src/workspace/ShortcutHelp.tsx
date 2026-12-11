import React from 'react';
import { t, useTranslation } from '@molbench/i18n';
import { Box, Table, TableBody, TableCell, TableRow, Typography } from '@mui/material';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import { fileShortcuts, libraryShortcuts, historyShortcuts, sequenceShortcuts } from './workbenchShortcuts.ts';

const native = [
  ['copy', 'Ctrl/Cmd+C'], ['cut', 'Ctrl/Cmd+X'], ['paste', 'Ctrl/Cmd+V'],
  ['selectAll', 'Ctrl/Cmd+A'],
  ['deleteFocused', 'Delete / Backspace'], ['deleteFocusedSequence', 'Shift+Delete / Shift+Backspace'],
];
export default function ShortcutHelp({ open, onClose }: Pick<React.ComponentProps<typeof WorkbenchDialog>, 'open' | 'onClose'>) {
  useTranslation('collab');
  const shortcuts = [...fileShortcuts, ...libraryShortcuts, ...historyShortcuts, ...sequenceShortcuts, ...native.map(([id, label]) => ({ id, label }))];
  // Two columns keep the whole reference inside a 900px-high viewport instead of clipping its last row.
  const half = Math.ceil(shortcuts.length / 2);
  const columns = [shortcuts.slice(0, half), shortcuts.slice(half)];
  return <WorkbenchDialog open={open} onClose={onClose} title={t('collab:shortcuts.title')} maxWidth="md">
    <Typography variant="body2" sx={{ mb: 2 }}>{t('collab:shortcuts.focusHint')}</Typography>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, columnGap: 3 }}>
      {columns.map((column, index) => <Box key={index} sx={index ? { borderLeft: { md: 1 }, borderColor: 'divider', pl: { md: 3 } } : undefined}>
        <Table size="small" aria-label={t('collab:shortcuts.title')} sx={{ '& .MuiTableCell-root': { py: 0.5 } }}><TableBody>
          {column.map(({ id, label }) => <TableRow key={id}>
            <TableCell>{t('collab:shortcuts.' + id)}</TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}><kbd>{label}</kbd></TableCell>
          </TableRow>)}
        </TableBody></Table>
      </Box>)}
    </Box>
  </WorkbenchDialog>;
}
