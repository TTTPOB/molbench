import { t, useTranslation, errorDisplayMessage } from '@molbench/i18n';
import { isHistoryDecisionCancelled } from '../session/historyDecision.ts';
import React, { useEffect, useState } from 'react';
import { editCheckDisplayRows } from '../annotations/analysisLabels.ts';
import {
  Alert, Box, Button, Checkbox, Chip, Divider, FormControlLabel, ListItemButton, Stack, Tooltip, Typography, TableBody, TableCell, TableHead, TableRow,
} from '@mui/material';

import ToolPanel from '@molbench/ui/components/ToolPanel';
import LoadingState from '@molbench/ui/components/LoadingState';
import DataTable from '@molbench/ui/components/DataTable';
import MetadataLossSummary, { isMetadataLossNotice } from '@molbench/ui/components/MetadataLossSummary';

import { hasMaterialImportRecords } from './candidateLabels.ts';
import RecomputeDetails from './RecomputeDetails.tsx';
import CandidateSelectionSurface from './CandidateSelectionSurface.tsx';
import ProductNavigation from './ProductNavigation.tsx';
import type { ChipProps } from '@mui/material';
import type { candidateDisplayPreview } from './candidateLabels.ts';
type DisplayPreview = NonNullable<ReturnType<typeof candidateDisplayPreview>>;
type DisplayCandidate = DisplayPreview['candidates'][number];
type PanelCandidate = Pick<DisplayCandidate, 'id'> & Partial<Pick<DisplayCandidate,
  'label' | 'name' | 'length' | 'topology' | 'ends' | 'order' | 'junctions' | 'materialRecords' | 'selectedRecords' |
  'primerChecks' | 'pairChecks' | 'warnings' | 'biologicalChecks' | 'checks' | 'annotationOverwrites' | 'annotationRestorations' | 'canCommit' |
  'project' | 'steps' | 'outputId' | 'droppedAttachmentRefs' | 'deletionImpact'>>;
type PanelPreview = Partial<Pick<DisplayPreview, 'previewId' | 'label' | 'params' | 'status' | 'method'>> & { candidates: readonly PanelCandidate[] };
export interface CandidatePanelProps {
  preview?: PanelPreview | null;
  selectedCandidateId?: string | null;
  committedCandidateId?: string | null;
  committedProducts?: readonly { id: number; name: string }[];
  sequences?: readonly Pick<import('@molbench/protocol/schema').MoleculeRecord, 'id' | 'name'>[];
  disabled?: boolean;
  compact?: boolean;
  singleCandidate?: boolean;

  staleActionLabel?: string;
  commitLabel?: string;
  onSelect?: (id: string, candidate: PanelCandidate) => unknown;
  onCommit?: (id: string, candidate: PanelCandidate) => unknown;
  onExportFile?: (id: string, kind: 'project' | 'molecule') => unknown;
  onMaterialSelection?: (id: string, selectedRecords: number[]) => unknown;
  onDiscard?: () => unknown;
  onResolveStale?: () => unknown;
  onOpenProduct?: (id: number) => unknown;
  onClose?: () => void;
  /** An outer label owns both the visible title and its close action when this ID is supplied. */
  titleProvidedBy?: string;
  renderCandidate?: (id: string) => React.ReactNode;
  intro?: React.ReactNode;
  onError?: (error: unknown, context: string) => void;
}
const errorText = (error: unknown) => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
};

/** Normalize arrays / maps / scalars into [{ label, ...detail }] without interpreting biology. */
const asEntries = (value: unknown): (Record<string, unknown> & { label: unknown })[] => {
  if (!value) return [];
  if (Array.isArray(value)) {
    const items: readonly unknown[] = value;
    return items.map((item, index) => {
      if (typeof item === 'string') return { label: item };
      if (item && typeof item === 'object') {
        const label = 'label' in item ? item.label : undefined;
        const name = 'name' in item ? item.name : undefined;
        return { label: label ?? name ?? t('collab:candidate.item', { v1: index + 1 }), ...item };
      }
      return { label: String(item) };
    });
  }
  if (typeof value === 'object') {
    return Object.entries(value).map(([label, detail]: [string, unknown]) => (
      detail && typeof detail === 'object' ? { label, ...detail } : { label, value: detail }
    ));
  }
  return [{ label: String(value) }];
};

const display = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.map(display).join(' → ');
  if (typeof value === 'object') return Object.entries(value).map(([key, item]) => `${key}: ${display(item)}`).join(' · ');
  return String(value);
};

const PARAMETER_LABELS = (): Record<string, string> => ({ homology_length: t('collab:candidate.homologyLength'), target_tm: t('collab:candidate.targetTm'), minimal_hybridization_length: t('collab:candidate.minimumAnnealingLength'), minimal_homology: t('collab:candidate.minimumHomology'), circular: t('collab:candidate.circularAssembly'), circular_only: t('collab:candidate.circularOnly') });
const temperature = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? `${value.toFixed(1)} °C` : t('collab:shared.unknown');

const TOPOLOGY_LABELS = () => ({ linear: t('collab:shared.linear'), circular: t('collab:shared.circular') });
const topologyText = (topology: string | null | undefined) => (topology ? Object.entries(TOPOLOGY_LABELS()).find(([key]) => key === topology)?.[1] ?? String(topology) : '');

const PASS_STATUSES = ['ok', 'pass', 'passed'];
const FAIL_STATUSES = ['fail', 'failed', 'error'];
const WARN_STATUSES = ['warning', 'warn', 'skipped', 'unavailable'];

/**
 * Map a check to a display state. Only an explicit true/pass is a pass and only an explicit
 * false/fail is an error; warning/skipped/unavailable and unknown values stay warning/default.
 */
const checkState = (check: Record<string, unknown>) => {
  if (check.ok !== undefined) return check.ok ? 'pass' : 'fail';
  if (check.passed !== undefined) return check.passed ? 'pass' : 'fail';
  const status = check.status;
  if (status !== undefined) {
    if (status === true || typeof status === 'string' && PASS_STATUSES.includes(status)) return 'pass';
    if (status === false || typeof status === 'string' && FAIL_STATUSES.includes(status)) return 'fail';
    if (typeof status === 'string' && WARN_STATUSES.includes(status)) return 'warn';
    return 'unknown';
  }
  if (check.value === true) return 'pass';
  if (check.value === false) return 'fail';
  return 'unknown';
};

const CHECK_COLORS: Record<ReturnType<typeof checkState>, ChipProps['color']> = { pass: 'success', fail: 'error', warn: 'warning', unknown: 'default' };

/**
 * CandidatePanel never computes DNA or calls an algorithm. A single ready candidate is selected
 * through the controlled owner callback; confirmation always remains explicit.
 *
 * Props:
 * - preview: { previewId?, label?, method?, baseState?, params?, candidates? }
 * - onSelect(candidateId, candidate), onCommit(candidateId, candidate), onDiscard()
 * - selectedCandidateId: string | null (controlled; never defaulted by this component)
 * - committedCandidateId: string | null, derived from applied core history by the shell.
 *   A receipt takes precedence over the stale preview retained for the atomic commit protocol.
 * - sequences: [{ id, name }] for human-readable fragment references
 * - disabled: gates onCommit / onDiscard only; selection stays available
 * - onError: (error, context) => void (optional; failures also remain visible in-panel)
 */
export default function CandidatePanel({
  preview, onSelect, onCommit, onExportFile, onDiscard, onResolveStale, staleActionLabel, onMaterialSelection, selectedCandidateId = null, committedCandidateId = null, committedProducts, sequences = [], disabled = false, onError, onClose, titleProvidedBy, onOpenProduct, compact = false, singleCandidate = false, commitLabel, renderCandidate, intro,
}: CandidatePanelProps) {
  useTranslation('collab');
  const [error, setError] = useState<unknown>(null);
  const [pending, setPending] = useState(false);
  const [exported, setExported] = useState<string | null>(null);
  useEffect(() => { setError(null); setExported(null); }, [preview?.previewId, committedCandidateId]);

  // Fire-and-forget callbacks never await. A sync throw or rejected promise is reported, never hidden.
  const invoke = React.useCallback(<Args extends unknown[],>(handler: ((...args: Args) => unknown) | undefined, context: string, ...args: Args) => {
    if (typeof handler !== 'function') return;
    setError(null);
    if (context === 'export') setExported(null);
    const report = (cause: unknown) => {
      if (isHistoryDecisionCancelled(cause)) return;
      setError(cause);
      onError?.(cause, context);
    };
    try {
      const result = handler(...args);
      if (result && typeof result === 'object' && 'then' in result && typeof result.then === 'function') {
        setPending(true);
        result.then((value: unknown) => { setPending(false); if (context === 'export' && value && typeof value === 'object' && 'name' in value && typeof value.name === 'string') setExported(value.name); }, (cause: unknown) => { setPending(false); report(cause); });
      }
    } catch (cause) {
      report(cause);
    }
  }, [onError]);

  const candidates = preview?.candidates ?? [];

  const parameters = asEntries(preview?.params);

  const selected = candidates.find((candidate) => candidate.id === selectedCandidateId) ?? null;
  const committed = Boolean(committedCandidateId) && candidates.some(candidate => candidate.id === committedCandidateId);
  const stale = preview?.status === 'stale' && !committed;
  const isReplay = preview?.method === 'replay_project';
  const single = candidates.length === 1 ? candidates[0] : null;
  const fixedCandidate = singleCandidate && single;

  useEffect(() => {
    if (preview?.status === 'ready' && !committed && single && single.canCommit !== false && single.id !== selectedCandidateId) {
      invoke(onSelect, 'select', single.id, single);
    }
  }, [preview?.status, committed, single, selectedCandidateId, onSelect, invoke]);
  const canCommit = Boolean(selectedCandidateId) && selected !== null && !disabled && !pending && !stale && !committed && selected.canCommit !== false;
  // Flow dialogs without a graph keep their intrinsic content height.
  const graphBodySx = renderCandidate ? { flex: 1, minHeight: 0, containerType: 'size' } : undefined;
  const fragmentNames = (value: unknown) => {
    const fragments: readonly unknown[] = Array.isArray(value) ? value : [value];
    return fragments.map((fragment, index) => {
    if (typeof fragment === 'string') return fragment;
    const ref = fragment && typeof fragment === 'object' ? ('sequenceId' in fragment ? fragment.sequenceId : undefined) ?? ('sequence' in fragment ? fragment.sequence : fragment) : fragment;
    const name = sequences.find(sequence => sequence.id === ref)?.name || t('collab:candidate.fragment', { v1: index + 1 });
    return `${name}${fragment && typeof fragment === 'object' && 'reverse_complemented' in fragment && fragment.reverse_complemented ? t('collab:candidate.reverseComplement') : ''}`;
  }).join(' → ');
  };

  // A known algorithm warning is structured (a stable code plus the materials it
  // names) so both locales can show it in the reader's language; any other warning
  // keeps the API's own text. Material names come from the project materials the
  // panel already knows, never from the API's internal sequence ids.
  const warningText = (warning: Record<string, unknown> | string | null | undefined) => {
    if (!warning || typeof warning !== 'object') return String(warning ?? '');
    if (warning.code === 'recompute_annotation_overwrite') return t('collab:business.RECOMPUTE_ANNOTATION_OVERWRITE', { v0: warning.count });
    if (warning.code === 'recompute_annotation_restore') return t('collab:business.RECOMPUTE_ANNOTATION_RESTORE', { v0: warning.count });
    if (warning.code === 'partial_digest_filtered') {
      const ids: readonly unknown[] = Array.isArray(warning.materialIds) ? warning.materialIds : [];
      const names = ids.map(id => sequences.find(sequence => sequence.id === id)?.name).filter(Boolean);
      return t('collab:candidate.partialDigestFiltered', {
        count: Number.isFinite(warning.count) ? warning.count : ids.length,
        materials: names.length ? names.join(t('collab:shared.listSeparator')) : t('collab:candidate.partialDigestUnknownMaterials'),
      });
    }
    if (warning.code && warning.params) return errorDisplayMessage(warning);
    return display(warning.message ?? warning.label ?? '');
  };

  if (preview?.method === 'recompute' && candidates[0]) {
    const candidate = candidates.find(item => item.id === committedCandidateId) ?? selected ?? candidates[0];
    const canConfirm = !disabled && !pending && !stale && !committed && candidate.canCommit !== false;
    return <ToolPanel compact={compact} sx={{ overflow: 'hidden' }} titleProvidedBy={titleProvidedBy} title={t(committed ? 'collab:recompute.completed' : 'collab:recompute.title')} onClose={onClose} data-testid="candidate-panel" actions={<>
      {!committed && <Button size="small" variant="contained" data-testid="candidate-commit" disabled={!canConfirm} onClick={() => invoke(onCommit, 'commit', candidate.id, candidate)}>{t(pending ? 'collab:shared.processing' : 'collab:recompute.confirm')}</Button>}
      <Button size="small" variant="text" data-testid="candidate-discard" disabled={disabled || pending} onClick={() => invoke(onDiscard, 'discard')}>{t(committed ? 'collab:candidate.close' : 'collab:recompute.cancel')}</Button>
    </>}>
      <Stack spacing={1.5} sx={graphBodySx}>
        {intro}
        {stale && <Alert severity="warning" action={onResolveStale && <Button variant="text" disabled={disabled || pending} onClick={() => invoke(onResolveStale, 'refresh')}>{t('collab:candidate.recalculate')}</Button>}>{t('collab:candidate.stale')}</Alert>}
        {renderCandidate?.(candidate.id)}
        <RecomputeDetails key={candidate.id} candidate={candidate} committed={committed} confirmedProducts={committedProducts} disabled={disabled || pending} sequences={sequences} onOpen={id => invoke(onOpenProduct, 'open', id)} />
        {!!error && <Alert severity="error" data-testid="candidate-error" onClose={() => setError(null)}>{t('collab:candidate.operationFailed', { v1: errorText(error) })}</Alert>}
      </Stack>
    </ToolPanel>;
  }

  return (
    <ToolPanel compact={compact} sx={{ overflow: 'hidden' }} titleProvidedBy={titleProvidedBy} title={preview?.label ?? t('collab:candidate.title')} onClose={onClose} data-testid="candidate-panel" actions={preview && <>
      {!fixedCandidate && <Typography variant="body2" sx={{ flex: '1 1 180px', overflowWrap: 'anywhere' }} aria-live="polite" data-testid="candidate-selected-summary">
        {committed ? t('collab:candidate.committedReadOnly') : selected ? t('collab:resultPanelUx.confirmTarget', { number: candidates.indexOf(selected) + 1, name: selected.label ?? selected.name ?? t('collab:candidate.selectedCandidate') }) : t('collab:candidate.nothingSelected')}
      </Typography>}
      {committed ? <Button size="small" variant="text" onClick={() => invoke(onDiscard ?? onClose, 'close')}>{t('collab:candidate.close')}</Button> : isReplay ? <>
              <Button variant="contained" size="small" data-testid="candidate-export-project" disabled={!canCommit} onClick={() => { if (selectedCandidateId) invoke(onExportFile, 'export', selectedCandidateId, 'project'); }}>{t('collab:candidate.exportProject')}</Button>
              <Button variant="text" size="small" data-testid="candidate-export-molecule" disabled={!canCommit} onClick={() => { if (selectedCandidateId) invoke(onExportFile, 'export', selectedCandidateId, 'molecule'); }}>{t('collab:candidate.exportMolecule')}</Button>
              </> : <Tooltip title={!selected && !committed && !stale ? t('collab:candidate.selectFirst') : ''}><span><Button
                size="small"
                variant="contained"
                data-testid="candidate-commit"
                disabled={!canCommit}
                onClick={() => { if (selectedCandidateId && selected) invoke(onCommit, 'commit', selectedCandidateId, selected); }}
              >
                {committed ? t('collab:candidate.committedStatus') : pending ? t('collab:shared.processing') : commitLabel || t('collab:candidate.commit')}
              </Button></span></Tooltip>}
              {!compact && !committed && onDiscard && <Button
                size="small"
                variant="text"
                data-testid="candidate-discard"
                disabled={disabled || pending}
                onClick={() => invoke(onDiscard, 'discard')}
              >
                {committed ? t('collab:candidate.close') : t('collab:candidate.discard')}
              </Button>}
</>}>
      <Stack spacing={1} sx={graphBodySx}>
        {intro}
        {!compact && !fixedCandidate && <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap>
          <Typography variant="caption" color="text.secondary">{t('collab:candidate.count', { v1: candidates.length })}</Typography>
        </Stack>}

        {!preview && (
          <Typography variant="body2" color="text.secondary" data-testid="candidate-empty">{t('collab:candidate.empty')}</Typography>
        )}

        {committed && <Alert severity="success">{t('collab:candidate.committed', { v1: candidates.find(candidate => candidate.id === committedCandidateId)?.label ?? t('collab:candidate.selectedCandidate') })}</Alert>}
        {stale && <Alert severity="warning" action={onResolveStale && <Button size="small" variant="text" disabled={disabled || pending} onClick={() => invoke(onResolveStale, 'refresh')}>{staleActionLabel || t('collab:candidate.openStep')}</Button>}>{t('collab:candidate.stale')}</Alert>}

        {!compact && preview && parameters.length > 0 && (
          <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap data-testid="candidate-parameters">
            {parameters.filter(parameter => PARAMETER_LABELS()[display(parameter.label)]).map((parameter) => (
              <Chip key={display(parameter.label)} size="small" variant="outlined" label={`${PARAMETER_LABELS()[display(parameter.label)] ?? parameter.label}: ${display(parameter.value ?? parameter.detail ?? '')}`} />
            ))}
          </Stack>
        )}

        {!compact && parameters.some(parameter => !PARAMETER_LABELS()[display(parameter.label)]) && <Box component="details">
          <Typography component="summary" variant="caption" sx={{ cursor: 'pointer' }}>{t('collab:candidate.advancedParameters')}</Typography>
          <Box component="pre" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.75rem' }}>{JSON.stringify(preview?.params, null, 2)}</Box>
        </Box>}
        {preview?.status === 'computing' && <LoadingState label={t('common:loadingState.working')} />}
        {preview?.status === 'ready' && candidates.length === 0 && <Alert severity="info">{t('collab:resultPanelUx.emptyResults')}</Alert>}
        {committed && committedProducts && <ProductNavigation products={committedProducts} finalId={selected?.outputId} disabled={disabled || pending} onOpen={id => invoke(onOpenProduct, 'open', id)} />}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 1.5, alignItems: 'start' }}>
        {candidates.map((candidate, candidateIndex) => {
          const reports = asEntries(candidate.warnings);
          const metadataLosses = reports.filter(isMetadataLossNotice);
          const warnings = reports.filter(warning => !isMetadataLossNotice(warning) && warning.code !== 'REFERENCE_UPSTREAM_UNVERIFIED');
          const checks = candidate.primerChecks?.length ? [] : candidate.biologicalChecks ? editCheckDisplayRows(candidate.biologicalChecks) : asEntries(candidate.checks);
          const isSelected = candidate.id === selectedCandidateId;
          const routeName = t('collab:resultPanelUx.routeName', { number: candidateIndex + 1, name: candidate.label ?? candidate.name ?? t('collab:candidate.selectedCandidate') });
          return (
            <CandidateSelectionSurface key={candidate.id} label={fixedCandidate ? candidate.label ?? undefined : routeName} selected={isSelected}
              onSelect={fixedCandidate ? undefined : () => { if (!committed) invoke(onSelect, 'select', candidate.id, candidate); }}>
              {!fixedCandidate && <ListItemButton
                selected={isSelected}
                data-candidate-select
                data-testid={`candidate-${candidate.id}`}
              >
                <Stack spacing={0.25} sx={{ width: '100%' }}>
                  <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{routeName}</Typography>
                    {isSelected && <Chip size="small" color="primary" label={t('collab:candidate.selected')} />}
                    {candidates.length > 1 && !isSelected && !committed && <Typography component="span" variant="caption" className="candidate-select-hint" sx={{ visibility: 'hidden', color: 'primary.main' }}>{t('collab:candidateAdaptiveUx.selectRoute')}</Typography>}
                    {candidate.length !== undefined && candidate.length !== null && <Chip size="small" label={`${candidate.length} bp`} />}
                    {candidate.topology && <Chip size="small" label={topologyText(candidate.topology)} />}
                  </Stack>
                  {!compact && candidate.ends && <Tooltip title={t('ui:result_strand_identity')}><Typography variant="caption" color="text.secondary">{t('collab:candidate.ends', { v1: candidate.ends.crick3prime === 0 && candidate.ends.watson3prime === 0 ? t('collab:shared.blunt') : t('ui:result_three_prime_overhangs', { lower: candidate.ends.crick3prime ?? t('collab:shared.unknown'), upper: candidate.ends.watson3prime ?? t('collab:shared.unknown') }) })}</Typography></Tooltip>}
                  {!compact && candidate.order && (
                    <Typography variant="caption" color="text.secondary">{t('collab:candidate.order', { v1: fragmentNames(candidate.order) })}</Typography>
                  )}
                  {!compact && candidate.junctions && (
                    <Typography variant="caption" color="text.secondary">{t('collab:candidate.junctions', { v1: Array.isArray(candidate.junctions) && candidate.junctions.some(item => item && typeof item === 'object' && 'sequence' in item) ? candidate.junctions.map(item => t('collab:candidate.junction', { v1: fragmentNames([item]), v2: item.left_location ?? t('collab:candidate.notSpecified'), v3: item.right_location ?? t('collab:candidate.notSpecified') })).join(t('collab:shared.semicolon')) : display(candidate.junctions) })}</Typography>
                  )}
                </Stack>
              </ListItemButton>}

              {renderCandidate?.(candidate.id)}
              {hasMaterialImportRecords(candidate) && <Stack sx={{ px: 1 }}>
                <Typography variant="body2">{t('collab:collabPanels.importRecords')}</Typography>
                {candidate.materialRecords.map((record, index) => <FormControlLabel key={index} control={<Checkbox
                  checked={candidate.selectedRecords.includes(index)} disabled={disabled || pending || stale || committed}
                  onChange={(_, checked) => invoke(onMaterialSelection, 'material-selection', candidate.id,
                    checked ? [...candidate.selectedRecords, index].sort((a, b) => a - b) : candidate.selectedRecords.filter(value => value !== index))}
                />} label={(record.origin?.name || t('collab:collabPanels.material')) + ' / ' + record.summary.name + ' · ' + record.summary.length + ' bp · ' + topologyText(record.summary.topology)} />)}
              </Stack>}
              {candidate.primerChecks && candidate.primerChecks.length > 0 && <Box sx={{ px: 1, overflowX: 'auto' }}>
                <DataTable aria-label={t('collab:candidate.primerDetails')}><colgroup><col style={{ width: '54%' }} /><col style={{ width: '23%' }} /><col style={{ width: '23%' }} /></colgroup><TableHead><TableRow><TableCell>{t('collab:shared.primer')}</TableCell><TableCell>{t('collab:candidate.annealingTm')}</TableCell><TableCell title={t('collab:candidate.fullLengthTmHint')}>{t('collab:candidate.fullLengthTm')}</TableCell></TableRow></TableHead>
                  <TableBody>{candidate.primerChecks.map((primer, index) => <TableRow key={primer.primerId ?? index}>
                    <TableCell sx={{ overflowWrap: 'anywhere' }}><Typography variant="body2" fontWeight={600}>{primer.name || t('collab:candidate.primerNumber', { v1: index + 1 })}</Typography>
                      <Typography variant="caption" display="block">{t('collab:candidate.primerLengths', { v1: primer.sequence.length, v2: primer.annealingSequence?.length ?? t('collab:shared.unknown'), v3: primer.tail?.length ?? t('collab:shared.unknown') })}</Typography>
                      <details><summary>{t('collab:candidate.sequences')}</summary>
                        <Typography variant="caption" display="block" sx={{ overflowWrap: 'anywhere' }}>{t('collab:candidate.fullSequence', { v1: primer.sequence })}</Typography>
                        <Typography variant="caption" display="block" sx={{ overflowWrap: 'anywhere' }}>{t('collab:candidate.annealingSequence', { v1: primer.annealingSequence ?? t('collab:shared.unknown'), v2: primer.tail === '' ? t('collab:candidate.none') : primer.tail ?? t('collab:shared.unknown') })}</Typography>
                        <Typography variant="caption" display="block">{primer.explanation}</Typography>
                      </details>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{temperature(primer.annealingRegion?.melting_temperature)}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{temperature(primer.fullPrimer?.melting_temperature)}</TableCell>
                  </TableRow>)}</TableBody>
                </DataTable>
                {candidate.pairChecks && candidate.pairChecks.length > 0 && <details><summary>{t('collab:candidate.heterodimerChecks', { v1: candidate.pairChecks.length })}</summary>{candidate.pairChecks.map((pair, index) => <Typography key={index} variant="caption" display="block">{t('collab:candidate.heterodimer', { v1: pair.names?.join(' × '), v2: pair.heterodimer == null ? t('collab:shared.noStructure') : t('collab:candidate.heterodimerThermo', { v1: temperature(pair.heterodimer.melting_temperature), v2: pair.heterodimer.deltaG }) })}</Typography>)}</details>}
              </Box>}
              {(metadataLosses.length > 0 || warnings.length > 0 || checks.length > 0) && (
                <Box sx={{ px: 2, pb: 1 }}>
                  <Divider sx={{ mb: 1 }} />
                  {metadataLosses.length > 0 && <Box sx={{ mb: 1 }}><MetadataLossSummary notices={metadataLosses} /></Box>}
                  {warnings.length > 0 && (
                    <Alert severity="warning" sx={{ mb: 1 }}>
                      {warnings.map((warning, warningIndex) => (
                        <Typography key={`warning-${warningIndex}`} variant="caption" display="block">
                          {warningText(warning)}{warning.detail ? `${t('collab:shared.colon')}${warning.detail}` : ''}
                        </Typography>
                      ))}
                      {(candidate.annotationOverwrites && candidate.annotationOverwrites.length > 0 || candidate.annotationRestorations && candidate.annotationRestorations.length > 0) && <Box component="details" sx={{ mt: 0.5 }}>
                        <Typography data-testid="candidate-annotation-changes-toggle" component="summary" variant="caption" sx={{ cursor: 'pointer' }}>{t('collab:candidate.annotationChanges')}</Typography>
                        {[{ action: 'overwrite', entries: candidate.annotationOverwrites }, { action: 'restore', entries: candidate.annotationRestorations }].flatMap(({ action, entries }) =>
                          (entries ?? []).flatMap(entry => entry.ids.map((id, index) => <Typography key={action + entry.sourceId + id} variant="caption" component="div" sx={{ overflowWrap: 'anywhere' }}>
                            {t('collab:candidate.annotationChange', { action: t('collab:candidate.annotationAction.' + action),
                              name: entry.names[index] || t('collab:candidate.unnamedAnnotation'), type: entry.types[index],
                              step: sequences.find(sequence => sequence.id === entry.sourceId)?.name || t('collab:candidate.stepNumber', { id: entry.sourceId }) })}
                          </Typography>))) }
                      </Box>}
                    </Alert>
                  )}
                  {checks.length > 0 && (
                    <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                      {checks.map((check) => {
                        const state = checkState(check);
                        const detail = check.detail !== undefined ? check.detail : 'value' in check ? check.value : undefined;
                        return (
                          <Chip
                            key={display(check.label)}
                            size="small"
                            color={CHECK_COLORS[state]}
                            label={`${check.label}${detail !== undefined ? `: ${display(detail)}` : ''}`}
                          />
                        );
                      })}
                    </Stack>
                  )}
                </Box>
              )}
            </CandidateSelectionSurface>
          );
        })}
        </Box>

        {exported && <Alert severity="success">{t('collab:candidate.replayExported', { name: exported })}</Alert>}
        {!!error && (
          <Alert severity="error" data-testid="candidate-error" onClose={() => setError(null)}>{t('collab:candidate.operationFailed', { v1: errorText(error) })}</Alert>
        )}


      </Stack>
    </ToolPanel>
  );
}
