import React, { useState } from 'react';
import { useTranslation } from '@molbench/i18n';
import { Alert, Button, Checkbox, FormControlLabel, FormGroup, MenuItem, Stack, TextField, Typography } from '@mui/material';
import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import { pickSaveFile, writeFile, downloadFile } from '@molbench/utils/browserFileAccess';
import { availablePrimerExportColumns, copyPrimerTable, serializePrimerDelimited } from './primerTableExport.ts';

import type { Molecule } from '@molbench/protocol/schema';

type Props = {
  rows: Parameters<typeof availablePrimerExportColumns>[0]; scope?: string; dnaName?: Molecule['name'] | null; onClose: () => void;
  onDownload?: (text: string, name: string, type: string) => unknown;
};
type ExportStatus = { severity: React.ComponentProps<typeof Alert>['severity']; key: string; values?: Record<string, string> };

export default function PrimerExportDialog({ rows, scope = 'dna', dnaName, onClose, onDownload = (text, name, type) => downloadFile(text, name, { type }) }: Props) {
  const { t } = useTranslation('ui');
  const [format, setFormat] = useState('tsv');
  const [columns, setColumns] = useState(['name', 'sequence']);
  const [fileName, setFileName] = useState<string | null>(null);
  const [status, setStatus] = useState<ExportStatus | null>(null);
  const [copying, setCopying] = useState(false);
  const [saving, setSaving] = useState(false);
  const available = availablePrimerExportColumns(rows, scope);
  const selectedColumns = columns.filter(key => available.some(column => column.key === key));
  const basename = fileName ?? (dnaName ? dnaName + '_primers' : 'primers');
  const canExport = rows.length > 0 && selectedColumns.length > 0 && basename.trim().length > 0;
  const download = async () => {
    const filename = basename + '.' + format;
    setStatus(null); setSaving(true);
    try {
      const result = await pickSaveFile({ suggestedName: filename });
      if (result.status === 'cancelled') return;
      const text = '\uFEFF' + serializePrimerDelimited(rows, selectedColumns, format === 'csv' ? ',' : '\t');
      if (result.handle) await writeFile(result.handle, text);
      else await onDownload(text, filename, format === 'csv' ? 'text/csv;charset=utf-8' : 'text/tab-separated-values;charset=utf-8');
      setStatus({ severity: 'success', key: result.handle ? 'ui:fileExport.saved' : 'ui:fileExport.downloaded', values: { name: result.handle?.name || filename } });
    } catch (cause) { setStatus({ severity: 'error', key: 'ui:fileExport.failed', values: { reason: cause instanceof Error ? cause.message : String(cause) } }); }
    finally { setSaving(false); }
  };
  const copy = async () => {
    setCopying(true);
    try {
      await copyPrimerTable(rows, selectedColumns);
      setStatus({ severity: 'success', key: 'ui:primerExport.copied' });
    } catch (error) {
      setStatus({ severity: 'error', key: 'ui:primerExport.copyFailed', values: { v1: error instanceof Error ? error.message : String(error) } });
    } finally { setCopying(false); }
  };
  return <WorkbenchDialog title={t('ui:primerExport.' + scope + 'Title', { count: rows.length })} onClose={onClose}
    actions={<><Button variant="text" onClick={onClose}>{t('ui:close')}</Button>
      <Button disabled={!canExport || copying} onClick={copy}>{t('ui:primerExport.copyTable')}</Button>
      <Button variant="contained" disabled={!canExport || saving} onClick={download}>{t('ui:primerExport.download', { v1: format.toUpperCase() })}</Button></>}>
    <Stack spacing={2}>
      <Typography variant="body2">{t('ui:primerExport.' + scope + 'Scope')}</Typography>
      <Typography variant="body2" color="text.secondary">{t('ui:primerExport.description')}</Typography>
      <TextField label={t('ui:file_name')} value={basename} onChange={event => setFileName(event.target.value)} required />
      <TextField select label={t('ui:primerExport.format')} value={format} onChange={event => setFormat(event.target.value)}>
        <MenuItem value="tsv">{t('ui:primerExport.tsv')}</MenuItem><MenuItem value="csv">{t('ui:primerExport.csv')}</MenuItem>
      </TextField>
      <FormGroup aria-label={t('ui:primerExport.columnSelection')}>
        {available.map(column => <FormControlLabel key={column.key} label={t('ui:primerExport.columns.' + column.key)} control={<Checkbox checked={columns.includes(column.key)} onChange={event => setColumns(previous => event.target.checked ? [...previous, column.key] : previous.filter(key => key !== column.key))} />} />)}
      </FormGroup>
      {!selectedColumns.length && <Alert severity="warning">{t('ui:primerExport.selectColumn')}</Alert>}
      {!rows.length && <Alert severity="warning">{t('ui:primerExport.empty')}</Alert>}
      {status && <Alert severity={status.severity}>{t(status.key, status.values)}</Alert>}
    </Stack>
  </WorkbenchDialog>;
}
