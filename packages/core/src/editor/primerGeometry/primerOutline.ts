import type { Point, PrimerArrow, Rectangle } from './types.ts';

export function primerWingMetrics(fontSize: number) {
  const rise = fontSize * 1.5, cap = fontSize * 1.1, diagonal = rise * 16 / 17;
  return { rise, cap, diagonal, reach: cap + diagonal };
}

// Union the full-thickness body, offset words and stepped connection bands;
// the folded terminal wing is grafted onto its free outer horizontal edge.
// Cell boundaries remove internal seams; biological columns never enter this step.
export function primerRectangleOutline(rectangles: Rectangle[], arrow: PrimerArrow | null, { openFaces = [], notches = [] }: { openFaces?: number[]; notches?: Rectangle[] } = {}) {
  const rects = rectangles.filter(rect => rect.width > 0 && rect.height > 0);
  const boundaries = [...rects, ...notches];
  const xs = [...new Set(boundaries.flatMap(rect => [rect.x, rect.x + rect.width]))].sort((a, b) => a - b);
  const ys = [...new Set(boundaries.flatMap(rect => [rect.y, rect.y + rect.height]))].sort((a, b) => a - b);
  const filled = new Set<string>();
  for (let x = 0; x < xs.length - 1; x++) for (let y = 0; y < ys.length - 1; y++) {
    const cx = (xs[x] + xs[x + 1]) / 2, cy = (ys[y] + ys[y + 1]) / 2;
    const contains = (rect: Rectangle) => cx > rect.x && cx < rect.x + rect.width && cy > rect.y && cy < rect.y + rect.height;
    if (rects.some(contains) && !notches.some(contains)) filled.add(`${x},${y}`);
  }
  const edges = new Map<string, [Point, ...Point[]]>();
  const edge = (a: Point, b: Point) => {
    const key = a.join(',');
    const exits = edges.get(key);
    if (exits) exits.push(b);
    else edges.set(key, [b]);
  };
  for (const cell of filled) {
    const [x, y] = cell.split(',').map(Number);
    if (!filled.has(`${x},${y - 1}`)) edge([x, y], [x + 1, y]);
    if (!filled.has(`${x + 1},${y}`)) edge([x + 1, y], [x + 1, y + 1]);
    if (!filled.has(`${x},${y + 1}`)) edge([x + 1, y + 1], [x, y + 1]);
    if (!filled.has(`${x - 1},${y}`)) edge([x, y + 1], [x, y]);
  }
  const contours: Point[][] = [];
  while (edges.size) {
    const first = edges.keys().next();
    if (first.done) break;
    const start = first.value;
    const points: Point[] = [];
    let current = start;
    do {
      const [x, y] = current.split(',').map(Number);
      points.push([x, y]);
      const exits = edges.get(current);
      if (!exits) throw new TypeError();
      const next = exits[exits.length - 1];
      exits.pop();
      if (!exits.length) edges.delete(current);
      current = next.join(',');
    } while (current !== start);
    // Keep only turns, not the coordinate-compression grid's collinear vertices.
    const turns = points.filter((point, index) => {
      const previous = points[(index + points.length - 1) % points.length], next = points[(index + 1) % points.length];
      return (point[0] - previous[0]) * (next[1] - point[1]) !== (point[1] - previous[1]) * (next[0] - point[0]);
    });
    contours.push(turns.map(([x, y]): Point => [xs[x], ys[y]]));
  }
  if (arrow) for (const points of contours) {
    const edge = points.findIndex((a, index) => {
      const b = points[(index + 1) % points.length];
      return Math.abs(b[0] - arrow.face) < 1e-6 && Math.abs(a[1] - arrow.y) < 1e-6 &&
        Math.abs(b[1] - arrow.y) < 1e-6 && (b[0] - a[0]) * arrow.direction > 0;
    });
    if (edge === -1) continue;
    // Preserve the reference's parallel 16:17 slopes. Cap and rise scale
    // directly with the actual glyph font, independently of padded body height.
    const { rise, cap, diagonal, reach } = primerWingMetrics(arrow.fontSize), d = arrow.direction;
    arrow.points = [[arrow.face - d * cap, arrow.y], [arrow.face - d * reach, arrow.y - d * rise],
      [arrow.face - d * diagonal, arrow.y - d * rise], [arrow.face, arrow.y]];
    arrow.bounds = { x: d > 0 ? arrow.face - reach : arrow.face, y: d > 0 ? arrow.y - rise : arrow.y,
      width: reach, height: rise };
    points.splice(edge + 1, 0, ...arrow.points.slice(0, -1));
    break;
  }
  const closed = (points: Point[]) => points.map(([x, y], index) => `${index ? "L" : "M"} ${x},${y}`).join(" ") + " Z";
  const outline = contours.map(closed).join(" ");
  const strokeOutline = contours.map(points => {
    const cut = points.map((a, index) => {
      const b = points[(index + 1) % points.length];
      return a[0] === b[0] && openFaces.some(x => Math.abs(x - a[0]) < 1e-6);
    });
    const firstCut = cut.indexOf(true);
    if (firstCut < 0) return closed(points);
    // Fill/hit geometry stays closed; only the stroke stops at a row break.
    let path = "", penUp = true;
    for (let step = 1; step <= points.length; step++) {
      const index = (firstCut + step) % points.length;
      const a = points[index], b = points[(index + 1) % points.length];
      if (cut[index]) { penUp = true; continue; }
      if (penUp) path += `M ${a[0]},${a[1]} `;
      path += `L ${b[0]},${b[1]} `;
      penUp = false;
    }
    return path;
  }).join(" ");
  return { outline, strokeOutline };
}
