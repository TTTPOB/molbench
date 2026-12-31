import { t, useTranslation } from '@molbench/i18n';
import React, { useState } from 'react';
import useSettledSize from '@molbench/ui/hooks/useSettledSize';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import AddIcon from '@mui/icons-material/Add';
import Visibility from '@mui/icons-material/VisibilityOutlined';
import VisibilityOff from '@mui/icons-material/VisibilityOffOutlined';
import { ContextMenuSurface } from '@molbench/ui/editor/ContextMenuSurface';
import { PrimerCopyItems } from '@molbench/ui/editor/AnnotationCopyItems';
import { Alert, Box, Button, Checkbox, Divider, FormControlLabel, IconButton, Tooltip, MenuItem, Stack, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { selectPrimerRows } from './primerTableExport.ts';
import { formatPrimerNotes, formatPrimerOtherMetadata } from '@molbench/ui/components/primers/primerTableExport';
import PrimerExportDialog from '@molbench/ui/components/primers/PrimerExportDialog';
import DataTable from '@molbench/ui/components/DataTable';
import { usePrimerTools } from '@molbench/ui/components/WorkbenchViewContext';
import ManualPrimerDialog from '../editor/NativeManualPrimerDialog.tsx';
import type { PhysicalPrimerPanelRow, PhysicalPrimersPanelProps } from '@molbench/ui/components/primers/PrimerDisplayContext';
type RowSelection = Omit<ReturnType<typeof selectPrimerRows<string>>, 'anchor'> & { anchor: Parameters<typeof selectPrimerRows<string>>[2] };
type MenuTarget = {
  position: { top: number; left: number };
  hit: PhysicalPrimerPanelRow;
  rows: readonly PhysicalPrimerPanelRow[];
  setVisible: PhysicalPrimersPanelProps['physicalPrimerVisibility']['setVisible'];
  remove: PhysicalPrimersPanelProps['onDeleteAnnotations'];
};
export default function CurrentDnaPrimersPanel({ physicalPrimerVisibility, dnaName, dimensions, tabHeight = 0, readOnly, onDeleteAnnotations: remove }: PhysicalPrimersPanelProps) {
  useTranslation('collab');
  const { rows } = physicalPrimerVisibility;
  const onToggleVisibility = readOnly ? undefined : physicalPrimerVisibility.setVisible;
  const [selection, setSelection] = useState<RowSelection>({ selected: [], anchor: null });
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [copyError, setCopyError] = useState('');
  const closeMenu = () => setMenu(null);
  const [exportRows, setExportRows] = useState<readonly PhysicalPrimerPanelRow[] | null>(null);

  const [addingPrimer, setAddingPrimer] = useState(false);
  const { getRecordPrimerEdit } = usePrimerTools();
  const recordPrimerEdit = !readOnly && getRecordPrimerEdit();
  const onDeleteAnnotations = readOnly ? undefined : remove;
  const [showOtherMetadata, setShowOtherMetadata] = useState(false);
  // Provenance filter: the same distinction the annotation command selects by, so a
  // user can narrow the list to imported bindings and remove them in one action.
  const [provenance, setProvenance] = useState('all');
  const visibleRows = rows.filter(row => provenance === 'all'
    || (provenance === 'linked' ? row.linked : !row.linked));
  const keys = visibleRows.map(row => row.key);
  const selectedRows = visibleRows.filter(row => selection.selected.includes(row.key));
  if (selectedRows.length !== selection.selected.length || (selection.anchor != null && !keys.includes(selection.anchor))) {
    setSelection({ selected: selectedRows.map(row => row.key), anchor: null });
  }
  const selectedIds = selectedRows.flatMap(row => row.annotationIds);
  // Keep the source-bound actions from the hit, but honor revoked access while the menu is open.
  const menuVisibility = onToggleVisibility && menu?.setVisible;
  const menuDelete = onDeleteAnnotations && menu?.remove;
  const menuRows = menu?.rows ?? [];
  const menuIds = menuRows.flatMap(row => row.annotationIds);
  const select = (event: NonNullable<Parameters<typeof selectPrimerRows>[4]>, key: string) => setSelection(previous => selectPrimerRows(keys, previous.selected, previous.anchor, key, event));
  const toggleVisible = (visible: boolean) => {
    menuVisibility?.(menuRows.map(row => row.key), visible);
    setMenu(null);
  };
  const panel = React.useRef<HTMLDivElement>(null);
  const { width } = useSettledSize(panel, 'width');
  const compact = width > 0 && width < (showOtherMetadata ? 890 : 700);
  return <Box ref={panel} sx={{ p: 1, minWidth: 0, minHeight: 0, height: typeof dimensions?.height === 'number' ? dimensions.height - tabHeight : '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
    <Stack direction="row" flexWrap="wrap" alignItems="center" sx={{ mb: 1 }}>
      <Typography component="h2" variant="subtitle1">{t('collab:currentDnaPrimers.title', { v1: rows.length })}</Typography>
      {rows.some(row => row.linked) && <Tooltip title={t('collab:currentDnaPrimers.libraryEdit')} disableInteractive={false}>
        <IconButton size="small" aria-label={t('collab:currentDnaPrimers.libraryEdit')}><InfoOutlined fontSize="small" /></IconButton>
      </Tooltip>}
      {recordPrimerEdit && <Button sx={{ ml: 'auto' }} variant="contained" startIcon={<AddIcon />} onClick={() => setAddingPrimer(true)}>{t('ui:add_primer')}</Button>}
    </Stack>
    <Stack direction="row" gap={1} flexWrap="wrap" alignItems="flex-end" sx={{ mb: 1 }}>
      <TextField select size="small" label={t('collab:currentDnaPrimers.provenance')} value={provenance} onChange={event => setProvenance(event.target.value)} sx={{ flex: '1 1 146px', maxWidth: 240, minWidth: 0 }}>
        <MenuItem value="all">{t('collab:currentDnaPrimers.provenanceAll', { v1: rows.length })}</MenuItem>
        <MenuItem value="linked">{t('collab:currentDnaPrimers.provenanceLinked', { v1: rows.filter(row => row.linked).length })}</MenuItem>
        <MenuItem value="unlinked">{t('collab:currentDnaPrimers.provenanceUnlinked', { v1: rows.filter(row => !row.linked).length })}</MenuItem>
      </TextField>
      <FormControlLabel sx={{ m: 0 }} label={t('collab:currentDnaPrimers.otherMetadata')} control={<Checkbox size="small" checked={showOtherMetadata} onChange={event => setShowOtherMetadata(event.target.checked)} />} />
    </Stack>
    <DataTable stickyHeader sx={{ '& th, & td': { px: 0.5 },
      ...(compact && {
        '& tbody td, & tbody th': { verticalAlign: 'top', py: 0.5 },
        '& tbody th[scope=row]': { pt: 1 },
        '& thead th:nth-of-type(2)': { width: '1%', whiteSpace: 'nowrap', px: 1 },
        '& summary': { typography: 'caption', color: 'primary.main', lineHeight: '18px' },
      }), '& thead th': { fontSize: 13, textWrap: 'balance', wordBreak: 'keep-all' }, '& .MuiCheckbox-root': { p: 0.5 } }} aria-label={t('collab:currentDnaPrimers.table')}>
        <TableHead><TableRow>
          <TableCell align="center" sx={{ whiteSpace: 'nowrap', width: '1%' }}>
            <Stack direction="row" alignItems="center"><Checkbox size="small" inputProps={{ 'aria-label': t('collab:currentDnaPrimers.selectAll') }} checked={visibleRows.length > 0 && selectedRows.length === visibleRows.length} indeterminate={selectedRows.length > 0 && selectedRows.length < visibleRows.length} disabled={!visibleRows.length} onChange={event => setSelection({ selected: event.target.checked ? keys : [], anchor: null })} />{t('collab:currentDnaPrimers.select')}</Stack>
          </TableCell>
          <TableCell align="center">{t('collab:currentDnaPrimers.show')}</TableCell>
          <TableCell>{t(compact ? 'collab:currentDnaPrimers.compactHeading' : 'collab:currentDnaPrimers.name')}</TableCell>
          {!compact && <>
            <TableCell>{t('collab:currentDnaPrimers.sequence')}</TableCell>
            <TableCell>{t('collab:currentDnaPrimers.length')}</TableCell>
            <TableCell>{t('collab:currentDnaPrimers.bindingSites')}</TableCell>
            <TableCell>{t('collab:currentDnaPrimers.notes')}</TableCell>
          </>}
          {!compact && showOtherMetadata && <TableCell>{t('collab:currentDnaPrimers.otherMetadata')}</TableCell>}
        </TableRow></TableHead>
        <TableBody>
          {visibleRows.map(row => {
            const length = row.full5to3Sequence?.length || '—';
            const sequence = <>{row.full5to3Sequence || t('collab:currentDnaPrimers.unknownSequence')}
              {row.reason && <Typography variant="caption" component="div">{t('collab:business.' + row.reason)}</Typography>}</>;
            const notes = formatPrimerNotes(row.notes);
            const extra = showOtherMetadata && formatPrimerOtherMetadata(row.notes);
            const metadata = extra ? <details data-testid="current-dna-primer-metadata" onClick={event => event.stopPropagation()}>
                <summary data-testid="current-dna-primer-metadata-toggle">{t('collab:currentDnaPrimers.viewMetadata')}</summary>
                <Box component="pre" sx={{ m: 0, mt: 1, maxHeight: 160, width: '100%', maxWidth: 420, overflow: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{extra}</Box>
              </details> : '—';
            return <TableRow key={row.key} data-testid={'current-dna-primer-' + row.key} hover selected={selection.selected.includes(row.key)} aria-selected={selection.selected.includes(row.key)} tabIndex={0}
              onClick={event => select(event, row.key)}
              onKeyDown={event => { if (event.target === event.currentTarget && (event.key === ' ' || event.key === 'Enter')) { event.preventDefault(); select(event, row.key); } }}
              onContextMenu={event => {
                if (event.shiftKey) return;
                event.preventDefault(); event.stopPropagation();
                setCopyError('');
                const inGroup = selection.selected.includes(row.key);
                setMenu({ position: { top: event.clientY, left: event.clientX }, hit: row, rows: inGroup ? selectedRows : [row],
                  setVisible: onToggleVisibility, remove: onDeleteAnnotations });
              }} sx={{ cursor: 'pointer', '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
              <TableCell align="left"><Checkbox size="small" checked={selection.selected.includes(row.key)} inputProps={{ 'aria-label': t('collab:currentDnaPrimers.selectPrimer', { v1: row.name }) }} onClick={event => { event.stopPropagation(); select({ ctrlKey: !event.shiftKey || event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey }, row.key); }} /></TableCell>
              <TableCell align="center"><Checkbox size="small" icon={<VisibilityOff fontSize="small" />} checkedIcon={<Visibility fontSize="small" />} checked={row.visible} indeterminate={row.partiallyHidden} disabled={!onToggleVisibility} inputProps={{ 'aria-label': t('collab:currentDnaPrimers.showPrimerSites', { v1: row.name }) }} onClick={event => event.stopPropagation()} onChange={event => onToggleVisibility?.([row.key], event.target.checked)} /></TableCell>
              <TableCell component="th" scope="row" sx={{ fontWeight: 600, minWidth: compact ? 0 : 190, maxWidth: compact ? undefined : 260, overflowWrap: 'anywhere', textWrap: 'balance' }}>
                {row.name}
                {compact && <Box sx={{ fontWeight: 400, textWrap: 'wrap' }}>
                  <Box sx={{ fontFamily: 'monospace' }} title={t('collab:currentDnaPrimers.sequence')}>{sequence}</Box>
                  <Stack direction="row" flexWrap="wrap" columnGap={1} sx={{ typography: 'caption', color: 'text.secondary' }}>
                    <span>{t('collab:currentDnaPrimers.compactLength', { length })}</span>
                    <span>{t('collab:currentDnaPrimers.bindingSites')}: {row.annotationIds.length}</span>
                  </Stack>
                  {notes && <details onClick={event => event.stopPropagation()}>
                    <summary>{t('collab:currentDnaPrimers.notes')}</summary>
                    <Box sx={{ whiteSpace: 'pre-wrap' }}>{notes}</Box>
                  </details>}
                  {showOtherMetadata && metadata}
                </Box>}
              </TableCell>
              {!compact && <>
                <TableCell sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere', minWidth: 184, maxWidth: 600 }}>{sequence}</TableCell>
                <TableCell>{length}</TableCell>
                <TableCell>{row.annotationIds.length}</TableCell>
                <TableCell sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', minWidth: '12ch' }}>{notes}</TableCell>
              </>}
              {!compact && showOtherMetadata && <TableCell sx={{ minWidth: 112 }}>{metadata}</TableCell>}
            </TableRow>;
          })}
          {!visibleRows.length && <TableRow><TableCell colSpan={compact ? 3 : 7 + Number(showOtherMetadata)}><Typography color="text.secondary" sx={{ py: 3 }}>{rows.length ? t('collab:currentDnaPrimers.emptyFiltered') : t('collab:currentDnaPrimers.empty')}</Typography>
            {rows.length ? <Button onClick={() => setProvenance('all')}>{t('collab:currentDnaPrimers.clearFilter')}</Button> : null}
          </TableCell></TableRow>}
        </TableBody>
    </DataTable>
    {!!selectedRows.length && <Stack direction="row" flexWrap="wrap" alignItems="center" sx={{ flexShrink: 0 }}>
      <Button onClick={() => setExportRows(selectedRows)}>{t('collab:currentDnaPrimers.exportCount', { v1: selectedRows.length })}</Button>
      <Button color="error" disabled={!selectedIds.length || !onDeleteAnnotations}
        onClick={() => onDeleteAnnotations?.({ annotationIds: selectedIds })}>{t('collab:currentDnaPrimers.deleteSelected', { v1: selectedIds.length })}</Button>
    </Stack>}
    {copyError && <Alert severity="error" onClose={() => setCopyError('')}>{copyError}</Alert>}
    {menu && <ContextMenuSurface position={menu.position} onClose={closeMenu}>
      <PrimerCopyItems name={menu.hit.name} sequence={menu.hit.full5to3Sequence} close={closeMenu} reportError={setCopyError} />
      <Divider />
      <MenuItem disabled={!menuRows.length} onClick={() => { setMenu(null); setExportRows(menuRows); }}>{t('collab:currentDnaPrimers.exportSelected')}</MenuItem>
      <MenuItem disabled={!menuIds.length || !menuVisibility} onClick={() => toggleVisible(true)}>{t('collab:currentDnaPrimers.showSelected')}</MenuItem>
      <MenuItem disabled={!menuIds.length || !menuVisibility} onClick={() => toggleVisible(false)}>{t('collab:currentDnaPrimers.hideSelected')}</MenuItem>
      <MenuItem disabled={!menuIds.length || !menuDelete} onClick={() => { setMenu(null); menuDelete?.({ annotationIds: menuIds }); }}>{t('collab:currentDnaPrimers.deleteSelected', { v1: menuIds.length })}</MenuItem>
    </ContextMenuSurface>}
    {addingPrimer && <ManualPrimerDialog hideModal={() => setAddingPrimer(false)} />}
    {exportRows && <PrimerExportDialog scope="dna" rows={exportRows} dnaName={dnaName} onClose={() => setExportRows(null)} />}
  </Box>;
}
