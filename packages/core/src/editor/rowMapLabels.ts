import type { Span } from '@molbench/protocol/schema';
import { layoutMapPrimerSide, type MapPrimerInput } from './primerGeometry/mapPrimerLayout.ts';
import { projectMapPrimerSymbols } from './primerGeometry/mapPrimerMarker.ts';
import { annotationDisclosureSize, foldAnnotationLabels } from './annotationLabelLayout.ts';
import { primerLocationText } from './primerPresentation.ts';
import type { GlyphEnv } from './rowGlyphs.ts';
import type { RowGlyph, RowMapLabel, RowModel } from './rowLayout.ts';

type MapItemData = {
  glyph: RowGlyph;
  symbols: ReturnType<typeof projectMapPrimerSymbols>;
  strand: number;
  anchorX: number;
};
type MapItem = MapPrimerInput<MapItemData>;
export type MapSide = ReturnType<typeof layoutMapPrimerSide<MapItemData>>;

/** The row-relative x a feature's name points at: the middle of its largest fragment. */
export function featureAnchor(glyph: RowGlyph, sourceSpan: Span, charWidth: number) {
  const segment = glyph.segments.reduce((a, b) => a.span.end - a.span.start > b.span.end - b.span.start ? a : b);
  return ((segment.span.start + segment.span.end) / 2 - sourceSpan.start) * charWidth;
}

function labelBandSize(env: GlyphEnv, glyphCount: number) {
  const chip = annotationDisclosureSize(env.metrics, glyphCount);
  return { extraWidth: chip.width + 4, height: Math.max(env.metrics.fontSize * 1.4, chip.height + 2) };
}

/**
 * One compact marker plus name per primer. Replaces each primer glyph's bounds and paint with its
 * map symbols, so the glyph array is modified in place.
 */
export function collectMapPrimerItems(glyphs: RowGlyph[], env: GlyphEnv, sourceSpan: Span): MapItem[] {
  const { metrics, length } = env;
  const sizes = labelBandSize(env, glyphs.length);
  return glyphs.filter(glyph => glyph.kind === 'primer').map(glyph => {
    const location = glyph.paint?.templateLocation ?? glyph.ref.annotation.location;
    const strand = glyph.paint?.strand ?? glyph.segments[0].strand;
    const symbols = projectMapPrimerSymbols({
      segments: glyph.segments, location, strand,
      rowStart: sourceSpan.start, rowEnd: sourceSpan.end, length,
      charWidth: metrics.charWidth, xStart: glyph.xStart
    });
    const left = Math.min(...symbols.map(symbol => symbol.x));
    const right = Math.max(...symbols.map(symbol => symbol.x + symbol.width));
    const terminal = symbols.find(symbol => symbol.terminal);
    const anchor = terminal ?? symbols.reduce((a, b) => a.width > b.width ? a : b);
    const anchorX = glyph.xStart + anchor.x + (terminal ? (strand === 1 ? anchor.width : 0) : anchor.width / 2);
    glyph.bounds = { x: left, y: 0, width: right - left, height: 6 };
    glyph.paintRects = symbols.map(symbol => ({ x: symbol.x, y: 0, width: symbol.width, height: 6 }));
    // One location part split by the origin, not a disjoint footprint that happens to touch both ends.
    const crossesOrigin = glyph.segments.some(first => first.span.start === 0
      && glyph.segments.some(last => last !== first && last.partIndex === first.partIndex && last.span.end === length));
    const labelStart = crossesOrigin
      ? (glyph.segments[symbols.indexOf(anchor)].span.start - sourceSpan.start) * metrics.charWidth
      : glyph.xStart;
    // Preserve ordinary alignment, but use the terminal fragment rather than the opposite origin edge.
    return {
      key: glyph.key,
      data: { glyph, symbols, strand, anchorX },
      symbols: symbols.map(symbol => ({ x: glyph.xStart + symbol.x, width: symbol.width })),
      label: {
        left: labelStart + glyph.label.x,
        width: glyph.label.width,
        ...sizes,
        visible: !!glyph.label.text
      }
    };
  });
}

/** Name-only items (cut sites and outside feature names) that share the upper label budget. */
export function collectMapNamedItems(glyphs: RowGlyph[], env: GlyphEnv, sourceSpan: Span): MapItem[] {
  const { metrics, display } = env;
  const sizes = labelBandSize(env, glyphs.length);
  const isNamed = (glyph: RowGlyph) => glyph.kind === 'cutsite'
    || !!display.mapFeatures && glyph.ref.collection === 'features' && glyph.kind === 'annotation'
      && !glyph.label.inside && !!glyph.label.text;
  return glyphs.filter(isNamed).map(glyph => {
    const anchor = glyph.kind === 'cutsite' ? glyph.xStart : featureAnchor(glyph, sourceSpan, metrics.charWidth);
    return {
      key: glyph.key,
      data: { glyph, symbols: [], strand: 0, anchorX: anchor },
      symbols: [],
      label: {
        left: anchor - glyph.label.width / 2,
        width: glyph.label.width + 6,
        ...sizes,
        visible: true,
        priority: glyph.kind === 'cutsite' ? (glyph.cutsite && 'recorded' in glyph.cutsite ? 2 : 1) : 0
      }
    };
  });
}

/** Plans the name bands above (forward primers and all names) and below (reverse primers) the DNA. */
export function layoutMapSides(primerItems: MapItem[], namedItems: MapItem[], rowWidth: number) {
  // All names above DNA share one collision budget, rather than crossing separate label bands.
  const forwardPrimers = primerItems.filter(item => item.data.glyph.forward);
  const above = layoutMapPrimerSide([...forwardPrimers, ...namedItems], rowWidth, true);
  const below = layoutMapPrimerSide(primerItems.filter(item => !item.data.glyph.forward), rowWidth, false);
  return { above, below };
}

/**
 * Appends each visible map marker to `placed` and returns the label buckets of one band.
 * `origin` is the band's y offset; `sequenceTop` anchors cut-site leaders.
 */
export function placeMapSide(
  placed: RowGlyph[],
  plan: MapSide,
  origin: number,
  geometry: { sequenceTop: number; charWidth: number; sourceSpan: Span }
): RowMapLabel[] {
  const features = new Map(placed.filter(glyph => glyph.ref.collection === 'features').map(glyph => [glyph.key, glyph]));
  for (const marker of plan.markers.filter(item => item.visible)) {
    placed.push({ ...marker.data.glyph, y: origin + plan.arrowTop[marker.lane] });
  }
  return plan.buckets.map(bucket => ({
    left: bucket.left,
    top: origin + plan.labelTop[bucket.lane],
    width: bucket.right - bucket.left,
    height: plan.labelHeight,
    showName: !!bucket.items[0].data.glyph.label.text,
    disclosure: bucket.items.length > 1 || !bucket.items[0].data.glyph.label.text
      || bucket.items[0].data.glyph.label.width > bucket.right - bucket.left,
    items: bucket.items.flatMap((item): RowMapLabel['items'] => {
      const { glyph } = item.data;
      if (glyph.kind === 'cutsite') return [{ glyph, anchorX: glyph.xStart, anchorY: geometry.sequenceTop }];
      if (glyph.kind !== 'primer') {
        const feature = features.get(glyph.key);
        return feature
          ? [{ glyph, anchorX: featureAnchor(glyph, geometry.sourceSpan, geometry.charWidth), anchorY: feature.y }]
          : [];
      }
      return [{ glyph, anchorX: item.data.anchorX, anchorY: origin + plan.arrowTop[item.arrowLane] + 3 }];
    })
  }));
}

/** Share a stack's existing name disclosure, or reserve a single band for otherwise unlisted features. */
export function placeFeatureOverflow(labels: RowMapLabel[], hidden: RowGlyph[], metrics: GlyphEnv['metrics'],
  sourceSpan: Span, rowWidth: number, top: number) {
  const chip = annotationDisclosureSize(metrics, hidden.length);
  const width = Math.min(rowWidth, chip.width + 4);
  // A name menu can already cover several stacks. Match each stack before folding nearby chips.
  const byAnchor = new Map<number, RowMapLabel>();
  for (const label of labels) {
    if (!label.disclosure) continue;
    for (const { glyph, anchorX } of label.items) {
      if (glyph.ref.collection === 'features') byAnchor.set(anchorX, label);
    }
  }
  const footprints = hidden.flatMap(glyph => {
    const anchorX = featureAnchor(glyph, sourceSpan, metrics.charWidth);
    const menu = byAnchor.get(anchorX);
    if (menu) {
      const last = menu.items.findLastIndex(item => item.anchorX === anchorX && item.glyph.ref.collection === 'features');
      menu.items.splice(last + 1, 0, { glyph, anchorX, anchorY: null });
      return [];
    }
    return [{ glyph, anchorX, width, left: Math.max(0, Math.min(rowWidth - width, anchorX - width / 2)) }];
  });
  const disclosures = labels.filter(label => label.disclosure && label.items[0].glyph.ref.collection === 'features');
  let added = 0;
  for (const bucket of foldAnnotationLabels(footprints, { width: rowWidth, limit: 0, lanes: 1 })) {
    const nearby = disclosures.find(label => Math.abs(label.items[0].anchorX - bucket.items[0].anchorX) < width / 2);
    const items = bucket.items.map(({ glyph, anchorX }) => ({ glyph, anchorX, anchorY: null }));
    if (nearby) nearby.items.push(...items);
    else {
      added = chip.height + 4;
      labels.push({ left: bucket.left, top, width, height: chip.height, showName: false, disclosure: true, items });
    }
  }
  return added;
}
/** Wrapped text lines naming every primer whose map name was replaced by a disclosure marker. */
export function buildMapLegend(
  mapLabels: RowMapLabel[], env: GlyphEnv, sourceSpan: Span, top: number
): { legend: NonNullable<RowModel['mapLegend']>; added: number } | undefined {
  const { metrics, length, circular } = env;
  const lines: string[] = [];
  const available = (sourceSpan.end - sourceSpan.start) * metrics.charWidth;
  for (const label of mapLabels.filter(item => item.disclosure)) {
    for (const { glyph } of label.items) {
      const location = glyph.paint?.templateLocation ?? glyph.ref.annotation.location;
      const text = (glyph.ref.annotation.name ?? '') + ' (' + primerLocationText(location, { length, circular }) + ')';
      let line = '';
      for (const character of text) {
        if (line && metrics.textWidth(line + character, metrics.fontFamily, metrics.fontSize) > available) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
      if (line) lines.push(line);
    }
  }
  if (!lines.length) return undefined;
  return { legend: { y: top + metrics.fontSize, lines }, added: (lines.length + 2) * metrics.fontSize * 1.4 };
}
