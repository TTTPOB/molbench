import type { Attachment, Location, MOLECULE_ANNOTATION_COLLECTIONS, Molecule, MoleculeRecord, PrimerBinding, PrimerCheck, PrimerDesignPair, PrimerDesignTemplate,
  PrimerDetailsResponse, PrimerPairCheck, Revision, Source, SourceInput, ThermodynamicResult } from '@molbench/protocol/schema';
import type { deletionImpact, historyImpact } from '@molbench/protocol/deletionImpact';
import type { ReferenceCandidateMetadata } from './referenceObservation.ts';
import type { importedMaterial, MaterialRecord } from './materialRecord.ts';
import type { Refine } from './shared.ts';
import type { ProjectConstruction } from './editAdapter.ts';
import type { NativeEnvelope } from './nativeStorage.ts';
import type { ValidatedProject } from './projectModel.ts';
import type { IdentifiedMolecule } from './annotationGeometry.ts';
import type { EditEventInput, NormalizedSequenceData, readCanonicalEditEvent } from './sequenceData.ts';
import type { inputImpact } from './inputImpact.ts';
import type { analyzeEditBiology } from '../biologicalChecks.ts';
import type { sequenceSummary } from '../sequenceSummary.ts';

import type { MolecularMethod } from '../molecularMethods.ts';

type Primer = ValidatedProject['strategy']['primers'][number];
type RequestDescriptor<Method extends string, Data> = { method: Method; requestData: Data; params: Record<string, unknown> };
export type ReplayRequest = RequestDescriptor<MolecularMethod, {
  source: Source; sequences: (Molecule & { sequence: string })[]; primers?: Primer[]; guides?: Primer[];
}> | RequestDescriptor<'oligonucleotide_hybridization', { source: Source & { id: number }; primers: Primer[] }>;
export type PreviewRequest = ReplayRequest
  | RequestDescriptor<`repository_id/${string}`, { id: number; type: unknown }>
  | RequestDescriptor<'repository_id', Source & { id: number }>
  | RequestDescriptor<'genome_coordinates', Record<string, unknown>>
  | RequestDescriptor<'read_from_file', { multipart: { field: string; name: string; size: number; type: string; lastModified?: number }[] }>
  | RequestDescriptor<'manually_typed', { source: { id: number }; sequence: Molecule & { sequence: string } }>;

export type OperationSource = Source & { id: number; type: string; input: (SourceInput & { sequence: number })[] };
export type OperationSequence = MoleculeRecord & { molecular_content: IdentifiedMolecule };
type MaterialSelection = { materialRecords: (MaterialRecord & { summary: ReturnType<typeof sequenceSummary> })[];
  selectedRecords: number[]; warnings: unknown[] };
type NoSelection = { materialRecords?: undefined; selectedRecords?: undefined };
type Check = { status: string; label: string };
type PrimerPartition = PrimerCheck & { annealingSequence: string | null; tail: string | null };
type DesignedPrimers = {
  kind: 'primers'; project: ValidatedProject; primers: Primer[]; pairs: PrimerDesignPair[];
  label: { code: string; params: { v0: 'gibson_assembly' | 'homologous_recombination' | 'simple_pair' | 'gateway_bp' | 'ebic'; v1: number } };
  templateRefs: (PrimerDesignTemplate | null)[]; warnings: never[]; checks: Check[]; limitations: string;
  primerChecks: Refine<PrimerPartition, { primerId: number; name: string; sequence: string; fullPrimer: PrimerDetailsResponse;
    templateId: number | null; templateStrand: number | null; templateLocation: Location | null; annealingRegion: PrimerDetailsResponse | null;
    bindingStatus: string; explanation: string; bindings: (PrimerCheck & { annealingSequence: string; tail: string })[] }>[];
  pairChecks: (PrimerPairCheck & { heterodimer: ThermodynamicResult })[];
};

type CandidateStep = { sourceId: number; outputId: number; method: string; status: 'succeeded'; candidateCount: number; inputIds?: readonly number[] };
type DroppedAttachment = { sequenceId: number; sourceId: number; outputId: number; attachmentId: string | null; fileName: string | null };
type AnnotationCounts = { removed: number; added: number; updated: number };
type ProjectChange<Project = ValidatedProject> = {
  replay?: { status: 'ready'; outputId: number; idMap: Record<string, number>; steps: CandidateStep[]; droppedAttachmentRefs: DroppedAttachment[]; warnings: unknown[] };
  kind: 'project'; project: Project; source?: Source; sequence?: MoleculeRecord;
  downstream?: { sequenceId: number; pendingIds: number[] }; keptCurrentVersion?: { sequenceId: number; clearedPendingIds: number[] };
  annotations?: AnnotationCounts & { changed: boolean; sequences: (AnnotationCounts & { sequenceId: number })[] };
  renamed?: { sequenceId: number; name: string | null;
    annotations: { annotationId: string; collection: typeof MOLECULE_ANNOTATION_COLLECTIONS[number]; from: string | null; to: string }[];
    bindings?: { annotationId: string | null; from: PrimerBinding['name'] | null; to: string }[] }[];
  addedIds?: number[]; deletedIds?: number[]; sourceIds?: number[]; sequenceIds?: number[]; attachmentIds?: (string | undefined)[];
  insertedSourceId?: number; copiedSequenceId?: number; copiedSourceIds?: number[]; targetSequenceId?: number | null;
  retainedPrimers?: { primerId: number; affectedSteps: ReturnType<typeof inputImpact> }[]; pending?: number[];
  destination?: 'new-molecule' | 'current-document'; canCommit?: boolean;
  imported?: ReturnType<typeof importedMaterial>[];
  steps?: CandidateStep[];
};

type Edit<Data, Event> = {
  kind: 'edit'; targetId: number; sequenceData: Data; baseSequenceData?: Data; events: Event[];
  detachReference?: boolean; checks?: Check[]; featurePolicy?: string;
};

type AnnotationImpact = { sourceId: number; count: number; ids: string[]; names: (string | null)[]; types: string[] };
type CandidateFields<Project, Event> = Partial<ReferenceCandidateMetadata> & Partial<ReturnType<typeof sequenceSummary>> & {
  project?: Project; sequence?: MoleculeRecord; addedPrimerIds?: number[];
  index?: number; outputMode?: string; limitations?: string; templateRefs?: DesignedPrimers['templateRefs'];
  order?: OperationSource['input']; junctions?: OperationSource['input'];
  primerChecks?: DesignedPrimers['primerChecks']; pairChecks?: DesignedPrimers['pairChecks'];
  events?: Event[]; checks?: Check[]; biologicalChecks?: ReturnType<typeof analyzeEditBiology>;
  annotationOverwrites?: AnnotationImpact[]; annotationRestorations?: AnnotationImpact[];
  droppedAttachmentRefs?: DroppedAttachment[];
  [key: string]: unknown;
  source?: Partial<Source>; sequenceData?: Partial<Molecule>; baseSequenceData?: Partial<Molecule>;
  primers?: Primer[]; pairs?: PrimerDesignPair[]; draftVersion?: number;
  imported?: ProjectChange['imported']; steps?: ProjectChange['steps'];
  canCommit?: boolean; destination?: ProjectChange['destination'];
  candidateId: string; label?: unknown; warnings?: unknown[]; attachments?: (Attachment & { id: string })[];
  historyImpact?: ReturnType<typeof historyImpact>; deletionImpact?: ReturnType<typeof deletionImpact>;
  affectedSteps?: ReturnType<typeof inputImpact>; changedPrimerIds?: number[]; changedInputIds?: number[];
  outputId?: number | null; outputIds?: number[]; targetId?: number | null; targetSourceId?: number;
};

// Known payloads must not cross candidate kinds, even though previews retain extension metadata.
type NoEdit = { sequenceData?: undefined; baseSequenceData?: undefined; events?: undefined };
type NoPrimers = { primers?: undefined; pairs?: undefined; primerChecks?: undefined; pairChecks?: undefined };
type NoProduct = NoSelection & { source?: undefined; sequence?: undefined; imported?: undefined; steps?: undefined };
type NoEnvelope = { envelope?: undefined };

// Only operations tied to a request need a fully identified source for replay.
type CandidatePayload<S, Envelope, Data, Event, Project> = CandidateFields<Project, Event> & (
  | (NoEnvelope & NoEdit & NoPrimers & ProjectChange<Project> & (MaterialSelection | NoSelection))
  | (NoEnvelope & NoEdit & NoPrimers & NoSelection & {
    kind: 'operation'; project?: undefined; source: S; sequence: OperationSequence; outputMode?: string; label?: string | null;
  })
  | (NoEnvelope & NoProduct & NoEdit & DesignedPrimers)
  | (NoEnvelope & NoProduct & NoPrimers & Edit<Data, Event> & { project?: undefined })
  | (NoEnvelope & NoProduct & NoPrimers & NoEdit & { kind: 'draft'; targetId: number; draftVersion: number; project: ValidatedProject })
  | (NoProduct & NoPrimers & NoEdit & { project?: undefined } & (
    | { kind: 'open-project'; envelope: Envelope }
    | { kind: 'new-project'; envelope: Envelope }
  ))
);
export type StoredCandidate<S = Partial<Source>> = CandidatePayload<S, NativeEnvelope, NormalizedSequenceData, ReturnType<typeof readCanonicalEditEvent>, ValidatedProject>;
type IncomingCandidate<S = Partial<Source>> = CandidatePayload<S, unknown, Partial<Molecule>, EditEventInput, ProjectConstruction>;

type PreviewFields<Basis> = {
  [key: string]: unknown;
  baseState: Basis; method?: unknown; label?: unknown; previewId?: string; presentation?: 'inline' | 'panel';
  warnings?: unknown[]; params?: Record<string, unknown>; inputs?: SourceInput[] | PrimerDesignTemplate[] | Record<string, unknown>;
};
type PreviewCandidates<Minimal, Requested> = { request?: undefined; candidates: Minimal[] }
  | { request: PreviewRequest; candidates: Requested[] };
export type CheckedPreview<Basis> = PreviewFields<Basis> & PreviewCandidates<StoredCandidate, StoredCandidate<OperationSource>>;
export type PreviewSubmission = PreviewFields<Revision> & PreviewCandidates<IncomingCandidate, IncomingCandidate<OperationSource>>;
