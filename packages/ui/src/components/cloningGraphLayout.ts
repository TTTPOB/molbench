// Pure geometry for the process graph: one node per construction step/output,
// deduplicated input edges, and a deterministic layered layout computed by
// ELK (elkjs). Placement, layer assignment, crossing minimization and the
// orthogonal edge routing come from the library; this module only converts the
// project sources to ELK input, fixes the card geometry, and turns ELK's
// routing back into card-anchored arrow paths.
// No React or store access so the geometry can be tested without a browser.

export const GRAPH_PADDING = 24;
export const NODE_WIDTH = 176;
// Fixed card height from the card CSS: 2 border + 13 padding + 2x18 name lines
// + 2x15 method lines + 24 footer + 2 flex gaps = 107, rounded up for slack.
export const NODE_HEIGHT = 110;
// A completed material carries a small map of its own product in the card. The
// map is a fixed band under the text, so the card grows by exactly that band and
// a card without a product keeps the compact height instead of a blank strip.
// The circular map fills its band, so the band is the ring diameter. 108 px fills
// the 156 px inner card width as far as a readable ring should, instead of leaving
// a large empty side margin; a linear map reserves native-height feature/primer lanes.
export const RING_SCHEMATIC_HEIGHT = 108;
export const LINEAR_SCHEMATIC_HEIGHT = 72;
export const SCHEMATIC_GAP = 1;
// Card width minus the 1 px border and 9 px padding on both sides; the map is
// rendered at this width so it never has to measure itself.
export const NODE_INNER_WIDTH = NODE_WIDTH - 20;
export const NODE_GAP_X = 20;
// Reserve a full downstream add button and clearance before the next layer.
export const NODE_GAP_Y = 60;
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 1.8;
export const MIN_FIT_SCALE = 0.7;
// Every arrow enters a card through its own port on the top border and the last
// segment stays vertical for at least this length so the head is never on a bend.
export const EDGE_APPROACH = 14;
// Circuit-style wire decoration for the routed edges: a horizontal run hops over
// a vertical run of another wire with a small arc, so "crossing" never looks
// like "connected". Wires are never merged: every material-to-step edge is its
// own wire and leaves its source card from its own anchor on the bottom border.
export const CROSSING_RADIUS = 4;
// An overpass needs a straight piece before and after it; anything closer to the
// end of a run or to the next overpass is left plain instead of drawn broken.
export const CROSSING_CLEARANCE = 8;
const ARC_GAP = CROSSING_RADIUS * 2 + 2;
const EPSILON = 0.01;

// ELK decides the hard parts: layered rows, crossing minimization between rows,
// straight columns for chains, and orthogonal edges with card-avoiding channels.
const ELK_LAYOUT_OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.layering.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
  'elk.layered.spacing.nodeNodeBetweenLayers': String(NODE_GAP_Y),
  'elk.spacing.nodeNode': String(NODE_GAP_X),
  'elk.spacing.edgeNode': '12',
  'elk.spacing.edgeEdge': '8',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
};

// Layer rule C: root materials (no real input) always open the first row;
// intermediate products stay close to the step that uses them.
const FIRST_LAYER = { 'elk.layered.layering.layerConstraint': 'FIRST' };

// The engine transport owns its Worker; this module only computes geometry.
import { layoutCloningGraph } from './cloningGraphEngine';

import type { Source } from '@molbench/protocol/schema';
import type { ElkNode, ElkPort, ElkExtendedEdge, LayoutOptions } from 'elkjs/lib/elk-api.js';

type LayoutSource = Pick<Source, 'input'> & { id: number };
type Point = [number, number];
type Rectangle = { x: number; y: number; width: number; height: number };
type GeometryNode<Id extends string | number> = Rectangle & { id: Id };
type GeometryEdge<Id extends string | number> = { from: Id; to: Id; points: Point[] };
type CrossingArc = { segment: number; x: number; y: number };
type PortOrder = { inOrder: Map<number, number[]>; outOrder: Map<number, number[]> };
type PositionedGraph = Awaited<ReturnType<typeof layoutCloningGraph>>;
type GraphStructure = ReturnType<typeof graphStructure>;
export type CloningGraphNode = GeometryNode<number> & { layer: number; schematicHeight: number; parentIds: number[]; childIds: number[]; isTerminal: boolean };
export type CloningGraphEdge = GeometryEdge<number> & { crossings: { x: number; y: number }[]; path: string };
export type CloningGraphLayout = { nodes: CloningGraphNode[]; edges: CloningGraphEdge[]; startingMaterialSlot?: Rectangle; width: number; height: number; layerCount: number };

function requiredMapValue<Key, Value>(map: ReadonlyMap<Key, Value>, key: Key): Value {
  const value = map.get(key);
  if (value === undefined) throw new Error('GRAPH_LAYOUT_MISSING_KEY: ' + String(key));
  return value;
}

const byId = (a: number, b: number) => a - b;
const edgeId = (from: number, to: number) => from + '->' + to;
const portX = (index: number, count: number) => Math.round((NODE_WIDTH * (index + 1)) / (count + 1));

/**
 * Real construction graph: every source is one node, only real source inputs are
 * edges, repeated ids in one input collapse to one edge, and primers/unknown ids
 * are ignored. Edges that would point upwards (only produced by the cycle
 * fallback) are not drawn, so the DAG handed to ELK matches the build direction.
 */
function graphStructure(sources: readonly LayoutSource[]) {
  const ordered = [...sources].sort((a, b) => byId(a.id, b.id));
  const sourceIds = new Set(ordered.map(source => source.id));
  const parentIds = new Map<number, number[]>();
  const childIds = new Map<number, number[]>(ordered.map(source => [source.id, []]));
  for (const source of ordered) {
    const seen = new Set<number>();
    const parents: number[] = [];
    for (const input of source.input) {
      const id = input?.sequence;
      if (id == null || id === source.id || !sourceIds.has(id) || seen.has(id)) continue;
      seen.add(id);
      parents.push(id);
      requiredMapValue(childIds, id).push(source.id);
    }
    parentIds.set(source.id, parents);
  }
  for (const children of childIds.values()) children.sort(byId);

  // Longest path through Kahn: parents sit in an earlier layer than every child.
  const indegree = new Map(ordered.map(source => [source.id, requiredMapValue(parentIds, source.id).length]));
  const layerOf = new Map(ordered.map(source => [source.id, 0]));
  const queue: number[] = [];
  for (const source of ordered) if (requiredMapValue(indegree, source.id) === 0) queue.push(source.id);
  const processed = new Set<number>();
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head];
    processed.add(id);
    for (const child of requiredMapValue(childIds, id)) {
      layerOf.set(child, Math.max(requiredMapValue(layerOf, child), requiredMapValue(layerOf, id) + 1));
      const left = requiredMapValue(indegree, child) - 1;
      indegree.set(child, left);
      if (left === 0) queue.push(child);
    }
  }
  // A cycle is not a build flow: keep those nodes visible on a trailing layer.
  if (processed.size < sourceIds.size) {
    let maxLayer = 0;
    for (const id of processed) maxLayer = Math.max(maxLayer, requiredMapValue(layerOf, id));
    for (const id of sourceIds) if (!processed.has(id)) layerOf.set(id, maxLayer + 1);
  }

  const drawableParents = new Map<number, number[]>(ordered.map(source => [source.id, []]));
  const drawableChildIds = new Map<number, number[]>(ordered.map(source => [source.id, []]));
  const drawable: [number, number][] = [];
  for (const source of ordered) {
    for (const parent of requiredMapValue(parentIds, source.id)) {
      if (requiredMapValue(layerOf, parent) >= requiredMapValue(layerOf, source.id)) continue;
      requiredMapValue(drawableParents, source.id).push(parent);
      requiredMapValue(drawableChildIds, parent).push(source.id);
      drawable.push([parent, source.id]);
    }
  }
  return { ordered, parentIds, childIds, drawableParents, drawableChildIds, drawable };
}

/** Card height for a product map of `band` pixels; 0 means no map. */
const cardHeight = (band: number) => NODE_HEIGHT + (band > 0 ? band + SCHEMATIC_GAP : 0);

/**
 * ELK input. Without `order` this is the port-free probe pass. Every card is laid
 * out at the tallest card height so a row keeps one top edge; a card that is
 * shorter on screen starts its own arrows on its real border (see build).
 * Inputs get one port each on the top border, and every consumer of a material
 * gets its own port on the bottom border, so a material that feeds several steps
 * is drawn as independent wires instead of one trunk that forks.
 */
function layoutInput(structure: GraphStructure, portsOrder: PortOrder | null, layoutHeight: number) {
  const { ordered, drawableParents, drawableChildIds, drawable } = structure;
  const children = ordered.map(source => {
    const node: ElkNode = { id: String(source.id), width: NODE_WIDTH, height: layoutHeight };
    const parents = requiredMapValue(drawableParents, source.id);
    const layoutOptions: LayoutOptions = parents.length === 0 ? { ...FIRST_LAYER } : {};
    const ports: ElkPort[] = [];
    if (portsOrder) {
      const { inOrder: order, outOrder } = portsOrder;
      const sorted = requiredMapValue(order, source.id);
      sorted.forEach((parent, index) => ports.push({
        id: source.id + ':in:' + parent,
        width: 0,
        height: 0,
        x: portX(index, sorted.length),
        y: 0,
        layoutOptions: { 'elk.port.side': 'NORTH' },
      }));
      const consumers = requiredMapValue(outOrder, source.id);
      consumers.forEach((child, index) => ports.push({
        id: source.id + ':out:' + child,
        width: 0,
        height: 0,
        x: portX(index, consumers.length),
        y: layoutHeight,
        layoutOptions: { 'elk.port.side': 'SOUTH' },
      }));
      if (ports.length) {
        node.ports = ports;
        layoutOptions['elk.portConstraints'] = 'FIXED_POS';
      }
    }
    node.layoutOptions = layoutOptions;
    return node;
  });
  const edges = drawable.map(([from, to]) => ({
    id: edgeId(from, to),
    sources: [portsOrder && requiredMapValue(drawableChildIds, from).length ? from + ':out:' + to : String(from)],
    targets: [portsOrder && requiredMapValue(drawableParents, to).length ? to + ':in:' + from : String(to)],
  }));
  return { id: 'root', layoutOptions: ELK_LAYOUT_OPTIONS, children, edges };
}

/**
 * Port order per card, following the laid-out left-to-right card positions: the
 * incoming ports of a step follow its parents, and the outgoing anchors of a
 * material follow its consumers. Both orders keep wires from crossing needlessly.
 */
function portOrder(structure: GraphStructure, laidOut: PositionedGraph): PortOrder {
  const xOf = new Map(laidOut.children.map(child => [Number(child.id), child.x]));
  const sortByX = (ids: readonly number[]) => [...ids].sort((a, b) => requiredMapValue(xOf, a) - requiredMapValue(xOf, b) || byId(a, b));
  const inOrder = new Map<number, number[]>();
  const outOrder = new Map<number, number[]>();
  for (const source of structure.ordered) {
    inOrder.set(source.id, sortByX(requiredMapValue(structure.drawableParents, source.id)));
    outOrder.set(source.id, sortByX(requiredMapValue(structure.drawableChildIds, source.id)));
  }
  return { inOrder, outOrder };
}

const sameOrder = (a: ReadonlyMap<number, number[]>, b: ReadonlyMap<number, number[]>) => {
  for (const [id, ids] of a) {
    if (ids.join(',') !== requiredMapValue(b, id).join(',')) return false;
  }
  return true;
};

/** ELK sections as one orthogonal polyline, in canvas coordinates. */
function routedPoints(elkEdge: ElkExtendedEdge, dx: number, dy: number): Point[] {
  const points: Point[] = [];
  for (const section of elkEdge.sections || []) {
    if (!points.length) points.push([section.startPoint.x, section.startPoint.y]);
    for (const bend of section.bendPoints || []) points.push([bend.x, bend.y]);
    points.push([section.endPoint.x, section.endPoint.y]);
  }
  return points.map<Point>(([x, y]) => [x + dx, y + dy]);
}

/**
 * Anchor the routed wire on both of its cards: it leaves the source bottom border
 * at its own anchor and ends on the target top border at its own port, with a
 * final vertical run long enough that the arrowhead never sits on a bend.
 */
function anchorEdge(points: readonly Point[], start: Point, end: Point): Point[] {
  if (!points.length) return [];
  const snapped = points.map<Point>(([x, y]) => [x, y]);
  // The leading run belongs to the source anchor: this is what keeps two wires
  // out of one material apart instead of merging them into a shared trunk.
  const startX = snapped[0][0];
  for (let index = 0; index < snapped.length; index++) {
    if (Math.abs(snapped[index][0] - startX) > 0.01) break;
    snapped[index][0] = start[0];
  }
  snapped[0] = [start[0], start[1]];
  const endX = snapped[snapped.length - 1][0];
  for (let index = snapped.length - 1; index >= 0; index--) {
    if (Math.abs(snapped[index][0] - endX) > 0.01) break;
    snapped[index][0] = end[0];
  }
  snapped[snapped.length - 1] = [end[0], end[1]];
  const last = snapped[snapped.length - 1];
  const bend = snapped[snapped.length - 2];
  if (bend && last[1] - bend[1] < EDGE_APPROACH) {
    const shift = EDGE_APPROACH - (last[1] - bend[1]);
    bend[1] -= shift;
    const beforeBend = snapped[snapped.length - 3];
    if (beforeBend && Math.abs(beforeBend[1] - (bend[1] + shift)) < 0.01) beforeBend[1] -= shift;
  }
  const clean: Point[] = [];
  for (const [x, y] of snapped.map(([px, py]) => [Math.round(px), Math.round(py)])) {
    const previous = clean[clean.length - 1];
    if (previous && previous[0] === x && previous[1] === y) continue;
    const before = clean[clean.length - 2];
    if (before && ((before[0] === previous[0] && previous[0] === x) || (before[1] === previous[1] && previous[1] === y))) {
      clean[clean.length - 1] = [x, y];
      continue;
    }
    clean.push([x, y]);
  }
  return clean;
}

const edgePath = (points: readonly Point[]) => points.map(([x, y], index) => (index ? 'L' : 'M') + ' ' + x + ' ' + y).join(' ');

const same = (a: number, b: number) => Math.abs(a - b) < EPSILON;

/** Axis-aligned segments of a rounded polyline. */
function segmentsOf(points: readonly Point[]) {
  const segments = [];
  for (let index = 1; index < points.length; index++) {
    const [x1, y1] = points[index - 1];
    const [x2, y2] = points[index];
    segments.push({
      index: index - 1, x1, y1, x2, y2,
      horizontal: same(y1, y2),
      vertical: same(x1, x2),
    });
  }
  return segments;
}

/**
 * Orthogonal crossings between two wires, keyed by the index of the edge whose
 * horizontal run has to hop. Every edge is its own wire, including two edges out
 * of one material, so a "connected" fork never exists and every crossing needs
 * the overpass. A crossing inside the clearance of a bend, an anchor or another
 * overpass is skipped so no wire looks broken.
 */
function crossingArcs<Id extends string | number>(edges: readonly GeometryEdge<Id>[]) {
  const horizontal = edges.map(edge => segmentsOf(edge.points).filter(segment => segment.horizontal));
  const vertical = edges.map(edge => segmentsOf(edge.points).filter(segment => segment.vertical));
  const arcs = new Map<number, CrossingArc[]>();
  for (let a = 0; a < edges.length; a++) {
    for (let b = 0; b < edges.length; b++) {
      if (a === b) continue;
      for (const run of horizontal[a]) {
        for (const post of vertical[b]) {
          const x = post.x1;
          const y = run.y1;
          if (x <= Math.min(run.x1, run.x2) + CROSSING_CLEARANCE || x >= Math.max(run.x1, run.x2) - CROSSING_CLEARANCE) continue;
          if (y <= Math.min(post.y1, post.y2) + CROSSING_CLEARANCE || y >= Math.max(post.y1, post.y2) - CROSSING_CLEARANCE) continue;
          const list = arcs.get(a) || [];
          if (list.some(arc => arc.segment === run.index && same(arc.x, x))) continue;
          list.push({ segment: run.index, x, y });
          arcs.set(a, list);
        }
      }
    }
  }
  for (const [index, list] of arcs) {
    const kept: CrossingArc[] = [];
    for (const arc of list) {
      const crowded = kept.some(other => other.segment === arc.segment && Math.abs(other.x - arc.x) < ARC_GAP);
      if (!crowded) kept.push(arc);
    }
    arcs.set(index, kept);
  }
  return arcs;
}

/**
 * Path data for one arrow. The wire is straight everywhere except the hopped
 * runs, where it breaks into a semicircle whose sweep keeps the bump above the
 * line whichever way the run is travelled.
 */
function pathWithArcs(points: readonly Point[], arcs: readonly CrossingArc[]) {
  if (!arcs.length) return edgePath(points);
  let path = 'M ' + points[0][0] + ' ' + points[0][1];
  for (let index = 1; index < points.length; index++) {
    const [x1, y1] = points[index - 1];
    const [x2, y2] = points[index];
    const hopped = arcs
      .filter(arc => arc.segment === index - 1 && same(arc.y, y1))
      .sort((a, b) => Math.abs(a.x - x1) - Math.abs(b.x - x1));
    const forward = x2 > x1;
    for (const arc of hopped) {
      const entry = forward ? arc.x - CROSSING_RADIUS : arc.x + CROSSING_RADIUS;
      const exit = forward ? arc.x + CROSSING_RADIUS : arc.x - CROSSING_RADIUS;
      path += ' L ' + entry + ' ' + y1;
      path += ' A ' + CROSSING_RADIUS + ' ' + CROSSING_RADIUS + ' 0 0 ' + (forward ? 1 : 0) + ' ' + exit + ' ' + y1;
    }
    path += ' L ' + x2 + ' ' + y2;
  }
  return path;
}

// A small landing correction should not look like a routing glitch. At most a
// quarter of the nominal incoming-port pitch can move; half a pitch remains
// between heads even if adjacent entries both move toward one another.
export function straightenNearAlignedEdges<Id extends string | number>(edges: GeometryEdge<Id>[], nodes: ReadonlyMap<Id, GeometryNode<Id>>) {
  const incoming = new Map<Id, GeometryEdge<Id>[]>();
  for (const edge of edges) {
    if (!incoming.has(edge.to)) incoming.set(edge.to, []);
    requiredMapValue(incoming, edge.to).push(edge);
  }
  for (const edge of edges) {
    const target = requiredMapValue(nodes, edge.to), siblings = requiredMapValue(incoming, edge.to);
    const pitch = target.width / (siblings.length + 1);
    const start = edge.points[0], end = edge.points.at(-1);
    if (!end) throw new Error('GRAPH_LAYOUT_EMPTY_ROUTE');
    const x = start[0];
    if (edge.points.length === 2 || Math.abs(x - end[0]) > pitch / 4 || end[1] <= start[1]
      || x <= target.x || x >= target.x + target.width) continue;
    if (siblings.some(other => {
      if (other === edge) return false;
      const end = other.points.at(-1);
      if (!end) throw new Error('GRAPH_LAYOUT_EMPTY_ROUTE');
      return Math.abs(end[0] - x) < pitch / 2;
    })) continue;
    // A long, nearly aligned edge may deliberately go around an intervening card.
    if ([...nodes.values()].some(node => node.id !== edge.from && node.id !== edge.to
      && x > node.x && x < node.x + node.width && node.y < end[1] && node.y + node.height > start[1])) continue;
    // Independent wires must not become an ambiguous shared vertical trunk.
    const sharesRun = edges.some(other => other !== edge && other.points.slice(1).some((point, index) => {
      const previous = other.points[index];
      return previous[0] === x && point[0] === x
        && Math.min(Math.max(previous[1], point[1]), end[1]) > Math.max(Math.min(previous[1], point[1]), start[1]);
    }));
    if (sharesRun) continue;
    edge.points = [[x, start[1]], [x, end[1]]];
  }
}

/**
 * Deterministic card-anchored geometry for the visible construction graph.
 * Async because ELK layouts run in a Worker; the result depends on `sources` and on
 * how tall a product map each card asks for (`schematicHeight`, 0 for none).
 */
export async function buildCloningGraph(sources: readonly LayoutSource[] = [], options: { schematicHeight?: (id: number) => number | null | undefined; startingMaterial?: boolean } = {}): Promise<CloningGraphLayout> {
  const structure = graphStructure(sources);
  if (!structure.ordered.length) return { nodes: [], edges: [], width: 0, height: 0, layerCount: 0 };
  const schematicHeight = options.schematicHeight || (() => 0);
  const bands = new Map(structure.ordered.map(source => [source.id, Math.max(0, schematicHeight(source.id) || 0)]));
  // Rows are laid out at the tallest card so cards in one row keep a common top
  // edge; each card still renders at its own height.
  const layoutHeight = cardHeight(Math.max(0, ...bands.values()));

  // First pass without ports gives the provisional order of parents and
  // consumers per card.
  const probe = await layoutCloningGraph(layoutInput(structure, null, layoutHeight));
  let { inOrder: order, outOrder } = portOrder(structure, probe);
  let laidOut = probe;
  // Port order has to follow the final left-to-right card positions; a second
  // pass with fixed ports keeps chains straight, stops arrows crossing above the
  // card and spreads the source anchors by their consumer. Repeat only if the
  // port order and the new positions disagree.
  for (let attempt = 0; attempt < 3; attempt++) {
    laidOut = await layoutCloningGraph(layoutInput(structure, { inOrder: order, outOrder }, layoutHeight));
    const next = portOrder(structure, laidOut);
    if (sameOrder(order, next.inOrder) && sameOrder(outOrder, next.outOrder)) break;
    order = next.inOrder;
    outOrder = next.outOrder;
  }

  const dx = GRAPH_PADDING - Math.min(...laidOut.children.map(child => child.x));
  const dy = GRAPH_PADDING - Math.min(...laidOut.children.map(child => child.y));
  const positions = new Map(laidOut.children.map(child => [Number(child.id), child]));

  const rows = [...new Set(laidOut.children.map(child => Math.round(child.y + dy)))].sort((a, b) => a - b);
  const layerOfRow = new Map(rows.map((y, index) => [y, index]));
  const nodes = structure.ordered.map(source => {
    const child = requiredMapValue(positions, source.id);
    const x = Math.round(child.x + dx);
    const y = Math.round(child.y + dy);
    const band = requiredMapValue(bands, source.id);
    return {
      id: source.id,
      layer: requiredMapValue(layerOfRow, y),
      x,
      y,
      width: NODE_WIDTH,
      // A card with a product map is taller by exactly its band; a card without
      // one stays compact, so no card reserves space it does not use.
      height: cardHeight(band),
      schematicHeight: band > 0 ? band : 0,
      parentIds: [...requiredMapValue(structure.parentIds, source.id)],
      childIds: [...requiredMapValue(structure.childIds, source.id)],
      isTerminal: requiredMapValue(structure.childIds, source.id).length === 0,
    };
  });
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const edgeByKey = new Map(laidOut.edges.map(edge => [edge.id, edge]));

  const routed = structure.drawable.map(([from, to]) => {
    const child = requiredMapValue(nodeById, to);
    const source = requiredMapValue(nodeById, from);
    const parents = requiredMapValue(order, to);
    const consumers = requiredMapValue(outOrder, from);
    const route = routedPoints(requiredMapValue(edgeByKey, edgeId(from, to)), dx, dy);
    // A step that consumes this material has its own anchor on the source bottom
    // border: two consumers are two independent wires, never one trunk that
    // forks. The layout uses one card height per row, so a shorter card anchors
    // on its real bottom border instead of floating below it.
    const points = anchorEdge(
      route,
      [source.x + portX(consumers.indexOf(to), consumers.length), source.y + source.height],
      [child.x + portX(parents.indexOf(from), parents.length), child.y],
    );
    return { from, to, points };
  });
  straightenNearAlignedEdges(routed, nodeById);
  const arcs = crossingArcs(routed);
  const edges = routed.map((edge, index) => {
    const hopped = arcs.get(index) || [];
    return {
      ...edge,
      crossings: hopped.map(({ x, y }) => ({ x, y })),
      path: pathWithArcs(edge.points, hopped),
    };
  });

  let width = 0;
  let height = 0;
  for (const node of nodes) {
    width = Math.max(width, node.x + node.width);
    height = Math.max(height, node.y + node.height);
  }
  for (const edge of edges) {
    for (const [x, y] of edge.points) {
      width = Math.max(width, x);
      height = Math.max(height, y);
    }
  }
  // The ghost entry is layout geometry, not a material. Placing it beyond every
  // routed wire keeps the root-row action clear without adding a fake graph node.
  if (options.startingMaterial === false) return { nodes, edges, width: width + GRAPH_PADDING, height: height + 40, layerCount: rows.length };
  const startingMaterialSlot = { x: width + NODE_GAP_X, y: GRAPH_PADDING, width: NODE_WIDTH, height: NODE_HEIGHT };
  return { nodes, edges, startingMaterialSlot, width: startingMaterialSlot.x + NODE_WIDTH + GRAPH_PADDING,
    height: height + 40, layerCount: rows.length };
}

/** Scale that shows the whole graph when the user explicitly asks to fit. */
export function fitScale(viewportWidth: number, viewportHeight: number, graphWidth: number, graphHeight: number, minScale = MIN_FIT_SCALE) {
  if (!(viewportWidth > 0) || !(viewportHeight > 0) || !(graphWidth > 0) || !(graphHeight > 0)) return 1;
  return Math.min(1, Math.max(minScale, Math.min(viewportWidth / graphWidth, viewportHeight / graphHeight)));
}

export function clampZoom(scale: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}
