import { convertApELikeRegexToRegex, getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { concreteDnaNonEmpty } from './sequenceValidation.ts';
import type { EnzymeCatalog, EnzymeDefinition, EnzymeCut } from '@molbench/protocol/schema';

// Calculations need names, sites and cut geometry; availability flags retain generated presence.
export type CompleteEnzymeDefinition = Omit<EnzymeDefinition, 'cuts'> & Required<Pick<EnzymeDefinition, 'name' | 'site'>> & { cuts: Required<EnzymeCut>[] };
const isCompleteDefinition = (value: EnzymeDefinition): value is CompleteEnzymeDefinition =>
  typeof value.name === 'string' && typeof value.site === 'string'
  && value.cuts.every(cut => typeof cut.top === 'number' && typeof cut.bottom === 'number');

const complement: Record<string, string> = { A: "T", T: "A", C: "G", G: "C", R: "Y", Y: "R", S: "S", W: "W", K: "M", M: "K", B: "V", V: "B", D: "H", H: "D", N: "N" };
export function enzymeDisplayMetadata(enzyme: CompleteEnzymeDefinition) {
  const alternatives = enzyme.site.toUpperCase().split("|");
  const lengths = alternatives.map(site => site.length);
  const reverseSites = alternatives.map(site => [...site].reverse().map(base => complement[base]).join(""));
  const symmetric = [...alternatives].sort().join("|") === reverseSites.sort().join("|");
  const cuts = enzyme.cuts;
  const known = enzyme.cutKnown && cuts.length > 0;
  const endTypes = new Set(cuts.map(({ top, bottom }) => top === bottom ? "blunt" : top < bottom ? "fivePrime" : "threePrime"));
  const length = Math.min(...lengths);
  // IIS has one pair of strand cuts on the same side, not IIB's two pairs.
  const typeIIS = known && !symmetric && cuts.length === 1 && lengths.every(size => {
    const { top, bottom } = cuts[0];
    return (top > size && bottom > size) || (top < 0 && bottom < 0);
  });
  return { minLength: length, maxLength: Math.max(...lengths), nondegenerate: alternatives.every(site => concreteDnaNonEmpty.test(site)),
    endType: !known ? "unknown" : endTypes.size === 1 ? [...endTypes][0] : "mixed", typeIIS };
}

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
