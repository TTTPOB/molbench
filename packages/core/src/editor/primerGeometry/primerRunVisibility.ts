// Clip display cells, never physical columns or their template coordinates.
import type { PositionedRunColumn } from './types.ts';

export function visiblePrimerRun<Column extends PositionedRunColumn>(glyphs: Column[], { left, right, charWidth, padding }: { left: number; right: number; charWidth: number; padding: number }) {
  const hiddenLeft = glyphs.some(column => column.x < left);
  const hiddenRight = glyphs.some(column => column.x + charWidth > right);
  if (!hiddenLeft && !hiddenRight) return { glyphs, ellipses: [],
    left: Math.max(left, Math.min(...glyphs.map(column => column.x)) - padding),
    right: Math.min(right, Math.max(...glyphs.map(column => column.x + charWidth)) + padding) };

  const omission = (columns: Column[], side: 'left' | 'right' | 'both', x: number) => ({ side, x, width: charWidth, columns,
    count: columns.length,
    sequence: columns.slice().sort((a, b) => a.primer_index - b.primer_index).map(column => column.displayBase).join("") });
  // A one-cell viewport can still disclose the whole run without overlapping markers.
  if (right - left < charWidth * (Number(hiddenLeft) + Number(hiddenRight))) {
    return { glyphs: [], ellipses: [omission(glyphs, "both", left)], left, right };
  }
  const visibleLeft = left + (hiddenLeft ? charWidth : 0);
  const visibleRight = right - (hiddenRight ? charWidth : 0);
  const visible = glyphs.filter(column => column.x >= visibleLeft && column.x + charWidth <= visibleRight);
  const leftColumns = glyphs.filter(column => column.x < visibleLeft);
  const rightColumns = glyphs.filter(column => column.x >= visibleLeft && column.x + charWidth > visibleRight);
  const ellipses = [
    ...(leftColumns.length ? [omission(leftColumns, "left", left)] : []),
    ...(rightColumns.length ? [omission(rightColumns, "right", right - charWidth)] : [])
  ];
  const cells = [...visible, ...ellipses];
  return { glyphs: visible, ellipses,
    left: Math.max(left, Math.min(...cells.map(column => column.x)) - padding),
    right: Math.min(right, Math.max(...cells.map(column => column.x + charWidth)) + padding) };
}
