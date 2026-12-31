import type { Annotation, Span } from '@molbench/protocol/schema';
import { splitSpan } from '@molbench/protocol/coordinates';
import { primerSequenceFromColumns } from '@molbench/utils/primerDuplex';
import { getPrimerGlyphMetrics } from './primerGeometry/primerGlyphMetrics.ts';
import { layoutPrimerGlyphs, fitPrimerText, layoutPrimerLabelHorizontal } from './primerGeometry/primerLayout.ts';
import { projectDuplex, type Column } from './projectDuplex.ts';
import type { RowCutsite } from './cutsites.ts';
import type { AnnotationRef, Metrics, PrimerPaint, Rect, RowDisplay, TranslationKind, TranslationSliver } from './types.ts';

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

/** Everything a glyph builder needs that does not change from row to row. */
export type GlyphEnv = {
  metrics: Metrics;
  columns: number;
  display: RowDisplay;
  length: number;
  circular: boolean;
  linearMap: boolean;
};

type Fragment = RowGlyph['segments'][number];
type AnnotationGlyphKind = Exclude<RowGlyph['kind'], 'cutsite'>;
type AnnotationGlyphRequest = {
  annotation: Annotation;
  collection: AnnotationRef['collection'];
  kind: AnnotationGlyphKind;
  slivers?: TranslationSliver[];
  paint?: PrimerPaint;
};

/** The parts of an annotation that fall inside one row, split at the circular origin. */
export function fragments(annotation: Annotation, row: Span, length: number, circular: boolean): Fragment[] {
  return annotation.location?.parts.flatMap((part, partIndex) => {
    if (part.boundary) {
      const position = part.boundary.position;
      return position >= row.start && position <= row.end
        ? [{ span: { start: position, end: position }, partIndex, strand: part.strand ?? 0 }]
        : [];
    }
    if (!part.span) return [];
    return splitSpan(part.span, { length, circular })
      .map(span => ({
        span: { start: Math.max(span.start, row.start), end: Math.min(span.end, row.end) },
        partIndex,
        strand: part.strand ?? 0
      }))
      .filter(item => item.span.start < item.span.end);
  }) ?? [];
}

function groupSliversByResidue(slivers: TranslationSliver[]) {
  const groups = new Map<number, TranslationSliver[]>();
  for (const sliver of slivers) {
    if (sliver.aminoAcidIndex === null || !sliver.aminoAcid) continue;
    const pieces = groups.get(sliver.aminoAcidIndex) ?? [];
    pieces.push(sliver);
    groups.set(sliver.aminoAcidIndex, pieces);
  }
  return groups;
}

/** Splits one residue's slivers where its bases are not adjacent (introns, row breaks). */
function contiguousChunks(pieces: TranslationSliver[]) {
  const chunks: [TranslationSliver, ...TranslationSliver[]][] = [];
  for (const piece of pieces) {
    const chunk = chunks.at(-1);
    if (!chunk || piece.sequenceIndex !== chunk[chunk.length - 1].sequenceIndex + 1) chunks.push([piece]);
    else chunk.push(piece);
  }
  return chunks;
}

function layoutResidues(
  slivers: TranslationSliver[], rowStart: number, xStart: number, metrics: Metrics, numbers: boolean
): TranslationResidue[] {
  const residues: TranslationResidue[] = [];
  for (const [index, pieces] of groupSliversByResidue(slivers)) {
    pieces.sort((a, b) => a.sequenceIndex - b.sequenceIndex);
    for (const chunk of contiguousChunks(pieces)) {
      const span = { start: chunk[0].sequenceIndex, end: chunk[chunk.length - 1].sequenceIndex + 1 };
      const x = (span.start - rowStart) * metrics.charWidth - xStart;
      const width = (span.end - span.start) * metrics.charWidth;
      const text = String(index + 1);
      const number = numbers && (index + 1) % 5 === 0
        ? { number: { text, x: x + width / 2, width: metrics.textWidth(text, metrics.fontFamily, 10) } }
        : {};
      residues.push({ sliver: chunk[0], span, x, width, ...number });
    }
  }
  return residues;
}

type LabelPlan = { text: string; width: number; inside: boolean; x: number; y: number; reverseMapPrimer: boolean };

/** Chooses label text, side and offset relative to the glyph origin `extent.x`. */
function planAnnotationLabel(
  env: GlyphEnv, request: AnnotationGlyphRequest, segments: Fragment[], sourceSpan: Span,
  extent: { x: number; end: number }, mapShape: boolean
): LabelPlan {
  const { display, metrics, columns, linearMap } = env;
  const { annotation, collection, kind } = request;
  const { x, end } = extent;
  const showName = display.annotationLabelVisibility?.[collection] !== false;
  const name = kind === 'translation' || kind === 'orf' || !showName ? '' : annotation.name ?? '';
  const fitLabel = (available: number) => ({
    ...fitPrimerText(name, available, metrics.fontFamily, metrics.fontSize, metrics.textWidth),
    height: metrics.fontSize
  });
  const horizontalPrimer = kind === 'primer' && !linearMap;
  const primerLabel = horizontalPrimer
    ? layoutPrimerLabelHorizontal({
      fitLabel, leftEdge: x, rightEdge: end, minX: 0, maxX: columns, charWidth: metrics.charWidth
    })
    : undefined;
  let text = horizontalPrimer ? primerLabel?.text ?? '' : name;
  let labelWidth = horizontalPrimer
    ? primerLabel?.width ?? 0
    : metrics.textWidth(text, metrics.fontFamily, metrics.fontSize);
  const size = (part: Fragment) => part.span.end - part.span.start;
  const largest = segments.reduce((best, part) => size(part) > size(best) ? part : best);
  const reverseMapPrimer = !!mapShape && kind === 'primer' && segments[0].strand !== 1;
  // A printed feature label must clear the seven-pixel arrow tip on either strand.
  const inset = display.mapPrimerLegend && mapShape && collection === 'features' ? 9 : 4;
  const inside = mapShape && kind === 'primer'
    ? false
    : !text || (largest.span.end - largest.span.start) * metrics.charWidth >= labelWidth + 2 * inset;
  // Keep the existing outside placement unless its real text would leave the row.
  const outsideLabel = primerLabel ?? (!inside && text && !(linearMap && kind === 'primer')
    ? layoutPrimerLabelHorizontal({
      fitLabel, leftEdge: x + 4, rightEdge: x + 4 + labelWidth, minX: 0, maxX: columns, charWidth: metrics.charWidth
    })
    : undefined);
  if (outsideLabel) {
    text = outsideLabel.text;
    labelWidth = outsideLabel.width;
  }
  const labelX = inside
    ? (largest.span.start - sourceSpan.start) * metrics.charWidth - x + inset
    : outsideLabel ? outsideLabel.x - x : 4;
  const labelY = inside ? (mapShape ? 7 : 10) : mapShape ? (reverseMapPrimer ? 14 : -8) : -12;
  return { text, width: labelWidth, inside, x: labelX, y: labelY, reverseMapPrimer };
}

/** Builds the glyph for one annotation in one row, appends and returns it; undefined when it misses the row. */
export function appendAnnotationGlyph(
  glyphs: RowGlyph[], env: GlyphEnv, sourceSpan: Span, request: AnnotationGlyphRequest
): RowGlyph | undefined {
  const { display, metrics, columns, length, circular, linearMap } = env;
  const { annotation, collection, kind, slivers, paint } = request;
  const mapShape = !!display.mapFeatures || linearMap && kind === 'primer';
  const readyPrimer = kind === 'primer' && paint?.status === 'ready';
  const footprint = readyPrimer ? { ...annotation, location: paint.templateLocation } : annotation;
  const segments = fragments(footprint, sourceSpan, length, circular);
  if (!segments.length) return undefined;
  const x = Math.min(...segments.map(p => (p.span.start - sourceSpan.start) * metrics.charWidth));
  const end = Math.max(...segments.map(p => (p.span.end - sourceSpan.start) * metrics.charWidth));
  const label = planAnnotationLabel(env, request, segments, sourceSpan, { x, end }, mapShape);
  const labelRight = kind === 'primer'
    ? Math.min(columns * metrics.charWidth - x, label.x + label.width + 4)
    : label.x + label.width + 4;
  const bodyHeight = mapShape ? (kind === 'primer' ? 6 : 14) : 20;
  const width = Math.max(end - x, 2, labelRight);
  const height = kind === 'translation'
    ? (display.aminoAcidNumbers ? 38 : 22)
    : mapShape ? (label.inside ? bodyHeight : bodyHeight + 14) : label.inside ? 24 : 48;
  const residues = kind === 'translation'
    ? layoutResidues(slivers ?? [], sourceSpan.start, x, metrics, !!display.aminoAcidNumbers)
    : undefined;
  const paintRects: Rect[] = residues
    ? residues.flatMap(residue => [
      { x: residue.x, y: 0, width: residue.width, height: 20 },
      ...(residue.number
        ? [{ x: residue.number.x - residue.number.width / 2, y: 23, width: residue.number.width, height: 14 }]
        : [])
    ])
    : segments.map(part => ({
      x: (part.span.start - sourceSpan.start) * metrics.charWidth - x,
      y: 0,
      width: Math.max(2, (part.span.end - part.span.start) * metrics.charWidth),
      height: bodyHeight
    }));
  if (label.text && !label.inside) {
    paintRects.push({
      x: label.x, y: mapShape ? (label.reverseMapPrimer ? 8 : -14) : -22, width: label.width, height: mapShape ? 12 : 20
    });
  }
  const boundsX = Math.min(0, ...paintRects.map(rect => rect.x));
  const boundsRight = Math.max(width, ...paintRects.map(rect => rect.x + rect.width));
  const glyph: RowGlyph = {
    key: collection + ':' + String(annotation.id),
    ref: { collection, annotation, partIndex: segments[0].partIndex },
    xStart: x,
    bounds: {
      x: boundsX,
      y: label.inside || label.reverseMapPrimer ? 0 : mapShape ? -14 : -24,
      width: boundsRight - boundsX,
      height
    },
    paintRects,
    minimumDistance: 4,
    kind,
    paint,
    forward: segments[0].strand === 1,
    segments,
    label: { text: label.text, x: label.x, y: label.y, width: label.width, inside: label.inside },
    residues,
    y: 0
  };
  glyphs.push(glyph);
  return glyph;
}

type InlineDuplex = NonNullable<ReturnType<typeof projectDuplex>>;
type InlineColumns = NonNullable<RowGlyph['baseColumns']>;

/** Lays out the physical oligo of a ready primer; `x` is the row's first base. */
function layoutInlineDuplex(
  env: GlyphEnv, sourceSpan: Span, restrictionSiteHeight: number,
  input: { annotation: Annotation; duplex: InlineDuplex; bases: string; forward: boolean }
): { geometry: PrimerGeometry; baseColumns: InlineColumns } {
  const { metrics, columns } = env;
  const { annotation, duplex, bases, forward } = input;
  const x = sourceSpan.start;
  const baseColumns = duplex.bases.map(c => ({
    ...c,
    displayBase: c.primer_index === null ? '&' : bases[c.primer_index],
    x: ((c.template_position ?? x) - x) * metrics.charWidth
  }));
  const runs = duplex.inserts.map(run => ({
    ...run,
    columns: (forward ? run.columns : [...run.columns].reverse()).map(c => ({
      ...c,
      displayBase: bases[c.primer_index],
      ...(c.template_position !== null ? { x: (c.template_position - x) * metrics.charWidth } : {})
    })),
    anchor: run.boundary - x,
    gap: run.gap ? { ...run.gap, left: run.gap.left - x, right: run.gap.right - x, center: run.gap.center - x } : null
  }));
  const starts = [...duplex.bodyRanges.map(s => s.start), ...duplex.bases.map(c => c.template_position ?? x)];
  const ends = [...duplex.bodyRanges.map(s => s.end), ...duplex.bases.map(c => (c.template_position ?? x) + 1)];
  const bodyStart = starts.length ? Math.min(...starts) : x;
  const bodyWidth = ends.length ? Math.max(...ends) - bodyStart : 0;
  const occupied: { start: number; end: number; data: { yOffset: number; length: number } }[] = [];
  const iTree = {
    search: (start: number, end: number) => occupied.filter(o => o.start < end && start < o.end).map(o => o.data),
    insert: (start: number, end: number, data: { yOffset: number; length: number }) => {
      occupied.push({ start, end, data });
    }
  };
  const geometry = layoutPrimerGlyphs({
    runs, baseColumns,
    bodyWidth: bodyWidth * metrics.charWidth,
    bodyOffset: (bodyStart - x) * metrics.charWidth,
    hasBody: bodyWidth > 0,
    bodyGaps: duplex.bodyGaps.map(c => ({ x: ((c.template_position ?? x) - x) * metrics.charWidth })),
    rowOffset: 0,
    minX: -bases.length - 1,
    maxX: columns + bases.length + 1,
    labelMinX: 0,
    labelMaxX: columns,
    charWidth: metrics.charWidth,
    metrics: getPrimerGlyphMetrics({
      fontSize: metrics.fontSize, fontFamily: metrics.fontFamily, restrictionSiteHeight
    }),
    forward, iTree,
    physicalLength: bases.length,
    fitLabel: available => ({
      ...fitPrimerText(annotation.name ?? '', available, metrics.fontFamily, metrics.fontSize, metrics.textWidth),
      height: metrics.fontSize * 1.4
    }),
    rowEnd: sourceSpan.end - sourceSpan.start,
    measureText: metrics.textWidth,
    charGlyphWidth: metrics.glyphWidth
  });
  return { geometry, baseColumns };
}

/**
 * Appends the glyph for one primer in one row: a compact map marker, the inline physical duplex,
 * or (when no duplex can be drawn) the plain annotation glyph tagged with the primer's paint status.
 */
export function appendPrimerGlyph(
  glyphs: RowGlyph[], env: GlyphEnv, sourceSpan: Span, restrictionSiteHeight: number,
  primer: { annotation: Annotation; paint: PrimerPaint }
) {
  const { display, length, circular, columns, linearMap } = env;
  const { annotation, paint } = primer;
  if (display.mapFeatures || linearMap) {
    appendAnnotationGlyph(glyphs, env, sourceSpan, { annotation, collection: 'primers', kind: 'primer', paint });
    return;
  }
  const location = paint.status === 'ready' ? paint.templateLocation ?? annotation.location : annotation.location;
  const segments = fragments({ ...annotation, location }, sourceSpan, length, circular);
  const duplex = paint.status === 'ready' ? projectDuplex(paint, sourceSpan, length, circular, columns) : null;
  if (!segments.length && !duplex?.bases.length && !duplex?.inserts.length) return;
  const forward = (paint.strand ?? annotation.location?.parts[0]?.strand) === 1;
  const bases = paint.status === 'ready'
    ? primerSequenceFromColumns(paint.columns, paint.physicalSequence ?? annotation.bases)
    : annotation.bases ?? annotation.bindingSearch?.primer ?? '';
  const inline = duplex && bases.length
    ? layoutInlineDuplex(env, sourceSpan, restrictionSiteHeight, { annotation, duplex, bases, forward })
    : undefined;
  if (!inline) {
    const glyph = appendAnnotationGlyph(glyphs, env, sourceSpan, { annotation, collection: 'primers', kind: 'primer' });
    if (glyph) {
      glyph.status = paint.status;
      glyph.paint = paint;
    }
    return;
  }
  glyphs.push({
    key: 'primers:' + String(annotation.id),
    ref: { collection: 'primers', annotation, partIndex: segments[0]?.partIndex ?? 0 },
    xStart: 0,
    bounds: inline.geometry.bounds,
    paintRects: inline.geometry.paintRects,
    minimumDistance: 4,
    kind: 'primer',
    forward,
    segments,
    label: { text: '', x: 0, y: 0, width: 0, inside: false },
    geometry: inline.geometry,
    paint,
    baseColumns: inline.baseColumns,
    y: 0
  });
}
