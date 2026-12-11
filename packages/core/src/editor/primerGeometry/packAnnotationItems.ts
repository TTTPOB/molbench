// Bounds position the container; paint rectangles alone decide collisions.
// Distances always point away from DNA, including the mirrored upper scene.
import type { Rectangle } from './types.ts';

export interface AnnotationPaintItem { xStart: number; bounds: Rectangle; paintRects: Rectangle[]; minimumDistance?: number }

// Abutting items share a base boundary but compute it from different row offsets, leaving ~1e-13 px of
// float error. One millionth of a pixel is far below anything paintable and far above that error.
const boundaryTolerance = 1e-6;

export function packAnnotationItems<Item extends AnnotationPaintItem>(items: Item[], spaceBetweenAnnotations = 2, forward = false) {
  const placed: (Item & { rectangles: Rectangle[]; distance: number })[] = [];
  for (const item of items) {
    const rectangles = item.paintRects.map(rect => ({
      x: item.xStart + rect.x,
      y: forward ? item.bounds.y + item.bounds.height - rect.y - rect.height : rect.y - item.bounds.y,
      width: rect.width,
      height: rect.height
    }));
    const blocked = [];
    for (const other of placed) for (const a of rectangles) for (const b of other.rectangles) {
      if (a.x >= b.x + b.width - boundaryTolerance || a.x + a.width <= b.x + boundaryTolerance) continue;
      blocked.push({
        start: other.distance + b.y - a.y - a.height - spaceBetweenAnnotations,
        end: other.distance + b.y + b.height - a.y + spaceBetweenAnnotations
      });
    }
    blocked.sort((a, b) => a.start - b.start);
    let distance = item.minimumDistance ?? 0;
    for (const interval of blocked) {
      if (distance <= interval.start) break;
      if (distance < interval.end) distance = interval.end;
    }
    placed.push({ ...item, rectangles, distance });
  }
  return { placed, height: Math.max(0, ...placed.map(item => item.distance + item.bounds.height)) };
}
