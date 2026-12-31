import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import { calculateEnzymeSites } from '@molbench/utils/incrementalCutsites';
import { getPrimerRestrictionSites } from '@molbench/utils/primerRestrictionSites';
import type { Molecule } from '@molbench/protocol/schema';

const oligoSites = (sequence: string, catalog: CatalogModel, names: readonly string[] = catalog.entries.map(enzyme => enzyme.name)) =>
  getPrimerRestrictionSites(sequence, names, catalog.byName);

export type PrimerRestrictionSite = ReturnType<typeof oligoSites>[number];

function countPrimerRestrictionSites(sites: readonly PrimerRestrictionSite[]) {
  return sites.reduce<Record<string, number>>((counts, site) => { const name = site.name.toLowerCase(); counts[name] = (counts[name] || 0) + 1; return counts; }, {});
}

export function restrictionCounts(data: Pick<Molecule, 'sequence' | 'circular'> | null | undefined, catalog: CatalogModel) {
  if (!data?.sequence) return null;
  if (data.circular) {
    const sites = calculateEnzymeSites(data.sequence, true, catalog.entries);
    return Object.fromEntries(Object.entries(sites).map(([name, matches]) => [name.toLowerCase(), matches.length]));
  }
  return countPrimerRestrictionSites(oligoSites(data.sequence, catalog));
}

type PrimerRestrictionInput = { sequence: string; circular: boolean; catalog: CatalogModel };
export const createPrimerComparisonCountsExecutor = () => (input: PrimerRestrictionInput) => restrictionCounts(input, input.catalog);
export const createPrimerOligoSitesExecutor = () => ({ sequence, catalog, names }: Omit<PrimerRestrictionInput, 'circular'> & { names?: readonly string[] }) => {
  const sites = oligoSites(sequence, catalog, names);
  return { sites, counts: countPrimerRestrictionSites(sites) };
};
