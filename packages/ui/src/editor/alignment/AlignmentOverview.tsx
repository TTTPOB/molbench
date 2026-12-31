import React from 'react';
import type { CanonicalAnnotationIntent } from '@molbench/core/editor/interactions';
import useLatestCallback from '../../hooks/useLatestCallback';
import { useTranslation } from '@molbench/i18n';
import type { Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { defaultRowDisplay, type Analysis } from '@molbench/core/editor/types';
import { rowEdgePadding } from '@molbench/core/editor/rowLayout';
import { alignmentSourceOrdinal, projectAlignmentLocation } from '@molbench/core/editor/alignmentLayout';
import type { AlignmentTrack } from '@molbench/core/editor/alignmentTrack';
import type { ColumnRange } from '@molbench/core/alignmentColumns';
import ReadonlyLinearMap, { useLinearMapEdgePadding } from '../maps/ReadonlyLinearMap';
import { linearMapBaseSpacing } from '../maps/linearMapSizing';
import ViewportWindowOverlay from '../maps/ViewportWindowOverlay';

export interface AlignmentReference { readonly molecule: SequencedMolecule; readonly analysis: Analysis }
interface Props {
  reference?: AlignmentReference;
  showHeading?: boolean;
  referenceTrack: AlignmentTrack;
  visibleTracks: readonly AlignmentTrack[];
  width: number;
  viewport: ColumnRange;
  onNavigate: (centerColumn: number) => void;
}
const display = { ...defaultRowDisplay, mapFeatures: {}, sequence: false, reverseSequence: false, translations: false,
  cutsites: false, cutsitesInSequence: false, orfs: false, annotationLabelVisibility: { features: true, parts: true, primers: true } };

function sourceBoundary(track: AlignmentTrack, consumed: number) {
  const length = track.sequence.length, reverse = track.sourceMapping?.strand === -1;
  if (consumed < length) return alignmentSourceOrdinal(track, consumed) + (reverse ? 1 : 0);
  return alignmentSourceOrdinal(track, length - 1) + (reverse ? 0 : 1);
}
function sourceRanges(track: AlignmentTrack, range: ColumnRange): Span[] {
  const bases = track.map.columns.slice(Math.floor(range.startColumn), Math.ceil(range.endColumn))
    .flatMap(column => column.ordinal === null ? [] : [alignmentSourceOrdinal(track, column.ordinal)]).sort((a, b) => a - b);
  const ranges: Span[] = [];
  for (const base of bases) {
    const last = ranges.at(-1);
    if (last?.end === base) last.end++;
    else ranges.push({ start: base, end: base + 1 });
  }
  if (!ranges.length) {
    const column = track.map.columns[Math.min(track.map.columns.length - 1, Math.floor(range.startColumn))];
    if (column) { const point = sourceBoundary(track, column.consumed); ranges.push({ start: point, end: point }); }
  }
  return ranges;
}
function binRuns(bins: ReadonlySet<number>) {
  const runs: { start: number; end: number }[] = [];
  for (const x of [...bins].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last?.end === x) last.end++;
    else runs.push({ start: x, end: x + 1 });
  }
  return runs;
}
function binPath(bins: ReadonlySet<number>, height: number) {
  return binRuns(bins).map(({ start, end }) => 'M' + start + ' 0h' + (end - start) + 'v' + height + 'h-' + (end - start) + 'Z').join('');
}

/** Static reference-coordinate strips are binned to pixels, never one SVG node per base. */
const CoverageStrips = React.memo(function CoverageStrips({ reference, tracks, width, sourceCoordinates, edgePadding = rowEdgePadding }: { reference: AlignmentTrack; tracks: readonly AlignmentTrack[]; width: number; sourceCoordinates: boolean; edgePadding?: number }) {
  const length = sourceCoordinates ? reference.sequence.length : reference.map.columns.length;
  const spacing = linearMapBaseSpacing(width, length, edgePadding), stripWidth = length * spacing;
  const strips = React.useMemo(() => tracks.filter(track => track.id !== reference.id).map(track => {
    const coverage = new Set<number>(), gaps = new Set<number>(), insertions = new Set<number>(), differences = new Map<string, Set<number>>();
    const pixel = (position: number) => Math.max(0, Math.min(Math.ceil(stripWidth) - 1, Math.floor(position * spacing)));
    const addBase = (bins: Set<number>, column: number, minWidth = 1) => {
      const ordinal = reference.map.columns[column].ordinal;
      const source = sourceCoordinates && ordinal !== null ? alignmentSourceOrdinal(reference, ordinal) : column;
      const left = pixel(source), right = pixel(source + 1 - .0001);
      const extra = Math.max(0, minWidth - (right - left + 1));
      for (let x = left - Math.floor(extra / 2); x <= right + Math.ceil(extra / 2); x++) bins.add(x);
    };
    const range = track.map.coverage;
    let gapStart = 0;
    if (range) for (let c = range.startColumn; c < range.endColumn; c++) {
      const column = reference.map.columns[c];
      if (track.map.columns[c].ordinal !== null) gapStart = c + 1;
      if (!sourceCoordinates || column.ordinal !== null) {
        addBase(coverage, c);
        if (track.map.columns[c].ordinal === null) {
          // Widen short gaps before binning merges them with a nearby longer gap.
          const short = track.map.columns[c + 1].ordinal !== null && (c + 1 - gapStart) * spacing < 3;
          addBase(gaps, c, short ? 5 : 1);
        }
      }
      if (column.ordinal === null && track.map.columns[c].ordinal !== null) insertions.add(pixel(sourceCoordinates ? sourceBoundary(reference, column.consumed) : c));
    }
    // Reserve a small notch even when several columns share one pixel. Paint real marks last.
    for (const x of gaps) if (!coverage.delete(x)) gaps.delete(x);
    const connectors = binRuns(gaps).map(({ start, end }) => 'M' + start + ' 3h' + (end - start)).join('');
    for (const difference of track.differences ?? []) {
      if (difference.type === 'gap' || difference.type === 'deletion') continue;
      const bins = differences.get(difference.type) ?? new Set<number>(); differences.set(difference.type, bins);
      for (let c = difference.startColumn; c < difference.endColumn; c++) {
        const column = reference.map.columns[c];
        if (!sourceCoordinates || column.ordinal !== null) addBase(bins, c);
      }
    }
    return { track, connectors, coverage: binPath(coverage, 6), insertions: binPath(insertions, 10), differences: [...differences].map(([type, bins]) => ({ type, path: binPath(bins, 6) })) };
  }), [reference, tracks, spacing, stripWidth, sourceCoordinates]);
  return <svg data-testid="alignment-coverage-strips" width={width} height={strips.length * 12 + 4} style={{ display: 'block' }}>
    {strips.map(({ track, connectors, coverage, insertions, differences }, i) => <g key={track.id} role="img" aria-label={track.name} data-overview-track={track.id} transform={'translate(' + edgePadding + ' ' + (i * 12 + 2) + ')'}>
      <title>{track.name}</title><path d={coverage} fill="#a7bdcf" />
      {connectors && <path d={connectors} fill="none" stroke="#527691" strokeWidth={1.25} strokeDasharray="3 2" />}
      {differences.map(({ type, path }) => path && <path key={type} data-overview-difference={type} d={path} fill={type === 'mismatch' ? '#ca8423' : '#995600'} />)}
      {insertions && <path data-overview-insertion="true" d={insertions} transform="translate(0 -2)" fill="#a36c00" />}
    </g>)}
  </svg>;
});

/** Source molecule and frozen analysis come from the host, not from an ungapped alignment row. */
export default function AlignmentOverview({ reference, showHeading, referenceTrack, visibleTracks, width, viewport, onNavigate }: Props) {
  const { t } = useTranslation();
  const sourceCoordinates = !!reference && (!referenceTrack.sourceStatus || referenceTrack.sourceStatus === 'mapped');
  const { startColumn, endColumn } = viewport;
  const ranges = React.useMemo(() => sourceCoordinates ? sourceRanges(referenceTrack, { startColumn, endColumn }) : [{ start: startColumn, end: endColumn }], [referenceTrack, startColumn, endColumn, sourceCoordinates]);
  const centerColumn = (viewport.startColumn + viewport.endColumn) / 2;
  const center = referenceTrack.map.columns[Math.min(referenceTrack.map.columns.length - 1, Math.floor(centerColumn))];
  const position = !sourceCoordinates ? centerColumn : center?.ordinal == null ? sourceBoundary(referenceTrack, center?.consumed ?? 0) : alignmentSourceOrdinal(referenceTrack, center.ordinal) + .5;
  const selectAnnotation = useLatestCallback(({ location }: CanonicalAnnotationIntent) => {
    const parts = projectAlignmentLocation(referenceTrack, location);
    const nearest = parts.reduce<typeof parts[number] | undefined>((best, part) => !best || Math.abs((part.startColumn + part.endColumn) / 2 - centerColumn) < Math.abs((best.startColumn + best.endColumn) / 2 - centerColumn) ? part : best, undefined);
    if (nearest) onNavigate((nearest.startColumn + nearest.endColumn) / 2);
  });
  const navigate = (coordinate: number) => {
    if (!sourceCoordinates) { onNavigate(coordinate); return; }
    const candidates = projectAlignmentLocation(referenceTrack, { operator: 'join', parts: [{ boundary: { position: Math.round(coordinate) }, strand: 0 }] });
    const endpoints = candidates.flatMap(range => [range.startColumn, range.endColumn]);
    const nearest = endpoints.reduce((best, column) => Math.abs(column - centerColumn) < Math.abs(best - centerColumn) ? column : best, endpoints[0]);
    if (nearest !== undefined) onNavigate(nearest);
  };
  const edgePadding = useLinearMapEdgePadding(sourceCoordinates ? reference?.molecule : undefined, display);
  const window = { ranges, position, label: t('ui:alignmentView.overview'), step: Math.max(1, (endColumn - startColumn) / 5), onNavigate: navigate };
  const strips = <CoverageStrips reference={referenceTrack} tracks={visibleTracks} width={width} sourceCoordinates={sourceCoordinates} edgePadding={edgePadding} />;
  const length = referenceTrack.map.columns.length;
  return <div data-testid="alignment-overview" style={{ flexShrink: 0 }}>
    {sourceCoordinates && reference ? <ReadonlyLinearMap showHeading={showHeading} molecule={reference.molecule} analysis={reference.analysis} width={width} display={display} viewportWindow={window}
      onAnnotationSelect={selectAnnotation}>
      {strips}
    </ReadonlyLinearMap> : <div style={{ position: 'relative', minHeight: 24 }}>
      <ViewportWindowOverlay {...window} length={length} left={rowEdgePadding} width={linearMapBaseSpacing(width, length) * length}>{strips}</ViewportWindowOverlay>
    </div>}
  </div>;
}
