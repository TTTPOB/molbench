import { decodeBusinessError } from '@molbench/protocol/errors';
import type { CompressedSegment, Envelope, History } from '@molbench/protocol/schema';
import { CoreError, objectRecord, requireCore, type Refine } from './shared.ts';
import { validateProject, readNativeDocument } from './projectModel.ts';
import { validateBaselineDismissal, validateEnvelope, validateState, type ValidatedEnvelope } from './projectEnvelope.ts';
import { validateHistoryEntry, type ValidatedHistory, type ValidatedEntry, type ValidatedState } from './historyModel.ts';
import { readAttachments, validateAttachmentRefs } from './attachmentRegistry.ts';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';

export function nativeReadError(cause: unknown, code: CoreError['code'], prefix: string) {
  if (decodeBusinessError(cause)) return cause;
  const message = typeof cause === 'object' && cause !== null && 'message' in cause ? cause.message : undefined;
  return new CoreError(code, prefix + message);
}

export type DeferredHistory = Pick<History, 'checkpoints' | 'trimmedCount' | 'retainedStates'> & {
  cursor: number; limit: number; baseline: Refine<NonNullable<History['baseline']>, { entry: ValidatedEntry }>;
  entries: ValidatedEntry[]; currentState: ValidatedState; deferredSegment: CompressedSegment;
};
export type NativeEnvelope = Refine<ValidatedEnvelope, { history: ValidatedHistory | DeferredHistory; document?: unknown; recovery?: unknown }>;
export function isDeferredHistory(history: History | null | undefined): history is DeferredHistory;
export function isDeferredHistory(history: unknown): history is Record<string, unknown>;
export function isDeferredHistory(history: unknown) { return objectRecord(history) && !!history.deferredSegment; }

export function validateNativeEnvelope<Input extends Envelope | null | undefined>(input: Input): Refine<NonNullable<Input>, Pick<NativeEnvelope, 'project' | 'schemaVersion' | 'history' | 'document' | 'recovery'>>;
export function validateNativeEnvelope(input: unknown): NativeEnvelope;
export function validateNativeEnvelope(envelope: unknown): NativeEnvelope {
  if (!objectRecord(envelope) || !isDeferredHistory(envelope.history)) return validateEnvelope(envelope);
  requireCore(envelope.schemaVersion === 1, 'UNSUPPORTED_SCHEMA', 'Only complete project schemaVersion 1 is supported');
  const documentKind = readNativeDocument(envelope.document)?.kind ?? 'project';
  const project = validateProject(envelope.project, 'project', { documentKind });
  const { registry, attachments } = readAttachments(envelope.attachments || []);
  validateAttachmentRefs(project, registry);
  const h = envelope.history;
  requireCore(Array.isArray(h.entries) && typeof h.cursor === 'number' && Number.isInteger(h.cursor) && h.cursor >= 0 && h.cursor <= h.entries.length
    && typeof h.limit === 'number' && Number.isInteger(h.limit) && h.limit > 0 && objectRecord(h.baseline) && objectRecord(h.baseline.entry) && h.baseline.entry.id
    && objectRecord(h.currentState) && h.currentState.project, 'INVALID_HISTORY', 'The uncompressed history header is incomplete');
  const baselineMeta = validateHistoryEntry(h.baseline.entry, 'history header.baseline.entry');
  const rawEntries: unknown[] = h.entries;
  const entriesMeta = rawEntries.map((entry, index) => validateHistoryEntry(entry, `history header.entries[${index}]`));
  const entryIds = new Map([[baselineMeta.id, 0], ...entriesMeta.map((entry, index) => [entry.id, index + 1] as const)]);
  const currentState = validateState(h.currentState, registry, 'history header.currentState', { index: h.cursor, entryIds, documentKind });
  validateBaselineDismissal(envelope, h.cursor, !!currentState.draft);
  const { deferredSegment, currentState: storedCurrent, ...header } = h;
  const shape = readCanonicalDto('History', header);
  const segment = readCanonicalDto('CompressedSegment', deferredSegment);
  const baselineEntry = { ...readCanonicalDto('Entry', h.baseline.entry), id: baselineMeta.id, timestamp: baselineMeta.timestamp };
  const entries = rawEntries.map((entry, index) => ({ ...readCanonicalDto('Entry', entry), id: entriesMeta[index].id, timestamp: entriesMeta[index].timestamp }));
  return { ...envelope, schemaVersion: 1, project, attachments,
    history: { ...shape, cursor: h.cursor, limit: h.limit, baseline: { ...shape.baseline, entry: baselineEntry }, entries, currentState, deferredSegment: segment } };
}
