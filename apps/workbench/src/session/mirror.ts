import { createCollabController } from '@molbench/core/document/index';
import { assertJson, copy, equal } from '@molbench/core/document/shared';
import { normalizeViewportSelection, normalizeViewportSelectionFields, selectionAfterMoleculeChange } from '@molbench/protocol/session';
import { projectSequenceData } from '@molbench/core/sequenceProjection';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { ViewportSelection } from '@molbench/protocol/session';
import type { Molecule } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
type Controller = ReturnType<typeof createCollabController>;
type ControllerState = ReturnType<Controller['getState']>;
type MirrorInput = Pick<SessionSnapshot['workspace']['openedDocuments'][number], 'recovery'>;
type MirrorState = ControllerState & { selection: ViewportSelection | null };

// Preserve immutable DNA identities across session snapshots. Overlay-only SSE never
// enters this path, so pointer updates do not walk content or redo analysis.
function share<Value>(previous: Value | undefined, next: Value): Value {
  if (previous === next || next === null || typeof next !== 'object' || previous === null || typeof previous !== 'object' || ArrayBuffer.isView(next)) return next;
  if (Array.isArray(previous) !== Array.isArray(next)) return next;
  const result = Object.assign(Array.isArray(next) ? [] : {}, next);
  let unchanged = Object.keys(next).length === Object.keys(previous).length;
  for (const key in next) {
    if (!Object.hasOwn(next, key)) continue;
    const value = share(previous[key], next[key]);
    result[key] = value;
    if (value !== previous[key]) unchanged = false;
  }
  return unchanged ? previous : result;
}

export function createSessionMirror<SnapshotRecord extends MirrorInput>(record: SnapshotRecord, { onAction, onSelection }: { onAction: (action: Parameters<Controller['dispatch']>[0]) => unknown; onSelection: (selection: ViewportSelection | null) => unknown }) {
  let controller = createCollabController({ recovery: record.recovery, snapshotPreview: record.recovery.recovery.preview ?? null });
  let selection: ViewportSelection | null = null, selectionGeometry: (CoordinateContext & {molecule:Molecule}) | null = null;
  let state: MirrorState = { ...controller.getState(), selection };
  let geometryCache: { project: ControllerState['project']; draft: ControllerState['draft']; id: ViewportSelection['sequenceId']; value: CoordinateContext & {molecule:Molecule} } | undefined;
  const listeners = new Set<(state: MirrorState) => void>();
  const geometryFor = (next: ControllerState, id: ViewportSelection['sequenceId']) => {
    if (!next.project.strategy.sequences.some(sequence => sequence.id === id)) return null;
    if (geometryCache?.project === next.project && geometryCache.draft === next.draft && geometryCache.id === id) return geometryCache.value;
    const data = next.draft?.targetId === id ? next.draft.sequenceData : projectSequenceData(next.project, id);
    const value = { length: data.sequence.length, circular: !!data.circular, molecule:data };
    geometryCache = { project: next.project, draft: next.draft, id, value };
    return value;
  };
  const publish = (next: ControllerState, contentChanged = true) => {
    const geometry = selection == null ? null : geometryFor(next, selection.sequenceId);
    selection = normalizeViewportSelection(contentChanged?selectionAfterMoleculeChange(selection,selectionGeometry?.molecule,geometry?.molecule):selection, geometry, contentChanged ? selectionGeometry : geometry);
    selectionGeometry = geometry;
    state = share(state, { ...next, selection });
    selection = state.selection;
    for (const listener of listeners) listener(state);
    return state;
  };
  const select = (input: ViewportSelection | null) => {
    const next = normalizeViewportSelectionFields(input);
    assertJson(next, 'viewport.selection');
    if (equal(selection, next)) return state;
    const previous = selection;
    selection = copy(next);
    publish(controller.getState(), false);
    if (!equal(previous, selection)) onSelection(selection);
    return state;
  };
  let unsubscribe = controller.subscribe(next => publish(next));
  const mirror = {
    getState: () => state,
    materialStatus: (...args: Parameters<Controller['materialStatus']>) => controller.materialStatus(...args),
    subscribe(listener: (state: MirrorState) => void) { listeners.add(listener); return () => listeners.delete(listener); },
    replace<Next extends MirrorInput>(next: Next, targetId?: ViewportSelection['sequenceId']) {
      const replacement = createCollabController({ recovery: next.recovery, snapshotPreview: next.recovery.recovery.preview ?? null });
      unsubscribe();
      if (selection && targetId !== undefined) selection = { ...selection, sequenceId: targetId };
      controller = replacement;
      publish(controller.getState());
      unsubscribe = controller.subscribe(next => publish(next));
    },
    select,
    dispatch<Action extends Record<string, unknown>>(action: Action) {
      const previous = state;
      controller.dispatch(action);
      if (state !== previous) {
        if (action.type !== 'discardPreview') onAction(action);
        if (!equal(previous.selection, selection)) onSelection(selection);
      }
      return state;
    },
    dispose() { unsubscribe(); listeners.clear(); },
    getStateAt: (...args: Parameters<Controller['getStateAt']>) => controller.getStateAt(...args),
    getAttachment: (...args: Parameters<Controller['getAttachment']>) => controller.getAttachment(...args),
    getCandidate: (...args: Parameters<Controller['getCandidate']>) => controller.getCandidate(...args),
    exportProject: (...args: Parameters<Controller['exportProject']>) => controller.exportProject(...args),
    captureRecovery: (...args: Parameters<Controller['captureRecovery']>) => controller.captureRecovery(...args),
    assertDescriptionCommitted: (...args: Parameters<Controller['assertDescriptionCommitted']>) => controller.assertDescriptionCommitted(...args),
  };
  return mirror;
}
