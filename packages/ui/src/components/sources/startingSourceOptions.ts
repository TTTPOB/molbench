import type { BrowserConfig } from '@molbench/protocol/browserConfig';
import type { Source } from '@molbench/protocol/schema';

// Only source types already exposed by SourceTypeSelector are offered here.
export function startingSourceOptions({ externalRequestsEnabled }: Pick<BrowserConfig, 'externalRequestsEnabled'>, sequencesExist = false): { type: NonNullable<Source['type']>; label: string; hint?: string; common?: boolean }[] {
  return [
    { type: 'UploadedFileSource', label: 'ui:startingMaterial.file', hint: 'ui:startingMaterial.fileHint', common: true },
    { type: 'ManuallyTypedSource', label: 'ui:type_or_paste_a_sequence', hint: 'ui:startingMaterial.manualHint', common: true },
    { type: 'OligoHybridizationSource', label: 'ui:hybridize_two_primers', hint: 'ui:startingMaterial.annealHint', common: true },
    ...(externalRequestsEnabled ? [{ type: 'RepositoryIdSource', label: 'ui:public_database' }, { type: 'GenomeCoordinatesSource', label: 'ui:genome_region' }] : []),
    ...(sequencesExist ? [{ type: 'CopySequence', label: 'ui:choose_a_sequence_from_the_current_project' }] : []),
  ];
}
