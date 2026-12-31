import type { Metrics } from './types.ts';

/** The interactive and printed map counts use the same SVG capsule; only menus add a chevron. */
export const mapCountBadge = {
  frame: { fill: '#edf3f8', stroke: '#bac9d8', strokeWidth: 1 },
  ink: '#37536d', padding: 5, gap: 4,
} as const;

export const annotationLabelLanes = 4;
const gap = 6;

export function annotationDisclosureSize({ fontSize, fontFamily, textWidth }: Metrics, count: number) {
  return {
    // Match the shared chip: 1em chevron, 3px gap, 10px padding and 2px border.
    width: Math.ceil(textWidth('+' + count, fontFamily, fontSize) + fontSize + 15),
    height: Math.ceil(fontSize * 1.3 + 2)
  };
}

type LabelFootprint = { left: number; width: number; priority?: number };
export type LabelBucket<Item> = { lane: number; left: number; right: number; items: [Item, ...Item[]] };

/** The lanes contain disjoint, sorted intervals. Skip the intervals too far left to collide. */
function firstConflict<Item>(lane: LabelBucket<Item>[], left: number) {
  let low = 0, high = lane.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (lane[middle].right + gap <= left) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Four local collision lanes; overflow attaches to an actual conflict, preferring same-priority buckets. */
export function foldAnnotationLabels<Item extends LabelFootprint>(items: Item[], nudge?: { width: number; limit: number; lanes?: number }) {
  const lanes: LabelBucket<Item>[][] = Array.from({ length: nudge?.lanes ?? annotationLabelLanes }, () => []);
  const buckets: LabelBucket<Item>[] = [];
  const ordered = [...items].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.left - b.left);
  for (const item of ordered) {
    let placed = false;
    const anchorLeft = nudge ? Math.max(0, Math.min(item.left, nudge.width - item.width)) : item.left;
    const itemPriority = item.priority ?? 0;
    let closestSame: LabelBucket<Item> | undefined;
    let closestAny: LabelBucket<Item> | undefined;
    for (const [lane, occupied] of lanes.entries()) {
      const start = firstConflict(occupied, anchorLeft);
      const candidates = [item.left];
      if (nudge) for (let i = firstConflict(occupied, item.left - nudge.limit); i < occupied.length; i++) {
        const bucket = occupied[i];
        if (bucket.left - item.width - gap > item.left + nudge.limit) break;
        candidates.push(bucket.right + gap, bucket.left - item.width - gap);
      }
      for (const x of candidates) {
        const left = nudge ? Math.max(0, Math.min(x, nudge.width - item.width)) : x;
        if (nudge && Math.abs(left - item.left) > nudge.limit) continue;
        const right = left + item.width;
        const index = firstConflict(occupied, left);
        if (index < occupied.length && right + gap > occupied[index].left) continue;
        const bucket: LabelBucket<Item> = { lane, left, right, items: [item] };
        occupied.splice(index, 0, bucket);
        buckets.push(bucket);
        placed = true;
        break;
      }
      if (placed) break;
      for (let i = start; i < occupied.length && occupied[i].left < anchorLeft + item.width + gap; i++) {
        const bucket = occupied[i];
        if (!closestAny || Math.abs(bucket.left - anchorLeft) < Math.abs(closestAny.left - anchorLeft)) closestAny = bucket;
        if ((bucket.items[0].priority ?? 0) === itemPriority
          && (!closestSame || Math.abs(bucket.left - anchorLeft) < Math.abs(closestSame.left - anchorLeft))) closestSame = bucket;
      }
    }
    if (!placed) {
      const target = closestSame ?? closestAny;
      if (!target) throw new Error('Unplaced label without a conflicting bucket');
      target.items.push(item);
    }
  }
  return buckets;
}
