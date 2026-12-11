import type { Source } from '@molbench/protocol/schema';

const repositorySourceTypes: ReadonlySet<Source['type']> = new Set([
  'NCBISequenceSource',
  'BenchlingUrlSource',
  'IGEMSource',
  'SEVASource',
  'AddgeneIdSource',
  'SnapGenePlasmidSource',
  'EuroscarfSource',
  'WekWikGeneIdSource',
  'OpenDNACollectionsSource',
]);

export function sourceTypeCategory(type: Source['type']) {
  return repositorySourceTypes.has(type) ? 'RepositoryIdSource' : type;
}
