import React, { useEffect, useState } from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import ContentCopy from '@mui/icons-material/ContentCopy';
import { useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import type { Molecule, SequenceExportResponse } from '@molbench/protocol/schema';
import { exportSequence } from '@molbench/utils/sequenceFiles';
import { exportOmissionNotices } from '@molbench/utils/metadataLosses';
import LoadingState from '../../components/LoadingState';

type Format = 'genbank' | 'fasta' | 'json';
type Output = { molecule: Molecule; format: Format; attempt: number } & (
  | { status: 'ready'; result: Required<SequenceExportResponse> }
  | { status: 'error'; error: unknown }
);

/** User exchange text is produced by the one file boundary, never an editor DTO writer. */
export default function SequenceTextPreview({ molecule, active = true }: { molecule: Molecule; active?: boolean }) {
  const { t } = useTranslation('ui');
  const [format, setFormat] = useState<Format>('genbank');
  const [attempt, setAttempt] = useState(0);
  const [output, setOutput] = useState<Output | null>(null);
  const [copyResult, setCopyResult] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!active || (output?.molecule === molecule && output.format === format && output.attempt === attempt)) return;
    let current = true;
    const request = async () => format === 'json'
      ? { text: JSON.stringify(molecule, null, 2), omissions: [] }
      : exportSequence(molecule, format);
    request().then(result => {
      if (current) setOutput({ molecule, format, attempt, status: 'ready', result });
    }).catch(error => {
      if (current) setOutput({ molecule, format, attempt, status: 'error', error });
    });
    return () => { current = false; };
  }, [active, molecule, format, attempt, output]);
  const visible = output?.molecule === molecule && output.format === format && output.attempt === attempt ? output : null;
  const result = visible?.status === 'ready' ? visible.result : null;
  const copied = result && copyResult?.text === result.text ? copyResult : null;
  const formatName = format === 'json' ? t('sequenceText.jsonFormat') : t('ove:fileFormats.' + format);
  const copy = async () => {
    if (!result) return;
    try { await navigator.clipboard.writeText(result.text); setCopyResult({ text: result.text, ok: true }); }
    catch { setCopyResult({ text: result.text, ok: false }); }
  };
  return <Stack component="section" aria-label={t('sequenceText.tab')} spacing={1.5} sx={{ minWidth: 0, height: '100%' }}>
    <Stack direction="row" alignItems="last baseline" gap={1} flexWrap="wrap">
      <TextField select size="small" label={t('sequenceText.format')} SelectProps={{ inputProps: { 'aria-label': t('sequenceText.format') } }} value={format} sx={{ minWidth: 150 }}
        onChange={event => { if (event.target.value === 'genbank' || event.target.value === 'fasta' || event.target.value === 'json') setFormat(event.target.value); }}>
        <MenuItem value="genbank">{t('ove:fileFormats.genbank')}</MenuItem>
        <MenuItem value="fasta">{t('ove:fileFormats.fasta')}</MenuItem>
        <MenuItem value="json">{t('sequenceText.jsonFormat')}</MenuItem>
      </TextField>
      <Button startIcon={<ContentCopy />} disabled={!result} onClick={copy}>{t('sequenceText.copy')}</Button>
      {copied?.ok && <Typography role="status" variant="body2">{t('sequenceText.copied')}</Typography>}
    </Stack>
    {format === 'json' && <Typography variant="body2" color="text.secondary">{t('sequenceText.jsonNotBackup')}</Typography>}
    {!visible || visible.status === 'error' ? <LoadingState label={t('sequenceText.preview', { format: formatName })} error={visible?.status === 'error' ? errorDisplayMessage(visible.error) : undefined} onRetry={() => setAttempt(value => value + 1)} /> : <>
      {copied && !copied.ok && <Alert severity="error">{t('sequenceText.copyFailed')}</Alert>}
      {exportOmissionNotices(visible.result.omissions).map((notice, index) => <Alert severity="warning" key={index}>{errorDisplayMessage(notice)}</Alert>)}
      <Box component="textarea" data-test="ve-genbank-text" readOnly value={visible.result.text}
        aria-label={t('sequenceText.preview', { format: formatName })}
        onClick={event => event.currentTarget.select()}
        sx={{ flex: 1, minHeight: 280, minWidth: 0, width: '100%', boxSizing: 'border-box', p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1, backgroundColor: 'background.paper', color: 'text.primary', whiteSpace: 'pre', overflowWrap: 'normal', overflow: 'auto', fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }} />
    </>}
  </Stack>;
}
