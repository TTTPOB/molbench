import type { LibraryRoot, validateBinding } from '@molbench/protocol';
import type { Viewport, ViewportSelection } from '@molbench/protocol/session';
import type { SessionRuntime } from './load-runtime.ts';
import type { AgentAnalysisOperation, OperationOutcome } from '@molbench/protocol/operations';

export type DocumentCapabilities = ReturnType<SessionRuntime['createDocumentCommandExecutors']>;
export type DocumentResultMap = { [Operation in keyof DocumentCapabilities['commands']]: Awaited<ReturnType<DocumentCapabilities['commands'][Operation]>> } & {
  commitCandidate: Awaited<ReturnType<DocumentCapabilities['commitDocumentCandidate']>>;
  discardPreview: Awaited<ReturnType<DocumentCapabilities['discardDocumentPreview']>>;
};
export type Controller = ReturnType<SessionRuntime['createCollabController']>;
export type Binding = ReturnType<typeof validateBinding>;
export type DocumentView = { key: string; sessionKey: string; kind: 'project' | 'molecule' | 'project-node'; name?: string | null; sequenceId?: number | null };
export type AgentAnalysis = { contentVersion: number; value: OperationOutcome<DocumentResultMap, AgentAnalysisOperation> & { at: number } };
export type AddOptions = { binding?: Binding | null; name?: string | null; unsavedContent?: boolean };
export type PendingOpen = AddOptions & { previewId: string; candidateId: string; kind: 'new' | 'open'; envelope: ReturnType<SessionRuntime['validateNativeEnvelope']>; name: string | null };

export const createViewportSelections = (): Record<Viewport, { selection: ViewportSelection | null; selectionVersion: number }> => ({ browser: { selection: null, selectionVersion: 0 }, agent: { selection: null, selectionVersion: 0 } });

export type ReplyMetadata = { stateSeq: number; revision: number; workspaceRevision: number };
export function sessionReply<Result>(metadata: ReplyMetadata, result: Result) { return { ok: true, ...metadata, result }; }
export type EditAccepted = { status: 'accepted'; documentKey: string; baseState: ReturnType<Controller['getState']>['baseState'] };
export type EditReceipt = { batchId: string; result: EditAccepted; receipt?: ReturnType<typeof sessionReply<EditAccepted>> };
export type SessionRecord = {
  key: string; kind: NonNullable<NonNullable<ReturnType<Controller['exportProject']>['document']>['kind']>; c: Controller; name: string | null; binding: Binding | null;
  selections: ReturnType<typeof createViewportSelections>; unsavedContent: boolean; agentSeenContentVersion?: number | null;
  editReceipts?: Map<string, EditReceipt>
} & Pick<Parameters<SessionRuntime['createDocumentCommandExecutors']>[0]['record'], 'replayResult' | 'replayBaseState'>;

export type CapturedRecord = Omit<SessionRecord, 'c' | 'selections'> & Partial<Pick<SessionRecord, 'selections'>> & { recovery: ReturnType<Controller['captureRecovery']> };
export type Capture = {
  roots: LibraryRoot[]; workspaceRevision: number; documents: DocumentView[]; activeDocument: string | null;
  pendingOpen: PendingOpen | null; records: CapturedRecord[];
};
export type FailedRecord = { record: CapturedRecord; views: DocumentView[]; error: import('@molbench/protocol/errors').BusinessErrorData };

type FileRecord = Readonly<Pick<SessionRecord, 'kind' | 'name' | 'binding' | 'unsavedContent'> & { c: Pick<Controller, 'getState'> }>;
export function dirty(record: FileRecord) { return record.c.getState().dirty || record.unsavedContent; }
export function displayName(record: FileRecord) { return record.binding?.displayName || (record.kind === 'project' && record.c.getState().project.name) || record.name || null; }
export function fileStatus(record: FileRecord) { return { state: dirty(record) ? 'unsaved' : record.binding ? 'clean' : 'unwritten', fileName: displayName(record), binding: record.binding }; }
