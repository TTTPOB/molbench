import type { Attachment, CompressedSegment, Envelope, History } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { t } from '@molbench/i18n/runtime';
import { CoreError, requireCore } from './shared.ts';
import { validateProject, validateEnvelope, readNativeDocument, validateHistoryEntry, validateState, type Refine, type ValidatedEnvelope, type ValidatedHistory, type ValidatedEntry, type ValidatedState, objectRecord } from './projectEnvelope.ts';
import { createAttachmentRegistry, validateAttachmentRefs } from './attachmentRegistry.ts';
import { decodeNativeHistory } from './projectArchiveProtobuf.ts';
import { segmentProblem, unpackSegment } from './compression.ts';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { stateAt } from './timeline.ts';
import { diffState } from './changes.ts';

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
  const attachmentInput = envelope.attachments || [];
  const registry = createAttachmentRegistry(attachmentInput);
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
  const { deferredSegment, currentState: storedCurrent, ...header } = h;
  const shape = readCanonicalDto('History', header);
  const segment = readCanonicalDto('CompressedSegment', deferredSegment);
  const baselineEntry = { ...readCanonicalDto('Entry', h.baseline.entry), id: baselineMeta.id, timestamp: baselineMeta.timestamp };
  const entries = rawEntries.map((entry, index) => ({ ...readCanonicalDto('Entry', entry), id: entriesMeta[index].id, timestamp: entriesMeta[index].timestamp }));
  // The existing registry has checked this array and every attachment; keep its original order.
  const attachments = (attachmentInput as unknown[]).map(item => registry[String(objectRecord(item) ? item.id : undefined)]);
  return { ...envelope, schemaVersion: 1, project, attachments,
    history: { ...shape, cursor: h.cursor, limit: h.limit, baseline: { ...shape.baseline, entry: baselineEntry }, entries, currentState, deferredSegment: segment } };
}

export function resolveNativeHistory(envelope: NativeEnvelope): ValidatedHistory;
export function resolveNativeHistory(envelope: Envelope): History;
export function resolveNativeHistory(envelope: Envelope | NativeEnvelope) {
  const summary = envelope.history;
  if (!isDeferredHistory(summary)) return summary;
  let history;
  try { history = decodeNativeHistory(unpackSegment(summary.deferredSegment, 'History')); }
  catch (cause) {
    if (cause instanceof CoreError || (typeof cause === 'object' && cause !== null && 'params' in cause && cause.params)) throw cause;
    const message = typeof cause === 'object' && cause !== null && 'message' in cause ? cause.message : undefined;
    throw new CoreError('INVALID_HISTORY', 'Cannot read the saved history: ' + message);
  }
  requireCore(history.cursor === summary.cursor && history.limit === summary.limit
    && history.trimmedCount === summary.trimmedCount && history.entries.length === summary.entries.length
    && history.baseline?.entry?.id === summary.baseline.entry.id
    && history.entries.every((entry, i) => entry.id === summary.entries[i].id),
  'INVALID_HISTORY', 'The compressed history does not match its uncompressed header');
  const validated = validateEnvelope({ ...envelope, history }).history;
  for (const [entry, header, path] of [
    [validated.baseline.entry, summary.baseline.entry, 'history.baseline.entry'] as const,
    ...validated.entries.map((entry, index) => [entry, summary.entries[index], `history.entries[${index}]`] as const),
  ]) {
    for (const [field, expected, actual] of [
      ['editType', header.editType, entry.editType],
      ['operation.method', header.operation?.method, entry.operation?.method],
      ['operation.sourceType', header.operation?.sourceType, entry.operation?.sourceType],
    ]) {
      if (!(expected === undefined || expected === actual)) throw businessError('INVALID_HISTORY_ENTRY', { path: path + '.' + field, id: entry.id }, { path: path + '.' + field, entryId: entry.id });
    }
  }
  requireCore(diffState(stateAt(validated, validated.cursor), summary.currentState).ops.length === 0,
    'INVALID_HISTORY', 'The current history state does not match its uncompressed header');
  return validated;
}
const failedAttachments = new WeakMap<Uint8Array, unknown>();
type AttachmentOptions = { preserveCorrupt?: boolean };
export function nativeAttachment<Input extends Attachment>(attachment: Input, options?: AttachmentOptions): Refine<Input, { bytes: Uint8Array; nativeSegment?: Exclude<Attachment['nativeSegment'], undefined> }>;
export function nativeAttachment(attachment: Attachment, { preserveCorrupt = false }: AttachmentOptions = {}) {
  if (!attachment.nativeSegment) return structuredClone(attachment);
  const { bytes, nativeSegment, ...metadata } = attachment;
  try {
    return { ...metadata, bytes: unpackSegment({ ...nativeSegment, data: bytes }, 'Attachment ' + (attachment.name || attachment.id)).slice() };
  } catch (cause) {
    failedAttachments.set(bytes, cause);
    if (preserveCorrupt) return { ...attachment, bytes: bytes.slice() };
    throw cause;
  }
}
export function nativeStorageWarnings(attachments: Record<string, Attachment>) {
  return Object.values(attachments).flatMap(attachment => {
    if (!attachment.nativeSegment) return [];
    const failed = failedAttachments.get(attachment.bytes);
    const message = typeof failed === 'object' && failed !== null && 'message' in failed ? failed.message : undefined;
    const problem = message || segmentProblem({ ...attachment.nativeSegment, data: attachment.bytes });
    const params = { name: attachment.name || attachment.id, detail: problem };
    return problem ? [{ code: 'DAMAGED_ATTACHMENT', attachmentId: attachment.id, params,
      message: t('collab:business.DAMAGED_ATTACHMENT', params) }] : [];
  });
}
export function materializeNativeEnvelope(input: unknown) {
  const envelope = validateNativeEnvelope(input);
  const history = resolveNativeHistory(envelope);
  const complete = { ...envelope, history, attachments: envelope.attachments.map(item => nativeAttachment(item)) };
  return validateEnvelope(complete);
}
