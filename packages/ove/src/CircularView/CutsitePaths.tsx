import React, { memo, useMemo } from 'react';
import { useDrawingOverlay } from '../drawing/OverlayContext.ts';
import { cutLineColor } from '@molbench/core/editor/cutsitePaint';
import Cutsite from './Cutsite.tsx';

export interface CutsiteGlyph {
  readonly id: string | number;
  readonly drawingId: string;
  readonly enzyme?: string;
  readonly labelColor?: string;
  readonly angle: number;
  readonly bottomAngle?: number;
  readonly clockwise?: boolean;
  readonly forward: boolean;
  readonly radius: number;
  readonly height: number;
}
interface Group { readonly enzyme?: string; readonly color: string; readonly path: string }

function geometry(glyphs: readonly CutsiteGlyph[]) {
  const grouped = new Map<string, { enzyme?: string; color: string; paths: string[] }>();
  const byId = new Map<string, CutsiteGlyph>();
  const colors = new Map<string | undefined, string>();
  let inner = Infinity, outer = 0;
  for (const glyph of glyphs) {
    let color = colors.get(glyph.labelColor);
    if (color === undefined) { color = cutLineColor(glyph.labelColor); colors.set(glyph.labelColor, color); }
    const key = JSON.stringify([glyph.enzyme, color]);
    let group = grouped.get(key);
    if (!group) { group = { enzyme: glyph.enzyme, color, paths: [] }; grouped.set(key, group); }
    const cosine = Math.cos(glyph.angle), sine = Math.sin(glyph.angle);
    const point = (x: number, y: number) => {
      const px = glyph.forward ? x : -x;
      return (px * cosine - y * sine) + ',' + (px * sine + y * cosine);
    };
    const top = -glyph.radius - 4, bottom = top + glyph.height;
    group.paths.push('M' + point(0, top) + 'L' + point(2, top) + 'L' + point(2, bottom) + 'L' + point(0, bottom) + 'Z');
    inner = Math.min(inner, -bottom); outer = Math.max(outer, -top);
    byId.set(glyph.drawingId, glyph);
  }
  return { groups: [...grouped.values()].map(group => ({ enzyme: group.enzyme, color: group.color, path: group.paths.join('') })), byId, inner, outer };
}
const EnzymePaths = memo(function EnzymePaths({ groups }: { groups: readonly Group[] }) {
  return <>{groups.map((group, index) => <path key={index} data-drawing-cut-enzyme={group.enzyme}
    fill={group.color} d={group.path} />)}</>;
});
function Emphasis({ byId }: { byId: ReadonlyMap<string, CutsiteGlyph> }) {
  const { hoveredId, selectedIds } = useDrawingOverlay();
  const ids = new Set(Object.keys(selectedIds ?? {}));
  if (hoveredId) ids.add(String(hoveredId));
  return <g pointerEvents="none">{[...ids].map(id => {
    const glyph = byId.get(id);
    if (!glyph) return null;
    const degrees = glyph.angle * 180 / Math.PI;
    return <g key={id} transform={glyph.forward ? 'rotate(' + degrees + ')' : 'scale(-1,1) rotate(' + -degrees + ')'}>
      <Cutsite id={glyph.id} drawingId={id} labelColor={glyph.labelColor} radius={glyph.radius} annotationHeight={glyph.height} />
    </g>;
  })}</g>;
}

/** All positions remain painted. Only highlighted sites need individual SVG glyphs. */
export default function CutsitePaths({ glyphs }: { glyphs: readonly CutsiteGlyph[] }) {
  const layout = useMemo(() => geometry(glyphs), [glyphs]);
  return <g data-drawing-cut-band="" data-cutsite-count={glyphs.length} data-cutsite-inner={layout.inner} data-cutsite-outer={layout.outer}>
    <EnzymePaths groups={layout.groups} />
    <Emphasis byId={layout.byId} />
  </g>;
}
