import type { Annotation, Chromatogram, Location, Molecule } from '@molbench/protocol/schema';
import type { ClassifiedTranslation } from './translations.ts';
import { splitSpan } from '@molbench/protocol/coordinates';
import { comparisonAlignedBoundary, comparisonAlignedRanges, comparisonSourceOrdinal, type comparisonMappings } from '../materialComparison.ts';
import { annotationList } from '../document/sequenceDataAnnotations.ts';
import { createAlignmentColumnMap, projectAlignmentBoundary, projectAlignmentRange, type AlignmentColumnMap, type ColumnRange } from './alignmentColumns.ts';
import { packAnnotationItems } from './primerGeometry/packAnnotationItems.ts';
import { layoutMapPrimerSide } from './primerGeometry/mapPrimerLayout.ts';
import { fitPrimerText, layoutPrimerLabelHorizontal } from './primerGeometry/primerLayout.ts';
import type { Metrics, TranslationSliver } from './types.ts';

export type AlignmentAnnotationCollection = 'features' | 'parts' | 'primers';
export type AlignmentTrace = Pick<Chromatogram, 'baseTraces' | 'qualNums'>;
export type AlignmentTrack = {
  readonly id: string;
  readonly name: string;
  readonly map: AlignmentColumnMap;
  /** Real oriented, ungapped DNA; never used as a fabricated Molecule or Analysis. */
  readonly sequence: string;
  readonly circular: boolean;
  /** Source facts keep their true molecule coordinates; only this projection changes the display origin. */
  readonly sourceMapping?: ReturnType<typeof comparisonMappings>[number];
  readonly annotations: readonly { collection: AlignmentAnnotationCollection; annotation: Annotation }[];
  readonly molecularWeight?: number;
  readonly translations?: readonly ClassifiedTranslation[];
  readonly trace?: AlignmentTrace;
  readonly differences?: readonly AlignmentDifference[];
  readonly sourceStatus?: 'mapped' | 'ambiguous' | 'unmapped' | 'stale';
  readonly traceUnavailable?: 'ambiguous' | 'unmapped';
};
export type AlignmentDifference = ColumnRange & { type: 'mismatch' | 'ambiguous' | 'insertion' | 'deletion' | 'gap' };
export type AlignmentColumnSelection = { anchorColumn: number; focusColumn: number };
export type AlignmentPart = ColumnRange & { partIndex: number; arrowDirection: -1 | 0 | 1 };
export type AlignmentAnnotationGlyph = {
  annotation: Annotation; collection: AlignmentAnnotationCollection; parts: readonly AlignmentPart[];
  xStart: number; y: number; label: { text: string; x: number; y: number; inside: boolean } | null;
};
export type AlignmentTranslationGlyph = {
  annotation: Annotation; kind: ClassifiedTranslation['kind']; y: number;
  residues: readonly { index: number; sliver: TranslationSliver; parts: readonly AlignmentPart[] }[];
};
export interface AlignmentDisplay {
  hiddenTrackIds?: readonly string[]; nameColumnWidth?: number;
  features: boolean; parts: boolean; labels: boolean; sequence: boolean; axis: boolean;
  reverseSequence: boolean; dnaColors: boolean; translations: boolean; cdsFeatureTranslations: boolean; chromatogram: boolean;
}
export const defaultAlignmentDisplay: AlignmentDisplay = {
  features: true, parts: true, labels: true, sequence: true, axis: true, reverseSequence: false, dnaColors: false,
  translations: true, cdsFeatureTranslations: false, chromatogram: true,
};
export interface SequencingDisplaySettings extends AlignmentDisplay { showChromQualScores: boolean }
export const defaultSequencingDisplay: SequencingDisplaySettings = Object.freeze({
  ...defaultAlignmentDisplay, labels: true, showChromQualScores: true,
});
export type AlignmentLabelGroup = { left: number; top: number; width: number; height: number; items: readonly AlignmentAnnotationGlyph[] };
/** Coordinate numbers are painted at this size, centred on axisY; they must stay clear of the letter tops below. */
export const alignmentAxisFontSize = 11;
const alignmentAxisClearance = 4;
export type AlignmentRow = {
  hidden?: boolean; labelGroups?: readonly AlignmentLabelGroup[];
  track: AlignmentTrack; top: number; height: number; headerHeight: number; sequenceY: number; axisY: number; reverseY: number | null; traceHeight: number | null;
  annotations: readonly AlignmentAnnotationGlyph[]; translations: readonly AlignmentTranslationGlyph[];
};
/** An alignment has its own display-column geometry, not DNA RowModels or RowCameras. */
export type AlignmentRowIndex = {
  rows: readonly AlignmentRow[]; columnCount: number; metrics: Metrics; width: number; height: number;
};

export function createAlignmentTrack(input: {
  id: string; name: string; aligned: string;
  source: Pick<Molecule, 'circular' | 'features' | 'parts' | 'primers'>;
  molecularWeight?: number;
}): AlignmentTrack {
  const map = createAlignmentColumnMap(input.aligned);
  return { id: input.id, name: input.name, map,
    sequence: map.columnByOrdinal.map(column => map.columns[column].base).join(''),
    circular: !!input.source.circular, molecularWeight: input.molecularWeight,
    annotations: (['features', 'parts', 'primers'] as const).flatMap(collection =>
      annotationList(input.source[collection] ?? []).map(annotation => ({ collection, annotation }))) };
}

/** Only this boundary translates biological locations into display-column ranges. */
export function projectAlignmentLocation(track: AlignmentTrack, location: Location): AlignmentPart[] {
  const context = { length: track.sequence.length, circular: track.circular };
  return location.parts.flatMap((part, partIndex) => {
    if (part.boundary) {
      const boundary = track.sourceMapping ? comparisonAlignedBoundary(track.sourceMapping, part.boundary.position, context.length) : part.boundary.position;
      const interval = projectAlignmentBoundary(track.map, boundary);
      return [{ startColumn: interval.firstColumn, endColumn: interval.lastColumn, partIndex, arrowDirection: 0 as const }];
    }
    if (!part.span) return [];
    const original = part.span;
    return splitSpan(original, context).flatMap(span => {
      const sourceRange = { startOrdinal: span.start, endOrdinal: span.end };
      const pieces = track.sourceMapping ? comparisonAlignedRanges(track.sourceMapping, sourceRange, context.length) : [sourceRange];
      const terminal = part.strand === 1 ? span.end === (original.end <= context.length ? original.end : original.end % context.length || context.length)
        : span.start === original.start;
      const direction = part.strand * (track.sourceMapping?.strand ?? 1);
      return pieces.flatMap((piece, index) => {
        const range = projectAlignmentRange(track.map, piece);
        if (!range) return [];
        const end = terminal && (direction === 1 ? index === pieces.length - 1 : index === 0);
        const arrowDirection: AlignmentPart['arrowDirection'] = end ? direction === 1 ? 1 : direction === -1 ? -1 : 0 : 0;
        return [{ ...range, partIndex, arrowDirection }];
      });
    });
  });
}

export function alignmentSourceOrdinal(track: AlignmentTrack, ordinal: number) {
  return track.sourceMapping ? comparisonSourceOrdinal(track.sourceMapping, ordinal, track.sequence.length) : ordinal;
}

export function alignmentSelectionRange(selection: AlignmentColumnSelection | null): ColumnRange | null {
  return selection && selection.anchorColumn !== selection.focusColumn
    ? { startColumn: Math.min(selection.anchorColumn, selection.focusColumn), endColumn: Math.max(selection.anchorColumn, selection.focusColumn) } : null;
}

/** Clipboard content always comes from the complete model, including offscreen columns and gaps. */
export function alignmentClipboardText(tracks: readonly AlignmentTrack[], selection: ColumnRange | null, format: 'all-fasta' | 'track-fasta' | 'track', trackId?: string): string {
  const chosen = format === 'all-fasta' ? tracks : tracks.filter(track => track.id === trackId);
  return chosen.map(track => {
    const bases = selection ? track.map.aligned.slice(selection.startColumn, selection.endColumn) : track.map.aligned;
    return format === 'track' ? bases : '>' + track.name + '\r\n' + bases + '\r\n';
  }).join('');
}

/** Reuse measured label fitting and actual painted-rectangle packing, on a separate column axis. */
export function layoutAlignmentRows(tracks: readonly AlignmentTrack[], metrics: Metrics, display: AlignmentDisplay = defaultAlignmentDisplay, defaultTraceHeight = 0, collapsedTraces?: ReadonlySet<string>, traceHeights?: ReadonlyMap<string, number>): AlignmentRowIndex {
  const labels = display.labels;
  const columnCount = tracks[0]?.map.aligned.length ?? 0, rows: AlignmentRow[] = [];
  let top = 0;
  for (const [trackIndex, track] of tracks.entries()) {
    if (trackIndex > 0 && display.hiddenTrackIds?.includes(track.id)) {
      rows.push({ track, top, height: 28, headerHeight: 28, hidden: true, sequenceY: 14, axisY: 0, reverseY: null, traceHeight: null, annotations: [], translations: [] });
      top += 28;
      continue;
    }
    const glyphs = track.annotations.filter(({ collection, annotation }) => collection !== 'primers' && display[collection] && !annotation.molbench_hidden).flatMap(({ annotation, collection }) => {
      if (!annotation.location) return [];
      const parts = projectAlignmentLocation(track, annotation.location);
      if (!parts.length) return [];
      const xStart = Math.min(...parts.map(part => part.startColumn * metrics.charWidth));
      const end = Math.max(...parts.map(part => part.endColumn * metrics.charWidth));
      const largest = parts.reduce((best, part) => part.endColumn - part.startColumn > best.endColumn - best.startColumn ? part : best);
      const name = labels ? annotation.name ?? '' : '', labelWidth = metrics.textWidth(name, metrics.fontFamily, metrics.fontSize);
      const inside = !name || (largest.endColumn - largest.startColumn) * metrics.charWidth >= labelWidth + 8;
      const fitted = name ? layoutPrimerLabelHorizontal({ leftEdge: largest.startColumn * metrics.charWidth, rightEdge: largest.endColumn * metrics.charWidth,
        minX: 0, maxX: columnCount, charWidth: metrics.charWidth,
        fitLabel: available => ({ ...fitPrimerText(name, available, metrics.fontFamily, metrics.fontSize, metrics.textWidth), height: metrics.fontSize }) }) : null;
      const label = fitted ? { text: fitted.text, x: fitted.x - xStart, y: inside ? 10 : -12, inside } : null;
      const paintRects = parts.map(part => ({ x: part.startColumn * metrics.charWidth - xStart, y: 0,
        width: Math.max(2, (part.endColumn - part.startColumn) * metrics.charWidth), height: 20 }));

      return [{ annotation, collection, parts, xStart, label, paintRects, minimumDistance: 4,
        bounds: { x: Math.min(0, ...paintRects.map(rect => rect.x)), y: 0,
          width: Math.max(2, end - xStart, ...paintRects.map(rect => rect.x + rect.width)), height: 24 } }];
    });
    const packed = packAnnotationItems(glyphs, 4);
    // The coordinate number keeps clear of the row top; the letters start one cleared glyph below it.
    const axisY = alignmentAxisFontSize / 2 + 4;
    const sequenceY = Math.max(28, axisY + alignmentAxisFontSize / 2 + alignmentAxisClearance + metrics.glyphHeight / 2);
    const reverseY = display.reverseSequence ? sequenceY + 20 : null;
    const sequenceBottom = (reverseY ?? sequenceY) + 18;
    // Outside names use the full-sequence map's four-lane collision/disclosure budget.
    const namePlan = layoutMapPrimerSide(glyphs.filter(glyph => glyph.label && !glyph.label.inside).map(glyph => ({
      key: glyph.collection + ':' + glyph.annotation.id, data: glyph, symbols: [],
      label: { left: glyph.xStart + (glyph.label?.x ?? 0), width: metrics.textWidth(glyph.annotation.name ?? '', metrics.fontFamily, metrics.fontSize),
        height: metrics.fontSize * 1.4, extraWidth: metrics.textWidth(' +' + glyphs.length + ' ▸', metrics.fontFamily, metrics.fontSize) + 10 },
    })), columnCount * metrics.charWidth, true);
    const annotations = packed.placed.map(glyph => ({ annotation: glyph.annotation, collection: glyph.collection, parts: glyph.parts,
      xStart: glyph.xStart, y: sequenceBottom + namePlan.height + glyph.distance, label: glyph.label?.inside ? glyph.label : null }));
    const labelGroups: AlignmentLabelGroup[] = namePlan.buckets.map(bucket => ({ left: bucket.left,
      top: sequenceBottom + namePlan.labelTop[bucket.lane], width: bucket.right - bucket.left, height: namePlan.labelHeight,
      items: bucket.items.flatMap(item => annotations.filter(glyph => glyph.annotation === item.data.annotation)),
    }));
    const translationItems = (track.translations ?? []).filter(item => !item.annotation.molbench_hidden &&
      (item.kind === 'CDS Feature' ? display.cdsFeatureTranslations : display.translations)).flatMap(item => {
      const codons = new Map<number, TranslationSliver>();
      for (const sliver of item.slivers) if (sliver.aminoAcidIndex !== null && sliver.aminoAcid && !codons.has(sliver.aminoAcidIndex)) {
        codons.set(sliver.aminoAcidIndex, sliver);
      }
      const residues = [...codons].flatMap(([index, sliver]) => {
        const location: Location | null = sliver.originalCodonLocation ?? (sliver.codonSpan ? { operator: 'join', parts: [{ span: sliver.codonSpan,
          strand: item.annotation.location?.parts[0]?.strand ?? 0 }] } : null);
        const parts = location ? projectAlignmentLocation(track, location) : [];
        return parts.length ? [{ index, sliver, parts }] : [];
      });
      const parts = residues.flatMap(residue => residue.parts);
      if (!parts.length) return [];
      const x = Math.min(...parts.map(part => part.startColumn)) * metrics.charWidth;
      const right = Math.max(...parts.map(part => part.endColumn)) * metrics.charWidth;
      return [{ item, residues, xStart: x, bounds: { x: 0, y: 0, width: right - x, height: 24 }, minimumDistance: 4,
        paintRects: parts.map(part => ({ x: part.startColumn * metrics.charWidth - x, y: 0,
          width: (part.endColumn - part.startColumn) * metrics.charWidth, height: 20 })) }];
    });
    const translated = packAnnotationItems(translationItems, 4), translationTop = sequenceBottom + namePlan.height + packed.height;
    const translations = translated.placed.map(glyph => ({ annotation: glyph.item.annotation, kind: glyph.item.kind,
      residues: glyph.residues, y: translationTop + glyph.distance }));
    const bottom = translationTop + translated.height;
    const hasTrace = display.chromatogram && track.trace;
    const headerHeight = hasTrace ? bottom + 4 : bottom + 12;
    const traceHeight = hasTrace && !collapsedTraces?.has(track.id) ? traceHeights?.get(track.id) ?? defaultTraceHeight : null;
    const height = (traceHeight === null ? bottom : headerHeight + traceHeight) + 12;
    rows.push({ track, top, height, headerHeight, sequenceY, axisY, reverseY, traceHeight, annotations, translations, labelGroups });
    top += height;
  }
  return { rows, columnCount, metrics, width: columnCount * metrics.charWidth, height: top };
}
