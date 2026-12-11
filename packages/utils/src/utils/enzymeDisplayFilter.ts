import { concreteDnaNonEmpty } from './sequenceValidation.ts';
import type { CompleteEnzymeDefinition } from './enzymeCatalog.ts';
import type { Annotation } from '@molbench/protocol/schema';
// Display preferences select names from the authoritative catalog, never definitions.
export interface EnzymeDisplayFilter {
  source: string; commercialOnly: boolean; groupName: string; names: string[];
  count: { min: number | null; max: number | null };
  advanced: { cutKnown: string; minLength: number | null; maxLength: number | null; degeneracy: string; endType: string };
}
export const defaultEnzymeDisplayFilter: EnzymeDisplayFilter = {
  source: "commercial", commercialOnly: false, groupName: "", names: [],
  count: { min: 1, max: 2 },
  advanced: { cutKnown: "any", minLength: null, maxLength: null, degeneracy: "any", endType: "any" }
};

export const enzymeDisplayCountModes = {
  any: { min: null, max: null }, single: { min: 1, max: 1 },
  double: { min: 2, max: 2 }, singleDual: { min: 1, max: 2 }
};

export const enzymeDisplayPresets = {
  commercialSingle: { ...defaultEnzymeDisplayFilter, count: { min: 1, max: 1 } },
  commercialSingleDual: defaultEnzymeDisplayFilter,
  commercialSixPlus: { ...defaultEnzymeDisplayFilter, source: "nondegenerate6plus", count: { min: null, max: null } },
  all: { ...defaultEnzymeDisplayFilter, source: "all", count: { min: null, max: null } },
  typeIIS: { ...defaultEnzymeDisplayFilter, source: "typeIIS", commercialOnly: true, count: { min: null, max: null },
    advanced: { ...defaultEnzymeDisplayFilter.advanced, minLength: 6 } },
  goldenGate: { ...defaultEnzymeDisplayFilter, source: "specified", count: enzymeDisplayCountModes.any,
    names: ["BsaI", "Eco31I", "BsmBI", "Esp3I", "BbsI", "BpiI", "SapI", "PaqCI"] }
};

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

type DisplayCatalog = Record<string, CompleteEnzymeDefinition & { displayMetadata?: ReturnType<typeof enzymeDisplayMetadata> }>;
type VisibilitySite = Pick<Annotation, 'id'> & { restrictionEnzyme?: Pick<CompleteEnzymeDefinition, 'name'> };
interface VisibilityInputs {
  enzymeCatalog: DisplayCatalog;
  enzymeCounts: { countsByName: Record<string, number> };
  filteredCutsites: { cutsitesById: Record<string, VisibilitySite> };
  selectedAnnotations?: { idMap: Record<string, VisibilitySite> };
}
export function enzymeDisplayUpdate(props: VisibilityInputs, filter: EnzymeDisplayFilter, groups: Record<string, readonly string[]>) {
  const visible = new Set(selectEnzymeNames(props.enzymeCatalog, props.enzymeCounts.countsByName, filter, groups));
  const sites = [...Object.values(props.filteredCutsites.cutsitesById), ...Object.values(props.selectedAnnotations?.idMap || {})];
  const hiddenCutsiteIds = [...new Set(sites.filter(site => site.restrictionEnzyme && !visible.has(site.restrictionEnzyme.name.toLowerCase())).map(site => site.id))];
  return { filter, hiddenCutsiteIds };
}

export function selectEnzymeNames(catalog: DisplayCatalog, countsByName: Record<string, number>, filter = defaultEnzymeDisplayFilter, groups: Record<string, readonly string[]> = {}) {
  const { source, count, advanced } = filter;
  const selectedNames = source === "group" ? groups[filter.groupName] || [] : filter.names;
  const selected = new Set(selectedNames.map(name => name.toLowerCase()));
  const constrainedCount = count.min != null || count.max != null;
  return Object.keys(catalog).filter(name => {
    const enzyme = catalog[name], n = countsByName[name] || 0;
    if (!n) return false;
    const meta = enzyme.displayMetadata || enzymeDisplayMetadata(enzyme);
    if (source === "commercial" && (!enzyme.commercial || !enzyme.cutKnown)) return false;
    if (source === "nondegenerate6plus" && (!enzyme.commercial || !enzyme.cutKnown || !meta.nondegenerate || meta.minLength < 6)) return false;
    if (source === "typeIIS" && !meta.typeIIS) return false;
    if ((source === "group" || source === "specified") && !selected.has(name)) return false;
    if (filter.commercialOnly && !enzyme.commercial) return false;
    if (constrainedCount && !enzyme.cutKnown) return false;
    if (count.min != null && n < count.min || count.max != null && n > count.max) return false;
    if (advanced.cutKnown === "known" && !enzyme.cutKnown || advanced.cutKnown === "unknown" && enzyme.cutKnown) return false;
    if (advanced.minLength != null && meta.minLength < advanced.minLength || advanced.maxLength != null && meta.maxLength > advanced.maxLength) return false;
    if (advanced.degeneracy === "nondegenerate" && !meta.nondegenerate || advanced.degeneracy === "degenerate" && meta.nondegenerate) return false;
    if (advanced.endType !== "any" && meta.endType !== advanced.endType) return false;
    return true;
  });
}
