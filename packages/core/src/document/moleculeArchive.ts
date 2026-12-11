import type { ValidatedProject, ValidatedState, ValidatedHistory } from './projectEnvelope.ts';
import { validateEnvelope, readNativeDocument } from './projectEnvelope.ts';
import { stateAt, CHECKPOINT_INTERVAL } from './timeline.ts';
import { diffState } from './changes.ts';
import { requireCore } from './shared.ts';

// Project known model relationships, then regenerate the same change log format.
// This does not create a second history engine or copy unrelated project branches.
export function createMoleculeEnvelope(input: unknown, requestedRoot: unknown) {
  const envelope = validateEnvelope(input);
  const root = envelope.project.strategy.sequences.find(sequence => sequence.id === requestedRoot);
  requireCore(root,
    'INVALID_MOLECULE_ROOT', 'Select an existing molecule before saving a molecule file');
  const rootMoleculeId = root.id;
  const document = readNativeDocument(envelope.document);
  if (document?.kind === 'molecule' && document.rootMoleculeId === rootMoleculeId) return structuredClone(envelope);
  const states = Array.from({ length: envelope.history.entries.length + 1 }, (_, index) => stateAt(envelope.history, index));
  const projects = [envelope.project, ...states.map(state => state.project), ...(envelope.history.retainedStates || []).map(item => item.state.project)];
  const ids = new Set<unknown>([rootMoleculeId]);
  let changed;
  do {
    changed = false;
    const add = (id: unknown) => { if (id != null && !ids.has(id)) { ids.add(id); changed = true; } };
    for (const project of projects) {
      for (const source of project.strategy.sources) if (ids.has(source.id)) {
        for (const edge of source.input) add(edge.sequence);
      }
      for (const [id, recipe] of Object.entries(project.replayRecipes || {})) if (ids.has(Number(id))) {
        for (const basis of recipe.basisSequenceIds || []) add(basis);
      }
      for (const baseline of project.keepInputBaselines || []) if (ids.has(baseline.sequenceId)) {
        for (const basis of baseline.basisSequenceIds || []) add(basis);
      }
    }
  } while (changed);
  const belongs = (ref: { sequenceId?: unknown; sequence_id?: unknown }) => { const id = ref.sequenceId ?? ref.sequence_id; return id == null || ids.has(id); };
  const projectView = (project: ValidatedProject) => {
    const projected = { ...project, strategy: { ...project.strategy } };
    const strategy = projected.strategy;
    strategy.sources = strategy.sources.filter(item => ids.has(item.id));
    strategy.sequences = strategy.sequences.filter(item => ids.has(item.id));
    // Keep the shared primer library, including intentionally unattached oligos.
    if (strategy.files) strategy.files = strategy.files.filter(belongs);
    if (projected.replayRecipes) projected.replayRecipes = Object.fromEntries(
      Object.entries(projected.replayRecipes).filter(([id]) => ids.has(Number(id))));
    if (projected.attachmentRefs) projected.attachmentRefs = projected.attachmentRefs.filter(belongs);
    if (projected.primerDesigns) projected.primerDesigns = projected.primerDesigns.filter(design =>
      !(design.sequenceIds?.length) || design.sequenceIds.some(id => ids.has(id)));
    if (strategy.sourcesWithHiddenAncestors) strategy.sourcesWithHiddenAncestors = strategy.sourcesWithHiddenAncestors.filter(id => ids.has(id));
    // A molecule subset must not keep a project target/pending id that the subset
    // removed; only root-lineage references survive.
    if (projected.target != null && !strategy.sequences.some(sequence => sequence.id === projected.target)) delete projected.target;
    if (projected.pendingRecompute) {
      const pending = projected.pendingRecompute.filter(id => ids.has(id));
      projected.pendingRecompute = pending;
    }
    if (projected.keptCurrentVersion) {
      const kept = projected.keptCurrentVersion.filter(id => ids.has(id));
      projected.keptCurrentVersion = kept;
    }
    // A molecule subset keeps direct-input baselines only for surviving nodes and
    // anchors that survive too; a released anchor is dropped, never left dangling.
    // The shared primer library stays intact in molecule archives, so keep primer baseline IDs intact too.
    if (projected.keepInputBaselines) projected.keepInputBaselines = projected.keepInputBaselines.filter(baseline =>
      baseline.sequenceId != null && ids.has(baseline.sequenceId)).map(baseline => ({
        sequenceId: baseline.sequenceId ?? 0, basisHistoryId: baseline.basisHistoryId ?? '',
        basisSequenceIds: (baseline.basisSequenceIds || []).filter(id => ids.has(id)),
        basisPrimerIds: [...(baseline.basisPrimerIds || [])],
      }));
    return projected;
  };
  const view = (state: ValidatedState) => ({ ...state, project: projectView(state.project),
    ...(Object.hasOwn(state, 'draft') ? { draft: state.draft && ids.has(state.draft.targetId) ? { ...state.draft } : null } : {}) });
  const baseline = { entry: structuredClone(envelope.history.baseline.entry), state: view(states[0]) };
  const entries: ValidatedHistory['entries'] = [], checkpoints: ValidatedHistory['checkpoints'] = [], indexes = new Map([[envelope.history.baseline.entry.id, baseline.entry.id]]);
  let previous = baseline.state, cursor = 0;
  for (const [index, original] of envelope.history.entries.entries()) {
    const next = view(states[index + 1]);
    if (next.draft) next.draft.originEntryId = indexes.get(next.draft.originEntryId) || baseline.entry.id;
    const change = diffState<ValidatedState>(previous, next, 'State');
    if (change.ops.length) {
      const { change: _change, inverse: _inverse, ...metadata } = original;
      entries.push({ ...structuredClone(metadata), change, inverse: diffState<ValidatedState>(next, previous, 'State') });
      previous = next;
      if (entries.length % CHECKPOINT_INTERVAL === 0) checkpoints.push({ index: entries.length, state: structuredClone(next) });
    }
    indexes.set(original.id, entries.at(-1)?.id || baseline.entry.id);
    if (index + 1 <= envelope.history.cursor) cursor = entries.length;
  }
  const result = { ...envelope, project: projectView(envelope.project),
    history: { ...envelope.history, baseline, entries, checkpoints, cursor },
    document: { ...document, kind: 'molecule', rootMoleculeId } };
  const entryIds = new Set([baseline.entry.id, ...entries.map(entry => entry.id)]);
  const retainedById = new Map((envelope.history.retainedStates || []).map(item => [item.entryId, item.state]));
  for (const [index, entry] of [envelope.history.baseline.entry, ...envelope.history.entries].entries()) retainedById.set(entry.id, states[index]);
  const needed = new Set<string>();
  for (const project of [result.project, ...states.map(state => projectView(state.project))]) {
    for (const recipe of Object.values(project.replayRecipes || {})) if (recipe.basisHistoryId && !entryIds.has(recipe.basisHistoryId)) needed.add(recipe.basisHistoryId);
    for (const baseline of project.keepInputBaselines || []) if (baseline.basisHistoryId && !entryIds.has(baseline.basisHistoryId)) needed.add(baseline.basisHistoryId);
  }
  result.history.retainedStates = [...needed].map(entryId => {
    const state = retainedById.get(entryId);
    requireCore(state, 'RECOMPUTE_BASELINE_MISSING', 'Cannot export missing confirmed input history', { entryId });
    return { entryId, state: { project: projectView(state.project), draft: null } };
  });
  const attachments = new Map(envelope.attachments.map(item => [item.id, item]));
  const referenced = new Set<unknown>();
  const collect = (value: unknown) => {
    if (typeof value === 'string' && attachments.has(value)) referenced.add(value);
    else if (Array.isArray(value)) value.forEach(collect);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  };
  collect(result.project); collect(result.history);
  result.attachments = envelope.attachments.filter(item => referenced.has(item.id)).map(item => structuredClone(item));
  return validateEnvelope(structuredClone(result));
}
