import type { EditStep, Entry } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectModel.ts';
import type { ValidatedHistory, ValidatedEntry, ValidatedState } from './historyModel.ts';
import type { ValidatedDraft } from './draftModel.ts';
import { annotationList } from './sequenceDataAnnotations.ts';
import { businessError } from '@molbench/protocol/errors';
import { freeze } from 'immer';
import { copy, equal, requireCore } from './shared.ts';
import { applyChange, diffState } from './changes.ts';

// History is a change log, not a list of full snapshots:
//   baseline    full state at entry 0
//   checkpoints full states every CHECKPOINT_INTERVAL entries (bounded replay)
//   entries     entry metadata + forward change + inverse change
// Every entry's state is reconstructed as baseline/checkpoint + replay. The
// change format is defined once in changes.ts and covers project, draft and the
// DNA string, so no command writes ops by hand.
export const CHECKPOINT_INTERVAL = 20;


export function createTimeline(project: ValidatedProject, { limit = 100, timestamp = Date.now() } = {}): ValidatedHistory {
  requireCore(Number.isInteger(limit) && limit > 0, 'INVALID_HISTORY_LIMIT', 'History limit must be a positive integer');
  return {
    baseline: { entry: { id: 'step-0', system_title: { code: 'INITIAL_PROJECT', params: {} }, actor: 'system', targetId: null, products: [],
      groupId: 'group-step-0', timestamp, hasDraft: false }, state: { project: copy(project), draft: null } },
    retainedStates: [], checkpoints: [], entries: [], cursor: 0, limit, trimmedCount: 0,
  };
}


type HistoryEntries = { baseline: Pick<ValidatedHistory['baseline'], 'entry'>; entries: ValidatedEntry[] };
type HistoryRead = Pick<ValidatedHistory, 'baseline' | 'entries' | 'checkpoints'>;
type HistoryConsent = { allowTruncate?: unknown; allowTrim?: unknown; redoSaved?: unknown };
type TimelineStep = { entry: ValidatedEntry; change: ValidatedHistory['entries'][number]['change']; inverse: ValidatedHistory['entries'][number]['inverse'] };
type MaterializeAt = (index: number) => ValidatedState;

export function makeEntry({ id, title, system_title, actor, targetId = null, timestamp, previous, boundary = false, hasDraft = false, ...rest }:
  Pick<Entry, 'targetId' | 'hasDraft' | 'operation' | 'editType'> & { title?: Entry['title']; system_title?: Entry['system_title']; actor?: Entry['actor']; id: string; timestamp: number; previous?: ValidatedEntry; boundary?: boolean; products?: number[] }) {
  const sameGroup = !boundary && previous && previous.actor === actor && previous.targetId === targetId
    && timestamp >= previous.timestamp && timestamp - previous.timestamp <= 600;
  const groupId = sameGroup ? previous.groupId : `group-${id}`;
  requireCore(title === undefined || system_title === undefined, 'INVALID_HISTORY_ENTRY', 'A history entry has one display label');
  const label = title !== undefined ? { title } : system_title !== undefined ? { system_title } : {};
  return { id, ...label, ...(actor !== undefined ? { actor } : {}), targetId, timestamp, hasDraft, products: [],
    ...(groupId !== undefined ? { groupId } : {}), ...rest };
}

export function entryMetadata({ change: _change, inverse: _inverse, ...metadata }: ValidatedEntry) {
  return metadata;
}

/** Baseline entry plus retained entries, in visible order. */

export function entriesOf(history: HistoryEntries) {
  return [history.baseline.entry, ...history.entries];
}


export function historyEntry(history: HistoryEntries, index: number) {
  return index === 0 ? history.baseline.entry : history.entries[index - 1];
}


export function entryIndex(history: HistoryEntries, entryId: string | null | undefined) {
  if (history.baseline.entry.id === entryId) return 0;
  const index = history.entries.findIndex(entry => entry.id === entryId);
  return index < 0 ? -1 : index + 1;
}

function checkpointFor(history: HistoryRead, index: number) {
  let found: ValidatedHistory['checkpoints'][number] | null = null;
  for (const checkpoint of history.checkpoints) {
    if (checkpoint.index <= index && (!found || checkpoint.index > found.index)) found = checkpoint;
  }
  return found;
}

/** Reconstruct the complete state at a history index (baseline is index 0). */

export function stateAt(history: HistoryRead, index: number): ValidatedState {
  if (!Number.isInteger(index) || index < 0 || index > history.entries.length) throw businessError('INVALID_HISTORY_CURSOR', { v0: index }, { index });
  const checkpoint = checkpointFor(history, index);
  let state = checkpoint ? checkpoint.state : history.baseline.state;
  const from = checkpoint ? checkpoint.index : 0;
  for (let cursor = from + 1; cursor <= index; cursor += 1) {
    state = applyChange(state, history.entries[cursor - 1].change);
  }
  return freeze(state, true);
}

export function requireHistoryConsent(history: HistoryEntries & Pick<ValidatedHistory, 'cursor' | 'limit'>, count: number, { allowTruncate = false, allowTrim = false, redoSaved = false }: HistoryConsent = {}) {
  const futureCount = history.entries.length - history.cursor;
  const trimCount = Math.max(0, history.cursor + count - history.limit);
  const recovery = {
    saveRequired: futureCount > 0 && !redoSaved,
    requiredConsent: [...(futureCount > 0 ? ['allowTruncate'] : []), ...(trimCount > 0 ? ['allowTrim'] : [])],
    futureCount, trimCount, limit: history.limit,
  };
  if (!(futureCount === 0 || allowTruncate)) throw businessError('REDO_TRUNCATION_REQUIRED', { ...recovery, v0: futureCount }, { futureCount });
  if (!(futureCount === 0 || redoSaved)) throw businessError('REDO_SAVE_REQUIRED', recovery, { futureCount });
  if (!(trimCount === 0 || allowTrim)) throw businessError('HISTORY_CAPACITY_REQUIRED', { ...recovery, v0: trimCount, v1: history.limit }, { trimCount, limit: history.limit, earliest: historyEntry(history, 0)?.id });
}

/**
 * Append already-diffed steps after the current cursor, replacing any redo
 * branch, and materialize checkpoints/trim in the same pass.
 */
export function appendSteps(history: ValidatedHistory, steps: TimelineStep[], { consent, baseState, materializeAt }: { consent?: HistoryConsent; baseState?: ValidatedState; materializeAt?: MaterializeAt } = {}) {
  requireHistoryConsent(history, steps.length, consent);
  const baseCursor = history.cursor;
  history.entries = history.entries.slice(0, baseCursor);
  history.checkpoints = history.checkpoints.filter(checkpoint => checkpoint.index <= baseCursor);
  let state = baseState ?? stateAt(history, baseCursor);
  const appended = new Map([[baseCursor, state]]);
  for (const step of steps) {
    const entry = entryMetadata(step.entry);
    history.entries.push({ ...entry, change: step.change, inverse: step.inverse });
    state = applyChange(state, step.change);
    appended.set(history.entries.length, state);
    if (history.entries.length % CHECKPOINT_INTERVAL === 0) {
      history.checkpoints.push({ index: history.entries.length, state: freeze(state, true) });
    }
  }
  history.cursor = history.entries.length;
  retainReferencedStates(history, index => appended.get(index) ?? materializeAt?.(index) ?? stateAt(history, index));
  trimHistory(history, appended, materializeAt);
  return history;
}

/** Resolve a recipe's first confirmed inputs, even after bounded navigation trims. */
export function referencedState(history: ValidatedHistory, entryId: string): ValidatedState {
  const index = entryIndex(history, entryId);
  if (index >= 0) return stateAt(history, index);
  const retained = history.retainedStates?.find(item => item.entryId === entryId);
  requireCore(retained, 'RECOMPUTE_BASELINE_MISSING', 'The confirmed input history is missing', { entryId });
  return retained.state;
}

export function referencedHistoryIds(projects: ValidatedProject[]) {
  const needed = new Set<string>();
  for (const project of projects) {
    for (const recipe of Object.values(project.replayRecipes || {})) {
      if (recipe.basisHistoryId) needed.add(recipe.basisHistoryId);
    }
    for (const baseline of project.keepInputBaselines || []) {
      if (baseline.basisHistoryId) needed.add(baseline.basisHistoryId);
    }
  }
  return needed;
}

function retainReferencedStates(history: ValidatedHistory, stateFor: MaterializeAt) {
  const projects = Array.from({ length: history.entries.length + 1 }, (_, index) => stateFor(index).project);
  const needed = referencedHistoryIds(projects);
  const cut = Math.max(0, history.entries.length - history.limit);
  history.retainedStates = [...needed].flatMap(entryId => {
    const index = entryIndex(history, entryId);
    if (index >= 0 && index >= cut) return [];
    const state = index >= 0 ? stateFor(index) : referencedState(history, entryId);
    return [{ entryId, state: storedState({ project: state.project, draft: null }) }];
  });
}

function trimHistory(history: ValidatedHistory, appended: Map<number, ValidatedState>, materializeAt?: MaterializeAt) {
  const cut = history.entries.length - history.limit;
  if (cut <= 0) return;
  // Read frozen states, never Immer proxies, before replacing the retained log.
  const stateFor = (index: number) => appended.get(index) ?? materializeAt?.(index) ?? stateAt(history, index);
  const baseline = stateFor(cut);
  const entry = entryMetadata(historyEntry(history, cut));
  const origin = baseline.draft ? entryIndex(history, baseline.draft.originEntryId) : -1;
  const explicitPrimerWindows = new Set(baseline.draft?.explicitPrimerWindows || []);
  if (baseline.draft) {
    // A retained baseline cannot replay discarded annotation-only window edits.
    // Keep their biological intent, not their old before/after DTOs.
    let before = baseline.draft.historyBaseSequenceData ?? baseline.draft.baseSequenceData;
    for (let index = origin + 1; index <= cut; index += 1) {
      const draft = stateFor(index).draft;
      requireCore(draft, 'INVALID_DRAFT_HISTORY', 'A retained draft step needs its draft state');
      const after = draft.sequenceData;
      if (before.sequence === after.sequence) {
        for (const primer of annotationList(before.primers || [])) {
          const next = annotationList(after.primers || []).find(item => item.id === primer.id);
          if (next && (!equal(primer.location, next.location) || primer.primerBindsOn !== next.primerBindsOn)) {
            explicitPrimerWindows.add(primer.id);
          }
        }
      }
      before = after;
    }
  }
  const rebase = (state: ValidatedState): ValidatedState => {
    if (!baseline.draft || state.draft?.originEntryId !== baseline.draft.originEntryId) return state;
    return { ...state, draft: { ...state.draft, originEntryId: entry.id,
      historyBaseSequenceData: baseline.draft.sequenceData,
      events: state.draft.events.slice(cut - origin),
      ...(explicitPrimerWindows.size ? { explicitPrimerWindows: [...explicitPrimerWindows] } : {}) } };
  };
  let previous = rebase(baseline);
  const retained: ValidatedHistory['entries'] = [], checkpoints: ValidatedHistory['checkpoints'] = [];
  for (let index = cut + 1; index <= history.entries.length; index += 1) {
    const state = rebase(stateFor(index));
    const metadata = entryMetadata(history.entries[index - 1]);
    retained.push({ ...metadata, change: diffState(previous, state, 'State'), inverse: diffState(state, previous, 'State') });
    if (retained.length % CHECKPOINT_INTERVAL === 0) checkpoints.push({ index: retained.length, state });
    previous = state;
  }
  history.baseline = { entry, state: rebase(baseline) };
  history.entries = retained;
  history.checkpoints = checkpoints;
  history.cursor = Math.max(0, history.cursor - cut);
  history.trimmedCount = (history.trimmedCount || 0) + cut;
}


/** Stored history state: the live draft keeps OVE before/after and its base
 * project for the active session, but they are derived and stay out of the file. */

export function storedState(state: ValidatedState): ValidatedState {
  return { project: state.project, draft: state.draft ? storedDraft(state.draft) : null };
}

// Event summaries are cached per immutable live event so replaying a long draft
// diffs only the appended event instead of re-creating the whole event list.
const summaryCache = new WeakMap<EditStep, EditStep>();
function eventSummary(event: EditStep): EditStep {
  if (!event || typeof event !== 'object') return event;
  let summary = summaryCache.get(event);
  if (!summary) {
    const rest = { ...event };
    delete rest.before; delete rest.after; delete rest.checks;
    summary = freeze(rest, true);
    summaryCache.set(event, summary);
  }
  return summary;
}

export function storedDraft(draft: ValidatedDraft): ValidatedDraft {
  const { baseProject: _baseProject, ...rest } = draft;
  return { ...rest, events: (draft.events || []).map(eventSummary) };
}
