import type { Annotation, Span } from '@molbench/protocol/schema';
import { splitSpan, rangeLength, type CoordinateContext } from '@molbench/protocol/coordinates';
import { cutsiteAnchor, type RowCutsite } from './cutsites.ts';
import { mergeCutsiteLabels } from './cutsiteDisplay.ts';
import type { TranslationKind } from './translations.ts';
import orfFrameToColorMap from './orfFrameToColorMap.ts';
import { isGoldenGateEnzyme } from './enzymeBadges.ts';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { displayPhosphorylation } from '@molbench/utils/sequenceEndDisplay';
import { packAnnotationItems } from './primerGeometry/packAnnotationItems.ts';
import { layoutPrimerGlyphs, layoutPrimerLabelHorizontal } from './primerGeometry/primerLayout.ts';
import type { Column } from './projectDuplex.ts';
import { appendAnnotationGlyph, appendPrimerGlyph, type GlyphEnv } from './rowGlyphs.ts';
import { annotationLabelLanes } from './annotationLabelLayout.ts';
import { placeRowLabelGroups, prepareRowLabelGroups, type RowLabelGroup, type RowLabelPlacements } from './rowLabelGroups.ts';
import {
  buildMapLegend, placeFeatureOverflow, collectMapNamedItems, collectMapPrimerItems, layoutMapSides, placeMapSide, type MapSide
} from './rowMapLabels.ts';
import type {
  Analysis, AnnotationRef, Metrics, Rect, RowDisplay, TranslationSliver, PrimerPaint
} from './types.ts';

export type PrimerGeometry = ReturnType<typeof layoutPrimerGlyphs>;
export type TranslationResidue = {
  sliver: TranslationSliver;
  span: Span;
  x: number;
  width: number;
  number?: { text: string; x: number; width: number };
};

export type RowGlyph = {
  key: string;
  ref: AnnotationRef;
  xStart: number;
  bounds: Rect;
  paintRects: Rect[];
  minimumDistance: number;
  translationKind?: TranslationKind;
  aminoAcidCount?: number;
  forward: boolean;
  segments: { span: Span; partIndex: number; strand: number }[];
  label: { text: string; x: number; y: number; width: number; inside: boolean };
  geometry?: PrimerGeometry;
  paint?: PrimerPaint;
  baseColumns?: (Column & { displayBase: string; x: number })[];
  status?: string;
  residues?: TranslationResidue[];
  y: number;
} & (
  | { kind: 'cutsite'; cutsite: RowCutsite; cutsiteLabel: { background: Rect; badge?: Rect; emphasis: Rect } }
  | { kind: 'annotation' | 'translation' | 'primer' | 'orf'; cutsite?: never; cutsiteLabel?: never }
);
export const cutsiteLabelStyle = { fontFamily: 'monospace', fontSize: 14, height: 18, padding: 3, radius: 3 } as const;
export const cutMarkStyle = { width: 3, edge: 1, arrowHalfWidth: 4, arrowDepth: 5, arrowStroke: 2 } as const;
export type CutsiteRowGeometry = {
  site: RowCutsite;
  marks: { boundary: number; strand: 'top' | 'bottom'; upstream: boolean; line: string; arrow: string; hit: string }[];
  connectors: { line: string; edge: string }[];
  recognition: Rect[];
  labelGuides: string[];
};
export type RowMapLabel = {
  left: number;
  top: number;
  width: number;
  height: number;
  showName: boolean;
  disclosure: boolean;
  items: { glyph: RowGlyph; anchorX: number; anchorY: number | null }[];
};
export type RowTerminalHint = {
  col: number;
  label: string;
  chemistry?: 'P' | 'OH';
};
export type RowTerminalHints = {
  watsonLeft?: RowTerminalHint;
  watsonRight?: RowTerminalHint;
  crickLeft?: RowTerminalHint;
  crickRight?: RowTerminalHint;
};
export type RowModel = {
  mapLabels?: RowMapLabel[];
  labelGroups: RowLabelGroup[];
  mapLegend?: { y: number; lines: string[] };
  cutsiteOverlays: CutsiteRowGeometry[];
  number: number;
  sourceSpan: Span;
  top: number;
  height: number;
  sequenceY: number;
  reverseY: number;
  sequenceTop: number;
  reverseBottom: number;
  axisY: number;
  glyphs: RowGlyph[];
  sequence: string;
  complement: string;
  watsonSpan: Span;
  crickSpan: Span;
  duplexSpan: Span;
  endHints: RowTerminalHints;
};
/** Per-row space above and below the DNA baseline, without any glyph or sequence coordinates. */
export type RowBandSpace = ReadonlyMap<number, { above: number; below: number }>;
export type RowIndex = {
  length: number;
  circular: boolean;
  isProtein: boolean;
  rows: RowModel[];
  height: number;
  width: number;
  left: number;
  edgePadding: number;
  columns: number;
  metrics: Metrics;
  display: RowDisplay;
};

type VisibilityDisplay = Pick<
  RowDisplay,
  'features' | 'primers' | 'parts' | 'partLengthsToHide' | 'hiddenFeatureIds' | 'hiddenPrimerIds'
  | 'featureTypesToHide' | 'featureLengthsToHide' | 'primerLengthsToHide'
>;

/** Canonical display projection only; this never computes or modifies biological facts. */
export function isAnnotationVisible(
  annotation: Annotation,
  collection: 'features' | 'primers' | 'parts',
  display: VisibilityDisplay,
  context: CoordinateContext
): boolean {
  let hiddenIds: readonly string[] | undefined;
  if (collection === 'features') hiddenIds = display.hiddenFeatureIds;
  if (collection === 'primers') hiddenIds = display.hiddenPrimerIds;
  if (display[collection] === false || annotation.molbench_hidden) return false;
  if (hiddenIds?.includes(String(annotation.id))) return false;
  if (collection === 'features' && annotation.type && display.featureTypesToHide?.[annotation.type]) return false;
  let filter = display.partLengthsToHide;
  if (collection === 'features') filter = display.featureLengthsToHide;
  if (collection === 'primers') filter = display.primerLengthsToHide;
  const size = annotation.location ? rangeLength(annotation.location, context) : 0;
  return !filter?.enabled || (size >= filter.min && size <= filter.max);
}

/** Translation visibility is display-only; native painters and frozen prints use the same canonical rule. */
export function isTranslationVisible(
  track: Pick<Analysis['translations'][number], 'kind'>,
  display: Pick<RowDisplay, 'translations' | 'features' | 'cdsFeatureTranslations' | 'orfs' | 'orfTranslations'>
): boolean {
  return display.translations
    && (track.kind !== 'CDS Feature' || display.features && display.cdsFeatureTranslations !== false)
    && (track.kind !== 'ORF' || !!display.orfs && !!display.orfTranslations);
}

export const rowEdgePadding = 12;

type CutsiteProjection = {
  site: RowCutsite;
  marks: { position: number; strand: 'top' | 'bottom'; blunt: boolean; upstream: boolean }[];
  connectors: Span[];
  recognition: Span[];
};

/** Validate and split each cut once per layout, before assigning its actual affected rows. */
function prepareCutsiteProjection(site: RowCutsite, context: CoordinateContext): CutsiteProjection {
  const marks: CutsiteProjection['marks'] = [];
  const connectors: Span[] = [];
  const recognition: Span[] = [];
  const pairs = 'recorded' in site
    ? [[site.top, site.bottom, site.top.position <= (site.bottom?.position ?? site.top.position)] as const]
    : [
      [site.top, site.bottom, site.topBeforeBottom] as const,
      [site.upstreamTop, site.upstreamBottom, site.upstreamTopBeforeBottom] as const
    ];
  for (const [pair, [top, bottom, topBeforeBottom]] of pairs.entries()) {
    const blunt = top !== null && bottom !== null && top.position === bottom.position;
    for (const [boundary, strand] of [[top, 'top'], [bottom, 'bottom']] as const) {
      if (boundary) marks.push({ position: boundary.position, strand, blunt, upstream: pair === 1 });
    }
    if (top && bottom && top.position !== bottom.position) {
      const first = topBeforeBottom ? top.position : bottom.position;
      const end = topBeforeBottom ? bottom.position : top.position;
      // Circular boundary N is the origin; a canonical Span must start below N.
      const start = context.circular && first === context.length ? 0 : first;
      connectors.push(...splitSpan({ start, end: end + (end < start ? context.length : 0) }, context));
    }
  }
  const recognitionParts = 'recorded' in site ? [] : site.recognition.parts;
  for (const part of recognitionParts) recognition.push(...splitSpan(part.span, context));
  return { site, marks, connectors, recognition };
}

/** Project only row-dependent paint; canonical span validation has already happened once. */
function projectCutsiteToRow(
  plan: CutsiteProjection,
  row: Pick<RowModel, 'sourceSpan' | 'sequenceY' | 'reverseY' | 'sequenceTop' | 'reverseBottom'>,
  metrics: Metrics,
  length: number
): CutsiteRowGeometry {
  const marks: CutsiteRowGeometry['marks'] = [];
  const connectors: CutsiteRowGeometry['connectors'] = [];
  const recognition: Rect[] = [];
  const x = (position: number) => (position - row.sourceSpan.start) * metrics.charWidth;
  const backbone = (row.sequenceY + row.reverseY) / 2;
  const { width, edge, arrowHalfWidth, arrowDepth } = cutMarkStyle;
  const rowPaintWidth = (row.sourceSpan.end - row.sourceSpan.start) * metrics.charWidth;
  const paintX = (position: number) => Math.max(width / 2, Math.min(rowPaintWidth - width / 2, x(position)));
  for (const { position, strand, blunt, upstream } of plan.marks) {
    const inRow = position >= row.sourceSpan.start
      && (position < row.sourceSpan.end || position === length && row.sourceSpan.end === length);
    if (!inRow) continue;
    const upper = strand === 'top';
    const at = paintX(position);
    const outer = upper ? row.sequenceTop : row.reverseBottom;
    const direction = upper ? 1 : -1;
    const start = upper ? outer + arrowDepth + edge : backbone - (blunt ? 0 : width - edge);
    const end = upper ? backbone + (blunt ? 0 : edge) : outer - arrowDepth - edge;
    marks.push({
      boundary: position,
      strand,
      upstream,
      line: 'M' + at + ' ' + start + ' V' + end,
      arrow: 'M' + (at - arrowHalfWidth) + ' ' + outer + ' L' + at + ' ' + (outer + direction * arrowDepth)
        + ' L' + (at + arrowHalfWidth) + ' ' + outer,
      hit: 'M' + at + ' ' + (upper ? outer : backbone) + ' V' + (upper ? backbone : outer)
    });
  }
  for (const span of plan.connectors) {
    const left = Math.max(span.start, row.sourceSpan.start);
    const right = Math.min(span.end, row.sourceSpan.end);
    if (left >= right) continue;
    const from = left === span.start ? paintX(left) - width / 2 : x(left);
    const to = right === span.end ? paintX(right) + width / 2 : x(right);
    connectors.push({
      line: 'M' + from + ' ' + backbone + ' H' + to,
      edge: 'M' + (from - edge) + ' ' + backbone + ' H' + (to + edge)
    });
  }
  for (const span of plan.recognition) {
    const start = Math.max(span.start, row.sourceSpan.start);
    const end = Math.min(span.end, row.sourceSpan.end);
    if (start >= end) continue;
    recognition.push({
      x: x(start),
      y: row.sequenceTop,
      width: (end - start) * metrics.charWidth,
      height: row.reverseBottom - row.sequenceTop
    });
  }
  return { site: plan.site, marks, connectors, recognition, labelGuides: [] };
}

type VisibleAnnotations = {
  features: Annotation[];
  parts: Annotation[];
  primers: Analysis['primers'];
};
type TranslationRows = {
  track: Analysis['translations'][number];
  byRow: Map<number, TranslationSliver[]>;
  count: number;
}[];
type RowContext = {
  analysis: Analysis;
  env: GlyphEnv;
  visible: VisibleAnnotations;
  translationRows: TranslationRows;
  restrictionSiteHeight: number;
};
type RowExtent = { left: number; right: number };

/** Display settings that make no sense for the molecule (no sequence, protein) are switched off. */
export function normalizeDisplay(molecule: Pick<Analysis['content']['molecule'], 'circular' | 'isProtein' | 'noSequence'>, requested: RowDisplay): RowDisplay {
  let display = requested;
  if (molecule.noSequence) {
    display = {
      ...display,
      sequence: false,
      reverseSequence: false,
      translations: false,
      orfs: false,
      cdsFeatureTranslations: false,
      orfTranslations: false,
      cutsitesInSequence: false
    };
  }
  if (molecule.isProtein) {
    display = { ...display, reverseSequence: false, fivePrimeThreePrimeHints: false, sequenceColors: false };
  }
  return display;
}

/** Visibility depends on content and display settings, never the row being painted. */
function selectVisibleAnnotations(analysis: Analysis, display: RowDisplay): VisibleAnnotations {
  const { content } = analysis;
  const context = { length: content.length, circular: content.circular };
  const shown = (annotation: Annotation, collection: 'features' | 'parts' | 'primers') =>
    isAnnotationVisible(annotation, collection, display, context);
  return {
    features: display.features ? content.features.filter(annotation => shown(annotation, 'features')) : [],
    parts: display.features ? content.parts.filter(annotation => shown(annotation, 'parts')) : [],
    primers: display.primers
      ? analysis.primers.filter(({ annotation, paint }) => !paint.hidden && shown(annotation, 'primers'))
      : []
  };
}

/** Each visible translation with its slivers grouped by the row that holds them. */
function groupTranslationsByRow(analysis: Analysis, display: RowDisplay, columns: number): TranslationRows {
  return analysis.translations.filter(track => isTranslationVisible(track, display)).map(track => {
    const byRow = new Map<number, TranslationSliver[]>();
    for (const sliver of track.slivers) {
      const row = Math.floor(sliver.sequenceIndex / columns);
      const values = byRow.get(row) ?? [];
      values.push(sliver);
      byRow.set(row, values);
    }
    const residues = new Set(track.slivers.filter(s => s.aminoAcidIndex !== null).map(s => s.aminoAcidIndex));
    return { track, byRow, count: residues.size };
  });
}

/** Row numbers in the order they are produced: window order, de-duplicated. */
function orderedRowNumbers(length: number, columns: number, count: number, windows?: Span[]): number[] {
  const ordered: number[] = [];
  for (const range of windows ?? [{ start: 0, end: length }]) {
    for (let n = Math.max(0, Math.floor(range.start / columns)); n < count && n * columns < range.end; n++) {
      if (!ordered.includes(n)) ordered.push(n);
    }
  }
  if (!length) ordered.push(0);
  return ordered;
}

/** Assigns each cut site's label and its sequence-level geometry to the rows they touch. */
function assignCutsitesToRows(
  analysis: Analysis, display: RowDisplay, ordered: number[], columns: number, count: number
) {
  const { length, circular } = analysis.content;
  const wanted = new Set(ordered);
  const labelsByRow = new Map<number, RowCutsite[]>();
  const cutsByRow = new Map<number, CutsiteProjection[]>();
  const merged = mergeCutsiteLabels(analysis.cutsites, display.preferredEnzymes).map(group => group.site);
  for (const site of [...merged, ...analysis.recordedCutsites ?? []]) {
    if (display.cutsites) {
      const anchor = cutsiteAnchor(site);
      const number = anchor === length ? count - 1 : Math.floor(anchor / columns);
      if (wanted.has(number)) {
        const labels = labelsByRow.get(number) ?? [];
        labels.push(site);
        labelsByRow.set(number, labels);
      }
    }
    if (display.cutsitesInSequence === false || !ordered.length) continue;
    const plan = prepareCutsiteProjection(site, { length, circular });
    const numbers = new Set<number>();
    for (const mark of plan.marks) {
      const number = mark.position === length ? count - 1 : Math.floor(mark.position / columns);
      if (wanted.has(number)) numbers.add(number);
    }
    for (const spans of [plan.connectors, plan.recognition]) {
      for (const span of spans) {
        for (let number = Math.floor(span.start / columns); number < count && number * columns < span.end; number++) {
          if (wanted.has(number)) numbers.add(number);
        }
      }
    }
    for (const number of numbers) {
      const cuts = cutsByRow.get(number) ?? [];
      cuts.push(plan);
      cutsByRow.set(number, cuts);
    }
  }
  return { labelsByRow, cutsByRow };
}

/** Appends the label glyph of every cut site anchored in this row; the biological cut stays anchored. */
function appendCutsiteLabelGlyphs(glyphs: RowGlyph[], env: GlyphEnv, sourceSpan: Span, sites: RowCutsite[]) {
  const { metrics, columns, length } = env;
  for (const cutsite of sites) {
    const anchor = cutsiteAnchor(cutsite);
    const inRow = anchor >= sourceSpan.start
      && (anchor < sourceSpan.end || anchor === length && sourceSpan.end === length);
    if (!inRow) continue;
    const text = cutsite.annotation.name;
    const width = metrics.textWidth(text, cutsiteLabelStyle.fontFamily, cutsiteLabelStyle.fontSize);
    const anchorX = (anchor - sourceSpan.start) * metrics.charWidth;
    // Fit the complete label paint with the shared placement rule; the biological cut stays anchored.
    const frame = layoutPrimerLabelHorizontal({
      fitLabel: () => ({ text, width: width + 14, height: cutsiteLabelStyle.height }),
      leftEdge: anchorX - 7,
      rightEdge: anchorX + width + 7,
      minX: 0,
      maxX: columns,
      charWidth: metrics.charWidth
    });
    const labelX = (frame?.x ?? anchorX - 7) + 7 - anchorX;
    const background = { x: labelX - 3, y: 0, width: width + 6, height: cutsiteLabelStyle.height };
    const enzymeName = 'recorded' in cutsite ? cutsite.annotation.name : cutsite.enzyme.name;
    const badge = isGoldenGateEnzyme(enzymeName)
      ? { x: background.x - 2, y: -2, width: background.width + 4, height: background.height + 4 }
      : undefined;
    const emphasis = { x: background.x - 3, y: -3, width: background.width + 6, height: background.height + 6 };
    const bounds = badge ?? background;
    // Recognition and strand cuts retain their original coordinates even when the label moves inward.
    glyphs.push({
      key: 'cutsites:' + String(cutsite.annotation.id),
      ref: { collection: 'cutsites', annotation: cutsite.annotation, partIndex: 0 },
      xStart: anchorX,
      bounds,
      paintRects: [bounds],
      minimumDistance: 1,
      kind: 'cutsite',
      forward: true,
      segments: [],
      label: { text, x: labelX, y: cutsiteLabelStyle.height / 2, width, inside: true },
      y: 0,
      cutsite,
      cutsiteLabel: { background, badge, emphasis }
    });
  }
}

/** Every glyph of one row, before vertical placement. */
function buildRowGlyphs(
  context: RowContext, sourceSpan: Span, number: number, cutsiteLabels: RowCutsite[]
): RowGlyph[] {
  const { analysis, env, visible, translationRows, restrictionSiteHeight } = context;
  const { display } = env;
  const glyphs: RowGlyph[] = [];
  for (const { track, byRow, count } of translationRows) {
    const slivers = byRow.get(number);
    if (!slivers?.length) continue;
    const glyph = appendAnnotationGlyph(glyphs, env, sourceSpan, {
      annotation: track.annotation, collection: 'translations', kind: 'translation', slivers
    });
    if (glyph) {
      glyph.translationKind = track.kind;
      glyph.aminoAcidCount = count;
    }
  }
  if (display.orfs) {
    for (const orf of analysis.orfs) {
      const annotation = { ...orf.annotation, color: orfFrameToColorMap[orf.frame] };
      appendAnnotationGlyph(glyphs, env, sourceSpan, { annotation, collection: 'orfs', kind: 'orf' });
    }
  }
  appendCutsiteLabelGlyphs(glyphs, env, sourceSpan, cutsiteLabels);
  for (const annotation of visible.features) {
    const projected = analysis.primerDisplayProjection?.[String(annotation.id)];
    const paint = annotation.type === 'primer_bind' ? projected : undefined;
    appendAnnotationGlyph(glyphs, env, sourceSpan, { annotation, collection: 'features', kind: 'annotation', paint });
  }
  for (const annotation of visible.parts) {
    appendAnnotationGlyph(glyphs, env, sourceSpan, { annotation, collection: 'parts', kind: 'annotation' });
  }
  for (const primer of visible.primers) appendPrimerGlyph(glyphs, env, sourceSpan, restrictionSiteHeight, primer);
  return glyphs;
}

type LaneLayout = {
  placed: RowGlyph[];
  sequenceY: number;
  reverseY: number;
  sequenceTop: number;
  reverseBottom: number;
  axisY: number;
  belowOffset: number;
  height: number;
};

/** Packs each lane of ordinary glyphs and positions the DNA, axis and glyphs vertically in the row. */
function packRowLanes(
  glyphs: { features: (RowGlyph & { distance: number })[]; forward: RowGlyph[]; reverse: RowGlyph[] },
  env: GlyphEnv, above: MapSide, below: MapSide, minimumAbove: number
): LaneLayout {
  const { display, metrics } = env;
  const mapFeatures = glyphs.features;
  const featureDepth = Math.max(0, ...mapFeatures.map(g => g.distance + g.bounds.height));
  const upper = packAnnotationItems(glyphs.forward, 2, true);
  const lower = packAnnotationItems(glyphs.reverse, 2, false);
  // The first feature lane straddles the double backbone; reverse primers clear the complete feature envelope.
  const sequenceY = Math.max(minimumAbove, Math.ceil(upper.height + above.height + (display.mapFeatures ? 14 : 22)));
  const reverseY = sequenceY + (display.reverseSequence ? 37 : 0);
  const belowOffset = display.mapFeatures ? Math.max(7, featureDepth - 7) + 3 : 2;
  const axisY = display.mapFeatures
    ? reverseY + Math.max(lower.height, belowOffset + below.height) + 8
    : reverseY + lower.height + below.height + 32;
  const sequenceTop = sequenceY - metrics.glyphHeight / 2;
  const reverseBottom = reverseY + metrics.glyphHeight / 2;
  const placed: RowGlyph[] = [
    ...mapFeatures.map(g => ({ ...g, y: sequenceY - 7 + g.distance })),
    ...upper.placed.map(g => ({ ...g, y: sequenceTop - above.height - g.distance - g.bounds.y - g.bounds.height })),
    ...lower.placed.map(g => ({ ...g, y: reverseBottom + below.height + g.distance - g.bounds.y }))
  ];
  const axisHeight = display.axis ? (display.mapFeatures && display.axisNumbers === false ? 2 : 24) : 0;
  return {
    placed, sequenceY, reverseY, sequenceTop, reverseBottom, axisY, belowOffset, height: Math.ceil(axisY + axisHeight)
  };
}

/** Linear-map name bands: places their markers into `lanes.placed` and returns the label boxes. */
function placeMapLabels(lanes: LaneLayout, sides: { above: MapSide; below: MapSide }, env: GlyphEnv, sourceSpan: Span) {
  const { display, metrics } = env;
  const geometry = { sequenceTop: lanes.sequenceTop, charWidth: metrics.charWidth, sourceSpan };
  const aboveOrigin = lanes.sequenceY - sides.above.height - (display.mapFeatures ? 4 : -2);
  const belowOrigin = lanes.reverseY + lanes.belowOffset;
  return [
    ...placeMapSide(lanes.placed, sides.above, aboveOrigin, geometry),
    ...placeMapSide(lanes.placed, sides.below, belowOrigin, geometry)
  ];
}

function rowSequence(sequence: string, sequenceCase: RowDisplay['sequenceCase']) {
  if (sequenceCase === 'upper') return sequence.toUpperCase();
  if (sequenceCase === 'lower') return sequence.toLowerCase();
  return sequence;
}

/** Lays out one row and grows `extent` to include its glyphs' paint. */
function layoutRow(
  context: RowContext, number: number, top: number, extent: RowExtent,
  cutsites: { labels: RowCutsite[]; plans: CutsiteProjection[] }, space?: { above: number; below: number }
): { row: RowModel; extent: RowExtent } {
  const { analysis, env } = context;
  const { content } = analysis;
  const { metrics, columns, display, length, linearMap } = env;
  const sourceSpan = { start: number * columns, end: Math.min(length, (number + 1) * columns) };
  const glyphs = buildRowGlyphs(context, sourceSpan, number, cutsites.labels);
  const rowWidth = (sourceSpan.end - sourceSpan.start) * metrics.charWidth;
  const groups: RowLabelPlacements = new Map();
  const forward: RowGlyph[] = [], reverse: RowGlyph[] = [], backbone: RowGlyph[] = [], markers: RowGlyph[] = [];
  for (const glyph of glyphs) {
    if (linearMap && (glyph.kind === 'primer' || glyph.kind === 'cutsite')) markers.push(glyph);
    else if (display.mapFeatures && glyph.ref.collection === 'features') {
      glyph.paintRects = glyph.paintRects.filter(rect => rect.y === 0);
      glyph.bounds = { ...glyph.bounds, y: 0, height: 14 };
      glyph.minimumDistance = 0;
      backbone.push(glyph);
    } else (glyph.forward ? forward : reverse).push(glyph);
  }
  const laneBudget = display.mapFeatures?.maximumLanes ?? (linearMap && display.mapFeatures && !display.mapPrimerLegend ? annotationLabelLanes : Infinity);
  const features = display.mapPrimerLegend || Number.isFinite(laneBudget)
    ? backbone : prepareRowLabelGroups(backbone, metrics, rowWidth, false, groups, 'backbone');
  const packed = packAnnotationItems(features, 2).placed;
  const laneLimit = laneBudget * 16;
  const visibleFeatures = packed.filter(glyph => glyph.distance < laneLimit);
  const primerItems = linearMap ? collectMapPrimerItems(markers, env, sourceSpan) : [];
  const namedItems = linearMap ? collectMapNamedItems([...visibleFeatures, ...markers], env, sourceSpan) : [];
  const sides = layoutMapSides(primerItems, namedItems, rowWidth);
  const lanes = packRowLanes({ features: visibleFeatures,
    forward: display.mapPrimerLegend ? forward : prepareRowLabelGroups(forward, metrics, rowWidth, true, groups, linearMap ? 'linear' : 'sequence'),
    reverse: display.mapPrimerLegend ? reverse : prepareRowLabelGroups(reverse, metrics, rowWidth, false, groups, linearMap ? 'linear' : 'sequence')
  }, env, sides.above, sides.below, space?.above ?? 0);
  const { placed, sequenceY, reverseY, sequenceTop, reverseBottom } = lanes;
  let axisY = lanes.axisY;
  let height = lanes.height;
  const mapLabels = linearMap ? placeMapLabels(lanes, sides, env, sourceSpan) : [];
  if (display.mapFeatures?.discloseOverflow !== false && packed.length > visibleFeatures.length) {
    const hidden = packed.filter(glyph => glyph.distance >= laneLimit);
    const added = placeFeatureOverflow(mapLabels, hidden, metrics, sourceSpan, rowWidth, axisY - 6);
    axisY += added;
    height += added;
  }
  let mapLegend: RowModel['mapLegend'];
  if (display.mapPrimerLegend) {
    const legend = buildMapLegend(mapLabels, env, sourceSpan, height);
    if (legend) {
      mapLegend = legend.legend;
      height += legend.added;
    }
  }
  let { left, right } = extent;
  for (const glyph of placed) {
    left = Math.max(left, -glyph.xStart - glyph.bounds.x + rowEdgePadding);
    right = Math.max(right, glyph.xStart + glyph.bounds.x + glyph.bounds.width + rowEdgePadding);
  }
  const rowLen = sourceSpan.end - sourceSpan.start;
  const isLinearDna = !content.circular && !content.molecule.isProtein;
  const leftOv = isLinearDna ? (content.molecule.overhang_crick_3prime ?? 0) : 0;
  const rightOv = isLinearDna ? (content.molecule.overhang_watson_3prime ?? 0) : 0;
  const watsonStart = Math.min(length, Math.max(0, leftOv));
  const watsonEnd = Math.max(watsonStart, Math.min(length, length + Math.min(0, rightOv)));
  const crickStart = Math.min(length, Math.max(0, -leftOv));
  const crickEnd = Math.max(crickStart, Math.min(length, length - Math.max(0, rightOv)));
  const duplexStart = Math.max(watsonStart, crickStart);
  const duplexEnd = Math.max(duplexStart, Math.min(watsonEnd, crickEnd));
  const clipSpan = (s: number, e: number): Span => {
    const rs = Math.max(0, Math.min(rowLen, s - sourceSpan.start));
    const re = Math.max(rs, Math.min(rowLen, e - sourceSpan.start));
    return rs >= re ? { start: 0, end: 0 } : { start: rs, end: re };
  };
  const watsonSpan = isLinearDna ? clipSpan(watsonStart, watsonEnd) : { start: 0, end: rowLen };
  const crickSpan = isLinearDna ? clipSpan(crickStart, crickEnd) : content.molecule.isProtein ? { start: 0, end: 0 } : { start: 0, end: rowLen };
  const duplexSpan = isLinearDna ? clipSpan(duplexStart, duplexEnd) : content.molecule.isProtein ? { start: 0, end: 0 } : { start: 0, end: rowLen };
  const maskBases = (str: string, span: Span) =>
    span.start === 0 && span.end === str.length
      ? str
      : [...str].map((ch, i) => (i >= span.start && i < span.end ? ch : ' ')).join('');
  const rawSequence = rowSequence(content.sequence.slice(sourceSpan.start, sourceSpan.end), display.sequenceCase);
  const sequence = isLinearDna ? maskBases(rawSequence, watsonSpan) : rawSequence;
  const rowGeometry = { sourceSpan, sequenceY, reverseY, sequenceTop, reverseBottom };
  const cutsiteOverlays = cutsites.plans
    .map(plan => projectCutsiteToRow(plan, rowGeometry, metrics, length))
    .filter(item => item.marks.length || item.connectors.length || item.recognition.length);
  for (const overlay of cutsiteOverlays) {
    const glyph = placed.find(item => item.kind === 'cutsite' && item.cutsite === overlay.site);
    if (glyph) {
      overlay.labelGuides.push(
        'M' + (glyph.xStart + glyph.label.x) + ' ' + (glyph.y + cutsiteLabelStyle.height)
          + ' L' + glyph.xStart + ' ' + sequenceTop
      );
    }
  }
  const rawComplement = content.molecule.isProtein
    ? ''
    : getReverseComplementSequenceString(rawSequence).split('').reverse().join('');
  const complement = isLinearDna ? maskBases(rawComplement, crickSpan) : rawComplement;
  const phos = isLinearDna ? displayPhosphorylation(content.molecule.endChemistry) : { watson: null, crick: null };
  const chemTag = (val: boolean | null | undefined): 'P' | 'OH' | undefined =>
    val === true ? 'P' : val === false ? 'OH' : undefined;
  const watsonChem = isLinearDna && watsonStart >= sourceSpan.start && watsonStart < sourceSpan.end ? chemTag(phos.watson) : undefined;
  const crickChem = isLinearDna && crickEnd > sourceSpan.start && crickEnd <= sourceSpan.end ? chemTag(phos.crick) : undefined;
  const hasWatson = watsonSpan.end > watsonSpan.start;
  const hasCrick = (display.reverseSequence || (display.sequence === false && !content.molecule.isProtein)) && crickSpan.end > crickSpan.start;
  const endHints: RowTerminalHints = {
    ...(hasWatson ? {
      watsonLeft: {
        col: watsonSpan.start,
        label: watsonChem ? `5′-${watsonChem}` : '5′',
        chemistry: watsonChem,
      },
      watsonRight: {
        col: watsonSpan.end,
        label: '3′',
      },
    } : {}),
    ...(hasCrick ? {
      crickLeft: {
        col: crickSpan.start,
        label: '3′',
      },
      crickRight: {
        col: crickSpan.end,
        label: crickChem ? `5′-${crickChem}` : '5′',
        chemistry: crickChem,
      },
    } : {}),
  };
  if (display.fivePrimeThreePrimeHints) {
    for (const hint of [endHints.watsonLeft, endHints.crickLeft]) {
      if (hint) {
        left = Math.max(left, metrics.textWidth(hint.label, metrics.fontFamily, 9) + 4 - hint.col * metrics.charWidth);
      }
    }
    for (const hint of [endHints.watsonRight, endHints.crickRight]) {
      if (hint) {
        right = Math.max(right, hint.col * metrics.charWidth + metrics.textWidth(hint.label, metrics.fontFamily, 9) + 4);
      }
    }
  }
  const row: RowModel = {
    mapLabels: linearMap ? mapLabels.filter(label => label.items.length) : undefined,
    mapLegend,
    labelGroups: placeRowLabelGroups(placed, groups),
    cutsiteOverlays,
    number,
    sourceSpan,
    top,
    height: Math.max(height, sequenceY + (space?.below ?? 0)),
    sequenceY,
    reverseY,
    sequenceTop,
    reverseBottom,
    axisY,
    glyphs: placed,
    sequence,
    complement,
    watsonSpan,
    crickSpan,
    duplexSpan,
    endHints,
  };
  return { row, extent: { left, right } };
}

/** Pure wrapped layout. Pixel bounds include labels, junctions and the complete physical oligo. */
export function layoutRows(
  analysis: Analysis, metrics: Metrics, columns: number, requestedDisplay: RowDisplay, windows?: Span[],
  restrictionSiteHeight = 0, viewKind: 'sequence' | 'linear' = 'sequence', minimumBands?: RowBandSpace
): RowIndex {
  const { content } = analysis;
  const length = content.length;
  const display = normalizeDisplay(content.molecule, requestedDisplay);
  const env: GlyphEnv = {
    metrics, columns, display, length, circular: content.circular, linearMap: viewKind === 'linear'
  };
  const context: RowContext = {
    analysis,
    env,
    visible: selectVisibleAnnotations(analysis, display),
    translationRows: groupTranslationsByRow(analysis, display, columns),
    restrictionSiteHeight
  };
  const count = Math.max(1, Math.ceil(length / columns));
  const ordered = orderedRowNumbers(length, columns, count, windows);
  const { labelsByRow, cutsByRow } = assignCutsitesToRows(analysis, display, ordered, columns, count);
  const rows: RowModel[] = [];
  let top = 0;
  const edgePadding = rowViewEdgePadding(content.molecule, display, metrics);
  let extent: RowExtent = { left: edgePadding, right: columns * metrics.charWidth + edgePadding };
  for (const number of ordered) {
    const cutsites = { labels: labelsByRow.get(number) ?? [], plans: cutsByRow.get(number) ?? [] };
    const laid = layoutRow(context, number, top, extent, cutsites, minimumBands?.get(number));
    rows.push(laid.row);
    extent = laid.extent;
    top += laid.row.height;
  }
  return {
    length,
    circular: content.circular,
    isProtein: Boolean(content.molecule.isProtein),
    rows,
    height: top,
    width: Math.ceil(extent.left + extent.right),
    left: extent.left,
    edgePadding,
    columns,
    metrics,
    display
  };
}

export function rowViewEdgePadding(
  molecule: Pick<Analysis['content']['molecule'], 'circular' | 'isProtein' | 'noSequence' | 'endChemistry'>,
  requestedDisplay: RowDisplay,
  metrics: Metrics
): number {
  const display = normalizeDisplay(molecule, requestedDisplay);
  if (!display.fivePrimeThreePrimeHints) {
    return rowEdgePadding;
  }
  let widest = Math.max(metrics.textWidth('5′', metrics.fontFamily, 9), metrics.textWidth('3′', metrics.fontFamily, 9));
  if (!molecule.circular && !molecule.isProtein) {
    const phos = displayPhosphorylation(molecule.endChemistry);
    const showsCrick = Boolean(display.reverseSequence || display.sequence === false);
    if (phos.watson === false || (showsCrick && phos.crick === false)) {
      widest = Math.max(widest, metrics.textWidth('5′-OH', metrics.fontFamily, 9));
    }
    if (phos.watson === true || (showsCrick && phos.crick === true)) {
      widest = Math.max(widest, metrics.textWidth('5′-P', metrics.fontFamily, 9));
    }
  }
  return Math.ceil(Math.max(rowEdgePadding, widest + 4));
}

export type RowColumnOptions = { columns?: number; minimumColumns?: number; maximumColumns?: number; edgePadding?: number };

/** The DNA grid and its lightweight resize preview share the same column limits. */
export function columnsForWidth(
  width: number, charWidth: number, { columns, minimumColumns = 1, maximumColumns = Infinity, edgePadding = rowEdgePadding }: RowColumnOptions = {}
) {
  const fitted = Math.floor((width - 2 * edgePadding) / charWidth);
  return columns ?? Math.max(minimumColumns, Math.min(maximumColumns, fitted));
}

type RowWidthOptions = {
  columns?: number;
  minimumColumns?: number;
  maximumColumns?: number;
  windows?: Span[];
  restrictionSiteHeight?: number;
  viewKind?: 'sequence' | 'linear';
  minimumBands?: RowBandSpace;
};

/** Content never changes the DNA grid; complete paint may extend the scrollable world. */
export function layoutRowsToWidth(
  analysis: Analysis, metrics: Metrics, width: number, display: RowDisplay,
  options: RowWidthOptions = {}
): RowIndex {
  const { columns, minimumColumns = 1, maximumColumns = Infinity } = options;
  const { windows, restrictionSiteHeight = 0, viewKind = 'sequence', minimumBands } = options;
  const edgePadding = rowViewEdgePadding(analysis.content.molecule, display, metrics);
  const count = columnsForWidth(width, metrics.charWidth, { columns, minimumColumns, maximumColumns, edgePadding });
  return layoutRows(analysis, metrics, count, display, windows, restrictionSiteHeight, viewKind, minimumBands);
}

export function visibleRows(index: RowIndex, scrollTop: number, height: number) {
  // Scroll commits the visible slice synchronously; keep a half-screen cushion on each side.
  const overscan = height / 2;
  let lo = 0;
  let hi = index.rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (index.rows[mid].top + index.rows[mid].height < scrollTop - overscan) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  while (lo < index.rows.length && index.rows[lo].top < scrollTop + height + overscan) lo++;
  return index.rows.slice(start, lo);
}
