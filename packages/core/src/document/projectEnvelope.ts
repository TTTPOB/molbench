import { displayId, businessError } from '@molbench/protocol/errors';
import type { Draft, Envelope } from '@molbench/protocol/schema';
import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import { assertJson, integer, objectRecord, requireCore, sameContent, type Refine } from './shared.ts';
import { validateProject, readNativeDocument, type NativeDocumentKind, type ValidatedProject } from './projectModel.ts';
import { validateDraftShape, validateDraftSteps } from './draftModel.ts';
import { readAttachments, validateAttachmentRefs } from './attachmentRegistry.ts';
import { applyChange } from './changes.ts';
import { validateHistoryEntry, validateChanges, type ValidatedState, type ValidatedHistory } from './historyModel.ts';
import { createTimeline } from './timeline.ts';
import { projectForNewDocument } from './projectConstruction.ts';

export type ValidatedEnvelope = Refine<Envelope, { project: ValidatedProject; schemaVersion: 1; history: ValidatedHistory; document?: unknown; recovery?: unknown }>;

function validateDraft(draft: Draft, project: ValidatedProject, index: number, originIndex: number, path: string) {
  const checked = validateDraftShape(draft, project, path);
  requireCore(originIndex >= 0 && (originIndex < index || (originIndex === 0 && index === 0)),
    'DANGLING_DRAFT_BASELINE', `${path} references a missing pre-edit history baseline`, { path, originEntryId: draft.originEntryId });
  validateDraftSteps(draft.events.length, index, originIndex, path);
  return checked;
}

export function validateState(input: unknown, registry: import('./attachmentRegistry.ts').AttachmentRegistry, path: string, { index = 0, entryIds, projectJson = true, documentKind }: { index?: number; entryIds?: ReadonlyMap<unknown, number>; projectJson?: boolean; documentKind?: NativeDocumentKind } = {}) {
  const state = readCanonicalDto('State', input);
  requireCore(state && typeof state === 'object', 'INVALID_HISTORY_STATE', `${path} needs a complete state`);
  const project = validateProject(state.project, `${path}.project`, { json: projectJson, documentKind });
  validateAttachmentRefs(project, registry, `${path}.project`);
  const draft = state.draft ?? null;
  requireCore(draft === null || (typeof draft === 'object' && !Array.isArray(draft)),
    'INVALID_DRAFT_SNAPSHOT', `${path}.draft must be null or a draft overlay`);
  if (draft) {
    requireCore(entryIds, 'DANGLING_DRAFT_BASELINE', `${path}.draft needs its retained history entries`);
    const originIndex = entryIds.get(draft.originEntryId);
    validateDraft(draft, project, index, originIndex ?? -1, `${path}.draft`);
  }
  return state as ValidatedState;
}

export function validateBaselineDismissal(envelope: Record<string, unknown>, cursor: number, hasBaselineDraft: boolean) {
  const dismissed = envelope.baselineDraftDismissed;
  requireCore(dismissed === undefined || dismissed === false || (dismissed === true && !envelope.recovery && cursor === 0 && hasBaselineDraft),
    'INVALID_HISTORY', 'Only a saved draft baseline can have a dismissed overlay');
}

export function validateEnvelope(envelope: unknown): ValidatedEnvelope {
  requireCore(objectRecord(envelope) && envelope.schemaVersion === 1, 'UNSUPPORTED_SCHEMA', 'Only complete project schemaVersion 1 is supported');
  const documentKind = readNativeDocument(envelope.document)?.kind ?? 'project';
  const project = validateProject(envelope.project, 'project', { documentKind });
  const { registry, attachments } = readAttachments(envelope.attachments);
  validateAttachmentRefs(project, registry);
  const history = envelope.history;
  requireCore(objectRecord(history), 'INVALID_HISTORY', 'History needs a baseline state');
  requireCore(Array.isArray(history.entries), 'INVALID_HISTORY', 'History entries must be an array');
  if (!integer(history.cursor) || history.cursor < 0 || history.cursor > history.entries.length) {
    throw businessError('INVALID_HISTORY_CURSOR', { v0: displayId(history.cursor) }, { cursor: history.cursor });
  }
  requireCore(integer(history.limit) && history.limit > 0, 'INVALID_HISTORY_LIMIT', 'History limit must be positive');
  requireCore(integer(history.trimmedCount || 0) && Number(history.trimmedCount || 0) >= 0,
    'INVALID_HISTORY', 'History trimmedCount must be a non-negative integer');
  requireCore(objectRecord(history.baseline), 'INVALID_HISTORY', 'History needs a baseline state');

  const entryIds = new Map<string, number>();
  const baselineEntry = validateHistoryEntry(history.baseline.entry, 'history.baseline.entry');
  requireCore(baselineEntry.change === undefined && baselineEntry.inverse === undefined,
    'INVALID_HISTORY_ENTRY', 'history.baseline.entry must not carry a change');
  entryIds.set(baselineEntry.id, 0);
  const entries: unknown[] = history.entries;
  for (const [index, step] of entries.entries()) {
    const entry = validateHistoryEntry(step, `history.entries[${index}]`);
    requireCore(!entryIds.has(entry.id), 'INVALID_HISTORY_ENTRY', 'History entries need unique ids');
    entryIds.set(entry.id, index + 1);
  }
  const retainedIds = new Set<string>();
  const retainedValues: unknown[] = Array.isArray(history.retainedStates) ? history.retainedStates : [];
  for (const [index, retained] of retainedValues.entries()) {
    const path = 'history.retainedStates[' + index + ']';
    requireCore(objectRecord(retained) && typeof retained.entryId === 'string' && retained.entryId.length > 0
      && !entryIds.has(retained.entryId) && !retainedIds.has(retained.entryId), 'INVALID_RECOMPUTE_BASIS', 'Pinned history identities must be unique', { path });
    retainedIds.add(retained.entryId);
    requireCore(objectRecord(retained.state) && retained.state.draft == null, 'INVALID_RECOMPUTE_BASIS', 'A pinned input state contains confirmed content only', { path });
    const pinned = validateProject(retained.state.project, path + '.state.project', { documentKind });
    validateAttachmentRefs(pinned, registry);
  }
  const validateInputReferences = (stateProject: ValidatedProject) => {
    for (const recipe of Object.values(stateProject.replayRecipes || {})) if (recipe.basisHistoryId) {
      requireCore(entryIds.has(recipe.basisHistoryId) || retainedIds.has(recipe.basisHistoryId), 'RECOMPUTE_BASELINE_MISSING',
        'A pending recipe references missing confirmed input history', { entryId: recipe.basisHistoryId });
    }
    for (const baseline of stateProject.keepInputBaselines || []) if (baseline.basisHistoryId) {
      requireCore(entryIds.has(baseline.basisHistoryId) || retainedIds.has(baseline.basisHistoryId), 'RECOMPUTE_BASELINE_MISSING',
        'A pending step baseline references missing confirmed input history', { entryId: baseline.basisHistoryId });
    }
  };
  validateInputReferences(project);
  let current = validateState(history.baseline.state, registry, 'history.baseline.state', { entryIds, documentKind });
  validateInputReferences(current.project);
  validateBaselineDismissal(envelope, history.cursor, !!current.draft);

  const checkpoints = new Map<number, ValidatedState>();
  const rawCheckpoints = history.checkpoints || [];
  if (!Array.isArray(rawCheckpoints)) throw new TypeError('history.checkpoints.entries is not a function');
  const checkpointValues: unknown[] = rawCheckpoints;
  for (const [index, checkpoint] of checkpointValues.entries()) {
    const path = `history.checkpoints[${index}]`;
    requireCore(objectRecord(checkpoint) && integer(checkpoint.index) && checkpoint.index > 0
      && checkpoint.index <= history.entries.length && !checkpoints.has(checkpoint.index),
    'INVALID_HISTORY_CHECKPOINT', `${path} has an invalid or duplicate index`, { path });
    const state = validateState(checkpoint.state, registry, `${path}.state`, { index: checkpoint.index, entryIds, documentKind });
    checkpoints.set(checkpoint.index, state);
  }

  for (const [entryIndex, value] of entries.entries()) {
    const index = entryIndex + 1;
    const path = `history.entries[${entryIndex}]`;
    const step = validateHistoryEntry(value, path);
    validateChanges(step, path);
    const previous = current;
    current = validateState(applyChange(current, step.change), registry, `${path}.state`, { index, entryIds, projectJson: false, documentKind });
    validateInputReferences(current.project);
    requireCore(sameContent(applyChange(current, step.inverse), previous),
      'INVALID_HISTORY_CHANGE', `${path} inverse does not restore the previous state`);
    const checkpoint = checkpoints.get(index);
    if (checkpoint) {
      requireCore(sameContent(checkpoint, current), 'INVALID_HISTORY_CHECKPOINT',
        `${path} checkpoint does not match the replayed state`);
    }
  }

  const withoutBytes = { ...envelope, attachments: Object.values(registry).map(({ bytes, ...metadata }) => metadata) };
  assertJson(withoutBytes, 'envelope');
  // Replay, inverse restoration and state validation above establish the history's Delta provenance.
  const checkedHistory = readCanonicalDto('History', history) as ValidatedHistory;
  return { ...envelope, schemaVersion: 1, project, attachments, history: checkedHistory };
}

/** Export a molecule as a new project; the original document and its history stay untouched. */
export function createProjectEnvelope(input: unknown) {
  const { baselineDraftDismissed: _dismissed, ...envelope } = validateEnvelope(input);
  const document = { ...readNativeDocument(envelope.document), kind: 'project' };
  delete document.rootMoleculeId;
  const project = projectForNewDocument(envelope.project);
  return { ...envelope, document, project, history: createTimeline(project, { limit: envelope.history.limit }) };
}
