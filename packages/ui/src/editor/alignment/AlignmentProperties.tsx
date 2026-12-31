import WorkbenchDialog from '../../components/dialogs/WorkbenchDialog';
import React, { useMemo } from 'react';
import { Button, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { calculateAminoAcidFrequency } from '@molbench/core/editor/alignmentFrequencies';
import type { ColumnRange } from '@molbench/core/alignmentColumns';
import type { AlignmentDifference } from '@molbench/core/editor/alignmentDifferences';
import type { AlignmentTrack } from '@molbench/core/editor/alignmentTrack';
import PropertyTable from '../properties/PropertyTable.tsx';

export default function AlignmentProperties({ track, selection, selectionTrackName, differences, onClose, onNavigate }: {
  track: AlignmentTrack | null; selection: ColumnRange | null; selectionTrackName?: string; differences: readonly AlignmentDifference[];
  onClose: () => void; onNavigate: (range: ColumnRange) => void;
}) {
  const { t } = useTranslation();
  const bases = track ? selection ? track.map.aligned.slice(selection.startColumn, selection.endColumn) : track.map.aligned : '';
  const frequencies = useMemo(() => calculateAminoAcidFrequency(bases, false), [bases]);
  const columns = useMemo(() => [
    { id: 'start', label: t('ove:start'), copyHeader: t('ove:start'), numeric: true, value: (item: AlignmentDifference) => item.startColumn + 1 },
    { id: 'end', label: t('ove:end'), copyHeader: t('ove:end'), numeric: true, value: (item: AlignmentDifference) => item.endColumn },
  ], [t]);
  return <WorkbenchDialog open={track !== null} onClose={onClose} hideCloseButton closeOnBackdrop title={t('ove:trackProperties')}
    actions={<Button onClick={onClose}>{t('ove:closeEsc')}</Button>}>
      {track && <Stack spacing={1.5}>
        <Typography component="div">{t('ove:name')}: {track.name}</Typography>
        <Typography component="div">{t('ove:length')}: {track.sequence.length}</Typography>
        {track.molecularWeight !== undefined && <Typography component="div">{t('ove:molecularWeight')}: {track.molecularWeight.toFixed(2)}</Typography>}
        {selectionTrackName && <Typography component="div">{t('ui:alignmentView.selectionTrack', { name: selectionTrackName })}</Typography>}
        <Typography component="div">{t('ui:alignmentView.columns', { start: selection ? selection.startColumn + 1 : 1, end: selection?.endColumn ?? track.map.aligned.length })}</Typography>
        <Typography variant="subtitle2">{t('ove:mismatchCount', { count: differences.reduce((sum, item) => sum + item.endColumn - item.startColumn, 0) })}</Typography>
        {differences.length > 0 && <PropertyTable label={t('ove:differences')} records={differences} columns={columns}
          getRowId={item => item.startColumn + ':' + item.endColumn + ':' + item.type}
          rowLabel={item => t('ui:alignmentView.columns', { start: item.startColumn + 1, end: item.endColumn })}
          onActivate={item => { onNavigate(item); onClose(); }} />}
        <Typography variant="subtitle2">{t('ove:basePairFrequencies')}</Typography>
        <Table size="small" aria-label={t('ove:basePairFrequencies')}>
          <TableHead><TableRow><TableCell>{t('ove:base')}</TableCell><TableCell align="right">{t('ove:count')}</TableCell><TableCell align="right">{t('ove:percentage')}</TableCell></TableRow></TableHead>
          <TableBody>{Object.entries(frequencies.frequencies).map(([base, count]) => <TableRow key={base}>
            <TableCell>{base === '-' ? t('ove:gaps') : base}</TableCell><TableCell align="right">{count.count}</TableCell><TableCell align="right">{count.percentage.toFixed(2)}%</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </Stack>}
  </WorkbenchDialog>;
}
