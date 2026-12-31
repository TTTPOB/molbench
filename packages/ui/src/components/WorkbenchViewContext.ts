import { createContext, useContext, useSyncExternalStore } from 'react';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/with-selector';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ComponentProps, ComponentType, PropsWithChildren, ReactNode } from 'react';
import type { ValidatedDraft } from '@molbench/core/document/draftModel';
import type { BindingEvidence, ExportOmission, GatewaySitesResponse, Identifier, Location, Molecule, PrimerDesignPair, Revision, Span } from '@molbench/protocol/schema';
import type { Command } from '@molbench/protocol';
import type { DeepLinkView } from '@molbench/protocol/deepLinks';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { ViewportSelection } from '@molbench/protocol/session';
import type { DocumentViewState, EditorEditRequest, EditorSource, ViewIntent, ViewSelection } from '@molbench/core/editor/viewTypes';
import type { buildRequest } from '@molbench/core/operations/molecularRequests';
import type { branchImpact, ProjectChangeSummary } from '@molbench/core/operations/projectChanges';
import type { computePrimerDeletionImpact } from '@molbench/core/document/primerDeletion';
import type { describeScheme } from '@molbench/core/document/projectTarget';
import type { dialogPrimerChange, searchPrimerBindings } from '@molbench/core/primerBindingSearch';
import type { inspectTerminalState } from '@molbench/core/terminalEditing';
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
export interface EditorAccess {
  readonly controlsDraft: boolean;
  readonly annotationBlock: 'collab:sequenceToolCommands.synchronizing' | 'ui:navigationScope.draftReadOnly' | null;
  readonly contentBlock: EditorAccess['annotationBlock'] | 'collab:inputImpact.readOnly';
}

export interface DocumentViewport {
  getDocumentViewState: () => DocumentViewState | null;
}

export interface EditorSourceView {
  getCurrentEditorSource: () => (Omit<EditorSource, 'molecule' | 'sequenceId'> & { readonly sequenceId: number; readonly molecule: Readonly<ValidatedDraft['sequenceData']> }) | null;
  subscribeEditorSource: (listener: () => void) => () => void;
  getEditorSelection: () => ViewportSelection | null;
  getAgentSelection: () => ViewportSelection | null | undefined;
  MainSequenceAnalysisProvider: ComponentType<PropsWithChildren>;
}

export interface EditorChanges {
  getEditorAccess: () => EditorAccess;
  // Opaque legacy editor proposals are interpreted only by the existing native edit ingress.
  getRecordEditorEdit: () => ((proposal: EditorEditRequest) => boolean | Promise<boolean>) | undefined;
  getRecordEditorInput: () => ((proposal: EditorEditRequest) => boolean | Promise<boolean>) | undefined;
  setAnnotationsHidden?: (source: EditorSource, targets: readonly { collection: string; id: Identifier }[], hidden: boolean) => Promise<unknown>;
  canEditorUndo: () => boolean;
  canEditorRedo: () => boolean;
  onEditorUndo: () => Promise<unknown> | undefined;
  onEditorRedo: () => Promise<unknown> | undefined;
}

export interface SelectionActions {
  onCanonicalSelectionChange: (selection: ViewSelection | null, intent?: ViewIntent) => unknown;
  onSelectionPendingChange: (pending: boolean) => void;
  onMaterialSelectionChange: (id: number, selection: Omit<ViewSelection, 'sequenceId'> | null, intent?: ViewIntent) => Promise<unknown>;
  onMaterialSelectionFinished: (id: number, selection: Omit<ViewSelection, 'sequenceId'> | null) => Promise<unknown>;
  prepareSelectionLink?: (selection: { sequenceId: number; span: Span; context: CoordinateContext; view?: DeepLinkView }) => Promise<{ link: string } | { reason: string }>;
}

export interface Decisions {
  requestDecision: (decision: WorkbenchDecision) => Promise<unknown>;
}

export interface ProjectView {
  getProjectSnapshot: () => Readonly<ProjectSnapshotData>;
  subscribeProject: (listener: () => void) => () => void;
  getHasDraft: () => boolean;
  getBusy: () => boolean;
  getScheme: () => ReturnType<typeof describeScheme> | null;
  getTargetName: () => Molecule['name'] | null;
  getProjectName: () => string;
  /** Published project content, without the draft visible on the current Main canvas. */
  getConfirmedSequenceData: (id: Identifier) => ReturnType<typeof import('@molbench/core/sequenceProjection').projectBaseSequenceData> | null;
  getMaterialDisplayName: (id: Identifier) => Molecule['name'];
  branchImpact: (sourceId: number) => ReturnType<typeof branchImpact> | undefined;
  getInspectTerminalState: () => ((request: { sequenceId: Identifier; sequenceData?: Molecule }) => ReturnType<typeof inspectTerminalState>) | undefined;
}

export interface ProjectChanges {
  commitProjectChange: (command: Command) => Promise<ProjectChangeSummary>;
  onRenameProject: (name: string) => Promise<unknown>;
  onDesignateTarget: (sequenceId: number | null) => Promise<unknown>;
  onRecompute: () => Promise<void>;
  getDescriptionDraft: () => string | null;
  setDescriptionDraft: (value: string | null) => void;
}

export interface ProjectNavigation {
  onSelectSequence: (id: number) => Promise<unknown>;
  onNavigateView: (section: string) => Promise<unknown>;
  openReplacement: (id: number, reload?: boolean, documentKey?: string) => void;
  openSource: (sourceId: number) => Promise<boolean>;
}

export interface MaterialFiles {
  bindSequenceExport: (id: number) => SequenceFileExport;
  importMaterials: (files: readonly File[]) => Promise<unknown>;
}

export interface PrimerTools {
  openExistingPrimerBindings: (request: { primerId: number }) => void;
  getSearchPrimerBindings: () => ((request: PrimerSearchInput) => Promise<BindingEvidence>) | undefined;
  calculatePrimerEnzymeProduct: (request: { sequenceData: Pick<EditorSource["molecule"], "id" | "sequence" | "circular" | "overhang_crick_3prime" | "overhang_watson_3prime">; bases: string; editedPrimerId?: number; sources?: readonly Pick<import('@molbench/protocol/schema').Source, 'id' | 'type' | 'input'>[]; primers?: readonly Pick<import('@molbench/protocol/schema').Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[]; pcrContext?: { pair?: PrimerDesignPair | null; primers?: readonly Pick<import('@molbench/protocol/schema').Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[]; editedPrimerId?: number; formValues?: Parameters<typeof buildRequest>[1]['formValues'] }; currentSourceId?: number | null; currentPair?: PrimerDesignPair | null }) => Promise<Molecule | null>;
  getPrimerEnzymeSourceId: () => number | null;
  getPrimerEnzymePair: () => PrimerDesignPair | null;
  getRecordPrimerEdit: () => ((request: PrimerEditInput) => Promise<Revision>) | undefined;
  getInspectPrimerBinding: () => ((request: { sequenceId: Identifier; templateLocation?: Location | null; query?: Parameters<NonNullable<ComponentProps<typeof PrimerBindingPreview>['onInspect']>>[1] }) => void) | undefined;
  clearPrimerQuery: () => void;
  primerDeletionImpact: (primerIds: number[]) => ReturnType<typeof computePrimerDeletionImpact> & { baseState: Revision };
}

export interface TaskLaunch {
  openOperationTask: (request: { method: string; inputIds: readonly number[]; selection?: ViewSelection; parameters?: Record<string, unknown>; prepareSelection?: boolean }, returnFocus?: HTMLElement) => Promise<unknown>;
  openStartingMaterial: () => void;
}

export interface TaskDraftActions {
  previewTaskDraft: () => Promise<unknown>;
  getTaskDraft: () => import('@molbench/core/document/taskDraft').TaskDraft | null;
  subscribeTaskDraft: (listener: () => void) => () => void;
  updateTaskDraft: (command: Omit<Command<'updateTaskDraft'>, 'operation'>) => Promise<unknown>;
  chooseStartingSource: (type: string) => Promise<'start' | 'continue' | 'cancel'>;
  discardTaskPreview: () => Promise<unknown>;
  discardTaskDraft: () => Promise<boolean>;
  flushTaskDraft: () => Promise<unknown>;
  openTaskTemplate: (id: number) => Promise<unknown>;
  designTaskPrimers: (command: Record<string, unknown>) => Promise<unknown>;
  findGatewaySites: (request: { sequenceId: Identifier; greedy?: boolean }) => Promise<GatewaySitesResponse>;
}

export interface VerificationActions {
  importVerification: (id: NonNullable<Command<"previewVerificationImport">["sequenceId"]>, files: readonly File[], isCurrent: () => boolean) => Promise<unknown>;
  realignVerification: (sequenceId: number) => Promise<unknown>;
  readAttachment: ReturnType<typeof import('@molbench/core/document/controller').createCollabController>['getAttachment'];
}

export interface WorkbenchPorts {
  readonly documentViewport: DocumentViewport;
  readonly editorSourceView: EditorSourceView;
  readonly editorChanges: EditorChanges;
  readonly selectionActions: SelectionActions;
  readonly decisions: Decisions;
  readonly projectView: ProjectView;
  readonly projectChanges: ProjectChanges;
  readonly projectNavigation: ProjectNavigation;
  readonly materialFiles: MaterialFiles;
  readonly primerTools: PrimerTools;
  readonly taskLaunch: TaskLaunch;
  readonly taskDraftActions: TaskDraftActions;
  readonly verificationActions: VerificationActions;
}

const WorkbenchViewContext = createContext<WorkbenchPorts | null>(null);
export const WorkbenchViewProvider = WorkbenchViewContext.Provider;

function usePorts(): WorkbenchPorts {
  const ports = useContext(WorkbenchViewContext);
  if (!ports) throw new Error('Workbench components require WorkbenchViewProvider');
  return ports;
}

export function useDocumentViewport() { return usePorts().documentViewport; }
export function useEditorSourceView() { return usePorts().editorSourceView; }
export function useEditorChanges() { return usePorts().editorChanges; }
export function useSelectionActions() { return usePorts().selectionActions; }
export function useDecisions() { return usePorts().decisions; }
export function useProjectView() { return usePorts().projectView; }

/** Select only confirmed document facts. Draft DNA belongs to the editor source. */
export function useProjectSelector<T>(select: (project: Readonly<ProjectSnapshotData>) => T, equal?: (a: T, b: T) => boolean) {
  const { subscribeProject, getProjectSnapshot } = useProjectView();
  return useSyncExternalStoreWithSelector(subscribeProject, getProjectSnapshot, getProjectSnapshot, select, equal);
}

export function usePublishedSequenceId() {
  const { getCurrentEditorSource, subscribeEditorSource } = useEditorSourceView();
  const read = () => getCurrentEditorSource()?.sequenceId ?? null;
  return useSyncExternalStore(subscribeEditorSource, read, read);
}
export function useProjectChanges() { return usePorts().projectChanges; }
export function useProjectNavigation() { return usePorts().projectNavigation; }
export function useMaterialFiles() { return usePorts().materialFiles; }
export function usePrimerTools() { return usePorts().primerTools; }
export function useTaskLaunch() { return usePorts().taskLaunch; }
export function useTaskDraftActions() { return usePorts().taskDraftActions; }
export function useVerificationActions() { return usePorts().verificationActions; }
