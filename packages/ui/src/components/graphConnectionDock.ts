import type { CloningGraphNode, CloningGraphEdge } from './cloningGraphLayout';

type Node = Pick<CloningGraphNode, 'id' | 'x' | 'y' | 'width' | 'height'>;
type Edge = Pick<CloningGraphEdge, 'from' | 'to' | 'points'>;
type Bounds = Pick<Node, 'x' | 'y' | 'width' | 'height'>;
type Point = CloningGraphEdge['points'][number];
type View = Pick<Node, 'width' | 'height'> & { left: number; top: number };
type Side = 'top' | 'bottom' | 'left' | 'right';
type Entry = Pick<Node, 'x' | 'y'> & { side: Side };
type DockItem = Bounds & { node: Node; edge: Edge; entry: Entry; side: Side; preferred?: number };
type Interval = [number, number];
type Block = { first: number; last: number; sum: number; count: number; lower: number; upper: number };

// Overlay geometry only: these are the existing routed points, never another layout.
const GAP = 8;
const inside = (p: Point, view: View) => p[0] >= 0 && p[0] <= view.width && p[1] >= 0 && p[1] <= view.height;

function entryOnRoute(points: readonly Point[], view: View): Entry | null {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (i === 1 && inside(a, view)) {
      if (a[1] === 0 && b[1] > 0) return { x: a[0], y: a[1], side: 'top' };
      if (a[1] === view.height && b[1] < a[1]) return { x: a[0], y: a[1], side: 'bottom' };
      if (a[0] === 0 && b[0] > 0) return { x: a[0], y: a[1], side: 'left' };
      if (a[0] === view.width && b[0] < a[0]) return { x: a[0], y: a[1], side: 'right' };
    }
    if (inside(a, view)) return null;
    const candidates: (Entry & { t: number })[] = [];
    if (a[0] !== b[0]) {
      const sides: [number, Side][] = [[0, 'left'], [view.width, 'right']];
      for (const [x, side] of sides) {
        const t = (x - a[0]) / (b[0] - a[0]);
        const y = a[1] + t * (b[1] - a[1]);
        if (t >= 0 && t <= 1 && y >= 0 && y <= view.height) candidates.push({ x, y, side, t });
      }
    }
    if (a[1] !== b[1]) {
      const sides: [number, Side][] = [[0, 'top'], [view.height, 'bottom']];
      for (const [y, side] of sides) {
        const t = (y - a[1]) / (b[1] - a[1]);
        const x = a[0] + t * (b[0] - a[0]);
        if (t >= 0 && t <= 1 && x >= 0 && x <= view.width) candidates.push({ x, y, side, t });
      }
    }
    if (candidates.length) return candidates.sort((a, b) => a.t - b.t)[0];
  }
  return null;
}

function availableIntervals(item: DockItem, view: View, obstacles: readonly Bounds[]): Interval[] {
  const horizontal = item.side === 'top' || item.side === 'bottom';
  const extent = horizontal ? view.width : view.height;
  const size = horizontal ? item.width : item.height;
  const blocked = obstacles.filter(other => horizontal
    ? item.y < other.y + other.height + GAP && item.y + item.height + GAP > other.y
    : item.x < other.x + other.width + GAP && item.x + item.width + GAP > other.x)
    .map<Interval>(other => horizontal ? [other.x - GAP, other.x + other.width + GAP] : [other.y - GAP, other.y + other.height + GAP])
    .sort((a, b) => a[0] - b[0]);
  const intervals: Interval[] = [];
  let start = 0;
  for (const [a, b] of [...blocked, [extent, extent]]) {
    if (Math.min(a, extent) - start >= size) intervals.push([start, Math.min(a, extent) - size]);
    start = Math.max(start, b);
  }
  return intervals;
}
const clamp = (value: number, lower: number, upper: number) => Math.max(lower, Math.min(value, upper));
function availablePosition(item: DockItem, view: View, obstacles: readonly Bounds[]) {
  const horizontal = item.side === 'top' || item.side === 'bottom';
  const size = horizontal ? item.width : item.height;
  const desired = item.preferred ?? ((horizontal ? item.entry.x : item.entry.y) - size / 2);
  const candidates = availableIntervals(item, view, obstacles).map(([lower, upper]) => clamp(desired, lower, upper));
  if (!candidates.length) return null;
  return candidates.sort((a, b) => Math.abs(a - desired) - Math.abs(b - desired))[0];
}

// Bounded isotonic projection spreads close wires together, not greedily one at
// a time. A later obstacle can therefore shift an earlier copy a few pixels
// instead of ejecting the next copy to the far side of the viewport.
function spread(items: DockItem[], extent: number, horizontal: boolean, view: View, obstacles: readonly Node[]) {
  const total = items.reduce((sum, item) => sum + (horizontal ? item.width : item.height), 0) + GAP * (items.length - 1);
  if (total > extent) return;
  let offset = 0;
  const blocks: Block[] = [], offsets: number[] = [];
  const value = (block: Block) => clamp(block.sum / block.count, block.lower, block.upper);
  for (let i = 0; i < items.length; i++) {
    const item = items[i], size = horizontal ? item.width : item.height;
    const desired = (horizontal ? item.entry.x : item.entry.y) - size / 2;
    const intervals = availableIntervals(item, view, obstacles.filter(rect => rect.id !== item.node.id));
    intervals.sort((a, b) => Math.abs(clamp(desired, ...a) - desired) - Math.abs(clamp(desired, ...b) - desired));
    if (!intervals.length) return;
    const [lower, upper] = intervals[0];
    offsets.push(offset);
    blocks.push({ first: i, last: i, sum: desired - offset, count: 1, lower: lower - offset, upper: upper - offset });
    while (blocks.length > 1) {
      const b = blocks.at(-1), a = blocks.at(-2);
      if (!a || !b) throw new Error('GRAPH_DOCK_MISSING_BLOCK');
      if (!(value(a) > value(b))) break;
      blocks.pop(); blocks.pop();
      const merged = { first: a.first, last: b.last, sum: a.sum + b.sum, count: a.count + b.count,
        lower: Math.max(a.lower, b.lower), upper: Math.min(a.upper, b.upper) };
      if (merged.lower > merged.upper) return;
      blocks.push(merged);
    }
    offset += size + GAP;
  }
  for (const block of blocks) for (let i = block.first; i <= block.last; i++) items[i].preferred = offsets[i] + value(block);
}

export function dockGraphConnections(graph: { nodes: readonly Node[]; edges: readonly Edge[] }, activeId: number | null, zoom: number, view: View, relatedIds: ReadonlySet<number> | null | undefined, dockHeight: (node: Node) => number) {
  const project = (node: Node): Node => ({ id: node.id, x: node.x * zoom - view.left, y: node.y * zoom - view.top, width: node.width * zoom, height: node.height * zoom });
  const active = graph.nodes.find(node => node.id === activeId);
  if (!active) return [];
  const linkedIds = relatedIds || new Set([activeId, ...graph.edges.filter(edge => edge.from === activeId || edge.to === activeId).flatMap(edge => [edge.from, edge.to])]);
  const obstacles = graph.nodes.filter(node => linkedIds.has(node.id)).map(project)
    .filter(rect => rect.x < view.width && rect.x + rect.width > 0 && rect.y < view.height && rect.y + rect.height > 0);
  const seen = new Set<number>(), items: DockItem[] = [];
  for (const edge of graph.edges) {
    const id = edge.from === activeId ? edge.to : edge.to === activeId ? edge.from : null;
    if (id == null || seen.has(id)) continue;
    seen.add(id);
    const node = graph.nodes.find(node => node.id === id);
    if (!node) throw new Error('GRAPH_DOCK_MISSING_NODE: ' + id);
    const rect = project(node);
    if (rect.x >= 0 && rect.x + rect.width <= view.width && rect.y >= 0 && rect.y + rect.height <= view.height) continue;
    const points = edge.points.map<Point>(([x, y]) => [x * zoom - view.left, y * zoom - view.top]);
    if (edge.to === id) points.reverse();
    let entry = entryOnRoute(points, view);
    // A partly clipped card's exit may already be inside. Continue that recorded
    // wire to the clipped boundary instead of losing its sticky representation.
    if (!entry) {
      const clippedCandidates: (Entry & { amount: number })[] = [
        { side: 'top', amount: -rect.y / rect.height, x: points[0][0], y: 0 },
        { side: 'bottom', amount: (rect.y + rect.height - view.height) / rect.height, x: points[0][0], y: view.height },
        { side: 'left', amount: -rect.x / rect.width, x: 0, y: points[0][1] },
        { side: 'right', amount: (rect.x + rect.width - view.width) / rect.width, x: view.width, y: points[0][1] },
      ];
      const clipped = clippedCandidates.filter(side => side.amount > 0).sort((a, b) => b.amount - a.amount);
      entry = clipped[0];
      if (!entry) continue;
      entry.x = Math.max(0, Math.min(entry.x, view.width)); entry.y = Math.max(0, Math.min(entry.y, view.height));
    }
    const height = dockHeight(node) * zoom;
    const item: DockItem = { node, edge, entry, side: entry.side, width: rect.width, height,
      x: entry.side === 'left' ? 0 : entry.side === 'right' ? view.width - rect.width : entry.x - rect.width / 2,
      y: entry.side === 'top' ? 0 : entry.side === 'bottom' ? view.height - height : entry.y - height / 2 };
    items.push(item);
  }
  const sideOrder: Record<Side, number> = { top: 0, left: 1, right: 2, bottom: 3 };
  items.sort((a, b) => sideOrder[a.side] - sideOrder[b.side] || (a.side === 'top' || a.side === 'bottom' ? a.entry.x - b.entry.x : a.entry.y - b.entry.y));
  for (const side of ['top', 'bottom', 'left', 'right']) {
    const horizontal = side === 'top' || side === 'bottom';
    spread(items.filter(item => item.side === side), horizontal ? view.width : view.height, horizontal, view, obstacles);
  }
  const placed: DockItem[] = [];
  for (const item of items) {
    const horizontal = item.side === 'top' || item.side === 'bottom';
    // Move only overlay copies: along this edge first, then into the viewport at
    // obstacle boundaries. Visible related cards (including a clipped original)
    // and every other proxy are hard obstacles. A copy may cover its own original;
    // unrelated graph cards may also be covered.
    const occupied = [...obstacles.filter(rect => rect.id !== item.node.id), ...placed];
    const cross = horizontal ? 'y' : 'x', size = horizontal ? 'height' : 'width';
    const extent = horizontal ? view.height : view.width;
    const near = item.side === 'top' || item.side === 'left';
    const depths = [item[cross], ...occupied.map(rect => near ? rect[cross] + rect[size] + GAP : rect[cross] - item[size] - GAP)]
      .filter(value => value >= 0 && value + item[size] <= extent).sort((a, b) => near ? a - b : b - a);
    let position = null;
    for (const depth of depths) {
      item[cross] = depth;
      position = availablePosition(item, view, occupied);
      if (position != null) break;
    }
    // If full-size cards cannot fit at all, preserve the hard no-occlusion rule.
    // Scrolling or enlarging the viewport makes the omitted copy available again.
    if (position == null) continue;
    if (horizontal) item.x = position; else item.y = position;
    placed.push(item);
  }
  return placed;
}
