import React, { useMemo } from 'react';
import { cutLineColor } from '@molbench/core/editor/cutsitePaint';
import { cutMarkStyle } from '@molbench/core/editor/rowLayout';
import { useDrawingOverlay } from '../drawing/OverlayContext.ts';
import { letterInset, letterPitch } from './CircularDnaSequence.tsx';
import type { CutsiteGlyph } from './CutsitePaths.tsx';

// The sequence layer starts one inset beyond the cut layer. Its inner text centre
// is another inset out; each strand occupies one pitch around its centre.
export const detailOuterRadius = (radius: number, rows: number) => radius + 2 * letterInset + (rows - .5) * letterPitch;

function project(glyph: CutsiteGlyph, rows: number) {
  const outer = detailOuterRadius(glyph.radius, rows), middle = outer - letterPitch;
  const point = (a: number, r: number) => `${Math.sin(a) * r},${-Math.cos(a) * r}`;
  const { arrowHalfWidth: w, arrowDepth: depth } = cutMarkStyle;
  const arrow = (a: number, r: number, direction: number) => {
    const half = w / r;
    return `M${point(a - half, r)}L${point(a, r + direction * depth)}L${point(a + half, r)}`;
  };
  const { angle: top, bottomAngle: bottom, clockwise } = glyph;
  let line = `M${point(top, outer - depth)}L${point(top, middle)}`;
  let arrows = arrow(top, outer, -1);
  const complete = rows === 2 && bottom != null;
  if (complete) {
    const inner = middle - letterPitch;
    const tau = Math.PI * 2;
    const span = ((clockwise ? bottom - top : top - bottom) + tau) % tau;
    if (span) line += `A${middle},${middle} 0 ${Number(span > Math.PI)} ${clockwise ? 1 : 0} ${point(bottom, middle)}`;
    line += `L${point(bottom, inner + depth)}`;
    arrows += arrow(bottom, inner, 1);
  }
  return { id: glyph.drawingId, color: cutLineColor(glyph.labelColor), line, arrows, complete };
}

export function DetailCuts({ glyphs, rows }: { glyphs: readonly CutsiteGlyph[]; rows: number }) {
  const cuts = useMemo(() => glyphs.map(glyph => project(glyph, rows)), [glyphs, rows]);
  const { hoveredId, selectedIds } = useDrawingOverlay();
  return <g fill="none" strokeLinejoin="round" strokeLinecap="round" style={{ cursor: 'pointer' }}>
    {cuts.map(({ id, color, line, arrows, complete }) => {
      const active = hoveredId === id || selectedIds?.[id];
      return <g key={id} data-drawing-hit={id} data-complete-cut={complete ? id : undefined} stroke={color}>
        <path d={line} stroke={active ? 'white' : 'transparent'} strokeWidth={cutMarkStyle.width + 2 * cutMarkStyle.edge} />
        <path d={line} strokeWidth={active ? cutMarkStyle.width : 1.5} />
        <path d={arrows} strokeWidth={active ? cutMarkStyle.arrowStroke : 1.5} />
      </g>;
    })}
  </g>;
}
