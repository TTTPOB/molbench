import { t } from '@molbench/i18n';
import type { Molecule, Source } from '@molbench/protocol/schema';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

type LigationSource = Pick<ValidatedProject['strategy']['sources'][number], 'id' | 'input'>;
type LigationReader = (id: number) => Pick<Molecule, 'circular' | 'overhang_crick_3prime' | 'overhang_watson_3prime'> | null | undefined;

// Stable source IDs are never replaced with localized labels in requests or state.
const sourceLabelKeys: Readonly<Partial<Record<string, string>>> = {
  PCRSource: 'selectionToolbar.operations.pcr',
  GatewaySource: 'operationTypes.gateway',
  CRISPRSource: 'operationTypes.crispr',
  InFusionSource: 'operationTypes.inFusion',
  UploadedFileSource: 'import_from_local_file',
  ProjectReferenceSource: 'entityTypes.reference',

  RepositoryIdSource: 'public_database',
  GenomeCoordinatesSource: 'genome_region',
  ManuallyTypedSource: 'type_or_paste_a_sequence',
  OligoHybridizationSource: 'hybridize_two_primers',
  CopySequence: 'choose_a_sequence_from_the_current_project',
  RestrictionEnzymeDigestionSource: 'restriction',
  PolymeraseExtensionSource: 'polymerase_extension',
  LigationSource: 'ligation',
  GibsonAssemblySource: 'gibson_assembly',
  HomologousRecombinationSource: 'homologous_recombination',
  RestrictionAndLigationSource: 'restriction_ligation_golden_gate',
  OverlapExtensionPCRLigationSource: 'join_overlap_extension_pcr_fragments',
  InVivoAssemblySource: 'in_vivo_assembly',
  CreLoxRecombinationSource: 'cre_lox_recombination',
  RecombinaseSource: 'recombinase',
};

// Only joined physical termini determine the name; free outer ends do not.
// The saved input orientation swaps which recorded terminal participates.
function recordedLigationKey(source: LigationSource | null | undefined, readMolecule: LigationReader | undefined) {
  if (!source || !readMolecule) return 'ligation';
  const product = readMolecule(source.id);
  if (!product || typeof product.circular !== 'boolean' || !source.input?.length) return 'ligation';
  const refs = source.input;
  const pairs = refs.slice(1).map((_, index) => [index, index + 1]);
  if (product.circular) pairs.push([refs.length - 1, 0]);
  if (!pairs.length) return 'ligation';
  const kinds = pairs.map(([left, right]) => {
    const end = (index: number, side: 'left' | 'right') => {
      const ref = refs[index], data = readMolecule(ref.sequence);
      if (!data || data.circular !== false) return null;
      const originalLeft = (side === 'left') !== Boolean(ref.reverse_complemented);
      const value = data[originalLeft ? 'overhang_crick_3prime' : 'overhang_watson_3prime'];
      return typeof value === 'number' && Number.isInteger(value) ? Math.abs(value) : null;
    };
    const a = end(left, 'right'), b = end(right, 'left');
    if (a === null || b === null) return null;
    if (a === 0 && b === 0) return 'blunt_end_ligation';
    return a > 0 && b > 0 ? 'sticky_end_ligation' : null;
  });
  return kinds.every(kind => kind && kind === kinds[0]) ? kinds[0] : 'ligation';
}

export function sourceDisplayName(type: Source['type'], { source, readMolecule }: { source?: LigationSource | null; readMolecule?: LigationReader } = {}) {
  const key = type === 'LigationSource' ? recordedLigationKey(source, readMolecule) : type == null ? undefined : sourceLabelKeys[type];
  return key ? t('ui:' + key) : type;
}

// Only an explicit draft choice identifies the entry point; saved steps share a source type.
export function taskDisplayName(type: Source['type'], taskType: unknown, options?: Parameters<typeof sourceDisplayName>[1]) {
  if (type === 'RestrictionAndLigationSource' && taskType === 'golden_gate') return t('ui:selectionToolbar.operations.goldenGate');
  return sourceDisplayName(type, options) || t('collab:selectionTaskConflict.choose');
}
