import { t, useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n';
import React from 'react';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { useBackgroundRowAnalysis } from '@molbench/ui/editor/backgroundRows';
import LoadingState from '@molbench/ui/components/LoadingState';
import { SequenceDirectionField } from '@molbench/ui/components/form/DirectionField';
import { toDisplay } from '@molbench/protocol/coordinates';
import { pickSaveFile, writeFile, downloadFile } from '@molbench/utils/browserFileAccess';
import { Alert, Button, Typography } from '@mui/material';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import PrimerBindingWindow from '@molbench/ui/components/primers/PrimerBindingWindow';
import { localSequenceExportProjection } from './localSequenceExport.ts';
import { sequenceExportPngBlob } from './sequenceExportPngBlob.ts';

import type { FragmentSelection } from '@molbench/protocol/fragmentSelection';
type Props = { fragment?:FragmentSelection;sequenceData: Parameters<typeof localSequenceExportProjection>[0]; span: Parameters<typeof localSequenceExportProjection>[1]; displayName?: string | null; primerDisplayProjection?: Parameters<typeof localSequenceExportProjection>[3]; onClose?: React.ComponentProps<typeof ToolPanel>["onClose"]; onDownload?: typeof downloadFile };
type CompleteOligo = ReturnType<typeof localSequenceExportProjection>["completeOligos"][number];
const thermodynamicOf = (primer: CompleteOligo) => primer.projection?.thermodynamics || primer.candidate?.thermodynamics;
// Show the recorded method only when the result carries one.
const thermodynamicSource = (primer: CompleteOligo) => {
  const thermo = thermodynamicOf(primer);
  return [thermo?.method, thermo?.implementation?.version].filter(Boolean).join(' / ');
};

export default function LocalSequenceExportPanel({ sequenceData, displayName, primerDisplayProjection, span, fragment, onClose, onDownload = downloadFile }: Props) {
  useTranslation('collab');
  const name = displayName || sequenceData.name || t('collab:shared.currentDna');
  const [reverse, setReverse] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | { filename: string; saved: boolean }>('');
  const render = React.useRef<HTMLDivElement>(null);
  const projection = React.useMemo(() => {
    try { return { value: localSequenceExportProjection(sequenceData, span, reverse ? -1 : 1, primerDisplayProjection,fragment) }; }
    catch (error) { return { error: errorDisplayMessage(error) }; }
  }, [sequenceData, span, reverse, primerDisplayProjection,fragment]);
  React.useEffect(() => setMessage(''), [sequenceData, span, reverse]);
  const data = projection.value;
  // The capture and its button must refer to the same finished preview.
  const derive = React.useMemo(createEffectiveContent, []);
  const content = React.useMemo(() => data ? derive(data.sequenceData) : null, [data, derive]);
  const { analysis, translations } = useBackgroundRowAnalysis(content, data?.primerDisplayProjection);
  const viewport = React.useRef<HTMLDivElement>(null);
  const [fit, setFit] = React.useState(true);
  const [width, setWidth] = React.useState(0);
  const [height, setHeight] = React.useState(0);
  React.useLayoutEffect(() => {
    const node = viewport.current;
    const capture = render.current;
    if (!node || !capture) return;
    const observer = new ResizeObserver(() => {
      setWidth(node.clientWidth);
      setHeight(capture.offsetHeight);
    });
    observer.observe(node);
    observer.observe(capture);
    return () => observer.disconnect();
  }, [data?.width]);
  const scale = data && width ? Math.min(1, width / data.width) : 1;
  const display = data ? toDisplay(span, { length: sequenceData.sequence.length, circular: !!sequenceData.circular }) : null;
  const exportPng = async (displayRange: NonNullable<typeof display>) => {
    setSaving(true); setMessage('');
    try {
      const filename = `${name.replace(/[\\/:*?"<>|]/g, '_')}_${displayRange.start}-${displayRange.end}${reverse ? '_RC' : ''}.png`;
      const result = await pickSaveFile({ suggestedName: filename, types: [{ accept: { 'image/png': ['.png'] } }] });
      if (result.status === 'cancelled') return;
      const blob = await sequenceExportPngBlob(render.current);
      if (result.handle) await writeFile(result.handle, blob);
      else await onDownload(blob, filename);
      setMessage({ filename: result.handle?.name || filename, saved: !!result.handle });
    } catch (error) { setMessage(t('ui:fileExport.failed', { reason: errorDisplayMessage(error) })); }
    finally { setSaving(false); }
  };
  return <ToolPanel title={t('collab:localSequenceExport.label')} onClose={onClose} aria-label={t('collab:localSequenceExport.label')}
    actions={<Button variant="contained" disabled={saving || !data || translations.phase !== 'ready'} onClick={display ? () => exportPng(display) : undefined}>{t('collab:localSequenceExport.download')}</Button>}>
    <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap' }}>
    <SequenceDirectionField label={t('ui:featureEditor.direction')} value={reverse ? -1 : 1} disabled={saving} onChange={strand => setReverse(strand === -1)} />
    {scale < 1 && <Button size="small" onClick={() => setFit(value => !value)}>{fit ? t('collab:localSequenceExport.actualSize') : t('collab:localSequenceExport.fitWidth')}</Button>}
    </div>
    {projection.error && <Alert severity="warning">{projection.error}</Alert>}
    {data && translations.phase !== 'ready' && <LoadingState variant="inline" layout="inline"
      error={translations.phase === 'error' ? errorDisplayMessage(translations.error) : undefined}
      onRetry={translations.phase === 'error' ? translations.retry : undefined} />}
    {data && display && <div ref={viewport} style={{ overflow: 'auto', maxHeight: 390, marginTop: 8 }}>
      {/* Scale outside the capture so font metrics and exported pixels stay at native size. */}
      <div style={fit && scale < 1 ? { height: Math.ceil(height * scale), overflow: 'hidden' } : undefined}>
      <div style={fit && scale < 1 ? { transformOrigin: 'top left', transform: `scale(${scale})` } : undefined}>
      <div ref={render} data-testid="local-sequence-export-capture" style={{ width: data.width, background: '#fff', padding: 12, boxSizing: 'border-box', color: '#111' }}>
        <Typography data-testid="local-sequence-export-selection" sx={{ fontSize: 16, fontWeight: 600 }}>{t('collab:localSequenceExport.selection', { v1: name, v2: display.start, v3: display.end, v4: span.end > sequenceData.sequence.length ? t('collab:shared.acrossOrigin') : '', v5: data.selectedLength, v6: reverse ? t('collab:shared.reverseComplement') : t('collab:shared.forward') })}</Typography>
        <Typography sx={{ fontSize: 12 }}>{t('collab:localSequenceExport.coordinatesHint', { v1: reverse ? t('collab:localSequenceExport.descending') : t('collab:localSequenceExport.ascending') })}</Typography>
        <PrimerBindingWindow sequenceData={data.sequenceData} analysis={analysis ?? undefined} windowRanges={data.windowRanges} fragment={data.fragment} selection={data.selection} formatAxisLabel={data.formatAxisLabel} />
        {data.completeOligos.map(primer => { const thermo = thermodynamicOf(primer); return <div key={primer.id} style={{ paddingTop: 8 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{t('collab:localSequenceExport.primerOrientation', { v1: primer.name || t('collab:shared.primer'), v2: primer.originalStrand === -1 ? 'REV' : 'FWD', v3: primer.strand === -1 ? t('collab:localSequenceExport.reverseTrack') : t('collab:localSequenceExport.forwardTrack') })}</Typography>
          <Typography sx={{ fontFamily: 'monospace', fontSize: 14, whiteSpace: 'nowrap' }}>{t('collab:localSequenceExport.completeOligo', { v1: primer.bases || t('collab:localSequenceExport.unknownSequence') })}</Typography>
          {primer.projection?.status === 'ready' && primer.projection.provenance === 'source-components'
            ? <Typography sx={{ fontSize: 12 }}>{t('collab:localSequenceExport.tmNotCalculated')}</Typography>
            : (primer.projection?.status === 'ready' || primer.candidate) ? <>
              {thermodynamicSource(primer) && <Typography sx={{ fontSize: 12 }}>{thermodynamicSource(primer)}</Typography>}
              {thermo?.tm_c != null && <Typography sx={{ fontSize: 12 }}>{t('collab:localSequenceExport.siteTm', { v1: thermo.tm_c.toFixed(1) })}</Typography>}
            </> : <Typography data-testid="local-sequence-export-no-structure" sx={{ fontSize: 12 }}>{t('collab:localSequenceExport.noStructure', { v1: primer.projection?.message || (primer.stale ? t('collab:localSequenceExport.staleStructure') : t('collab:localSequenceExport.missingStructure')) })}</Typography>}
        </div>; })}
      </div>
      </div>
      </div>
    </div>}
    {message && <Alert severity={typeof message === 'object' ? 'success' : 'error'} sx={{ my: 1 }}>{typeof message === 'object' ? t(message.saved ? 'ui:fileExport.saved' : 'ui:fileExport.downloaded', { name: message.filename }) : message}</Alert>}
  </ToolPanel>;
}
