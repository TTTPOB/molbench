import { fail, failureContext } from './errors.ts';
import type { History, Identifier } from './schema.generated.ts';

// Uniform "what would this command delete" report. Every deleting preview, the
// CLI dry run and the Agent wire share this one normalizer, so the same operation
// always describes its impact in the same shape.
//
// Data only: no i18n, no prose, no DOM or Node globals. The CLI renders it
// (apps/cli/lib/format.ts); a UI would render it through i18n. A preview attaches the
// report to the candidate it prepares, so `--dry-run` reads the same data a
// commit would have applied instead of running a second deletion code path.
//
// Entry fields:
//   what      one of DELETION_WHAT: the kind of record that goes away.
//   ids       stable ids of the records (sequence/source/annotation/... ids).
//   names     human labels aligned with ids (null where a record has no name).
//   count     how many records of this kind; defaults to ids/names length or 1.
//   where     small object locating the change, for example {sourceId: 8}.
//   retained  true when the record itself survives: kept as source material,
//             attachment bytes retained in the registry for Undo, or a reused
//             placeholder id. The report never claims a loss that Undo still covers.

export const DELETION_IMPACT_FORMAT = 'deletion-impact-1';
export const HISTORY_IMPACT_FORMAT = 'history-impact-1';

/** Kinds of record a command can remove, in report order (broad to narrow). */
export const DELETION_WHAT = Object.freeze([
  'sequence', 'source', 'manualEdit', 'annotation', 'attachmentReference',
  'stepField', 'primer', 'historyEntry', 'historyTrim', 'reference',
] as const);

export type DeletionWhat = typeof DELETION_WHAT[number];
const isDeletionWhat = (value: unknown): value is DeletionWhat => DELETION_WHAT.some(kind => kind === value);
const integer = (value: unknown): value is number => Number.isSafeInteger(value);

const FAILURE_CODE = 'INVALID_DELETION_IMPACT';
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

// Ids are numbers or nonempty strings. Numbers sort before strings and each group
// sorts naturally, so equal reports always serialize identically.
const isId = (value: unknown): value is Identifier => (typeof value === 'string' && value.length > 0) || Number.isSafeInteger(value);
const orderId = (left: Identifier, right: Identifier) => {
  if (typeof left !== typeof right) return typeof left === 'number' ? -1 : 1;
  return typeof left === 'number' && typeof right === 'number' ? left - right : (left < right ? -1 : left > right ? 1 : 0);
};

function normalizeIds(ids: unknown) {
  if (ids === undefined) return undefined;
  if (!Array.isArray(ids) || !ids.every(isId)) fail(FAILURE_CODE, { path: Array.isArray(ids) ? 'ids[' + ids.findIndex(id => !isId(id)) + ']' : 'ids', expectedType: 'identifier array' });
  const unique = new Map(ids.map(id => [String(id), id]));
  return [...unique.values()].sort(orderId);
}

function normalizeNames(names: unknown, ids: readonly Identifier[] | undefined) {
  if (names === undefined) return undefined;
  if (!Array.isArray(names) || !names.every(name => name === null || typeof name === 'string')) fail(FAILURE_CODE, { path: Array.isArray(names) ? 'names[' + names.findIndex(name => name !== null && typeof name !== 'string') + ']' : 'names' });
  if (ids && names.length !== ids.length) fail(FAILURE_CODE, { path: 'names', expectedLength: ids.length });
  return [...names];
}

function normalizeWhere(where: unknown) {
  if (where === undefined) return undefined;
  if (!isObject(where)) fail(FAILURE_CODE, { path: 'where', expectedType: 'object' });
  return { ...where };
}

function normalizeEntry(entry: unknown) {
  if (!isObject(entry)) fail(FAILURE_CODE, { path: '', expectedType: 'object' });
  const expectedKeys = ['what', 'ids', 'names', 'count', 'where', 'retained'];
  const unexpectedKeys = Object.keys(entry).filter(key => !expectedKeys.includes(key));
  if (unexpectedKeys.length) fail(FAILURE_CODE, { path: '', unexpectedKeys, expectedKeys });
  const { what } = entry;
  if (!isDeletionWhat(what)) fail(FAILURE_CODE, { path: 'what', expectedValues: DELETION_WHAT });
  const ids = normalizeIds(entry.ids);
  const names = normalizeNames(entry.names, ids);
  const inferred = ids?.length || names?.length || 1;
  const count = entry.count === undefined ? inferred : entry.count;
  if (!integer(count) || count < 1) fail(FAILURE_CODE, { path: 'count', minimum: 1 });
  if (ids && count < ids.length) fail(FAILURE_CODE, { path: 'count', minimum: ids.length });
  const retained = entry.retained === undefined ? false : entry.retained;
  if (typeof retained !== 'boolean') fail(FAILURE_CODE, { path: 'retained', expectedType: 'boolean' });
  return { what, ...(ids ? { ids } : {}), ...(names ? { names } : {}), count,
    ...(entry.where === undefined ? {} : { where: normalizeWhere(entry.where) }), retained };
}

// One stable order: kind, then ids/where, so the same deletion always renders and
// serializes identically regardless of the order the caller collected it in.
function order(left: ReturnType<typeof normalizeEntry>, right: ReturnType<typeof normalizeEntry>) {
  const byKind = DELETION_WHAT.indexOf(left.what) - DELETION_WHAT.indexOf(right.what);
  if (byKind) return byKind;
  const leftKey = JSON.stringify([left.ids ?? [], left.where ?? {}]);
  const rightKey = JSON.stringify([right.ids ?? [], right.where ?? {}]);
  return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
}

/**
 * Normalize the entries one deleting preview reports into the published shape.
 * Returns null when nothing would be removed, so callers attach the report only
 * when the command actually deletes something.
 */
export function deletionImpact(entries: unknown, { documentKey = null }: { documentKey?: unknown } = {}) {
  if (!Array.isArray(entries)) fail(FAILURE_CODE, { path: 'entries', expectedType: 'array' });
  if (documentKey !== null && typeof documentKey !== 'string') fail(FAILURE_CODE, { path: 'documentKey', expectedType: 'string or null' });
  const changes = entries.map((entry, index) => failureContext('entries[' + index + ']', isObject(entry) && isObject(entry.where) ? entry.where : {}, () => normalizeEntry(entry))).filter(entry => entry.count > 0).sort(order);
  if (!changes.length) return null;
  const byWhat: Partial<Record<DeletionWhat, number>> = {};
  for (const kind of DELETION_WHAT) {
    const count = changes.filter(change => change.what === kind).reduce((sum, change) => sum + change.count, 0);
    if (count) byWhat[kind] = count;
  }
  return { format: DELETION_IMPACT_FORMAT, documentKey,
    changes,
    totals: { count: changes.reduce((sum, change) => sum + change.count, 0), byWhat },
    retained: changes.filter(change => change.retained) };
}

/**
 * History side effect of committing a prepared candidate. A commit replaces the
 * redo future (entries after the cursor) and, at the 100-step bound, trims the
 * oldest entries; both need explicit consent in the browser. Steps match the
 * controller commit: one for a project/draft/first commit, two for an edit
 * candidate (the edit plus its derivative confirmation).
 */
export function historyImpact(history: Pick<History, 'entries' | 'cursor' | 'limit'> | null | undefined, candidate: { steps?: unknown; kind?: string } = {}) {
  const steps = integer(candidate?.steps) ? candidate.steps
    : (candidate?.kind === 'edit' ? 2 : 1);
  // The published entries array starts with the baseline entry and cursor is an index
  // into that array, so the redo future is everything after the cursor. (The controller
  // compares its raw entry list, which excludes the baseline.)
  const entries = integer(history?.entries?.length) ? history.entries.length : 0;
  const cursor = integer(history?.cursor) ? history.cursor : 0;
  const limit = integer(history?.limit) ? history.limit : null;
  const redo = Math.max(0, (entries ? entries - 1 : 0) - cursor);
  // A command that appends no step replaces no redo branch and trims nothing: steps 0
  // means "no history change", which is what a non-committing report needs.
  return { format: HISTORY_IMPACT_FORMAT, steps,
    truncatedRedo: steps > 0 ? redo : 0,
    trimmed: steps > 0 && limit !== null ? Math.max(0, cursor + steps - limit) : 0,
    limit };
}

export type DeletionImpact = NonNullable<ReturnType<typeof deletionImpact>>;
export type HistoryImpact = ReturnType<typeof historyImpact>;
