import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { toDisplay } from '@molbench/protocol/coordinates';
import { Box, Button, Stack, Typography } from '@mui/material';
import PrimerBindingWindow from './PrimerBindingWindow';
import { primerBindingProjection } from './primerBindingProjection';

import type { BindingCandidate, BindingEvidence } from '@molbench/protocol/schema';

type WindowProps = React.ComponentProps<typeof PrimerBindingWindow>;
type Props = {
  result: Parameters<typeof primerBindingProjection>[1]; sequenceData: Parameters<typeof primerBindingProjection>[0]; primer: string; name?: string; primerKey?: string;
  onInspect?: (candidate: BindingCandidate, context: { result: BindingEvidence; primer: { key: string; name: string; sequence: string } }) => unknown;
} & Pick<WindowProps, 'primerCaret' | 'onPrimerCaretChange' | 'restrictionEnzymes' | 'restrictionSites'> & { showRestrictionSites?: boolean };

// Candidate browsing is a view action. The original search/DP stays untouched,
// and saving still consumes every renderable hit, not the displayed index.
export default function PrimerBindingPreview({ result, sequenceData, primer, name, primerKey, onInspect, primerCaret = null, onPrimerCaretChange, restrictionEnzymes = [], restrictionSites, showRestrictionSites = true }: Props) {
  const { t } = useTranslation('ui');
  const [index, setIndex] = React.useState(0);
  React.useEffect(() => setIndex(0), [result]);
  const candidates = result ? result.candidates : [];
  const currentIndex = Math.min(index, candidates.length - 1);
  const candidate = candidates[currentIndex];
  const projection = React.useMemo(() => primerBindingProjection(sequenceData, result, currentIndex, primer, name), [sequenceData, result, currentIndex, primer, name]);
  const viewport = React.useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = React.useState(false);
  React.useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const measure = () => setScrolls(element.scrollWidth > element.clientWidth + 2 || element.scrollHeight > element.clientHeight + 2);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    if (element.firstElementChild) observer?.observe(element.firstElementChild);
    return () => observer?.disconnect();
  }, [projection]);
  React.useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !candidate) return;
    // Wait for the measured column count. Only a new hit moves the viewport;
    // subsequent edits, resizes and manual scrolling belong to the reader.
    const frame = requestAnimationFrame(() => {
      if (element.querySelector('[data-primer-caret]')) return;
      const middle = element.querySelector(`[data-primer-index="${Math.floor(primer.length / 2)}"]`);
      if (!middle) return;
      const glyph = middle.getBoundingClientRect(), box = element.getBoundingClientRect();
      element.scrollLeft += glyph.left - box.left + (glyph.width - element.clientWidth) / 2;
      element.scrollTop += glyph.top - box.top + (glyph.height - element.clientHeight) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [candidate, primer.length]);
  if (!result || !candidate) return null;
  const thermo = candidate.thermodynamics;
  const hasStructure = candidate.duplex.columns.length > 0;
  const mismatches = candidate.duplex.columns.filter(column => column.state === 'mismatch').length;
  const threePrime = candidate.three_prime;
  const geometry = candidate.duplex.structure_source === 'seeded-semiglobal';
  const unknowns = candidate.duplex.columns.filter(column => column.state === 'ambiguous');
  const tm = geometry ? t('ui:template_n_tm_unavailable') : thermo.status === 'calculated' ? thermo.tm_c.toFixed(1) + '°C' : t('ui:unavailable');
  const missingTm = !geometry && thermo.status !== 'calculated';
  const reasons = new Set<string>();
  if ((missingTm || (!projection && !candidate.limitation)) && thermo.reason) reasons.add(thermo.reason);
  if (!projection && candidate.limitation) reasons.add(candidate.limitation);
  return <Box component="section" aria-label={t('ui:binding_hit_number', { number: currentIndex + 1 })} sx={{ bgcolor: '#F3F5F7', border: '1px solid #dde3e9', height: '100%', display: 'flex', flexDirection: 'column' }}>
    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ px: 1.5, py: .5, borderBottom: '1px solid #dde3e9', flexWrap: 'wrap' }}>
      <Typography variant="body2" role="status">{t('ui:binding_sites')}{' '}{currentIndex + 1} / {candidates.length}　{candidate.strand === -1 ? t('ui:reverse_primer_530') : t('ui:forward_primer_531')}　<strong>{t('ui:site_tm')}{' '}{tm}</strong>　{hasStructure ? t('ui:mismatches') + mismatches + t('ui:sites') : t('ui:mismatches_unknown')}</Typography>
      <Stack direction="row" spacing={.5}>
        <Button size="small" aria-label={t('ui:previous_binding_site')} disabled={currentIndex === 0} onClick={() => setIndex(currentIndex - 1)}>{t('ui:previous')}</Button>
        <Button size="small" aria-label={t('ui:next_binding_site')} disabled={currentIndex >= candidates.length - 1} onClick={() => setIndex(currentIndex + 1)}>{t('ui:next')}</Button>
        {projection && onInspect && <Button size="small" onClick={() => onInspect(candidate, { result, primer: { key: primerKey || 'explicit-query', name: name || t('ui:primer'), sequence: primer } })}>{t('ui:show_all_in_the_main_sequence_and_locate')}</Button>}
      </Stack>
    </Stack>
    <Typography variant="caption" sx={{ px: 1.5, py: .5, color: '#64748B' }}>{t('ui:primer')}{' '}{candidate.strand === -1 ? t('ui:3_5_below_paired_to_the_top_strand') : t('ui:5_3_above_paired_to_the_bottom_strand')}{hasStructure ? t('ui:consecutive_3_matches') + threePrime.paired_run_length + ' nt' : t('ui:3_pairing_status_unknown')}{hasStructure && threePrime.terminal_mismatch ? t('ui:3_terminal_mismatch') : ''}{hasStructure && threePrime.unpaired_indices.length ? t('ui:unpaired_3_bases') + threePrime.unpaired_indices.length + ' nt' : ''}</Typography>
    {geometry && <Typography variant="caption" sx={{ px: 1.5, color: '#9A6700' }}>{t('ui:template_n_geometry', { count: unknowns.length })}</Typography>}
    {(missingTm || !projection) && <Box sx={{ px: 1.5, pb: 1, overflow: 'auto', maxHeight: projection ? '40%' : undefined }}>
      <Typography variant="body2" sx={{ color: '#9A6700' }}>
        {missingTm && t('ui:site_tm_unavailable')}{missingTm && !projection && ' '}{!projection && t('ui:binding_diagram_unavailable')}
      </Typography>
      {reasons.size > 0 && <Box component="details" key={currentIndex} sx={{ typography: 'caption', overflowWrap: 'anywhere' }}>
        <Box component="summary" sx={{ cursor: 'pointer', color: 'primary.main' }}>{t('ui:binding_diagnostics')}</Box>
        {Array.from(reasons, reason => <div key={reason}>{reason}</div>)}
      </Box>}
    </Box>}
    {projection && <>
      <Stack direction="row" justifyContent="space-between" alignItems="baseline" sx={{ px: 1.5, gap: 1 }}>
        <Typography variant="caption" sx={{ color: '#64748B', flex: 1 }}>{t('ui:template')}{' '}{sequenceData.name || sequenceData.id} · {candidate.templateLocation.parts.map(part => { const display = toDisplay(part.span ?? part.boundary, { length: sequenceData.sequence.length, circular: !!sequenceData.circular }); return part.boundary ? String(display.position) : `${display.start}–${display.end}`; }).join(' / ')}{candidate.templateLocation.parts.some(part => part.span && part.span.end > sequenceData.sequence.length) ? t('ui:crosses_circular_origin') : ''}</Typography>
        <Box sx={{ width: 190, flexShrink: 0 }}>
          {scrolls && <Typography variant="caption" sx={{ color: '#9A6700' }}>{t('ui:scroll_within_the_diagram_to_view_the_full_pairing_structure')}</Typography>}
        </Box>
      </Stack>
      <Box ref={viewport} data-testid="primer-binding-viewport" sx={{ overflow: 'auto', scrollbarGutter: 'stable', display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <PrimerBindingWindow centerWindow sequenceData={projection.sequenceData} windowRanges={projection.windowRanges}
          primer={primer} restrictionEnzymes={showRestrictionSites && result.primer === primer ? restrictionEnzymes : []} restrictionSites={restrictionSites}
          primerCaret={result.primer === primer ? primerCaret : null} primerLength={primer.length} primerStrand={candidate.strand}
          onPrimerCaretChange={result.primer === primer ? onPrimerCaretChange : undefined} />
      </Box>
    </>}
  </Box>;
}
