import { annotationDisclosureSize, annotationLabelLanes, foldAnnotationLabels } from './annotationLabelLayout.ts';
import type { RowGlyph } from './rowLayout.ts';
import type { Metrics, Rect } from './types.ts';

export type RowLabelGroup = { bounds: Rect; glyphs: readonly RowGlyph[] };

type GroupPlacement = { relative: Rect; glyphs: readonly RowGlyph[] };
export type RowLabelPlacements = Map<string, GroupPlacement>;

/** A folded name does not replace a physical primer or a map feature body. */
function withoutName(glyph: RowGlyph): RowGlyph {
  const { geometry } = glyph;
  if (geometry) {
    // The measured name is the last rectangle in the primer's paint, after its physical strips and wing.
    const paintRects = geometry.paintRects.slice(0, -1);
    const x = Math.min(...paintRects.map(rect => rect.x)), y = Math.min(...paintRects.map(rect => rect.y));
    const right = Math.max(...paintRects.map(rect => rect.x + rect.width));
    const bottom = Math.max(...paintRects.map(rect => rect.y + rect.height));
    const bounds = { x, y, width: right - x, height: bottom - y };
    return { ...glyph, geometry: { ...geometry, label: null, paintRects, bounds }, paintRects, bounds };
  }
  const label = { ...glyph.label, text: '' };
  if (label.inside) return { ...glyph, label };
  // Outside names are the last paint rectangle on an ordinary annotation glyph.
  const paintRects = glyph.paintRects.slice(0, -1);
  const x = Math.min(...paintRects.map(rect => rect.x));
  const right = Math.max(...paintRects.map(rect => rect.x + rect.width));
  return { ...glyph, label, paintRects, bounds: { x, y: 0, width: right - x, height: 24 } };
}

/** The retained glyph keeps its bases/body and name. Reserve the chip in its real paint geometry. */
export function prepareRowLabelGroups(glyphs: RowGlyph[], metrics: Metrics, width: number, outwardIsUp: boolean,
  groups: RowLabelPlacements, mode: 'sequence' | 'linear' | 'backbone') {
  const footprints = glyphs.flatMap(glyph => {
    const label = glyph.geometry?.label ?? glyph.label;
    // Overlapping single-span bodies can stack even when their short names do not collide.
    if (mode !== 'backbone' && glyph.kind === 'annotation' && glyph.ref.collection === 'features' && glyph.segments.length === 1) {
      return [{ glyph, left: glyph.xStart + glyph.bounds.x, width: glyph.bounds.width }];
    }
    if (!label.text || mode === 'backbone' && !glyph.label.inside) return [];
    // Disjoint binding strips can have a wide envelope with empty space inside it.
    // Only the painted name (or the enzyme's label block) takes a disclosure lane.
    const footprint = glyph.kind === 'cutsite' ? glyph.bounds : { x: label.x, width: label.width };
    return [{ glyph, left: glyph.xStart + footprint.x, width: footprint.width }];
  });
  if (footprints.length <= annotationLabelLanes) return glyphs;
  const hidden = new Set<RowGlyph>();
  const replacements = new Map<RowGlyph, RowGlyph>();
  for (const { items: [first, ...overflow] } of foldAnnotationLabels(footprints)) {
    if (!overflow.length) continue;
    const primary = first.glyph;
    const { bounds, xStart } = primary;
    const { width: chipWidth, height } = annotationDisclosureSize(metrics, overflow.length);
    const x = Math.max(0, Math.min(width - chipWidth, xStart + (primary.geometry?.label?.x ?? primary.label.x))) - xStart;
    const y = outwardIsUp ? bounds.y - height - 4 : bounds.y + bounds.height + 4;
    const relative = { x, y, width: chipWidth, height };
    const left = Math.min(bounds.x, x), right = Math.max(bounds.x + bounds.width, x + chipWidth);
    groups.set(primary.key, { relative, glyphs: [primary, ...overflow.map(item => item.glyph)] });
    for (const item of overflow) {
      if (mode === 'sequence' && item.glyph.kind !== 'primer' || mode === 'linear' && item.glyph.ref.collection === 'features') hidden.add(item.glyph);
      else replacements.set(item.glyph, withoutName(item.glyph));
    }
    replacements.set(primary, { ...primary, paintRects: [...primary.paintRects, relative],
      bounds: { x: left, width: right - left, y: Math.min(bounds.y, y), height: bounds.height + height + 4 } });
  }
  return glyphs.filter(glyph => !hidden.has(glyph)).map(glyph => replacements.get(glyph) ?? glyph);
}

export function placeRowLabelGroups(placed: RowGlyph[], groups: RowLabelPlacements): RowLabelGroup[] {
  return placed.flatMap(glyph => {
    const group = groups.get(glyph.key);
    if (!group) return [];
    const { relative, glyphs } = group;
    return [{ bounds: { ...relative, x: glyph.xStart + relative.x, y: glyph.y + relative.y }, glyphs }];
  });
}
