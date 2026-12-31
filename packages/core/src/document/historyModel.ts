import type { Entry, History, State } from '@molbench/protocol/schema';
import { businessError, displayId } from '@molbench/protocol/errors';
import { integer, objectRecord, requireCore, type Refine } from './shared.ts';
import type { Delta } from './changes.ts';
import type { ValidatedProject } from './projectModel.ts';
import type { ValidatedDraft } from './draftModel.ts';

export type ValidatedState = Refine<State, { project: ValidatedProject; draft?: ValidatedDraft | null }>;
export type ValidatedEntry = Entry & { id: string; timestamp: number };
export type ValidatedHistory = Refine<History, {
  cursor: number; limit: number;
  baseline: { entry: ValidatedEntry; state: ValidatedState };
  entries: (ValidatedEntry & { change: Delta<ValidatedState> & NonNullable<Entry['change']>; inverse: Delta<ValidatedState> & NonNullable<Entry['inverse']> })[];
  checkpoints: { index: number; state: ValidatedState }[];
  retainedStates: { entryId: string; state: ValidatedState }[];
}>;

/** Keep entry diagnostics ahead of structural decoding for native history/header metadata. */
export function validateHistoryEntryTypes(entry: unknown, path: string, wire = false) {
  if (!objectRecord(entry)) return;
  const text = (record: unknown, key: string) => {
    if (!objectRecord(record)) return undefined;
    if (wire && Array.isArray(record.null_fields) && record.null_fields.includes(key)) return null;
    return !wire || Object.hasOwn(record, key) ? record[key] : undefined;
  };
  requireCore(text(entry, 'title') === undefined || text(entry, 'system_title') === undefined,
    'INVALID_HISTORY_ENTRY', path + ' has mutually exclusive display labels');
  for (const [key, value] of [
    ['editType', text(entry, 'editType')], ['operation.method', text(entry.operation, 'method')], ['operation.sourceType', text(entry.operation, 'sourceType')],
  ]) {
    if (!(value === undefined || (typeof value === 'string' && value.trim().length > 0))) throw businessError('INVALID_HISTORY_ENTRY', { path: path + '.' + key, id: displayId(entry.id) }, { path: path + '.' + key, entryId: entry.id });
  }
}

type CheckedEntryFields = Record<string, unknown> & Pick<ValidatedEntry, 'id' | 'timestamp'>;
export function validateHistoryEntry(entry: Entry | null | undefined, path: string): ValidatedEntry;
export function validateHistoryEntry(entry: unknown, path: string): CheckedEntryFields;
export function validateHistoryEntry(entry: unknown, path: string) {
  requireCore(objectRecord(entry) && !Array.isArray(entry), 'INVALID_HISTORY_ENTRY', `${path} needs entry metadata`);
  requireCore(typeof entry.id === 'string' && entry.id.length, 'INVALID_HISTORY_ENTRY', `${path} needs a stable entry id`);
  requireCore(typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp),
    'INVALID_PROJECT', `${path} needs a finite numeric timestamp`);
  if (entry.operation !== undefined) {
    requireCore(objectRecord(entry.operation)
      && typeof entry.operation.candidateId === 'string' && entry.operation.candidateId.length
      && typeof entry.operation.kind === 'string',
    'INVALID_HISTORY_ENTRY', `${path}.operation needs candidateId and kind`);
  }
  validateHistoryEntryTypes(entry, path);
  if (entry.system_title !== undefined) {
    requireCore(objectRecord(entry.system_title) && typeof entry.system_title.code === 'string' && entry.system_title.code.trim().length > 0
      && (entry.system_title.params === undefined || objectRecord(entry.system_title.params)),
    'INVALID_HISTORY_ENTRY', `${path}.system_title needs code and object params`);
  }
  if (entry.products !== undefined) {
    requireCore(Array.isArray(entry.products) && entry.products.every(id => integer(id) && id > 0),
      'INVALID_HISTORY_ENTRY', `${path}.products must be DNA ids`);
  }
  if (entry.hasDraft !== undefined) {
    requireCore(typeof entry.hasDraft === 'boolean', 'INVALID_HISTORY_ENTRY', `${path}.hasDraft must be boolean`);
  }
  return { ...entry, id: entry.id, timestamp: entry.timestamp };
}

export function validateChanges(step: CheckedEntryFields, path: string): asserts step is CheckedEntryFields & { change: { ops: unknown[] }; inverse: { ops: unknown[] } } {
  requireCore(objectRecord(step.change) && Array.isArray(step.change.ops), 'INVALID_HISTORY_CHANGE', `${path} needs a forward change`);
  requireCore(objectRecord(step.inverse) && Array.isArray(step.inverse.ops), 'INVALID_HISTORY_CHANGE', `${path} needs an inverse change`);
}
