import { getVirtualDigest } from '@teselagen/sequence-utils';
import type { Boundary, EnzymeDefinition, Span } from '@molbench/protocol/schema';
import type { CanonicalCutsite } from './editor/cutsites.ts';

export type DigestCleavage = { site: CanonicalCutsite; boundary: Boundary; upstream: boolean };
export type DigestEndpoint = { kind: 'cut' | 'start' | 'end'; position: number; cleavages: readonly DigestCleavage[] };
export type DigestFragment = { id: string; span: Span; length: number; left: DigestEndpoint; right: DigestEndpoint };
export interface RestrictionDigestInput {
  sites: readonly CanonicalCutsite[]; sequenceLength: number; circular: boolean; partial: boolean;
}
export interface RestrictionDigestResult {
  fragments: readonly DigestFragment[]; cutCount: number;
  disabledReason: 'unknownCuts' | 'tooManyCuts' | null; partialDisabled: boolean;
  unavailableEnzymes: readonly string[]; limits: Readonly<{ cuts: number; partial: number }>;
}
const limits = Object.freeze({ cuts: 50, partial: 10 });
type LibraryCut = { topSnipPosition: number; restrictionEnzyme: Pick<EnzymeDefinition, 'name'>; endpoint: DigestEndpoint };
type LibraryEdge = { type: 'startOfSeq' | 'endOfSeq' };
type LibraryFragment = { start: number; size: number; cut1: LibraryCut | LibraryEdge; cut2: LibraryCut | LibraryEdge };

/** Canonical cleavage facts enter the mature digest once; this boundary never scans DNA. */
export function restrictionDigest({ sites, sequenceLength, circular, partial }: RestrictionDigestInput): RestrictionDigestResult {
  const unavailable = new Set<string>();
  const cutsAt = new Map<number, DigestCleavage[]>();
  for (const site of sites) {
    if (site.enzyme.cutKnown === false) { unavailable.add(site.enzyme.name ?? ''); continue; }
    for (const upstream of [false, true]) {
      const boundary = upstream ? site.upstreamTop : site.top;
      if (boundary == null) continue;
      // Zero and length denote the same circular boundary, but distinct linear ends.
      const position = circular && boundary.position === sequenceLength ? 0 : boundary.position;
      const cleavages = cutsAt.get(position) ?? [];
      cleavages.push({ site, boundary, upstream }); cutsAt.set(position, cleavages);
    }
  }
  const endpoints: DigestEndpoint[] = [...cutsAt].map(([position, cleavages]) => ({ kind: 'cut', position, cleavages }));
  const cutCount = endpoints.length;
  const disabledReason = unavailable.size ? 'unknownCuts' : cutCount > limits.cuts ? 'tooManyCuts' : null;
  const partialDisabled = disabledReason != null || cutCount > limits.partial;
  if (disabledReason || sequenceLength === 0) return { fragments: [], cutCount, disabledReason, partialDisabled, unavailableEnzymes: [...unavailable], limits };
  const start: DigestEndpoint = { kind: 'start', position: 0, cleavages: cutsAt.get(0) ?? [] };
  const end: DigestEndpoint = { kind: 'end', position: sequenceLength, cleavages: cutsAt.get(sequenceLength) ?? [] };
  const active = circular ? endpoints : [start, ...endpoints.filter(point => point.position > 0 && point.position < sequenceLength), end];
  const cutsites: LibraryCut[] = active.map(endpoint => ({ topSnipPosition: endpoint.position, restrictionEnzyme: endpoint.cleavages[0]?.site.enzyme ?? { name: '' }, endpoint }));
  // The vendor sorts its input. Only this fresh projection is mutable, never the shared analysis.
  const result: { fragments: LibraryFragment[] } = getVirtualDigest({ cutsites, sequenceLength, isCircular: circular, computePartialDigest: partial, computePartialDigestDisabled: partialDisabled, computeDigestDisabled: false });
  const endpoint = (cut: LibraryCut | LibraryEdge): DigestEndpoint => 'type' in cut ? cut.type === 'startOfSeq' ? start : end : cut.endpoint;
  const fragments = new Map<string, DigestFragment>();
  for (const fragment of result.fragments) {
    const left = endpoint(fragment.cut1), right = endpoint(fragment.cut2);
    // Natural linear edges delimit the molecule; the vendor's wrap-back pair is not a fragment.
    if (!circular && left.position >= right.position) continue;
    const span = { start: fragment.start, end: fragment.start + fragment.size };
    const id = span.start + ':' + span.end;
    if (!fragments.has(id)) fragments.set(id, { id, span, length: fragment.size, left, right });
  }
  return { fragments: [...fragments.values()], cutCount, disabledReason, partialDisabled, unavailableEnzymes: [...unavailable], limits };
}
