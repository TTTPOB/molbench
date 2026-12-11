import type { Boundary } from '@molbench/protocol/schema';
import type { RowIndex } from './rowLayout.ts';

/** Resolve a content-box point against the same canonical geometry that paints the row. */
export function hitRowBoundary(index: RowIndex, point: { x: number; y: number }): Boundary {
  if (point.y < 0) return { position: 0 };
  if (point.y >= index.height) return { position: index.length };
  let start = 0, end = index.rows.length;
  while (start < end) {
    const middle = (start + end) >>> 1, row = index.rows[middle];
    if (row.top + row.height <= point.y) start = middle + 1;
    else end = middle;
  }
  const row = index.rows[start] ?? index.rows.at(-1);
  if (!row) return { position: 0 };
  const position = row.sourceSpan.start + Math.round((point.x - index.left) / index.metrics.charWidth);
  return { position: Math.max(row.sourceSpan.start, Math.min(row.sourceSpan.end, position)) };
}
