import type { Annotation, Boundary, Identifier, Molecule } from '@molbench/protocol/schema';
import type { RestrictionSite } from '../restrictionSites.ts';
import { isEqual } from 'lodash-es';
import { calculateEnzymeSites, sequenceSplice } from '@molbench/utils/incrementalCutsites';
import { createEnzymeCatalog } from '@molbench/utils/enzymeCatalog';
import { assignEnzymeColors } from './enzymeColors.ts';

export type EnzymeRegistry = ReturnType<typeof createEnzymeCatalog>['byName'];
export type CanonicalCutsite = RestrictionSite & {
  /** Display projection only: each original enzyme still owns its analysis fact. */
  readonly memberEnzymeNames?: readonly string[];
  annotation: Annotation & {id:Identifier;name:string;location:RestrictionSite['recognition']};
  color: string;
};
/** Recorded snips are evidence, not inferred enzyme recognition intervals. */
export interface RecordedMapCut { readonly id?:Identifier; readonly boundary:Boundary; readonly crickBoundary?:Boundary|null; readonly label?:string; readonly color?:string }
export type RecordedRowCutsite = { recorded:RecordedMapCut; annotation:Annotation & {id:Identifier;name:string}; top:Boundary; bottom:Boundary|null; color:string };
export function recordedMapSites(cuts: readonly RecordedMapCut[], length: number): RecordedRowCutsite[] {
  return cuts.filter(cut => cut.boundary.position >= 0 && cut.boundary.position <= length).map((cut, index) => ({
    recorded: cut,
    annotation: { id: cut.id ?? 'recorded-' + index, name: cut.label ?? '', color: cut.color ?? '#DBEAFE',
      location: { operator: 'join', parts: [{ boundary: cut.boundary, strand: 0 }] } },
    top: cut.boundary,
    bottom: cut.crickBoundary && cut.crickBoundary.position >= 0 && cut.crickBoundary.position <= length ? cut.crickBoundary : null,
    color: cut.color ?? '#475569',
  }));
}
export type RowCutsite = CanonicalCutsite | RecordedRowCutsite;
export const cutsiteAnchor = (site:RowCutsite) => 'recorded' in site ? site.top.position : site.top?.position ?? site.recognition.parts[0].span.start;

export type CutsiteInput = { molecule: Molecule; catalog: EnzymeRegistry; names?: readonly string[] };
type Sites = ReturnType<typeof calculateEnzymeSites>;
type Entry = { sequence: string; circular: boolean; catalog: EnzymeRegistry; enzymes: unknown[]; sites: Sites; result: readonly CanonicalCutsite[] };
const cache: Entry[] = [];
const MAX_CACHED_ANALYSES = 16;

/** One analysis cache shared by canonical rows and maps. */
export function createCutsiteAnalysis() {
  return ({ molecule, catalog, names }: CutsiteInput): readonly CanonicalCutsite[] => {
    const sequence = (molecule.sequence ?? '').toUpperCase(), circular = !!molecule.circular;
    const enzymes = names ? [...names].reverse().map(name => catalog[name]) : Object.values(catalog);
    const found = cache.findIndex(entry => entry.sequence === sequence && entry.circular === circular && isEqual(entry.enzymes, enzymes));
    if (found >= 0) { const [entry] = cache.splice(found, 1); cache.push(entry); return entry.result; }
    const previous = [...cache].reverse().find(entry => entry.circular === circular && isEqual(entry.catalog, catalog));
    const sites = calculateEnzymeSites(sequence, circular, enzymes, previous && { sequence: previous.sequence, sites: previous.sites }, previous && sequenceSplice(previous.sequence, sequence));
    const colors = assignEnzymeColors(sites, sequence.length, circular);
    const result: CanonicalCutsite[] = [];
    // The mature matcher is the sole inclusive-coordinate library boundary. Cuts already are boundaries.
    const location = (range: { start: number; end: number }, strand: 1|-1): CanonicalCutsite['recognition'] => ({ operator: 'join', parts: [{ strand, span: { start: range.start, end: range.end + 1 + (range.end < range.start ? sequence.length : 0) } }] });
    const boundary = (position: number | null | undefined): Boundary | null => position == null ? null : { position };
    for (const name of Object.keys(sites).reverse()) {
      const group = sites[name];
      for (const site of group) {
        const unknown = site.restrictionEnzyme.cutKnown === false;
        const color = unknown ? '#64748B' : colors[name];
        const strand = site.forward ? 1 : -1;
        const enzyme: CanonicalCutsite['enzyme'] = { name: site.restrictionEnzyme.name, site: site.restrictionEnzyme.site, cuts: catalog[site.restrictionEnzyme.name.toLowerCase()].cuts, cutKnown: site.restrictionEnzyme.cutKnown, commercial: site.restrictionEnzyme.commercial, supplierCount: catalog[site.restrictionEnzyme.name.toLowerCase()].supplierCount };
        result.push({ annotation: { id: site.id, name: site.name, location: location(site, strand), color }, recognition: location(site.recognitionSiteRange, strand),
          top: boundary(site.topSnipPosition), bottom: boundary(site.bottomSnipPosition), upstreamTop: boundary(site.upstreamTopSnip), upstreamBottom: boundary(site.upstreamBottomSnip),
          enzyme, numberOfSites: group.length, color, overhang: site.overhangBps ?? '', overhangSize: site.overhangSize ?? 0, topBeforeBottom: !!site.topSnipBeforeBottom, upstreamTopBeforeBottom: !!site.upstreamTopBeforeBottom });
      }
    }
    cache.push({ sequence, circular, catalog, enzymes, sites, result });
    if (cache.length > MAX_CACHED_ANALYSES) cache.shift();
    return result;
  };
}

export function cutsiteCounts(sites: readonly CanonicalCutsite[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const site of sites) counts[site.enzyme.name.toLowerCase()] = site.numberOfSites;
  return counts;
}
