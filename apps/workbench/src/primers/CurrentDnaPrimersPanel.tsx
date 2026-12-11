import { t, useTranslation } from '@molbench/i18n';
import React, { useState } from 'react';
import { Box, Button, Checkbox, FormControlLabel, Menu, MenuItem, Stack, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { selectPrimerRows } from './primerTableExport.ts';
import { formatPrimerNotes, formatPrimerOtherMetadata } from '@molbench/ui/components/primers/primerTableExport';
import PrimerExportDialog from '@molbench/ui/components/primers/PrimerExportDialog';
import DataTable from '@molbench/ui/components/DataTable';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import ManualPrimerDialog from '../editor/NativeManualPrimerDialog.tsx';

import type { PhysicalPrimersPanelProps } from '@molbench/ui/components/primers/PrimerDisplayContext';
type RowSelection = Omit<ReturnType<typeof selectPrimerRows<string>>, 'anchor'> & { anchor: Parameters<typeof selectPrimerRows<string>>[2] };
export default function CurrentDnaPrimersPanel({ physicalPrimerVisibility, dnaName, dimensions, tabHeight = 0, onDeleteAnnotations }: PhysicalPrimersPanelProps) {
  useTranslation('collab');
  const { rows, setVisible: onToggleVisibility } = physicalPrimerVisibility;
  const [selection, setSelection] = useState<RowSelection>({ selected: [], anchor: null });
  const [menu, setMenu] = useState<NonNullable<React.ComponentProps<typeof Menu>['anchorPosition']> | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [addingPrimer, setAddingPrimer] = useState(false);
  const { getRecordPrimerEdit } = useWorkbenchView();
  const recordPrimerEdit = getRecordPrimerEdit();
  const [showOtherMetadata, setShowOtherMetadata] = useState(false);
  // Provenance filter: the same distinction the annotation command selects by, so a
  // user can narrow the list to imported bindings and remove them in one action.
  const [provenance, setProvenance] = useState('all');
  const visibleRows = rows.filter(row => provenance === 'all'
    || (provenance === 'linked' ? row.linked : !row.linked));
  const keys = visibleRows.map(row => row.key);
  const selectedRows = visibleRows.filter(row => selection.selected.includes(row.key));
  const deletableIds = selectedRows.flatMap(row => row.annotationIds);
  const select = (event: NonNullable<Parameters<typeof selectPrimerRows>[4]>, key: string) => setSelection(previous => selectPrimerRows(keys, previous.selected, previous.anchor, key, event));
  const toggleVisible = (visible: boolean) => {
    onToggleVisibility?.(selectedRows.map(row => row.key), visible);
    setMenu(null);
  };
  return <Box sx={{ p: 2, minWidth: 0, minHeight: 0, height: typeof dimensions?.height === 'number' ? dimensions.height - tabHeight : '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
    <Stack direction="row" spacing={2} alignItems="center" justifyContent="space-between">
      <Typography variant="subtitle1">{t('collab:currentDnaPrimers.title', { v1: rows.length })}</Typography>
      <Button disabled={!selectedRows.length} onClick={() => setExportOpen(true)}>{t('collab:currentDnaPrimers.exportCount', { v1: selectedRows.length })}</Button>
    </Stack>
    <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1 }}>
      <TextField select size="small" label={t('collab:currentDnaPrimers.provenance')} value={provenance} onChange={event => setProvenance(event.target.value)} sx={{ minWidth: 260 }}>
        <MenuItem value="all">{t('collab:currentDnaPrimers.provenanceAll', { v1: rows.length })}</MenuItem>
        <MenuItem value="linked">{t('collab:currentDnaPrimers.provenanceLinked', { v1: rows.filter(row => row.linked).length })}</MenuItem>
        <MenuItem value="unlinked">{t('collab:currentDnaPrimers.provenanceUnlinked', { v1: rows.filter(row => !row.linked).length })}</MenuItem>
      </TextField>
      <Button color="error" disabled={!deletableIds.length || !onDeleteAnnotations}
        onClick={() => onDeleteAnnotations?.({ annotationIds: deletableIds })}>{t('collab:currentDnaPrimers.deleteSelected', { v1: deletableIds.length })}</Button>
    </Stack>
    <FormControlLabel label={t('collab:currentDnaPrimers.otherMetadata')} control={<Checkbox checked={showOtherMetadata} onChange={event => setShowOtherMetadata(event.target.checked)} />} />
    <DataTable fill stickyHeader aria-label={t('collab:currentDnaPrimers.table')}>
        <caption>{t('ui:primerExport.dnaScope')}</caption>
        <TableHead><TableRow>
          <TableCell padding="checkbox"><Checkbox inputProps={{ 'aria-label': t('collab:currentDnaPrimers.selectAll') }} checked={visibleRows.length > 0 && selectedRows.length === visibleRows.length} indeterminate={selectedRows.length > 0 && selectedRows.length < visibleRows.length} disabled={!visibleRows.length} onChange={event => setSelection({ selected: event.target.checked ? keys : [], anchor: null })} /></TableCell>
          <TableCell>{t('collab:currentDnaPrimers.show')}</TableCell><TableCell>{t('collab:currentDnaPrimers.name')}</TableCell><TableCell>{t('collab:currentDnaPrimers.sequence')}</TableCell><TableCell>{t('collab:currentDnaPrimers.length')}</TableCell><TableCell>{t('collab:currentDnaPrimers.bindingSites')}</TableCell><TableCell>{t('collab:currentDnaPrimers.notes')}</TableCell>{showOtherMetadata && <TableCell>{t('collab:currentDnaPrimers.otherMetadata')}</TableCell>}
        </TableRow></TableHead>
        <TableBody>
          {visibleRows.map(row => <TableRow key={row.key} data-testid={'current-dna-primer-' + row.key} hover selected={selection.selected.includes(row.key)} aria-selected={selection.selected.includes(row.key)} tabIndex={0}
            onClick={event => select(event, row.key)}
            onKeyDown={event => { if (event.target === event.currentTarget && (event.key === ' ' || event.key === 'Enter')) { event.preventDefault(); select(event, row.key); } }}
            onContextMenu={event => {
              event.preventDefault();
              if (!selection.selected.includes(row.key)) setSelection({ selected: [row.key], anchor: row.key });
              setMenu({ top: event.clientY, left: event.clientX });
            }} sx={{ cursor: 'pointer', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
            <TableCell padding="checkbox"><Checkbox checked={selection.selected.includes(row.key)} inputProps={{ 'aria-label': t('collab:currentDnaPrimers.selectPrimer', { v1: row.name }) }} onClick={event => { event.stopPropagation(); select({ ctrlKey: !event.shiftKey || event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey }, row.key); }} /></TableCell>
            <TableCell><Checkbox checked={row.visible} indeterminate={row.partiallyHidden} disabled={!onToggleVisibility} inputProps={{ 'aria-label': t('collab:currentDnaPrimers.showPrimerSites', { v1: row.name }) }} onClick={event => event.stopPropagation()} onChange={event => onToggleVisibility?.([row.key], event.target.checked)} /></TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{row.name}</TableCell>
            <TableCell sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere', minWidth: 260, maxWidth: 600 }}>{row.full5to3Sequence || t('collab:currentDnaPrimers.unknownSequence')}{row.reason && <Typography variant="caption" component="div">{t('collab:business.' + row.reason)}</Typography>}</TableCell>
            <TableCell>{row.full5to3Sequence ? row.full5to3Sequence.length : '—'}</TableCell><TableCell>{row.annotationIds.length}</TableCell>
            <TableCell sx={{ whiteSpace: 'pre-wrap', minWidth: 100 }}>{formatPrimerNotes(row.notes)}</TableCell>
            {showOtherMetadata && <TableCell sx={{ minWidth: 180 }}>
              {formatPrimerOtherMetadata(row.notes) ? <details data-testid="current-dna-primer-metadata" onClick={event => event.stopPropagation()}>
                <summary data-testid="current-dna-primer-metadata-toggle">{t('collab:currentDnaPrimers.viewMetadata')}</summary>
                <Box component="pre" sx={{ m: 0, mt: 1, maxHeight: 160, maxWidth: 420, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{formatPrimerOtherMetadata(row.notes)}</Box>
              </details> : '—'}
            </TableCell>}
          </TableRow>)}
          {!visibleRows.length && <TableRow><TableCell colSpan={showOtherMetadata ? 8 : 7}><Typography color="text.secondary" sx={{ py: 3 }}>{rows.length ? t('collab:currentDnaPrimers.emptyFiltered') : t('collab:currentDnaPrimers.empty')}</Typography>
            {rows.length ? <Button onClick={() => setProvenance('all')}>{t('collab:currentDnaPrimers.clearFilter')}</Button> : recordPrimerEdit && <Button variant="contained" onClick={() => setAddingPrimer(true)}>{t('ui:add_primer')}</Button>}
          </TableCell></TableRow>}
        </TableBody>
    </DataTable>
    <Menu open={Boolean(menu)} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu || undefined}>
      <MenuItem disabled={!selectedRows.length} onClick={() => { setMenu(null); setExportOpen(true); }}>{t('collab:currentDnaPrimers.exportSelected')}</MenuItem>
      <MenuItem disabled={!selectedRows.length || !onToggleVisibility} onClick={() => toggleVisible(true)}>{t('collab:currentDnaPrimers.showSelected')}</MenuItem>
      <MenuItem disabled={!selectedRows.length || !onToggleVisibility} onClick={() => toggleVisible(false)}>{t('collab:currentDnaPrimers.hideSelected')}</MenuItem>
      <MenuItem disabled={!deletableIds.length || !onDeleteAnnotations} onClick={() => { setMenu(null); onDeleteAnnotations?.({ annotationIds: deletableIds }); }}>{t('collab:currentDnaPrimers.deleteSelected', { v1: deletableIds.length })}</MenuItem>
    </Menu>
    {addingPrimer && <ManualPrimerDialog hideModal={() => setAddingPrimer(false)} />}
    {exportOpen && <PrimerExportDialog scope="dna" rows={selectedRows} dnaName={dnaName} onClose={() => setExportOpen(false)} />}
  </Box>;
}
