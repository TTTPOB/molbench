import type { Envelope, History } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { requireCore } from './shared.ts';
import { validateEnvelope } from './projectEnvelope.ts';
import { type ValidatedHistory } from './historyModel.ts';
import { isDeferredHistory, nativeReadError, type NativeEnvelope } from './nativeStorage.ts';
import { decodeNativeHistory } from './projectArchiveProtobuf.ts';
import { unpackSegment } from './compression.ts';
import { stateAt } from './timeline.ts';
import { diffState } from './changes.ts';

export function resolveNativeHistory(envelope: NativeEnvelope): ValidatedHistory;
export function resolveNativeHistory(envelope: Envelope): History;
export function resolveNativeHistory(envelope: Envelope | NativeEnvelope) {
  const summary = envelope.history;
  if (!isDeferredHistory(summary)) return summary;
  let history;
  try { history = decodeNativeHistory(unpackSegment(summary.deferredSegment, 'History')); }
  catch (cause) {
    throw nativeReadError(cause, 'INVALID_HISTORY', 'Cannot read the saved history: ');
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
