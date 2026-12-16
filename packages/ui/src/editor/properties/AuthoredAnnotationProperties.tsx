import { useEditorSelection } from '../useEditorSelection';
import CompactName from '../../components/CompactName';
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Button, FormControlLabel, IconButton, Stack, Switch, Tooltip, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import EditOutlined from '@mui/icons-material/EditOutlined';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { Annotation, Primer } from '@molbench/protocol/schema';
import { useSelector } from 'react-redux';
import { manualPrimerSequence } from '@molbench/utils/manualPrimer';
import { resolvePrimerSelection } from '@molbench/utils/primerSelection';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { annotationColor } from '@molbench/core/editor/annotationColor';
import { businessError } from '@molbench/protocol/errors';
import { locationEnvelope } from '@molbench/utils/coordinates';
import { useWorkbenchView } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis, type SequenceAnalysis } from '../SequenceAnalysisContext';
import { useEditorContextMenu } from '../EditorContextMenu';
import PropertyTable, { type PropertyTableColumn, type PropertyTableChecks, type PropertyTableReadingState } from './PropertyTable';
import DuplicateAnnotationDialog from './DuplicateAnnotationDialog';
import { annotationPropertyId, annotationPropertyLocation, annotationPropertyName, annotationPropertySize } from './annotationPropertyData';

export interface AuthoredAnnotationPropertiesProps { active?: boolean; readOnly: boolean; collection: 'features' | 'primers'; readingState?: PropertyTableReadingState; checks?: PropertyTableChecks }
type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;

// Only visible location cells subscribe; a canvas gesture must not rebuild the table model.
function RecordedLocation({ annotation, sequenceId, text }: { annotation: Annotation; sequenceId: ViewSelection['sequenceId']; text: string }) {
  const { t } = useTranslation();
  const parts = annotation.location?.parts;
  const matches = useEditorSelection(selection => {
    if (!selection || selection.sequenceId !== sequenceId || !parts?.length) return false;
    if (selection.boundary) return parts.length === 1 && parts[0].boundary?.position === selection.boundary.position;
    const selected = selection.location?.parts;
    return selected?.length === parts.length && parts.every(({ span }, i) =>
      span && span.start === selected[i].span?.start && span.end === selected[i].span?.end);
  });
  return matches ? <Typography component="mark" variant="inherit" title={t('ui:propertyTable.sameRange')}
    sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', px: 0.25, fontWeight: 600 }}>{text}</Typography> : text;
}

export default function AuthoredAnnotationProperties({ readOnly, collection, readingState, checks }: AuthoredAnnotationPropertiesProps) {
  const frame = useSequenceAnalysis();
  return frame.phase === 'ready' ? <Annotations key={frame.source.sequenceId} frame={frame} readOnly={readOnly} collection={collection} readingState={readingState} checks={checks} /> : null;
}

function Annotations({ frame, ...props }: AuthoredAnnotationPropertiesProps & { frame: ReadyAnalysis }) {
  const { readOnly, collection, readingState, checks } = props;
  const { t } = useTranslation();
  const view = useWorkbenchView(), owner = view.getDocumentViewState();
  const { setAnnotationsHidden } = view;
  const editable = !readOnly && !!view.getRecordEditorEdit();
  const { molecule, sequenceId } = frame.source;
  const records = frame.analysis.content[collection];
  const primers = useSelector((state: { cloning: { primers: readonly Primer[] } }) => state.cloning.primers);
  const paints = useMemo(() => new Map(frame.analysis.primers.map(item => [item.annotation.id, item.paint])), [frame.analysis.primers]);
  const bases = useCallback((annotation: Annotation) => manualPrimerSequence(annotation, molecule, { primers }), [molecule, primers]);
  const context = useMemo(() => ({ length: frame.analysis.content.sequence.length, circular: frame.analysis.content.circular }), [frame.analysis.content]);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [deduplicating, setDeduplicating] = useState(false);
  const identity = useMemo(() => collection === 'primers' ? (annotation: Annotation) => JSON.stringify([annotation.primerId ?? null, bases(annotation)]) : undefined, [collection, bases]);
  const menu = useEditorContextMenu(() => ({ ...frame.source, selection: view.getEditorSelection(), readOnly }));
  const perform = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await action(); return true; }
    catch (cause) { setError(errorDisplayMessage(cause)); return false; }
    finally { setBusy(false); }
  }, []);
  const remove = useCallback((chosen: readonly Annotation[]) => perform(async () => {
    const submit = view.getRecordEditorEdit();
    if (!submit) throw new Error(t('ui:featureEditor.failed'));
    const ids = chosen.map(annotation => { if (annotation.id == null) throw businessError('INVALID_ANNOTATIONS'); return annotation.id; });
    const accepted = await submit({ targetId: sequenceId, baseSequenceData: molecule, events: [{ kind: 'annotations', collection, add: [], update: [], remove: ids }] });
    if (!accepted) throw new Error(t('ui:featureEditor.failed'));
  }), [perform, view, sequenceId, molecule, collection, t]);
  const edit = (annotation: Annotation) => {
    if (annotation.id != null) menu.editAnnotation({ ref: { sequenceId, collection, id: annotation.id }, annotation: collection === 'primers' ? { ...annotation, bases: bases(annotation) } : annotation });
  };
  const activate = (annotation: Annotation) => {
    if (!owner || annotation.id == null) return;
    const location = annotation.location, boundary = location?.parts[0]?.boundary;
    const target = collection === 'primers' ? resolvePrimerSelection(annotation, paints.get(annotation.id), context) : null;
    if (target && !target.span) { setError(target.message); return; }
    const span = target ? target.span : location ? locationEnvelope(location, context) : null;
    const selection: ViewSelection | undefined = boundary ? { sequenceId, location: null, boundary }
      : span ? { sequenceId, location: { operator: 'join', parts: [{ span, strand: 0 }] }, boundary: null, activeEnd: 'end' } : undefined;
    owner.focusAnnotation({ sequenceId, collection, id: annotation.id }, { selection });
    if (selection) owner.navigate(selection, { edge: 'start', sourcePaneId: null });
  };
  const columns = useMemo<PropertyTableColumn<Annotation>[]>(() => [
    { id: 'name', label: t('ove:name'), copyHeader: 'Name', width: 164, value: annotation => annotation.name ?? null,
      render: annotation => <span title={collection === 'primers' ? [annotation.name, paints.get(annotation.id)?.message].filter(Boolean).join('\n') : undefined} style={{ display: 'flex', alignItems: 'center' }}><IconButton size="small" aria-label={t('ove:showAnnotation', { name: annotationPropertyName(annotation) })}
        aria-pressed={!annotation.molbench_hidden} disabled={!editable || !setAnnotationsHidden} aria-disabled={busy || undefined}
        onDoubleClick={event => event.stopPropagation()}
        onClick={event => { event.stopPropagation(); if (busy || !setAnnotationsHidden) return; const id = annotation.id; if (id != null) void perform(() => setAnnotationsHidden([id], annotation.molbench_hidden !== true)); }}>
        {annotation.molbench_hidden ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}</IconButton>
        <CompactName variant="inherit" name={annotationPropertyName(annotation)} /></span> },
    { id: 'location', label: t(collection === 'primers' ? 'ui:recordedLocation' : 'ui:propertyTable.location'), copyHeader: 'Location', value: annotation => annotationPropertyLocation(annotation, context), width: 94,
      render: annotation => <RecordedLocation annotation={annotation} sequenceId={sequenceId} text={annotationPropertyLocation(annotation, context)} /> },
    { id: 'size', label: t(collection === 'primers' ? 'ui:recordedSize' : 'ove:size'), copyHeader: 'Size', numeric: true, value: annotation => annotationPropertySize(annotation, context), width: 72 },
    ...(collection === 'primers' ? [{ id: 'bases', label: t('ove:bases'), copyHeader: 'Bases', value: bases, width: 280 }] : [
    { id: 'type', label: t('ove:type'), copyHeader: 'Type', value: (annotation: Annotation) => annotation.type ?? null, width: 125 },
    { id: 'color', label: t('ove:color'), copyHeader: 'Color', value: (annotation: Annotation) => annotationColor(annotation), width: 100,
      render: (annotation: Annotation) => { const color = annotationColor(annotation); return <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><span aria-hidden="true" style={{ width: 14, height: 14, flexShrink: 0, backgroundColor: color, border: '1px solid rgba(0, 0, 0, 0.23)' }} />{color}</span>; } }]),
    { id: 'strand', label: t('ove:strand'), copyHeader: 'Strand', numeric: true, value: annotation => annotation.location ? [...new Set(annotation.location.parts.map(part => part.strand))].join(', ') : null, width: 100 },
  ], [t, context, sequenceId, editable, busy, perform, setAnnotationsHidden, collection, bases, paints]);
  return <Stack sx={{ height: '100%', minHeight: 0 }}>
    {error && !deduplicating && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
    <PropertyTable readingState={readingState} checks={checks} label={t(collection === 'primers' ? 'ui:primerAnnotations' : 'ove:features')} records={records} columns={columns} getRowId={annotationPropertyId} rowLabel={annotationPropertyName} onActivate={activate} onEdit={editable ? edit : undefined}
      toolbar={<><Button startIcon={<Add />} disabled={!editable || busy} onClick={() => menu.createAnnotation(collection)}>{t(collection === 'features' ? 'ui:featureEditor.titleNew' : 'ui:new_primer')}</Button>
        <Button disabled={!editable || busy || records.length < 2} onClick={() => { setError(''); setDeduplicating(true); }}>{t('ove:removeDuplicates')}</Button>
        <FormControlLabel label={t(collection === 'features' ? 'ove:showFeatures' : 'ove:showPrimers')} control={<Switch size="small" checked={frame.rowDisplay[collection]} onChange={(_, visible) => owner?.write('display', { annotationVisibility: { [collection]: visible } }, 'user')} />} /></>}
      selectionSummary={collection === 'primers' ? annotation => {
        const hint = t('ui:primerRowHint');
        if (!annotation) return hint;
        const target = resolvePrimerSelection(annotation, paints.get(annotation.id), context);
        if (target.source !== 'current' || !target.span) return hint;
        const current = { ...annotation, location: target.location };
        const location = annotationPropertyLocation(current, context);
        return location === annotationPropertyLocation(annotation, context) ? hint
          : t('ui:primerAnnotationScope', { location, size: annotationPropertySize(current, context) });
      } : undefined}
      selectionActions={chosen => <>
        <Tooltip title={t('ui:edit')}><span><IconButton aria-label={t('ui:edit')} disabled={!editable || busy || chosen.length !== 1} onClick={() => { const annotation = chosen[0]; if (annotation) edit(annotation); }}><EditOutlined fontSize="small" /></IconButton></span></Tooltip>
        <Tooltip title={t('ove:delete')}><span><IconButton color="error" aria-label={t('ove:delete')} disabled={!editable || busy || !chosen.length} onClick={() => void remove(chosen)}><DeleteOutline fontSize="small" /></IconButton></span></Tooltip>
      </>} />
    {deduplicating && <DuplicateAnnotationDialog records={records} columns={columns} identity={identity} busy={busy} error={error} onRemove={remove} onClose={() => { setError(''); setDeduplicating(false); }} />}
    {menu.element}
  </Stack>;
}
