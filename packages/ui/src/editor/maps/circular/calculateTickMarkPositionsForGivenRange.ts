import type { Span } from '@molbench/protocol/schema';

/** Walk the visible arc in drawing order, then place each tick on the original ring. */
export default function calculateTickMarkPositionsForGivenRange({ range, sequenceLength, isProtein, tickSpacing }: {
  range: Span;
  sequenceLength: number;
  isProtein?: boolean;
  tickSpacing: number;
}) {
  if (!sequenceLength || range.start === range.end) return [];
  const spacing = isProtein ? Math.floor(tickSpacing * 1.5) : tickSpacing;
  const tickMarks: number[] = [];
  if (range.start === 0) tickMarks.push(isProtein ? 2 : 0);
  // Numbers label bases from 1. Preserve the post-origin phase adjustment on a partial turn.
  const first = range.start + spacing - (range.start % spacing) - 1;
  let crossed = false;
  for (let tick = first; tick < range.end; tick += spacing) {
    let position = tick % sequenceLength;
    if (!crossed && tick >= sequenceLength && position !== 0) {
      if (position % 10 === 0) {
        tick--;
        position--;
      }
      crossed = true;
    }
    tickMarks.push(position);
  }
  return tickMarks;
}
