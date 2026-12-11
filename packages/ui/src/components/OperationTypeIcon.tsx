import React from 'react';
import { Tooltip } from '@mui/material';
import type { SvgIconProps } from '@mui/material';
import type { Entry } from '@molbench/protocol/schema';
import { useTranslation } from '@molbench/i18n';
import AddBoxOutlined from '@mui/icons-material/AddBoxOutlined';
import ArchitectureOutlined from '@mui/icons-material/ArchitectureOutlined';
import AutoFixHighOutlined from '@mui/icons-material/AutoFixHighOutlined';
import BiotechOutlined from '@mui/icons-material/BiotechOutlined';
import CallMergeOutlined from '@mui/icons-material/CallMergeOutlined';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import CompareArrowsOutlined from '@mui/icons-material/CompareArrowsOutlined';
import ContentCopyOutlined from '@mui/icons-material/ContentCopyOutlined';
import ContentCutOutlined from '@mui/icons-material/ContentCutOutlined';
import ContentPasteOutlined from '@mui/icons-material/ContentPasteOutlined';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import DescriptionOutlined from '@mui/icons-material/DescriptionOutlined';
import DoorFrontOutlined from '@mui/icons-material/DoorFrontOutlined';
import DriveFileRenameOutline from '@mui/icons-material/DriveFileRenameOutline';
import EditOutlined from '@mui/icons-material/EditOutlined';
import ExtensionOutlined from '@mui/icons-material/ExtensionOutlined';
import FlagOutlined from '@mui/icons-material/FlagOutlined';
import GpsFixedOutlined from '@mui/icons-material/GpsFixedOutlined';
import HelpOutline from '@mui/icons-material/HelpOutline';
import HomeOutlined from '@mui/icons-material/HomeOutlined';
import HubOutlined from '@mui/icons-material/HubOutlined';
import JoinInnerOutlined from '@mui/icons-material/JoinInnerOutlined';
import LabelOutlined from '@mui/icons-material/LabelOutlined';
import LinearScaleOutlined from '@mui/icons-material/LinearScaleOutlined';
import LinkOutlined from '@mui/icons-material/LinkOutlined';
import MapOutlined from '@mui/icons-material/MapOutlined';
import MergeTypeOutlined from '@mui/icons-material/MergeTypeOutlined';
import RefreshOutlined from '@mui/icons-material/RefreshOutlined';
import ReplayOutlined from '@mui/icons-material/ReplayOutlined';
import ScienceOutlined from '@mui/icons-material/ScienceOutlined';
import ShuffleOutlined from '@mui/icons-material/ShuffleOutlined';
import SwapHorizOutlined from '@mui/icons-material/SwapHorizOutlined';
import TrendingFlatOutlined from '@mui/icons-material/TrendingFlatOutlined';
import TuneOutlined from '@mui/icons-material/TuneOutlined';
import UploadFileOutlined from '@mui/icons-material/UploadFileOutlined';
import VerticalAlignCenterOutlined from '@mui/icons-material/VerticalAlignCenterOutlined';

// Canonical categories are shared UI vocabulary, not new domain operation types.
const icons: Record<string, typeof HelpOutline> = {
  initial: HomeOutlined, pcr: BiotechOutlined, restriction: ContentCutOutlined, ligation: LinkOutlined,
  gibson: ExtensionOutlined, homologous: CompareArrowsOutlined, goldenGate: AutoFixHighOutlined,
  gateway: DoorFrontOutlined, hybridization: JoinInnerOutlined, crispr: GpsFixedOutlined,
  recombinase: ShuffleOutlined, polymerase: TrendingFlatOutlined, reverseComplement: SwapHorizOutlined,
  overlapPcr: MergeTypeOutlined, inFusion: CallMergeOutlined, inVivo: HubOutlined,
  file: UploadFileOutlined, paste: ContentPasteOutlined, repository: CloudDownloadOutlined, genome: MapOutlined,
  annotation: LabelOutlined, primerLibrary: ScienceOutlined, primerDesign: ArchitectureOutlined,
  primerBinding: LinearScaleOutlined, terminal: VerticalAlignCenterOutlined, edit: EditOutlined,
  recompute: RefreshOutlined, replay: ReplayOutlined, target: FlagOutlined, draft: DriveFileRenameOutline,
  details: DescriptionOutlined, copy: ContentCopyOutlined, delete: DeleteOutline, createStep: AddBoxOutlined,
  updateStep: TuneOutlined, unknown: HelpOutline,
};
const sourceTypes: Record<string, string> = {
  PCRSource: 'pcr', RestrictionEnzymeDigestionSource: 'restriction', LigationSource: 'ligation',
  GibsonAssemblySource: 'gibson', HomologousRecombinationSource: 'homologous', RestrictionAndLigationSource: 'goldenGate',
  GatewaySource: 'gateway', OligoHybridizationSource: 'hybridization', CRISPRSource: 'crispr',
  CreLoxRecombinationSource: 'recombinase', RecombinaseSource: 'recombinase', PolymeraseExtensionSource: 'polymerase',
  OverlapExtensionPCRLigationSource: 'overlapPcr',
  InFusionSource: 'inFusion', InVivoAssemblySource: 'inVivo',
  UploadedFileSource: 'file', ManuallyTypedSource: 'paste', CopySequence: 'copy',
  GenomeCoordinatesSource: 'genome', RepositoryIdSource: 'repository', AddgeneIdSource: 'repository',
  BenchlingUrlSource: 'repository', SnapGenePlasmidSource: 'repository', IGEMSource: 'repository',
  SEVASource: 'repository', OpenDNACollectionsSource: 'repository', EuroscarfSource: 'repository', WekWikGeneIdSource: 'repository', NCBISequenceSource: 'repository',
};
const methods: Record<string, string> = {
  pcr: 'pcr', restriction: 'restriction', restriction_enzyme_digestion: 'restriction', ligation: 'ligation', gibson_assembly: 'gibson',
  homologous_recombination: 'homologous', restriction_and_ligation: 'goldenGate', gateway: 'gateway',
  oligonucleotide_hybridization: 'hybridization', crispr: 'crispr', cre_lox_recombination: 'recombinase',
  recombinase: 'recombinase', polymerase_extension: 'polymerase',
  read_from_file: 'file', manually_typed: 'paste', genome_coordinates: 'genome',
  selection_material: 'copy', previewImportMaterials: 'file', previewUseMaterial: 'copy', previewAnnotationChange: 'annotation',
  previewPrimerLibraryChange: 'primerLibrary', primer_design: 'primerDesign',
  previewMarkDownstreamPending: 'recompute', previewKeepCurrentVersion: 'recompute', recompute: 'recompute', replay_project: 'replay', previewDesignateTarget: 'target',
  previewProjectDetails: 'details', previewRenameMaterial: 'details', previewDeleteBranch: 'delete',
  previewRemoveAttachment: 'delete', previewCopyBranch: 'copy', previewCreateStep: 'createStep',
  previewInsertStep: 'createStep', previewUpdateStep: 'updateStep', previewVerificationImport: 'file',
  edit: 'edit', 'Finalize draft': 'draft',
};
const editTypes: Record<string, string> = { feature: 'annotation', annotation: 'annotation', sequence: 'edit', primer: 'primerBinding', 'primer-window': 'primerBinding', 'terminal-edit': 'terminal' };

export function historyOperationType(entry: Entry, initial = false) {
  const operation: Pick<NonNullable<Entry['operation']>, 'method' | 'kind' | 'sourceType'> = entry.operation ?? {};
  // Administrative changes must not be mistaken for the type of their affected material.
  if (operation.method?.startsWith('preview') && methods[operation.method]) return methods[operation.method];
  if (entry.editType) return editTypes[entry.editType] || 'edit';
  if (operation.kind === 'draft') return 'draft';
  if (operation.kind === 'edit') return 'edit';
  if (operation.kind === 'primers') return 'primerDesign';
  if (operation.sourceType && sourceTypes[operation.sourceType]) return sourceTypes[operation.sourceType];
  if (operation.method && methods[operation.method]) return methods[operation.method];
  if (operation.method?.startsWith('repository_id/')) return 'repository';
  if (entry.isDraft || entry.hasDraft) return 'draft';
  if (initial && !entry.operation) return 'initial';
  return 'unknown';
}

export function useOperationTypeLabel(type: string) {
  const { t } = useTranslation('ui');
  return t('operationTypes.' + (icons[type] ? type : 'unknown'));
}

export default function OperationTypeIcon({ type, fontSize = 'small', decorative = false }: { type: string; fontSize?: SvgIconProps['fontSize']; decorative?: boolean }) {
  const label = useOperationTypeLabel(type);
  const Icon = icons[type] || icons.unknown;
  if (decorative) return <Icon fontSize={fontSize} color="inherit" aria-hidden="true" />;
  return <Tooltip title={label}><span role="img" aria-label={label} style={{ display: 'inline-flex' }}><Icon fontSize={fontSize} color="inherit" /></span></Tooltip>;
}
