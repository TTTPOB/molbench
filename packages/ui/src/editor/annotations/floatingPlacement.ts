export type FloatingRect = { left: number; right: number; top: number; bottom: number };
type Placement = 'top' | 'bottom' | 'left' | 'right';
export const overlapArea = (a: FloatingRect, b: FloatingRect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Tooltip and action surfaces share candidate geometry; callers choose their overlap policy. */
export function placeFloating({ target, width, height, boundary, avoid, placements = ['top', 'right', 'left', 'bottom'], slide = false, zeroOverlap = false, gap = 8 }: {
  target: FloatingRect; width: number; height: number; boundary: FloatingRect; avoid: readonly FloatingRect[];
  placements?: readonly Placement[]; slide?: boolean; zeroOverlap?: boolean; gap?: number;
}): { left: number; top: number } | null {
  if (width > boundary.right - boundary.left || height > boundary.bottom - boundary.top) return null;
  let best: { left: number; top: number; covered: number } | null = null;
  for (const side of placements) {
    const horizontal = side === 'top' || side === 'bottom';
    const initialLeft = horizontal ? (target.left + target.right - width) / 2 : side === 'right' ? target.right + gap : target.left - width - gap;
    const initialTop = side === 'top' ? target.top - height - gap : side === 'bottom' ? target.bottom + gap : target.bottom - height;
    const positions = [initialLeft, ...(slide && horizontal ? [boundary.left, boundary.right - width, ...avoid.flatMap(rect => [rect.left - width - gap, rect.right + gap])] : [])];
    positions.sort((a, b) => Math.abs(a - initialLeft) - Math.abs(b - initialLeft));
    for (const x of positions) {
      const left = clamp(x, boundary.left, boundary.right - width), top = clamp(initialTop, boundary.top, boundary.bottom - height);
      const covered = avoid.reduce((area, rect) => area + overlapArea({ left, top, right: left + width, bottom: top + height }, rect), 0);
      if (!covered) return { left, top };
      if (!best || covered < best.covered) best = { left, top, covered };
    }
  }
  return zeroOverlap || !best ? null : { left: best.left, top: best.top };
}
