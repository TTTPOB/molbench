import React from 'react';
import { getDnaColor } from '@molbench/core/editor/dnaColors';

/** Row-relative letter runs; a run without a colour keeps the default letter paint. */
export type RowColorRun = { start: number; end: number; color?: string };
type SequenceTextProps = React.SVGProps<SVGTextElement> & { bases: string; charWidth: number; y: number; colors: boolean; x?: number; span?: { start: number; end: number }; runs?: readonly RowColorRun[] };
type AnnotationSegmentProps = React.SVGProps<SVGPathElement> & { x: number; y: number; width: number; height: number; arrowDirection: -1 | 0 | 1; fill: string };

// Source runs take precedence over per-base colours: both recolour the same letters.
export function SequenceText({ bases, charWidth, y, colors, x = 0, span, runs, ...svgProps }: SequenceTextProps) {
  const start = span?.start ?? 0;
  const end = span?.end ?? bases.length;
  if (end <= start || bases.length === 0) return null;
  const visibleBases = bases.slice(start, end);
  const positions = Array.from({ length: end - start }, (_, i) => x + (start + i + .5) * charWidth).join(' ');
  return <text {...svgProps} x={positions} y={y} dominantBaseline="central" textAnchor="middle">{runs
    ? runs.flatMap(run => {
        const rs = Math.max(run.start, start), re = Math.min(run.end, end);
        return rs >= re ? [] : [<tspan key={rs} fill={run.color}>{bases.slice(rs, re)}</tspan>];
      })
    : colors ? [...visibleBases].map((base, i) => <tspan key={start + i} fill={getDnaColor(base)}>{base}</tspan>) : visibleBases}</text>;
}

/** Clip canonical source runs to one row, filling gaps with uncoloured runs. */
export function rowColorRuns(runs: readonly { start: number; end: number; color: string }[], span: { start: number; end: number }): RowColorRun[] {
  const result: RowColorRun[] = [];
  let cursor = 0;
  const length = span.end - span.start;
  for (const run of runs) {
    const start = Math.max(run.start, span.start) - span.start, end = Math.min(run.end, span.end) - span.start;
    if (start >= end) continue;
    if (start > cursor) result.push({ start: cursor, end: start });
    result.push({ start, end, color: run.color });
    cursor = end;
  }
  if (cursor < length) result.push({ start: cursor, end: length });
  return result;
}

export function AnnotationSegment({ x, y, width: sourceWidth, height, arrowDirection, fill, ...svgProps }: AnnotationSegmentProps) {
  const width = Math.max(2, sourceWidth), arrow = Math.min(7, width / 2);
  const body = arrowDirection === 1 ? 'M' + x + ' ' + y + ' H' + (x + width - arrow) + ' L' + (x + width) + ' ' + (y + height / 2) + ' L' + (x + width - arrow) + ' ' + (y + height) + ' H' + x + ' Z'
    : arrowDirection === -1 ? 'M' + (x + arrow) + ' ' + y + ' H' + (x + width) + ' V' + (y + height) + ' H' + (x + arrow) + ' L' + x + ' ' + (y + height / 2) + ' Z'
      : 'M' + x + ' ' + y + ' h' + width + ' v' + height + ' h' + (-width) + ' Z';
  return <path {...svgProps} d={body} fill={fill} stroke="#202b33" strokeWidth={.7} strokeLinejoin="round" />;
}
