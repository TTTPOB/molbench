import { createContext, useContext } from 'react';
import type { ComponentProps, ComponentType, PropsWithChildren, ReactNode } from 'react';
import type { ValidatedDraft } from '@molbench/core/document/projectEnvelope';
import type { Annotation, BindingEvidence, ExportOmission, GatewaySitesResponse, Identifier, Location, Molecule, PrimerDesignPair, Revision, Span } from '@molbench/protocol/schema';
import type { Command } from '@molbench/protocol';
import type { DeepLinkView } from '@molbench/protocol/deepLinks';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { ViewportSelection } from '@molbench/protocol/session';
import type { DocumentViewState, EditorEditRequest, EditorSource, ViewIntent, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { computeOperationCandidates } from '@molbench/core/executeOperation';
import type { buildRequest } from '@molbench/core/operations/molecularRequests';
import type { acquireMaterial } from '@molbench/core/operations/materialRequests';
import type { branchImpact, ProjectChangeSummary } from '@molbench/core/operations/projectChanges';
import type { computePrimerDeletionImpact } from '@molbench/core/document/primerDeletion';
import type { describeScheme } from '@molbench/core/document/projectTarget';
import type { dialogPrimerChange, searchPrimerBindings } from '@molbench/core/primerBindingSearch';
import type { inspectTerminalState } from '@molbench/core/terminalEditing';
import type ManualPrimerDialog from './primers/ManualPrimerDialog';
import type PrimerBindingPreview from './primers/PrimerBindingPreview';

export interface SequenceFileExport {
  readonly documentKey: string;
  readonly sequenceId: number;
  readonly name: string;
  save: (format: 'genbank' | 'fasta', name: string) => Promise<{ omissions?: readonly ExportOmission[] } | undefined>;
}

type PrimerSearchInput = Omit<Parameters<typeof searchPrimerBindings>[0], 'sequenceData' | 'templateSequence' | 'api' | 'settings'>;
type PrimerEditInput = Parameters<typeof dialogPrimerChange>[0] & { targetId: Identifier; actor?: string };
export interface WorkbenchDecision {
  title: ReactNode;
  message?: ReactNode;
  input?: { label: string; defaultValue: string; validate?: (value: string) => string | undefined };
  destination?: { roots: readonly { label: string; handle: FileSystemDirectoryHandle }[]; label: string;
    initial?: { rootIndex: number; directory: FileSystemDirectoryHandle; path: string } };
  options: readonly { value: string; label: ReactNode; destructive?: boolean; primary?: boolean; onChoose?: (input: string) => unknown }[];
  timeoutMs?: number;
}

/** Values are supplied by WorkbenchShell's one workbenchView producer, not persisted content. */
export interface WorkbenchView {
  getDocumentViewState: () => DocumentViewState | null;
  requestDecision: (decision: WorkbenchDecision) => Promise<unknown>;
  onCanonicalSelectionChange: (selection: ViewSelection | null, intent?: ViewIntent) => unknown;
  onSelectionPendingChange: (pending: boolean) => void;
  getAgentSelection: () => ViewportSelection | null | undefined;
  getCurrentEditorSource: () => (Omit<EditorSource, 'molecule' | 'sequenceId'> & { readonly sequenceId: number; readonly molecule: Readonly<ValidatedDraft['sequenceData']> }) | null;
  subscribeEditorSource: (listener: () => void) => () => void;
  getHasDraft: () => boolean;
  getBusy: () => boolean;
  pinReference?: () => void;
  prepareSelectionLink?: (selection: { sequenceId: number; span: Span; context: CoordinateContext; view?: DeepLinkView }) => Promise<{ link: string } | { reason: string }>;
  onRecompute: () => Promise<void>;
  getScheme: () => ReturnType<typeof describeScheme> | null;
  getTargetName: () => Molecule['name'] | null;
  getProjectName: () => string;
  onRenameProject: (name: string) => Promise<unknown>;
  onDesignateTarget: (sequenceId: number | null) => Promise<unknown>;
  getBaseSequenceData: (id: Identifier) => Readonly<ValidatedDraft['sequenceData']>;
  /** Published project content, without the draft visible on the current Main canvas. */
  getConfirmedSequenceData: (id: Identifier) => ReturnType<typeof import('@molbench/core/sequenceProjection').projectBaseSequenceData> | null;
  getEditorSelection: () => ViewportSelection | null;
  bindSequenceExport: (id: number) => SequenceFileExport;
  getMaterialDisplayName: (id: Identifier) => Molecule['name'];
  openExistingPrimerBindings: (request: { primerId: number }) => void;
  openTaskTemplate: (id: number) => Promise<unknown>;
  designTaskPrimers: (command: Record<string, unknown>) => Promise<unknown>;
  getSearchPrimerBindings: () => ((request: PrimerSearchInput) => Promise<BindingEvidence>) | undefined;
  findGatewaySites: (request: { sequenceId: Identifier; greedy?: boolean }) => Promise<GatewaySitesResponse>;
  calculatePrimerEnzymeProduct: (request: { sequenceData: Pick<EditorSource["molecule"], "id" | "sequence" | "circular" | "overhang_crick_3prime" | "overhang_watson_3prime">; bases: string; editedPrimerId?: number; sources?: readonly Pick<import('@molbench/protocol/schema').Source, 'id' | 'type' | 'input'>[]; primers?: readonly Pick<import('@molbench/protocol/schema').Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[]; pcrContext?: { pair?: PrimerDesignPair | null; primers?: readonly Pick<import('@molbench/protocol/schema').Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[]; editedPrimerId?: number; formValues?: Parameters<typeof buildRequest>[1]['formValues'] }; currentSourceId?: number | null; currentPair?: PrimerDesignPair | null }) => Promise<Molecule | null>;
  getPrimerEnzymeSourceId: () => number | null;
  getPrimerEnzymePair: () => PrimerDesignPair | null;
  getRecordPrimerEdit: () => ((request: PrimerEditInput) => Promise<Revision>) | undefined;
  setAnnotationsHidden?: (annotationIds: readonly NonNullable<Annotation['id']>[], hidden: boolean) => Promise<unknown>;
  getInspectPrimerBinding: () => ((request: { sequenceId: Identifier; templateLocation?: Location | null; query?: Parameters<NonNullable<ComponentProps<typeof PrimerBindingPreview>['onInspect']>>[1] }) => void) | undefined;
  getInspectTerminalState: () => ((request: { sequenceId: Identifier; sequenceData?: Molecule }) => ReturnType<typeof inspectTerminalState>) | undefined;
  clearPrimerQuery: () => void;
  openStartingMaterial: () => void;
  openOperationTask: (request: { method: string; inputIds: readonly number[]; selection?: ViewSelection; parameters?: Record<string, unknown>; prepareSelection?: boolean }, returnFocus?: HTMLElement) => Promise<unknown>;
  previewTaskDraft: () => Promise<unknown>;
  commitProjectChange: (command: Command) => Promise<ProjectChangeSummary>;
  primerDeletionImpact: (primerIds: number[]) => ReturnType<typeof computePrimerDeletionImpact> & { baseState: Revision };
  importVerification: (id: NonNullable<Command<"previewVerificationImport">["sequenceId"]>, files: readonly File[], isCurrent: () => boolean) => Promise<unknown>;
  realignVerification: (sequenceId: number) => Promise<unknown>;
  readAttachment: ReturnType<typeof import('@molbench/core/document/controller').createCollabController>['getAttachment'];
  // Preview replies remain opaque here until the controller exports its authoritative candidate union.
  previewOperation: (command: Parameters<typeof computeOperationCandidates>[0]['command']) => Promise<unknown>;
  previewMaterial: (command: Parameters<typeof acquireMaterial>[1]) => Promise<unknown>;
  getTaskDraft: () => import('@molbench/core/document/controller').TaskDraft | null;
  subscribeTaskDraft: (listener: () => void) => () => void;
  updateTaskDraft: (command: Omit<Command<'updateTaskDraft'>, 'operation'>) => Promise<unknown>;
  discardTaskDraft: () => Promise<unknown>;
  flushTaskDraft: () => Promise<unknown>;
  importMaterials: (files: readonly File[]) => Promise<unknown>;
  branchImpact: (sourceId: number) => ReturnType<typeof branchImpact> | undefined;
  openSource: (sourceId: number) => Promise<boolean>;
  openReplacement: (id: number, reload?: boolean, documentKey?: string) => void;
  getDescriptionDraft: () => string | null;
  setDescriptionDraft: (value: string | null) => void;
  onSelectSequence: (id: number) => Promise<unknown>;
  NativeManualPrimerDialog: typeof ManualPrimerDialog;
  MainSequenceAnalysisProvider: ComponentType<PropsWithChildren>;
  onMaterialSelectionChange: (id: number, selection: Omit<ViewSelection, 'sequenceId'> | null, intent?: ViewIntent) => Promise<unknown>;
  onMaterialSelectionFinished: (id: number, selection: Omit<ViewSelection, 'sequenceId'> | null) => Promise<unknown>;
  // Opaque legacy editor proposals are interpreted only by the existing native edit ingress.
  getRecordEditorEdit: () => ((proposal: EditorEditRequest) => boolean | Promise<boolean>) | undefined;
  getRecordEditorInput: () => ((proposal: EditorEditRequest) => boolean | Promise<boolean>) | undefined;
  getContinuingEditorInput: (id: EditorSource['sequenceId']) => ReturnType<WorkbenchView['getRecordEditorInput']>;
  canEditorUndo: () => boolean;
  canEditorRedo: () => boolean;
  onEditorUndo: () => Promise<unknown> | undefined;
  onEditorRedo: () => Promise<unknown> | undefined;
  onNavigateView: (section: string) => Promise<unknown>;
}

const WorkbenchViewContext = createContext<WorkbenchView | null>(null);
export function useWorkbenchView(): WorkbenchView {
  const view = useContext(WorkbenchViewContext);
  if (view === null) throw new Error('useWorkbenchView requires WorkbenchViewContext.Provider');
  return view;
}
export default WorkbenchViewContext;
