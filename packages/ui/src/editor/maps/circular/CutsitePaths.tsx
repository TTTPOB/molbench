import React, { memo, useMemo } from 'react';
import { useEmphasis } from './OverlayContext.ts';
import { cutLineColor } from '@molbench/core/editor/cutsitePaint';
import Cutsite from './Cutsite.tsx';

import type { CutsiteGlyph } from './annotationLayout.ts';

interface Group { readonly enzyme?: string; readonly color: string; readonly path: string }

function geometry(glyphs: readonly CutsiteGlyph[]) {
  const grouped = new Map<string, { enzyme?: string; color: string; paths: string[] }>();
  const byId = new Map<string, CutsiteGlyph>();
  const colors = new Map<string | undefined, string>();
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
    const top = -glyph.outerRadius, bottom = top + glyph.height;
    group.paths.push('M' + point(0, top) + 'L' + point(2, top) + 'L' + point(2, bottom) + 'L' + point(0, bottom) + 'Z');
    byId.set(glyph.drawingId, glyph);
  }
  return { groups: [...grouped.values()].map(group => ({ enzyme: group.enzyme, color: group.color, path: group.paths.join('') })), byId };
}
const EnzymePaths = memo(function EnzymePaths({ groups }: { groups: readonly Group[] }) {
  return <>{groups.map((group, index) => <path key={index} data-drawing-cut-enzyme={group.enzyme}
    fill={group.color} d={group.path} />)}</>;
});
function Emphasis({ byId }: { byId: ReadonlyMap<string, CutsiteGlyph> }) {
  const { ids } = useEmphasis();
  return <g pointerEvents="none">{[...ids].map(id => {
    const glyph = byId.get(id);
    if (!glyph) return null;
    const degrees = glyph.angle * 180 / Math.PI;
    return <g key={id} transform={glyph.forward ? 'rotate(' + degrees + ')' : 'scale(-1,1) rotate(' + -degrees + ')'}>
      <Cutsite id={glyph.id} labelColor={glyph.labelColor} outerRadius={glyph.outerRadius} annotationHeight={glyph.height} />
    </g>;
  })}</g>;
}

/** All positions remain painted. Only highlighted sites need individual SVG glyphs. */
export default function CutsitePaths({ glyphs, standalone }: { standalone: boolean; glyphs: readonly CutsiteGlyph[] }) {
  const layout = useMemo(() => geometry(glyphs), [glyphs]);
  return <g data-drawing-cut-band={standalone ? undefined : ""} data-cutsite-count={glyphs.length}>
    <EnzymePaths groups={layout.groups} />
    {!standalone && <Emphasis byId={layout.byId} />}
  </g>;
}
