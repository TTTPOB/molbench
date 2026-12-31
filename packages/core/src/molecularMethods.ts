export const molecularTypes = {
  gibson_assembly: 'GibsonAssemblySource', ligation: 'LigationSource', restriction: 'RestrictionEnzymeDigestionSource',
  restriction_and_ligation: 'RestrictionAndLigationSource', pcr: 'PCRSource', oligonucleotide_hybridization: 'OligoHybridizationSource',
  homologous_recombination: 'HomologousRecombinationSource', crispr: 'CRISPRSource', gateway: 'GatewaySource',
  cre_lox_recombination: 'CreLoxRecombinationSource', recombinase: 'RecombinaseSource',
  polymerase_extension: 'PolymeraseExtensionSource',
};

export type MolecularMethod = keyof typeof molecularTypes;
export const isMolecularMethod = (value: unknown): value is MolecularMethod => typeof value === 'string' && Object.hasOwn(molecularTypes, value);
