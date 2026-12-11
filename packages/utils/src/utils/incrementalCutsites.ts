import type { MatcherCutsite, MatcherEnzyme } from './cutSequenceByRestrictionEnzyme.ts';
import cutSequenceByRestrictionEnzyme from '@molbench/utils/cutSequenceByRestrictionEnzyme';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';

// A replacement is one half-open splice. Equal runs may admit several equally
// valid splices; any such splice describes exactly the same resulting DNA.
export function sequenceSplice(before: string, after: string) {
  let start = 0, end = before.length, nextEnd = after.length;
  while (start < end && start < nextEnd && before[start] === after[start]) start++;
  while (end > start && nextEnd > start && before[end - 1] === after[nextEnd - 1]) { end--; nextEnd--; }
  return { start, deleteCount: end - start, insert: after.slice(start, nextEnd) };
}

export function radius(enzyme: MatcherEnzyme) {
  return enzyme.site.length + Math.max(0, ...(['topSnipOffset', 'bottomSnipOffset', 'usForward', 'usReverse'] as const)
    .map(key => Math.abs(enzyme[key] || 0)));
}

export function windows(size: number, start: number, count: number, span: number, circular: boolean): number[][] {
  const ranges = [[start - span, start + count + span + 1]];
  // Split the same local neighborhood at the circular origin.
  if (circular && start - span < 0) ranges.push([size + start - span, size]);
  if (circular && start + count + span + 1 > size) ranges.push([0, start + count + span + 1 - size]);
  return ranges.map(([a, b]) => [Math.max(0, a), Math.min(size, b)])
    .filter(([a, b]) => a < b).sort((a, b) => a[0] - b[0])
    .reduce<number[][]>((merged, range) => {
      const last = merged.at(-1);
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push(range);
      return merged;
    }, []);
}
const contains = (ranges: readonly (readonly number[])[], position: number) => ranges.some(([a, b]) => a <= position && position < b);
const pointKeys = ['start', 'end', 'topSnipPosition', 'bottomSnipPosition', 'upstreamTopSnip', 'upstreamBottomSnip'] as const;
// Keep matcher geometry in one fixed object shape. Spreading then dynamically
// rewriting every point turns thousands of retained sites into expensive copies.
const samePosition = <Value extends number | null>(value: Value) => value;
export function copyCutsite(site: MatcherCutsite, move: { (value: number): number; (value: null): null; (value: number | null): number | null } = samePosition): MatcherCutsite {
  return {
    id: site.id, start: move(site.start), end: move(site.end),
    topSnipPosition: move(site.topSnipPosition), bottomSnipPosition: move(site.bottomSnipPosition),
    topSnipBeforeBottom: site.topSnipBeforeBottom, overhangBps: site.overhangBps, overhangSize: site.overhangSize,
    upstreamTopBeforeBottom: site.upstreamTopBeforeBottom, upstreamTopSnip: move(site.upstreamTopSnip),
    annotationTypePlural: site.annotationTypePlural, upstreamBottomSnip: move(site.upstreamBottomSnip),
    recognitionSiteRange: { start: move(site.recognitionSiteRange.start), end: move(site.recognitionSiteRange.end) },
    forward: site.forward, name: site.name, restrictionEnzyme: site.restrictionEnzyme
  };
}
function shifted(site: MatcherCutsite, splice: ReturnType<typeof sequenceSplice>) {
  const delta = splice.insert.length - splice.deleteCount;
  function move(value: number): number;
  function move(value: null): null;
  function move(value: number | null): number | null;
  function move(value: number | null) {
    return value == null || value < splice.start + splice.deleteCount ? value : value + delta;
  }
  if (!delta || (site.recognitionSiteRange.start < splice.start + splice.deleteCount
    && site.recognitionSiteRange.end < splice.start + splice.deleteCount
    && pointKeys.every(key => site[key] == null || site[key] < splice.start + splice.deleteCount))) return site;
  const copy = copyCutsite(site, move);
  // Selector-owned display metadata remains valid unless the enzyme count/colors
  // change. Carry it with the shifted geometry rather than copying again later.
  if (site.annotationType === "cutsite") {
    copy.numberOfSites = site.numberOfSites;
    copy.annotationType = site.annotationType;
    copy.labelColor = site.labelColor;
    copy.labelClassname = site.labelClassname;
  }
  return copy;
}

// Full and incremental computations share the exact mature matcher. Local scans
// constrain only recognition starts, never cut context or overhang extraction.
export function calculateEnzymeSites(sequence: string, circular: boolean, enzymes: readonly MatcherEnzyme[], previous?: { sequence: string; sites: Record<string, MatcherCutsite[]> }, splice?: ReturnType<typeof sequenceSplice>): Record<string, MatcherCutsite[]> {
  const reverseSequence = getReverseComplementSequenceString(sequence);
  const context = { reverseSequence, forwardSubject: sequence + sequence, reverseSubject: reverseSequence + reverseSequence };
  // RC and origin rotation are whole-template transforms, not local edits.
  if (previous && sequence !== previous.sequence && sequence.length === previous.sequence.length
    && (reverseSequence === previous.sequence || (previous.sequence + previous.sequence).includes(sequence))) splice = undefined;
  return Object.fromEntries(enzymes.map(enzyme => {
    const oldSites = previous?.sites[enzyme.name] || [];
    const span = radius(enzyme);
    if (!previous || !splice || !previous.sites[enzyme.name]) return [enzyme.name, cutSequenceByRestrictionEnzyme(sequence, circular, enzyme, context)];
    const oldSize = previous.sequence.length;
    const oldForward = windows(oldSize, splice.start, splice.deleteCount, span, circular);
    const oldReverse = windows(oldSize, oldSize - splice.start - splice.deleteCount, splice.deleteCount, span, circular);
    const forward = windows(sequence.length, splice.start, splice.insert.length, span, circular);
    const reverse = windows(sequence.length, sequence.length - splice.start - splice.insert.length, splice.insert.length, span, circular);
    if (forward.reduce((sum, [a, b]) => sum + b - a, 0) >= sequence.length) {
      return [enzyme.name, cutSequenceByRestrictionEnzyme(sequence, circular, enzyme, context)];
    }
    const retained: MatcherCutsite[] = [], revisited: MatcherCutsite[] = [];
    for (const site of oldSites) {
      const dirty = contains(site.forward ? oldForward : oldReverse,
        site.forward ? site.recognitionSiteRange.start : oldSize - 1 - site.recognitionSiteRange.end);
      (dirty ? revisited : retained).push(shifted(site, splice));
    }
    const duplicated = (ranges: number[][]) => circular ? [...ranges, ...ranges.map(([a, b]) => [a + sequence.length, b + sequence.length])] : ranges;
    const changed = cutSequenceByRestrictionEnzyme(sequence, circular, enzyme,
      { ...context, forward: duplicated(forward), reverse: duplicated(reverse) });
    const identity = (site: MatcherCutsite) => [site.forward, ...pointKeys.map(key => site[key]),
      site.recognitionSiteRange.start, site.recognitionSiteRange.end, site.overhangBps,
      site.topSnipBeforeBottom, site.upstreamTopBeforeBottom].join(':');
    const unchanged = new Map(revisited.map(site => [identity(site), site]));
    const sites = retained.concat(changed.map(site => unchanged.get(identity(site)) || site)).sort((a, b) => Number(b.forward) - Number(a.forward)
      || (a.forward ? a.recognitionSiteRange.start - b.recognitionSiteRange.start : b.recognitionSiteRange.end - a.recognitionSiteRange.end));
    return [enzyme.name, sites];
  }));
}
