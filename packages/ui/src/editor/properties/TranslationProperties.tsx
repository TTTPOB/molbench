import CompactName from '../../components/CompactName';
import LoadingState from '../../components/LoadingState';
import React, { useMemo, useState } from 'react';
import { Alert, IconButton, Stack, Tooltip } from '@mui/material';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { ClassifiedTranslation, TranslationKind } from '@molbench/core/editor/types';
import { isTranslationVisible } from '@molbench/core/editor/rowLayout';
import { activateAnnotation, annotationTarget } from '../annotationHit';
import { getMassOfAaString } from '@molbench/utils/translation';
import { AnnotationMenuItems } from '../AnnotationMenuItems';
import { useAnnotationEditor } from '../useAnnotationEditor';
import { useDocumentViewport } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis, type SequenceAnalysis } from '../SequenceAnalysisContext';
import PropertyTable, { type PropertyTableColumn } from './PropertyTable';
import MainAnalysisControls from '../controls/MainAnalysisControls';
import { annotationPropertyId, annotationPropertyLocation, annotationPropertyName, annotationPropertySize } from './annotationPropertyData';

export interface TranslationPropertiesProps { active?: boolean; readOnly: boolean }
type ReadyAnalysis = Extract<SequenceAnalysis, { phase: 'ready' }>;
type TranslationRow = { track: ClassifiedTranslation; aminoAcids: number; mass: number };
const kindKeys: Record<TranslationKind, string> = { 'CDS Feature': 'cds', 'User Created': 'user', ORF: 'orf', Frame: 'frame', 'AA Search Match': 'search' };
const rowId = ({ track }: TranslationRow) => track.kind + ':' + annotationPropertyId(track.annotation);
const rowName = ({ track }: TranslationRow) => annotationPropertyName(track.annotation);

export default function TranslationProperties({ readOnly }: TranslationPropertiesProps) {
  const frame = useSequenceAnalysis();
  const { t } = useTranslation();
  if (frame.phase !== 'ready') return null;
  const { translations } = frame;
  if (translations.phase !== 'ready') return <LoadingState label={t('ove:annotationTypes.translations')}
    error={translations.phase === 'error' ? errorDisplayMessage(translations.error) : undefined}
    onRetry={translations.phase === 'error' ? translations.retry : undefined} />;
  return <Translations frame={frame} readOnly={readOnly} />;
}

function Translations({ frame, readOnly }: { frame: ReadyAnalysis; readOnly: boolean }) {
  const { t } = useTranslation();
  const owner = useDocumentViewport().getDocumentViewState();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const editor = useAnnotationEditor(() => ({ ...frame.source, readOnly }));
  const context = useMemo(() => ({ length: frame.analysis.content.sequence.length, circular: frame.analysis.content.circular }), [frame.analysis.content]);
  const search = frame.search.phase === 'ready' ? frame.search.value : undefined;
  const records = useMemo<TranslationRow[]>(() => {
    const display = { ...frame.rowDisplay, translations: true };
    const searchTracks = frame.find.highlightAll ? search?.translations : search?.translations.slice(frame.find.matchNumber, frame.find.matchNumber + 1);
    const tracks = [...frame.analysis.translations.filter(track => isTranslationVisible(track, display)), ...(searchTracks ?? [])];
    return tracks.map(track => {
      const residues = new Map<number, string>();
      for (const sliver of track.slivers) if (sliver.fullCodon && sliver.aminoAcidIndex !== null && sliver.aminoAcid) residues.set(sliver.aminoAcidIndex, sliver.aminoAcid.value);
      const values = [...residues.entries()].sort(([left], [right]) => left - right).map(([, value]) => value);
      // One amino acid per complete codon: the mature mass function must not divide by three again.
      const protein = values.filter(value => value !== '*').join('');
      return { track, aminoAcids: track.kind === 'ORF' ? protein.length : values.length, mass: getMassOfAaString(protein, 2) };
    });
  }, [frame.analysis.translations, frame.rowDisplay, search, frame.find]);
  const targetFor = ({ track }: TranslationRow) => annotationTarget(frame.source, 'translations', track.annotation, track.annotation.location, track.kind);
  const canDelete = (chosen: readonly TranslationRow[]) => {
    const source = editor.snapshot();
    return !busy && chosen.length > 0 && chosen.every(row => editor.canRemove(source, targetFor(row)));
  };
  const remove = async (chosen: readonly TranslationRow[]) => {
    if (!canDelete(chosen)) return;
    setError(''); setBusy(true);
    try {
      await editor.removeAnnotations(chosen.map(targetFor));
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setBusy(false); }
  };
  const activate = (row: TranslationRow) => {
    if (!owner || row.track.annotation.id == null) return;
    activateAnnotation(owner, targetFor(row),
      { navigation: { edge: 'start', sourcePaneId: null } });
  };
  const columns = useMemo<PropertyTableColumn<TranslationRow>[]>(() => [
    { id: 'name', label: t('ove:name'), copyHeader: 'Name', width: 180, value: rowName, render: row => <CompactName variant="inherit" name={rowName(row)} /> },
    { id: 'type', label: t('ove:type'), copyHeader: 'Type', width: 160, value: row => row.track.kind, render: row => t('ui:propertyTable.translationKinds.' + kindKeys[row.track.kind]) },
    { id: 'sizeBp', label: t('ove:size'), copyHeader: 'Size (bp)', numeric: true, width: 110, value: row => annotationPropertySize(row.track.annotation, context) },
    { id: 'sizeAa', label: t('ove:sizeAa'), copyHeader: 'Size (aa)', numeric: true, width: 110, value: row => row.aminoAcids },
    { id: 'location', label: t('ui:propertyTable.location'), copyHeader: 'Location', width: 200, value: row => annotationPropertyLocation(row.track.annotation, context) },
    { id: 'mass', label: t('ove:mass'), copyHeader: 'Mass (g/mol)', numeric: true, width: 145, value: row => row.mass },
    { id: 'strand', label: t('ove:strand'), copyHeader: 'Strand', numeric: true, width: 90, value: row => row.track.annotation.location ? [...new Set(row.track.annotation.location.parts.map(part => part.strand))].join(', ') : null },
  ], [context, t]);
  return <Stack sx={{ height: '100%', minHeight: 0 }}>
    {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}
    <PropertyTable label={t('ove:translations')} records={records} columns={columns} getRowId={rowId} rowLabel={rowName} onActivate={activate} toolbar={<MainAnalysisControls section="translations" />}
      recordMenu={(row, close, reportError) => <AnnotationMenuItems editor={editor} source={editor.snapshot()} target={targetFor(row)}
        onSelect={() => activate(row)} close={close} reportError={reportError} />}
      selectionActions={chosen => <Tooltip title={canDelete(chosen) ? t('ove:delete') : t('ove:onlyUserTranslationsDeleted')}><span><IconButton color="error" aria-label={t('ove:delete')} disabled={!canDelete(chosen)} onClick={() => void remove(chosen)}><DeleteOutline fontSize="small" /></IconButton></span></Tooltip>} />
    {editor.element}
  </Stack>;
}
