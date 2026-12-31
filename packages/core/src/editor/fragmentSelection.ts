import type { Boundary, Identifier, Molecule } from '@molbench/protocol/schema';
import type { ViewportSelection } from '@molbench/protocol/session';
import { reverseComplementSpan } from '@molbench/utils/canonicalSequenceEdits';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import { CoordinateError } from '@molbench/protocol/coordinates';
import { fragmentGeometry, type FragmentEndpoint, type FragmentSelection } from '@molbench/protocol/fragmentSelection';
import type { RestrictionSite } from '../restrictionSites.ts';
import type { DigestEndpoint, DigestFragment } from '../restrictionDigest.ts';

export function cleavageEndpoint(site: RestrictionSite, upstream = false): FragmentEndpoint | null {
  const top = upstream ? site.upstreamTop : site.top, bottom = upstream ? site.upstreamBottom : site.bottom;
  return site.enzyme.cutKnown === false || !top || !bottom ? null : { top, bottom,
    topBeforeBottom: upstream ? site.upstreamTopBeforeBottom : site.topBeforeBottom,
    source: { kind: 'cut', enzymeName: site.enzyme.name, recognition: site.recognition.parts[0].span, strand: site.recognition.parts[0].strand, upstream } };
}
export function naturalEndpoint(molecule: Molecule, side: 'left' | 'right'): FragmentEndpoint {
  const length = molecule.sequence?.length ?? 0, left = molecule.overhang_crick_3prime ?? 0, right = molecule.overhang_watson_3prime ?? 0;
  const top = side === 'left' ? Math.max(left, 0) : length + Math.min(right, 0);
  const bottom = side === 'left' ? Math.max(-left, 0) : length - Math.max(right, 0);
  return { top: { position: top }, bottom: { position: bottom }, topBeforeBottom: top <= bottom, source: { kind: 'natural', side } };
}
const uniqueEndpoint = (ends: (FragmentEndpoint | null)[]) => {
  const valid = ends.filter((end): end is FragmentEndpoint => !!end);
  const geometries = new Set(valid.map(end => [end.top.position, end.bottom.position, end.topBeforeBottom].join(':')));
  return geometries.size === 1 ? valid[0] : null;
};
export function endpointAtBoundary(site: RestrictionSite, boundary: Boundary): FragmentEndpoint | null {
  return uniqueEndpoint([false, true].flatMap(upstream => {
    const endpoint = cleavageEndpoint(site, upstream);
    return endpoint && [endpoint.top.position, endpoint.bottom.position].includes(boundary.position) ? [endpoint] : [];
  }));
}
export function fragmentSelection(sequenceId: Identifier, left: FragmentEndpoint, right: FragmentEndpoint, molecule: Molecule): ViewportSelection | null {
  const context = { length: molecule.sequence?.length ?? 0, circular: !!molecule.circular };
  if (!context.circular && left.top.position > right.top.position) [left, right] = [right, left];
  const fragment: FragmentSelection = { left, right };
  try {
    const { union } = fragmentGeometry(fragment, context);
    return { sequenceId: Number(sequenceId), location: { operator: 'join', parts: [{ span: union, strand: 0 }] }, boundary: null, activeEnd: 'end', fragment };
  } catch (error) { if (error instanceof CoordinateError) return null; throw error; }
}
export function fragmentAnchor(selection: Pick<ViewportSelection, 'boundary' | 'fragment' | 'cleavage'> | null | undefined, molecule: Molecule): FragmentEndpoint | null {
  if (selection?.fragment) return selection.fragment.left;
  if(selection?.cleavage)return selection.cleavage;
  const boundary=selection?.boundary;
  if (!boundary) return null;
  if (!molecule.circular && [0, molecule.sequence?.length].includes(selection.boundary.position)) return naturalEndpoint(molecule, selection.boundary.position === 0 ? 'left' : 'right');
  return null;
}
/** Mirror the two physical strands with the template, including origin-spanning boundaries. */
export function reverseComplementFragment(fragment:FragmentSelection,context:CoordinateContext):FragmentSelection {
  const mirror=(end:FragmentEndpoint,side:'left'|'right'):FragmentEndpoint=>({
    top:{position:context.length-end.bottom.position},bottom:{position:context.length-end.top.position},topBeforeBottom:end.topBeforeBottom,
    source:end.source.kind==='natural'?{kind:'natural',side}:{...end.source,recognition:reverseComplementSpan(end.source.recognition,context),strand:end.source.strand===1?-1:1},
  });
  return {left:mirror(fragment.right,'left'),right:mirror(fragment.left,'right')};
}
export function inverseFragmentSelection(selection: {sequenceId:Identifier;fragment:FragmentSelection}, molecule:Molecule):ViewportSelection|null|undefined {
  const {left,right}=selection.fragment;
  const geometry=fragmentGeometry(selection.fragment,{length:molecule.sequence?.length??0,circular:!!molecule.circular});
  if(left.source.kind==='natural'&&right.source.kind==='natural'||geometry.watson.end-geometry.watson.start===molecule.sequence?.length)return null;
  if(molecule.circular)return fragmentSelection(selection.sequenceId,right,left,molecule)??undefined;
  if(left.source.kind==='natural')return fragmentSelection(selection.sequenceId,right,naturalEndpoint(molecule,'right'),molecule)??undefined;
  if(right.source.kind==='natural')return fragmentSelection(selection.sequenceId,naturalEndpoint(molecule,'left'),left,molecule)??undefined;
  return undefined;
}
export function digestFragmentSelection(sequenceId: Identifier, fragment: DigestFragment, molecule: Molecule): ViewportSelection | null {
  const endpoint = (end: DigestEndpoint): FragmentEndpoint | null => {
    if (end.kind === 'start') return naturalEndpoint(molecule, 'left');
    if (end.kind === 'end') return naturalEndpoint(molecule, 'right');
    return uniqueEndpoint(end.cleavages.map(cut => cleavageEndpoint(cut.site, cut.upstream)));
  };
  const left = endpoint(fragment.left), right = endpoint(fragment.right);
  return left && right ? fragmentSelection(sequenceId, left, right, molecule) : null;
}
