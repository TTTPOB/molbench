import React from 'react';
import { t, useTranslation } from '@molbench/i18n';
import { Box, Table, TableBody, TableCell, TableRow, Typography } from '@mui/material';
import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import { fileShortcuts, helpShortcuts, libraryShortcuts, historyShortcuts, sequenceShortcuts } from './workbenchShortcuts.ts';
import { nativeShortcuts } from './nativeShortcuts.ts';
import { shortcutLabel } from './shortcutLabel.ts';

const viewIds = new Set(['find', 'goTo', 'select', 'selectInverse', 'print', 'viewMap', 'viewSequence', 'toggleMapLayout', 'viewAlignments']);
const columns = [
  [
    { id: 'workspaceGroup', shortcuts: [...fileShortcuts, ...libraryShortcuts, ...helpShortcuts] },
    { id: 'canvasNavigationGroup', shortcuts: sequenceShortcuts.filter(({ id }) => viewIds.has(id)), hint: 'focusHint' },
  ],
  [
    { id: 'historyGroup', shortcuts: historyShortcuts, hint: 'historyHint' },
    { id: 'canvasEditGroup', shortcuts: [...sequenceShortcuts.filter(({ id }) => !viewIds.has(id)), ...nativeShortcuts], hint: 'editFocusHint' },
  ],
];

export default function ShortcutHelp({ open, onClose }: Pick<React.ComponentProps<typeof WorkbenchDialog>, 'open' | 'onClose'>) {
  useTranslation('collab');
  return <WorkbenchDialog open={open} onClose={onClose} title={t('collab:shortcuts.title')} maxWidth="lg" PaperProps={{ sx: { maxWidth: 940 } }} closeOnBackdrop>
    <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 2 }}>
      <Typography variant="body2">{t('collab:shortcuts.inputHint')}</Typography>
      <Typography variant="body2" fontWeight={600}>{t('collab:shortcuts.holdHint')}</Typography>
    </Box>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, minmax(0, 1fr))' }, columnGap: 6, rowGap: 2 }}>
      {columns.map(column => <Box key={column[0].id} sx={{ display: 'grid', alignContent: 'start', gap: 2 }}>
        {column.map(({ id, shortcuts, hint }) => {
          const heading = t('collab:shortcuts.' + id);
          return <section key={id}>
            <Typography component="h3" variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>{heading}</Typography>
            {hint && <Typography variant="body2" color="text.secondary">{t('collab:shortcuts.' + hint)}</Typography>}
            <Table size="small" aria-label={heading} sx={{ '& .MuiTableCell-root': { px: 0, py: 0.375 } }}><TableBody>
              {shortcuts.map(({ id, label }) => <TableRow key={id}>
                <TableCell component="th" scope="row" sx={{ width: '50%' }}>{t('collab:shortcuts.' + id)}</TableCell>
                <TableCell>
                  <Box sx={{ pl: 1 }}>
                    {shortcutLabel(label).split(' / ').map((combo, index) => <React.Fragment key={combo}>
                      {index > 0 && ' / '}
                      <Box component="kbd" sx={{
                        display: 'inline-block', fontFamily: 'inherit', fontWeight: 600, fontSize: 13, whiteSpace: 'nowrap', px: 0.75,
                        bgcolor: 'action.hover', border: 1, borderColor: 'divider', borderRadius: 1,
                      }}>{combo}</Box>
                    </React.Fragment>)}
                  </Box>
                </TableCell>
              </TableRow>)}
            </TableBody></Table>
          </section>;
        })}
      </Box>)}
    </Box>
  </WorkbenchDialog>;
}
