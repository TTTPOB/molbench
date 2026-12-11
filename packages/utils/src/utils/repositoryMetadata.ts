import { t } from '@molbench/i18n/runtime';

const repositoryMetadata = {
  AddgeneIdSource: { slug: 'addgene', label: 'Addgene', get inputLabel() { return t('ui:repositoryIdentifier', { repository: this.label }); }, example: '39296' },
  BenchlingUrlSource: { slug: 'benchling', label: 'Benchling', get inputLabel() { return t('ui:repositoryUrl', { repository: this.label }); } },
  EuroscarfSource: { slug: 'euroscarf', label: 'Euroscarf', get inputLabel() { return t('ui:repositoryIdentifier', { repository: this.label }); }, example: 'P30174' },
  NCBISequenceSource: { slug: 'genbank', label: 'GenBank', get inputLabel() { return t('ui:repositoryIdentifier', { repository: this.label }); }, example: 'NM_001018957.2' },
  IGEMSource: { slug: 'igem', label: 'iGEM' },
  OpenDNACollectionsSource: { slug: 'open_dna_collections', label: 'Open DNA Collections' },
  SEVASource: { slug: 'seva', get label() { return t('ui:sevaPlasmids'); } },
  SnapGenePlasmidSource: { slug: 'snapgene', label: 'SnapGene' },
  WekWikGeneIdSource: { slug: 'wekwikgene', label: 'WeKwikGene', get inputLabel() { return t('ui:repositoryIdentifier', { repository: this.label }); }, example: '0000304' },
};

export default repositoryMetadata;
