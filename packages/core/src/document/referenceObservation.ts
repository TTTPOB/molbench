import type { Identifier, ProjectReferenceKind } from '@molbench/protocol/schema';
import type { businessErrorData } from '@molbench/protocol/errors';
import type { ReferenceLocation, ReferenceLocator } from './referencePath.ts';

export type ReferenceChain = 'verified' | 'changed' | 'incomplete' | 'invalid';
export type ReferenceIssue = ReturnType<typeof businessErrorData> & { status: 'missing' | 'inaccessible' | 'invalid'; pathChain: ReferenceLocation[] };
export type ReferenceObservation = {
  sourceId: number;
  locator: ReferenceLocator;
  location?: ReferenceLocation;
  kind: ProjectReferenceKind;
  direct: 'matches' | 'changed' | null;
  changeReason?: 'target-replaced' | 'material-changed';
  materialLayer?: 'sequence' | 'attachments';
  chain: ReferenceChain;
  accepted: { targetId?: number; digest?: string; digestVersion?: number };
  relocationCandidates?: ReferenceLocation[];
  locationUpdated?: boolean;
  observed?: { targetId: number; digest: string; digestVersion: number };
  issue?: ReferenceIssue;
  chainIssue?: ReferenceIssue;
};

export type AttachmentChange = { field: string; id?: Identifier; name?: string; change: 'local-addition' | 'local-edit' | 'local-removal' | 'unattributed' };
export type ReferenceCandidateMetadata = {
  referenceObservation: ReferenceObservation;
  referenceDependencies: { location: ReferenceLocation; references: ReferenceObservation[] }[];
  referenceWarning?: { code: string; chain: Exclude<ReferenceObservation['chain'], 'verified'>; issue?: ReferenceObservation['chainIssue'] };
  attachmentOverwrites?: { attribution: 'known' | 'unavailable'; entries: AttachmentChange[] };
};
