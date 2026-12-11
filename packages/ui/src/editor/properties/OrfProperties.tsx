import React, { useEffect, useMemo } from 'react';
import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import type { Orf } from '@molbench/core/editor/orfs';
import { getOrfColor } from '@molbench/core/editor/orfFrameToColorMap';
import { locationEnvelope } from '@molbench/utils/coordinates';
import { useWorkbenchView } from '../../components/WorkbenchViewContext';
import LoadingState from '../../components/LoadingState';
import { useSequenceAnalysis, type SequenceAnalysis } from '../SequenceAnalysisContext';
import MainAnalysisControls from '../controls/MainAnalysisControls';
import PropertyTable, { type PropertyTableColumn } from './PropertyTable';
import { annotationPropertyId, annotationPropertyLocation, annotationPropertySize } from './annotationPropertyData';

type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;
const rowId = (orf: Orf) => annotationPropertyId(orf.annotation);

export default function OrfProperties({ active = true }: { active?: boolean }) {
  const frame = useSequenceAnalysis(), { t } = useTranslation();
  const request = frame.phase === 'ready' ? frame.requestAnalysis : null;
  useEffect(() => { if (active) request?.('orfs'); }, [active, request]);
  if (!active || frame.phase !== 'ready') return null;
  if (frame.orfs.phase !== 'ready') return <LoadingState label={t('ove:annotationTypes.orfs')} error={frame.orfs.phase === 'error' ? errorDisplayMessage(frame.orfs.error) : undefined}
    onRetry={frame.orfs.phase === 'error' ? frame.orfs.retry : undefined} />;
  return <Orfs frame={frame} records={frame.orfs.value} />;
}

function Orfs({ frame, records }: { frame: ReadyAnalysis; records: readonly Orf[] }) {
  const { t } = useTranslation(), owner = useWorkbenchView().getDocumentViewState();
  const context = useMemo(() => ({ length: frame.analysis.content.sequence.length, circular: frame.analysis.content.circular }), [frame.analysis.content]);
  const columns = useMemo<PropertyTableColumn<Orf>[]>(() => [
    { id: 'color', label: t('ove:color'), copyHeader: 'Color', width: 120, value: getOrfColor,
      render: orf => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span style={{ width: 14, height: 14, backgroundColor: getOrfColor(orf) }} />{getOrfColor(orf)}</span> },
    { id: 'sizeAa', label: t('ove:sizeAa'), copyHeader: 'Size (aa)', numeric: true, width: 110, value: orf => { const size = annotationPropertySize(orf.annotation, context); return size === null ? null : Math.floor(size / 3) - 1; } },
    { id: 'sizeBp', label: t('ove:size'), copyHeader: 'Size (bp)', numeric: true, width: 110, value: orf => annotationPropertySize(orf.annotation, context) },
    { id: 'location', label: t('ui:propertyTable.location'), copyHeader: 'Location', width: 220, value: orf => annotationPropertyLocation(orf.annotation, context) },
    { id: 'frame', label: t('ove:frame'), copyHeader: 'Frame', numeric: true, width: 100, value: orf => orf.frame + 1 },
    { id: 'strand', label: t('ove:strand'), copyHeader: 'Strand', numeric: true, width: 100, value: orf => orf.annotation.location?.parts[0]?.strand ?? null },
  ], [context, t]);
  const activate = ({ annotation }: Orf) => {
    const id = annotation.id, location = annotation.location;
    if (!owner || id == null || !location) return;
    const span = locationEnvelope(location, context);
    if (!span) return;
    const selection = { sequenceId: frame.source.sequenceId, location: { operator: 'join', parts: [{ span, strand: 0 }] }, boundary: null };
    owner.focusAnnotation({ sequenceId: frame.source.sequenceId, collection: 'orfs', id }, { selection });
    owner.navigate(selection, { edge: 'start', sourcePaneId: null });
  };
  return <PropertyTable label={t('ove:annotationTypes.orfs')} records={records} columns={columns} getRowId={rowId} rowLabel={orf => annotationPropertyLocation(orf.annotation, context)}
    onActivate={activate} toolbar={<MainAnalysisControls section="orfs" />} />;
}
