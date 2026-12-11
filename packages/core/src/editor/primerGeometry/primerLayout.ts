import getYOffset from './getYOffset.ts';
import { primerRectangleOutline, primerWingMetrics } from './primerOutline.ts';
import { visiblePrimerRun } from './primerRunVisibility.ts';
import type { getPrimerGlyphMetrics } from './primerGlyphMetrics.ts';
import type { FitPrimerLabel, MeasureText, Point, PositionedPrimerColumn, PositionedPrimerLabel, PositionedRunColumn, PrimerArrow, PrimerIntervalIndex, PrimerLabel, PrimerRun, Rectangle } from './types.ts';

export interface PrimerGlyphInput {
  runs: PrimerRun[];
  baseColumns: PositionedPrimerColumn[];
  bodyWidth: number;
  rowOffset: number;
  minX: number;
  maxX: number;
  labelMinX?: number;
  labelMaxX?: number;
  charWidth: number;
  charGlyphWidth: number;
  measureText: MeasureText;
  metrics: ReturnType<typeof getPrimerGlyphMetrics>;
  forward: boolean;
  iTree: PrimerIntervalIndex;
  physicalLength: number;
  fitLabel?: FitPrimerLabel;
  rowEnd: number;
  bodyOffset?: number;
  hasBody?: boolean;
  bodyGaps?: { x: number }[];
}
interface Connector { width: number; points: Point[]; bands: Rectangle[] }
type RunBox = PrimerRun & {
  index: number; terminal: boolean;
  start: number; left: number; right: number; level: number; side: number; top: number; bottom: number;
  glyphs: PositionedRunColumn[];
  ellipses: ReturnType<typeof visiblePrimerRun>['ellipses'];
  connectors: Connector[];
};

// Layout only: input columns and physical indices are never changed here.
// Distances are measured outwards from the body, then projected onto either strand.
export function layoutPrimerGlyphs({ runs, baseColumns, bodyWidth, rowOffset, minX, maxX, labelMinX=minX, labelMaxX=maxX,
  charWidth, charGlyphWidth, measureText, metrics, forward, iTree, physicalLength, fitLabel, rowEnd, bodyOffset = 0, hasBody = true,
  bodyGaps = baseColumns.filter(column => column.primer_index === null) }: PrimerGlyphInput) {
  const { insertHeight, levelStep, padding } = metrics;
  const bodyHeight = metrics.bodyHeight;
  const neckWidth = Math.max(6, metrics.fontSize * 0.45);
  const viewportLeft = minX * charWidth, viewportRight = maxX * charWidth;
  const clipRect = (rect: Rectangle) => {
    const x = Math.max(viewportLeft, rect.x), right = Math.min(viewportRight, rect.x + rect.width);
    return { ...rect, x, width: Math.max(0, right - x) };
  };
  const minimumJunctionWidth = 6;
  const clearance = 2;
  // Classify from the full physical oligo, never from a row/origin fragment.
  const indexed = runs.map((run, index) => {
    const terminalEnd: PrimerRun['terminalEnd'] = run.terminalEnd || (run.columns.some(column => column.primer_index === 0) ? 'five'
      : run.columns.some(column => column.primer_index === physicalLength - 1) ? 'three' : null);
    return { ...run, index, terminalEnd, terminal: !!terminalEnd };
  });
  const glyphOffset = Math.ceil(metrics.fontSize * 1.2) + clearance;
  const boxes: RunBox[] = [];
  const internals = indexed.filter(run => !run.terminal).sort((a, b) => a.columns.length - b.columns.length);
  const terminals = indexed.filter(run => run.terminal);
  for (const run of [...internals, ...terminals]) {
    const side = (run.terminalEnd === 'five' ? -1 : 1) * (forward ? 1 : -1);
    const fixed = run.columns.findIndex(column => column.x !== undefined);
    const fixedX = run.columns[fixed]?.x;
    let start;
    if (fixedX !== undefined) start = fixedX / charWidth - fixed;
    else if (run.terminal) {
      // Unpositioned tails start at their own chain end, not beyond unrelated branches.
      const edge = run.anchor * charWidth;
      start = side < 0 ? (edge - padding + 3) / charWidth - run.columns.length
        : (edge + padding - 3) / charWidth;
    } else {
      const gap = run.gap;
      if (!gap) throw new TypeError();
      start = gap.center - run.columns.length / 2;
    }
    const display = visiblePrimerRun(run.columns.map((column, index) => ({ ...column, x: column.x ?? (start + index) * charWidth })),
      { left: viewportLeft, right: viewportRight, charWidth, padding });
    const { glyphs, ellipses, left, right } = display;
    let level = getYOffset(iTree, (left - clearance) / charWidth + rowOffset, (right + clearance) / charWidth + rowOffset);
    const occupied = iTree.search((left - clearance) / charWidth + rowOffset, (right + clearance) / charWidth + rowOffset);
    if (!run.terminal) {
      // Shorter overlapping words stay nearer; independent branches may share a layer.
      level = Math.max(level, ...occupied.filter(item => item.length !== undefined && item.length < run.columns.length).map(item => item.yOffset + 1));
      while (occupied.some(item => item.yOffset === level)) level++;
    }
    iTree.insert((left - clearance) / charWidth + rowOffset, (right + clearance) / charWidth + rowOffset, { yOffset: level, length: run.columns.length });
    const top = run.gap?.span === 0 ? 4 + level * levelStep : glyphOffset - insertHeight + level * levelStep;
    boxes.push({ ...run, start, left, right, level, glyphs, ellipses, side,
      top, bottom: top + insertHeight, connectors: [] });
  }
  const visiblePhysical = [...baseColumns, ...boxes.flatMap(box => box.glyphs)].filter((column): column is PositionedRunColumn => column.primer_index != null);
  const endpoint = visiblePhysical.find(column => column.primer_index === physicalLength - 1);
  const endpointRun = endpoint && boxes.find(box => box.glyphs.includes(endpoint));
  const { rise, reach } = primerWingMetrics(metrics.fontSize);
  const wingFits = (face: number) => forward ? face - reach >= viewportLeft && face <= viewportRight
    : face >= viewportLeft && face + reach <= viewportRight;
  const face = endpointRun ? forward ? endpointRun.right : endpointRun.left : endpoint && (forward
    ? Math.min(viewportRight, endpoint.x + charWidth + padding) : Math.max(viewportLeft, endpoint.x - padding));
  const wing = endpoint && face !== undefined && wingFits(face) && { left: forward ? face - reach : face, right: forward ? face : face + reach,
    top: endpointRun ? endpointRun.bottom : 0, bottom: (endpointRun ? endpointRun.bottom : 0) + rise };
  const sourceXs = (box: RunBox) => box.gap && box.gap.span > 0
    ? [box.gap.left * charWidth, box.gap.right * charWidth] : [box.anchor * charWidth];
  const anchors = boxes.flatMap(sourceXs);
  const portsFor = (box: RunBox) => sourceXs(box).map((sourceX, index) => {
    let entryX;
    if (box.terminal) entryX = box.side < 0 ? box.right - 3 : box.left + 3;
    else {
      const gap = box.gap;
      if (!gap) throw new TypeError();
      entryX = gap.span === 0 ? (box.left + box.right) / 2 : index === 0 ? box.left + padding : box.right - padding;
    }
    const nearest = Math.min(Infinity, ...anchors.filter(x => Math.abs(x - sourceX) > 1e-6).map(x => Math.abs(x - sourceX)));
    return { sourceX, entryX, width: Math.min(bodyHeight, Math.max(minimumJunctionWidth, nearest - clearance * 2)) };
  });
  const isDirectStep = (box: RunBox) => box.terminal && box.top < 0 && box.bottom > -bodyHeight && box.left < bodyOffset + bodyWidth + padding && box.right > bodyOffset - padding;
  const usesCommonStrip = (box: RunBox) => box.gap != null && box.gap.span > 0 && box.top > 0 && portsFor(box).some(port => port.width < bodyHeight);
  const landingBounds = (box: RunBox) => {
    if (!hasBody || isDirectStep(box)) return box;
    if (usesCommonStrip(box)) return { ...box, left: Math.min(box.left, (box.left + box.right - bodyHeight) / 2),
      right: Math.max(box.right, (box.left + box.right + bodyHeight) / 2) };
    const ports = portsFor(box);
    return { ...box, left: Math.min(box.left, ...ports.map(port => port.entryX - port.width / 2)),
      right: Math.max(box.right, ...ports.map(port => port.entryX + port.width / 2)) };
  };
  const overlaps = (a: { left: number; right: number; top: number; bottom: number }, b: { left: number; right: number; top: number; bottom: number }) => a.left < b.right + clearance && a.right > b.left - clearance && a.top < b.bottom + clearance && a.bottom > b.top - clearance;
  // Reserve the full landing strip, not just the word: a short word's port can
  // project beyond its box and otherwise leave the routing target inside the wing.
  for (const box of boxes.filter(box => box !== endpointRun).sort((a, b) => a.top - b.top)) {
    if (!wing || !overlaps(landingBounds(box), wing)) continue;
    do {
      box.level++; box.top += levelStep; box.bottom += levelStep;
    } while (overlaps(landingBounds(box), wing) || boxes.some(other => other !== box && overlaps(landingBounds(box), other)));
  }
  const obstaclesFor = (box: RunBox, width: number) => [...boxes.filter(other => other !== box), ...(wing && box !== endpointRun ? [wing] : [])].map(other => ({
    x: other.left - width / 2 - clearance, y: Math.max(0, other.top) - insertHeight / 2 - (other.top > 0 ? clearance : 0),
    width: other.right - other.left + width + clearance * 2, bottom: other.bottom + insertHeight / 2 + clearance }));
  const stripBands = (points: Point[], width: number) => points.slice(1).map(([x, y], i) => {
    const [previousX, previousY] = points[i];
    return { x: Math.min(x, previousX) - width / 2, y: Math.min(y, previousY) - insertHeight / 2,
      width: Math.abs(x - previousX) + width, height: Math.abs(y - previousY) + insertHeight };
  });
  const corridors: Rectangle[] = [], necks: Rectangle[] = [];
  for (const box of boxes) {
    const centre = box.top + insertHeight / 2, middleX = (box.left + box.right) / 2;
    if (box.gap?.span === 0) {
      // A zero-span insertion has a narrow, two-sided domain, not a painted line.
      const width = neckWidth;
      const obstacles = boxes.filter(other => other !== box).map(other => ({
        x: other.left - width / 2 - clearance, y: Math.max(0, other.top - clearance),
        width: other.right - other.left + width + clearance * 2, bottom: other.bottom + clearance
      }));
      const points = routeSteppedBand([box.anchor * charWidth, 0], [middleX, box.top], obstacles);
      const bands = points.slice(1).map(([x, y], index) => {
        const [previousX, previousY] = points[index];
        return x === previousX
          ? { x: x - width / 2, y: Math.min(y, previousY), width, height: Math.abs(y - previousY) }
          : { x: Math.min(x, previousX), y: y - width / 2, width: Math.abs(x - previousX), height: width };
      });
      necks.push(...bands);
      box.connectors = [{ width, points, bands }];
      continue;
    }
    // Two real close flank contacts do not require two long narrow tubes. Their
    // common remote segment is full thickness; only the near-DNA seam tapers.
    const commonPoints = hasBody && usesCommonStrip(box) ? routeSteppedBand([middleX, -bodyHeight / 2], [middleX, centre], obstaclesFor(box, bodyHeight)) : null;
    const commonBands = commonPoints && stripBands(commonPoints, bodyHeight).map(rect => {
      const bottom = rect.y + rect.height, y = Math.max(clearance, rect.y);
      return { ...rect, y, height: Math.max(0, bottom - y) };
    }).filter(rect => rect.height > 0);
    const foot = commonBands?.find(rect => rect.y === clearance);
    box.connectors = portsFor(box).map(({ sourceX, entryX, width }, index): Connector => {
      const directStep = isDirectStep(box);
      if (commonPoints) {
        if (!commonBands || !foot) throw new TypeError();
        const neckX = Math.max(foot.x + width / 2, Math.min(sourceX, foot.x + foot.width - width / 2));
        const joint = { x: sourceX - width / 2, y: -bodyHeight, width, height: bodyHeight + clearance * 2 };
        const seam = { x: Math.min(sourceX, neckX) - width / 2, y: clearance,
          width: Math.abs(neckX - sourceX) + width, height: clearance };
        const bands = [joint, seam, ...(index === 0 ? commonBands : [])];
        corridors.push(...bands);
        return { width, bands, points: [[sourceX, -bodyHeight / 2], [sourceX, clearance], [neckX, clearance], [foot.x + foot.width / 2, clearance],
          ...commonPoints.filter(point => point[1] > clearance), [entryX, centre]] };
      }
      const obstacles = obstaclesFor(box, width);
      const points: Point[] = hasBody && !directStep ? routeSteppedBand([sourceX, -bodyHeight / 2], [entryX, centre], obstacles)
        : [[sourceX, -bodyHeight / 2], [sourceX, centre], [entryX, centre]];
      const bands = hasBody && !directStep ? stripBands(points, width) : [];
      corridors.push(...bands);
      return { points, width, bands };
    });
  }
  const depth = Math.max(0, ...boxes.map(box => box.bottom), ...corridors.map(rect => rect.y + rect.height));
  const bodyTop = forward ? 0 : -depth;
  const toY = (distance: number) => forward ? -distance : bodyTop + bodyHeight + distance;
  const projectBand = (rect: Rectangle) => ({ ...rect, y: forward ? toY(rect.y + rect.height) : toY(rect.y) });
  const placedRuns = boxes.sort((a, b) => a.index - b.index).map(box => ({ ...box, x: box.left,
    y: forward ? toY(box.bottom) : toY(box.top), width: box.right - box.left, height: insertHeight,
    connectors: box.connectors.map(connector => ({ ...connector, bands: connector.bands.map(projectBand).map(clipRect).filter(rect => rect.width > 0), points: connector.points.map(([x, distance]): Point => [x, toY(distance)]) })) }));
  const body = { x: bodyOffset - padding, y: bodyTop, width: bodyWidth + 2 * padding, height: bodyHeight };
  const paintedCorridors = corridors.map(projectBand).map(clipRect).filter(rect => rect.width > 0);
  const paintedNecks = necks.map(projectBand).map(clipRect).filter(rect => rect.width > 0 && rect.height > 0);
  // The physical primer is one full-thickness strip. True positive gaps keep
  // their two real flank contacts and the word on its vertically offset strip.
  const letterXs = [...new Set(baseColumns.filter(column => column.primer_index !== null && column.displayBase !== '&').map(column => column.x))].sort((a, b) => a - b);
  const bodyBlocks: Rectangle[] = [];
  for (const x of letterXs) {
    const last = bodyBlocks.at(-1);
    if (last && x <= last.x + last.width - padding) last.width = x + charWidth + padding - last.x;
    else bodyBlocks.push({ x: x - padding, y: body.y, width: charWidth + 2 * padding, height: body.height });
  }
  const paintedBodyBlocks = bodyBlocks.map(clipRect).filter(rect => rect.width > 0);
  const bindingBand = { ...body };
  const separations = placedRuns.flatMap(run => {
    const gap = run.gap;
    return gap && gap.span > 0 ? [[gap.left * charWidth, gap.right * charWidth]] : [];
  });
  const split = (rect: Rectangle, cuts = separations) => cuts.reduce((parts, [left, right]) => parts.flatMap(part => {
    const end = part.x + part.width;
    if (right <= part.x || left >= end) return [part];
    return [...(left > part.x ? [{ ...part, width: left - part.x }] : []), ...(right < end ? [{ ...part, x: right, width: end - right }] : [])];
  }), [rect]);
  const bindingBands = hasBody ? split(bindingBand).map(clipRect).filter(rect => rect.width > 0) : [];
  // Only the row containing the real physical 3′ end gets the direction wing.
  // Continuation caps are removed from the stroke, never from the hit domain.
  const placedEndpointRun = endpointRun && placedRuns.find(run => run.index === endpointRun.index);
  const endpointBox = placedEndpointRun || endpoint && paintedBodyBlocks.find(block => endpoint.x >= block.x && endpoint.x + charWidth <= block.x + block.width);
  const direction = forward ? 1 : -1;
  const arrowCandidate: PrimerArrow | null = endpointBox && endpoint ? { direction, face: direction > 0 ? endpointBox.x + endpointBox.width : endpointBox.x,
    y: direction > 0 ? endpointBox.y : endpointBox.y + endpointBox.height, height: endpointBox.height, fontSize: metrics.fontSize, owner: endpointBox, terminal: endpoint.primer_index === physicalLength - 1 } : null;
  // A clipped one-cell fragment may lack room for a full-size wing. Do not
  // move real template glyphs or let a decorative wing widen the sequence row.
  const arrow: PrimerArrow | null = arrowCandidate && wingFits(arrowCandidate.face) ? arrowCandidate : null;
  const rectangles = [...(hasBody ? [...bindingBands, ...paintedBodyBlocks] : []), ...placedRuns, ...paintedCorridors, ...paintedNecks];
  const notch = (x: number, width: number, notchDepth = padding) => clipRect({ x, width, height: notchDepth,
    y: forward ? body.y + body.height - notchDepth : body.y });
  const inlineLetters = new Map(baseColumns.filter(column => column.primer_index !== null && column.displayBase !== "&")
    .map(column => [Math.round(column.x / charWidth), column.displayBase]));
  const inset = (charWidth - charGlyphWidth) / 2;
  // A deep gap keeps the same thin channel as a zero-span neck. Only immediate
  // neighbours can meet its fixed vertical borders; do not move those letters.
  const notches = bodyGaps.map(column => {
    const index = Math.round(column.x / charWidth), left = inlineLetters.get(index - 1), right = inlineLetters.get(index + 1);
    const meetsLeft = left && inset + measureText(left, metrics.fontFamily, metrics.fontSize) + 1 > charWidth;
    const meetsRight = right && inset < 1;
    const depth = meetsLeft || meetsRight ? padding : Math.max(0, bodyHeight - neckWidth);
    return notch(column.x, charWidth, depth);
  });
  for (const run of placedRuns.filter(run => run.gap?.span === 0)) {
    const width = run.connectors[0].width;
    notches.push(notch(run.anchor * charWidth - width / 2, width));
  }
  const hasEnd = (index: number) => visiblePhysical.some(column => column.primer_index === index);
  const openFaces = [
    ...(!hasEnd(forward ? 0 : physicalLength - 1) ? [viewportLeft, -rowOffset * charWidth - padding] : []),
    ...(!hasEnd(forward ? physicalLength - 1 : 0) ? [viewportRight, rowEnd * charWidth + padding] : [])
  ];
  const { outline, strokeOutline } = primerRectangleOutline(rectangles, arrow, { openFaces, notches });
  const paintRectangles = rectangles;
  const shapeLeft = Math.max(viewportLeft, Math.min(...paintRectangles.map(rect => rect.x), ...(arrow?.bounds ? [arrow.bounds.x] : [])));
  const shapeRight = Math.min(viewportRight, Math.max(...paintRectangles.map(rect => rect.x + rect.width), ...(arrow?.bounds ? [arrow.bounds.x + arrow.bounds.width] : [])));
  const glyphTop = Math.min(body.y, ...placedRuns.map(run => run.y), ...paintedCorridors.map(rect => rect.y));
  const glyphBottom = Math.max(body.y + body.height, ...placedRuns.map(run => run.y + run.height), ...paintedCorridors.map(rect => rect.y + rect.height));
  const { label, bounds } = layoutPrimerLabel({ fitLabel, leftEdge: shapeLeft, rightEdge: shapeRight, top: glyphTop, bottom: glyphBottom,
    arrow, forward, minX:labelMinX, maxX:labelMaxX, charWidth });
  const extraHeight = bounds.height - 2 - bodyHeight;
  return { body, bodyBlocks: paintedBodyBlocks, bindingBands, separations, runs: placedRuns, outline, strokeOutline, necks: paintedNecks, arrow, label, extraHeight, bounds,
    paintRects: primerPaintRects(paintRectangles, arrow, label) };
}

// Keep disconnected strips and the name separate: their envelope contains usable empty space.
export type PrimerGlyphGeometry = ReturnType<typeof layoutPrimerGlyphs>;

export function primerPaintRects(rectangles: Rectangle[], arrow: PrimerArrow | null, label: PositionedPrimerLabel | null | undefined) {
  return [...rectangles, ...(arrow?.bounds ? [arrow.bounds] : []),
    ...(label ? [{ x: label.x, y: label.y - label.height / 2, width: label.width, height: label.height }] : [])]
    .filter(rect => rect.width > 0 && rect.height > 0)
    .map(rect => ({ x: rect.x - 1, y: rect.y - 1, width: rect.width + 2, height: rect.height + 2 }));
}

// One measured line for names and statuses; full text remains in the SVG title.
export function fitPrimerText(text: string, available: number, fontFamily: string, fontSize: number, measureText: MeasureText) {
  const measure = (value: string) => measureText(value, fontFamily, fontSize);
  if (measure(text) <= available) return { text, width: measure(text) };
  if (measure("…") > available) return { text: "", width: 0 };
  let low = 0, high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (measure(text.slice(0, middle) + "…") <= available) low = middle;
    else high = middle - 1;
  }
  const visible = text.slice(0, low) + "…";
  return { text: visible, width: measure(visible) };
}

/** Keep names within their row without clipping the physical oligo. */
export function layoutPrimerLabelHorizontal({fitLabel,leftEdge,rightEdge,minX,maxX,charWidth}:{fitLabel?:FitPrimerLabel;leftEdge:number;rightEdge:number;minX:number;maxX:number;charWidth:number}):(PrimerLabel&{x:number})|null|undefined {
  const label=fitLabel?.(Math.max(0,(maxX-minX)*charWidth-2));
  return label&&{...label,x:Math.max(minX*charWidth+1,Math.min((leftEdge+rightEdge-label.width)/2,maxX*charWidth-1-label.width))};
}

// The same wing/header placement is used for structured glyphs and honest range-only states.
export function layoutPrimerLabel({ fitLabel, leftEdge, rightEdge, top, bottom, arrow, forward, minX, maxX, charWidth }: { fitLabel?: FitPrimerLabel; leftEdge: number; rightEdge: number; top: number; bottom: number; arrow: PrimerArrow | null; forward: boolean; minX: number; maxX: number; charWidth: number }) {
  const shapeTop = Math.min(top, ...(arrow?.bounds ? [arrow.bounds.y] : []));
  const shapeBottom = Math.max(bottom, ...(arrow?.bounds ? [arrow.bounds.y + arrow.bounds.height] : []));
  const horizontal = layoutPrimerLabelHorizontal({fitLabel,leftEdge,rightEdge,minX,maxX,charWidth});
  const label = horizontal && {...horizontal,y:forward?top-4-horizontal.height/2:bottom+4+horizontal.height/2};
  const hitsWing = (label: PositionedPrimerLabel | null | undefined) => label && arrow?.bounds && label.x < arrow.bounds.x + arrow.bounds.width && label.x + label.width > arrow.bounds.x &&
    label.y - label.height / 2 < arrow.bounds.y + arrow.bounds.height && label.y + label.height / 2 > arrow.bounds.y;
  if (label && hitsWing(label)) {
    label.y = forward ? shapeTop - 4 - label.height / 2 : shapeBottom + 4 + label.height / 2;
  }
  const left = Math.min(leftEdge, ...(label ? [label.x] : []));
  const right = Math.max(rightEdge, ...(label ? [label.x + label.width] : []));
  const boundTop = Math.min(shapeTop, ...(label ? [label.y - label.height / 2] : []));
  const boundBottom = Math.max(shapeBottom, ...(label ? [label.y + label.height / 2] : []));
  return { label, bounds: { x: left - 1, y: boundTop - 1, width: right - left + 2, height: boundBottom - boundTop + 2 } };
}
// Route the existing stepped bands or a solid zero-gap neck around word interiors.
// Width is applied by the caller; biological anchors are never relocated.
interface Obstacle { x: number; y: number; width: number; bottom: number }
interface RouteNode { x: number; y: number; direction: string; cost: number; points: Point[] }
function routeSteppedBand(start: Point, end: Point, obstacles: Obstacle[]): Point[] {
  const xs = [...new Set([start[0], end[0], ...obstacles.flatMap(r => [r.x, r.x + r.width])])].sort((a, b) => a - b);
  const ys = [...new Set([start[1], end[1], ...obstacles.flatMap(r => [r.y, r.bottom]).filter(y => y >= start[1])])].sort((a, b) => a - b);
  const clear = (a: Point, b: Point) => !obstacles.some(r => a[0] === b[0]
    ? a[0] > r.x && a[0] < r.x + r.width && Math.max(a[1], b[1]) > r.y && Math.min(a[1], b[1]) < r.bottom
    : a[1] > r.y && a[1] < r.bottom && Math.max(a[0], b[0]) > r.x && Math.min(a[0], b[0]) < r.x + r.width);
  const pending: RouteNode[] = [{ x: xs.indexOf(start[0]), y: ys.indexOf(start[1]), direction: '', cost: 0, points: [start] }], costs = new Map<string, number>();
  while (pending.length) {
    let best = 0;
    const score = (node: RouteNode) => node.cost + Math.abs(xs[node.x] - end[0]) + Math.abs(ys[node.y] - end[1]);
    for (let i = 1; i < pending.length; i++) if (score(pending[i]) < score(pending[best])) best = i;
    const node = pending.splice(best, 1)[0], point: Point = [xs[node.x], ys[node.y]];
    if (point[0] === end[0] && point[1] === end[1]) return node.points.filter((p, i, points) => i === 0 || i === points.length - 1 ||
      (p[0] - points[i - 1][0]) * (points[i + 1][1] - p[1]) !== (p[1] - points[i - 1][1]) * (points[i + 1][0] - p[0]));
    for (const [dx, dy, direction] of [[-1, 0, 'x'], [1, 0, 'x'], [0, -1, 'y'], [0, 1, 'y']] as const) {
      const x = node.x + dx, y = node.y + dy;
      if (x < 0 || y < 0 || x >= xs.length || y >= ys.length) continue;
      const next: Point = [xs[x], ys[y]];
      if (!clear(point, next)) continue;
      const cost = node.cost + Math.abs(next[0] - point[0]) + Math.abs(next[1] - point[1]) + (node.direction && node.direction !== direction ? 2 : 0);
      const key = x + ',' + y + ',' + direction;
      if (cost >= (costs.get(key) ?? Infinity)) continue;
      costs.set(key, cost); pending.push({ x, y, direction, cost, points: [...node.points, next] });
    }
  }
  throw new Error('Primer stepped strip has no clear route around another word');
}
