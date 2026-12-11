import { convertApELikeRegexToRegex, getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { enzymeDisplayMetadata } from "@molbench/utils/enzymeDisplayFilter";
export { calculateEnzymeSites } from "@molbench/utils/incrementalCutsites";
// Reference definitions for mature-matcher comparisons; execution uses createEnzymeCatalog.
export { defaultEnzymesByName } from '@teselagen/sequence-utils';

import type { EnzymeCatalog, EnzymeDefinition, EnzymeCut } from '@molbench/protocol/schema';

// Calculations need names, sites and cut geometry; availability flags retain generated presence.
export type CompleteEnzymeDefinition = Omit<EnzymeDefinition, 'cuts'> & Required<Pick<EnzymeDefinition, 'name' | 'site'>> & { cuts: Required<EnzymeCut>[] };
const isCompleteDefinition = (value: EnzymeDefinition): value is CompleteEnzymeDefinition =>
  typeof value.name === 'string' && typeof value.site === 'string'
  && value.cuts.every(cut => typeof cut.top === 'number' && typeof cut.bottom === 'number');
export function createEnzymeCatalog({ source, enzymes }: EnzymeCatalog) {
  const entries = enzymes.map(raw => {
    if (!isCompleteDefinition(raw)) throw new TypeError('Enzyme catalog definitions need names, sites and cut offsets');
    const definition = raw;
    const site = definition.site.toUpperCase();
    const cuts = [...definition.cuts].sort((a, b) => a.top - b.top);
    const downstream = cuts.at(-1), upstream = cuts.length > 1 ? cuts[0] : null;
    // The mature matcher measures upstream cuts from the inclusive site end.
    const upstreamGeometry: { cutType: 0; usForward: null; usReverse: null } | { cutType: 1; usForward: Required<EnzymeCut>['top']; usReverse: Required<EnzymeCut>['bottom'] } = upstream
      ? { cutType: 1, usForward: site.length - 1 - upstream.top, usReverse: site.length - 1 - upstream.bottom }
      : { cutType: 0, usForward: null, usReverse: null };
    const enzyme = { ...definition, site, ...upstreamGeometry,
      forwardRegex: convertApELikeRegexToRegex(site.toLowerCase()),
      reverseRegex: convertApELikeRegexToRegex(getReverseComplementSequenceString(site.toLowerCase())),
      topSnipOffset: downstream?.top ?? null, bottomSnipOffset: downstream?.bottom ?? null,
    };
    const displayMetadata = enzymeDisplayMetadata(enzyme);
    return Object.assign(enzyme, { displayMetadata, isType2S: displayMetadata.typeIIS });
  }).sort((a, b) => Number(b.commercial) - Number(a.commercial) || a.name.localeCompare(b.name));
  return { source, entries, byName: Object.fromEntries(entries.map(enzyme => [enzyme.name.toLowerCase(), enzyme] as const)) };
}

export function filterEnzymeGroups(groups: Record<string, readonly string[]>, enzymesByName: ReturnType<typeof createEnzymeCatalog>['byName']) {
  return Object.fromEntries(Object.entries(groups).map(([name, enzymes]) => [name,
    enzymes.flatMap(enzyme => enzymesByName[enzyme.toLowerCase()] ? enzymesByName[enzyme.toLowerCase()].name : [])] as const));
}

export type CatalogEntry = ReturnType<typeof createEnzymeCatalog>['entries'][number];
export type CatalogModel = Omit<ReturnType<typeof createEnzymeCatalog>, 'source'> & Partial<Pick<ReturnType<typeof createEnzymeCatalog>, 'source'>>;
export const emptyEnzymeCatalog: CatalogModel = { entries: [], byName: {} };
