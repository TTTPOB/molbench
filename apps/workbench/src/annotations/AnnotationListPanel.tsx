import { useDraftWriteFeedback } from '../history/useDraftWriteFeedback.ts';
import { t, useTranslation } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';
import React from 'react';
import { toDisplay } from '@molbench/protocol/coordinates';
import { readSubmittedTextFile } from '@molbench/utils/browserFileReaders';
import { LocalFilePicker } from '@molbench/ui/components';
import { Alert, Button, Checkbox, FormControlLabel, MenuItem, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import DataTable from '@molbench/ui/components/DataTable';
import { annotationHitDuplicate, matchAnnotationList, parseAnnotationList } from './annotationListImport.ts';

import type { Boundary, Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';

type ParsedList = Awaited<ReturnType<typeof parseAnnotationList>>;
type Matched = ReturnType<typeof matchAnnotationList>;
type SequenceInput = Parameters<typeof matchAnnotationList>[1];
type PanelProps<Data extends SequenceInput> = { sequenceId: number; sequenceData: Data; busy?: boolean; draftActive?: boolean; draftVersion?: number; onConfirmDraft?: () => unknown; onCancelDraft?: () => unknown; onAddAnnotations?: (change: { sequenceId: number; expectedSequenceData: Data; features: (Matched['hits'][number]['feature'] & { id: string })[] }) => Promise<{ draftVersion: number }>; onLocate?: (target: { boundary: Boundary } | { location: Location }) => unknown; onClose?: React.ComponentProps<typeof ToolPanel>['onClose'] };

const sourceText = (source: NonNullable<ParsedList['errors'][number]['source']>) => {
  if (source.line !== undefined) return source.fileName + ' ' + t('collab:annotationList.sourceLine', { line: source.line });
  return [source.fileName,
    ...(source.recordIndex === undefined ? [] : [source.recordName || t('collab:annotationList.recordNumber', { index: source.recordIndex })]),
    ...(source.featureIndex === undefined ? [] : [source.featureName || t('collab:annotationList.featureNumber', { index: source.featureIndex })])].join(' / ');
};
const issueText = ({ source, kind, message, code, params: noticeParams, ...params }: ParsedList['errors'][number]) => (source ? sourceText(source) + ': ' : '')
  + (code ? errorDisplayMessage({ code, params: noticeParams }) : message ?? t('collab:annotationList.validation.' + kind, params));

const coordinateLabel = (part: Matched['hits'][number]['feature']['location']['parts'][number], context: CoordinateContext) => {
  const display = toDisplay(part.span ?? part.boundary, context);
  return 'position' in display ? String(display.position) : `${display.start}–${display.end}`;
};

export default function AnnotationListPanel<Data extends SequenceInput>({ sequenceId, sequenceData, busy = false, draftActive = false, draftVersion, onConfirmDraft, onCancelDraft, onAddAnnotations, onLocate, onClose }: PanelProps<Data>) {
  useTranslation('collab');
  const feedback = useDraftWriteFeedback(draftVersion);
  const [file, setFile] = React.useState<{ name: string; text: string } | null>(null);
  const [mode, setMode] = React.useState('features');
  const [parsed, setParsed] = React.useState<ParsedList | null>(null);
  const [preview, setPreview] = React.useState<{ basis: string; hits: Matched['hits'] } | null>(null);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [working, setWorking] = React.useState(false);
  const [message, setMessage] = React.useState<string | ReturnType<typeof businessErrorData>>('');
  const basis = JSON.stringify([sequenceId, sequenceData?.sequence, !!sequenceData?.circular]);
  const hits = preview?.basis === basis ? preview.hits : [];
  const usable = hits.filter(hit => !annotationHitDuplicate(hit, sequenceData));
  const chosen = usable.filter(hit => selected.includes(hit.key));
  const genbank = file && /\.(gb|gbk|genbank)$/i.test(file.name);
  const disabled = busy || working;
  const selectFile = async ([uploaded]: File[]) => {
    if (!uploaded) return;
    feedback.clear(); setWorking(true); setMessage(''); setPreview(null); setParsed(null);
    try { setFile({ name: uploaded.name, text: await readSubmittedTextFile(uploaded) }); }
    catch (error) { setMessage(businessErrorData(error)); }
    finally { setWorking(false); }
  };
  React.useEffect(() => { setParsed(null); setPreview(null); setSelected([]); setMessage(''); }, [file, mode]);
  const match = file ? async () => {
    feedback.clear(); setWorking(true); setMessage('');
    try {
      const result = await parseAnnotationList(file.text, { fileName: file.name, genbankMode: mode });
      const matched = matchAnnotationList(result.entries, sequenceData);
      setParsed({ ...result, warnings: [...result.warnings, ...matched.warnings] });
      const next = matched.hits;
      setPreview({ basis, hits: next });
      setSelected(next.filter(hit => !annotationHitDuplicate(hit, sequenceData)).map(hit => hit.key));
    } catch (error) { setMessage(businessErrorData(error)); setPreview(null); }
    finally { setWorking(false); }
  } : undefined;
  const apply = onAddAnnotations ? async () => {
    feedback.clear(); setWorking(true); setMessage('');
    try {
      const result = await onAddAnnotations({ sequenceId, expectedSequenceData: structuredClone(sequenceData), features: chosen.map(hit => ({ ...structuredClone(hit.feature), id: `annotation-list-${crypto.randomUUID()}` })) });
      if (draftActive) feedback.accept(result);
      setSelected([]);
    } catch (error) { setMessage(businessErrorData(error)); }
    finally { setWorking(false); }
  } : undefined;
  const resolveDraft = async (callback: () => unknown) => {
    feedback.clear(); setWorking(true); setMessage('');
    try { await callback(); }
    catch (error) { setMessage(businessErrorData(error)); }
    finally { setWorking(false); }
  };
  return <ToolPanel data-testid="annotation-list-editor" title={t('collab:annotationList.label')} onClose={onClose} aria-label={t('collab:annotationList.label')}
    actions={<><Button variant={draftActive ? 'text' : 'contained'} disabled={disabled || !chosen.length || !onAddAnnotations} onClick={apply}>{t('collab:annotationList.addSelected', { v1: chosen.length })}</Button>
      {draftActive && <><Button variant="contained" disabled={disabled || !onConfirmDraft} onClick={onConfirmDraft ? () => resolveDraft(onConfirmDraft) : undefined}>{t('collab:annotationList.confirm')}</Button><Button color="error" disabled={disabled || !onCancelDraft} onClick={onCancelDraft ? () => resolveDraft(onCancelDraft) : undefined}>{t('collab:annotationList.discard')}</Button></>}</>}>
    {draftActive && feedback.current && <Typography role="status" data-testid="draft-tool-success" variant="body2" sx={{ mb: 1 }}>{t('collab:annotationList.added')}</Typography>}
    <Typography variant="body2" sx={{ mb: 1 }}>{t('collab:annotationList.description')}</Typography>
    <LocalFilePicker label={t('collab:annotationList.openList')} disabled={disabled} accept=".csv,.tsv,.gb,.gbk,.genbank" onFiles={selectFile} />
    <Typography variant="body2">{t('collab:annotationList.csvHint')}</Typography>
    {file && <Typography data-testid="annotation-list-file-name" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{file.name}</Typography>}
    {genbank && <TextField select fullWidth size="small" label={t('collab:annotationList.importMode')} value={mode} onChange={event => { feedback.clear(); setMode(event.target.value); }} disabled={disabled} sx={{ my: 1 }}><MenuItem value="features">{t('collab:annotationList.extractAnnotations')}</MenuItem><MenuItem value="records">{t('collab:annotationList.recordFragments')}</MenuItem></TextField>}
    <Button size="small" onClick={match} disabled={disabled || !file || !sequenceData?.sequence}>{t('collab:annotationList.match')}</Button>
    {parsed?.errors.map((error, i) => <Alert key={`error-${i}`} severity="error" sx={{ py: 0 }}>{issueText(error)}</Alert>)}
    {parsed?.warnings.map((warning, i) => <Alert data-testid="annotation-list-warning" key={`warning-${i}`} severity="warning" sx={{ py: 0 }}>{issueText(warning)}</Alert>)}
    {preview && preview.basis !== basis && <Alert severity="warning">{t('collab:annotationList.stale')}</Alert>}
    {preview?.basis === basis && parsed && file && <>
      <Typography variant="body2">{t('collab:annotationList.summary', { v1: parsed.entries.length, v2: hits.length, v3: hits.length - usable.length, v4: parsed.mode === 'records' ? t('collab:annotationList.fragmentSource') : parsed.mode === 'features' ? t('collab:annotationList.annotationSource') : t('collab:annotationList.csvSource') })}</Typography>
      {!hits.length && <Alert severity="info">{t('collab:annotationList.noMatches')}</Alert>}
      {!!hits.length && <>
        <FormControlLabel label={t('collab:annotationList.selectAll')} control={<Checkbox checked={usable.length > 0 && chosen.length === usable.length} indeterminate={chosen.length > 0 && chosen.length < usable.length} disabled={disabled || !usable.length} onChange={event => setSelected(event.target.checked ? usable.map(hit => hit.key) : [])} />} />
        <div style={{ maxHeight: 320, overflow: 'auto' }}><DataTable aria-label={t('collab:annotationList.summary', { v1: parsed.entries.length, v2: hits.length, v3: hits.length - usable.length, v4: file.name })}><TableHead><TableRow><TableCell>{t('collab:annotationList.add')}</TableCell><TableCell>{t('collab:annotationList.entry')}</TableCell><TableCell>{t('collab:annotationList.coordinates')}</TableCell></TableRow></TableHead><TableBody>{hits.map(hit => {
          const duplicate = annotationHitDuplicate(hit, sequenceData);
          const feature = hit.feature;
          const context = { length: sequenceData.sequence.length, circular: !!sequenceData.circular };
          const first = toDisplay(feature.location.parts[0].span ?? feature.location.parts[0].boundary, context);
          return <TableRow key={hit.key} data-hit-key={hit.key}><TableCell><Checkbox size="small" inputProps={{ 'aria-label': t('collab:annotationList.addMatch', { v1: feature.name, v2: 'position' in first ? first.position : first.start }) }} disabled={disabled || duplicate} checked={!duplicate && selected.includes(hit.key)} onChange={event => setSelected(current => event.target.checked ? [...current, hit.key] : current.filter(key => key !== hit.key))} /></TableCell><TableCell sx={{ overflowWrap: 'anywhere' }}>{feature.name} ({feature.type})<br />{sourceText(hit.source)}{duplicate && <strong>{t('collab:annotationList.duplicate')}</strong>}</TableCell><TableCell>{feature.location.parts.map((part, index) => <Button key={index} size="small" disabled={!onLocate} onClick={() => onLocate?.(part.boundary ? { boundary: part.boundary } : { location: { operator: feature.location.operator, parts: [part] } })}>{coordinateLabel(part, context)}{part.span && part.span.end > sequenceData.sequence.length ? t('collab:annotationList.acrossOrigin') : ''}</Button>)}<br />{feature.location.parts[0]?.strand === -1 ? t('collab:shared.reverse') : t('collab:shared.forward')}</TableCell></TableRow>;
        })}</TableBody></DataTable></div>
      </>}
    </>}
    {message && <Alert severity="error" sx={{ my: 1 }}>{errorDisplayMessage(message)}</Alert>}
  </ToolPanel>;
}
