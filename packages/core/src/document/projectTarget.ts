import type { Molecule } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectEnvelope.ts';
type TargetProject = Pick<ValidatedProject, 'target' | 'pendingRecompute' | 'keptCurrentVersion' | 'replayRecipes' | 'attachmentRefs' | 'keepInputBaselines'> & {
  strategy: Pick<ValidatedProject['strategy'], 'sources' | 'sequences' | 'primers' | 'files'>;
};
const integer = (value: unknown): value is number => Number.isInteger(value);

import { copy, requireCore, sameContent } from './shared.ts';
import { endGeometry, normalizeEndChemistry } from '../endState.ts';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

// One project records one current construction scheme. Target identity and result
// validity are project content: an explicit target is a node id, and pending
// recompute names stale node ids. Both are plain project fields, so the existing
// diff/checkpoint history already provides save, reopen and Undo/Redo.
//
// A node id is the shared source/sequence id. A pending id may name an unfinished
// source without a confirmed sequence; recompute reports that explicitly instead
// of skipping it. File edits do not create graph edges; old input states live
// in shared history and recipes reference their first confirmed history position.

const nodeIds = (project: TargetProject) => new Set((project.strategy.sources).map(source => source.id));
const sequenceOf = (project: TargetProject, id: unknown) => (project.strategy.sequences || []).find(sequence => sequence.id === id);

export function nodeExists(project: TargetProject, id: unknown): id is number {
  return integer(id) && id > 0 && nodeIds(project).has(id);
}

/** A node has a confirmed output, not merely a placeholder source. */
export function isCompletedNode(project: TargetProject, id: unknown) {
  const sequence = sequenceOf(project, id);
  return !!sequence && sequence.type !== 'TemplateSequence';
}

/** Source-input consumers; these are the executable dependency edges. */
export function consumerIds(project: TargetProject, id: unknown) {
  return typeof id === 'number' ? [...(consumerMap(project).get(id) ?? [])] : [];
}

function consumerMap(project: TargetProject) {
  const map = new Map<number, Set<number>>();
  const add = (from: number, to: number) => {
    const consumers = map.get(from);
    if (consumers) consumers.add(to);
    else map.set(from, new Set([to]));
  };
  for (const source of project.strategy.sources) {
    for (const input of source.input) add(input.sequence, source.id);
    for (const id of [source.forward_primer, source.reverse_primer]) if (id != null) add(id, source.id);
    for (const primer of project.replayRecipes?.[source.id]?.primers ?? []) if (primer.id != null) add(primer.id, source.id);
  }
  return map;
}

/** Transitive consumers, excluding the seeds themselves. */
export function downstreamIds(project: TargetProject, seeds: readonly number[]) {
  const map = consumerMap(project);
  const seen = new Set(seeds), queue = [...seeds], result = [];
  while (queue.length) {
    const id = queue[0]; queue.shift();
    for (const consumer of map.get(id) || []) {
      if (seen.has(consumer)) continue;
      seen.add(consumer);
      result.push(consumer);
      queue.push(consumer);
    }
  }
  return result;
}

/** Upstream executable ancestry, including the seeds. */
export function upstreamIds(project: TargetProject, seeds: readonly number[]) {
  const sources = new Map((project.strategy.sources).map(source => [source.id, source]));
  const seen = new Set<number>(), queue = [...seeds];
  while (queue.length) {
    const id = queue[queue.length - 1]; queue.pop();
    const source = sources.get(id);
    if (seen.has(id) || !source) continue;
    seen.add(id);
    for (const input of source.input || []) queue.push(input.sequence);
  }
  return seen;
}

/** Material lineage follows only actual construction inputs. */
export function lineageIds(project: TargetProject, seeds: readonly number[]) {
  const sources = new Map((project.strategy.sources).map(source => [source.id, source]));
  const seen = new Set<number>(), queue = [...seeds];
  while (queue.length) {
    const id = queue[queue.length - 1]; queue.pop();
    const source = sources.get(id);
    if (seen.has(id) || !source) continue;
    seen.add(id);
    for (const input of source.input || []) queue.push(input.sequence);
  }
  return seen;
}

/**
 * Completed operation nodes that no other step consumes.
 * Starting materials and unfinished placeholders are not products.
 */
export function terminalIds(project: TargetProject) {
  const map = consumerMap(project);
  // A consumed node is never a candidate. Material roots are inputs, not products;
  // importing one must not change the target.
  const hidden = supersededMaterialIds({ ...project.strategy, target: project.target, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines });
  return project.strategy.sources.filter(isBuildStep).map(source => source.id)
    .filter(id => !hidden.has(id) && isCompletedNode(project, id) && !(map.get(id)?.size))
    .sort((a, b) => a - b);
}

/** Sources with no confirmed non-placeholder result, sorted by node id. */
export function unfinishedIds(project: TargetProject) {
  const completed = new Set((project.strategy.sequences || [])
    .filter(sequence => sequence.type !== 'TemplateSequence').map(sequence => sequence.id));
  return (project.strategy.sources).map(source => source.id)
    .filter(id => !completed.has(id)).sort((a, b) => a - b);
}

export function isBuildStep(source: Pick<TargetProject['strategy']['sources'][number], 'input'>) {
  return source.input.length > 0;
}

/**
 * Completed build steps outside the target's executable + provenance lineage.
 * Unused completed material stock (root sources without input) is inventory and
 * never counted; unfinished steps are reported separately.
 */
export function unconnectedIds(project: TargetProject) {
  const target = resolveTarget(project);
  if (target.status !== 'resolved') return [];
  const connected = lineageIds(project, [target.sequenceId]);
  const hidden = supersededMaterialIds({ ...project.strategy, target: project.target, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines });
  return project.strategy.sources.filter(isBuildStep).map(source => source.id)
    .filter(id => !hidden.has(id) && isCompletedNode(project, id) && !connected.has(id))
    .sort((a, b) => a - b);
}

/**
 * Resolve the current product without writing anything. An explicit target wins;
 * otherwise exactly one completed terminal is the default. Multiple terminals or
 * none stay unresolved so callers can ask for an explicit choice instead of guessing.
 */
export function resolveTarget(project: TargetProject) {
  if (project.target != null) {
    if (!nodeExists(project, project.target)) return { status: 'missing', sequenceId: null, explicit: true, terminal: false } satisfies { status: 'missing' } & Record<string, unknown>;
    return { status: 'resolved', sequenceId: project.target, explicit: true, terminal: isTerminal(project, project.target) } satisfies { status: 'resolved' } & Record<string, unknown>;
  }
  const terminals = terminalIds(project);
  if (terminals.length === 1) return { status: 'resolved', sequenceId: terminals[0], explicit: false, terminal: true } satisfies { status: 'resolved' } & Record<string, unknown>;
  if (!terminals.length) return { status: 'none', sequenceId: null, explicit: false, terminal: false } satisfies { status: 'none' } & Record<string, unknown>;
  return { status: 'ambiguous', sequenceId: null, explicit: false, terminal: false, terminals } satisfies { status: 'ambiguous' } & Record<string, unknown>;
}

function isTerminal(project: TargetProject, id: unknown) {
  return isCompletedNode(project, id) && !consumerIds(project, id).length;
}

/** Explicitly designate one existing confirmed node as the single product. */
export function designateTarget<Project extends TargetProject>(project: Project, sequenceId: unknown) {
  requireCore(integer(sequenceId) && sequenceId > 0, 'TARGET_SEQUENCE_REQUIRED',
    'A final product must be an existing DNA node id');
  requireCore(nodeExists(project, sequenceId), 'TARGET_STEP_MISSING',
    'The designated final product step is missing from the current project', { sequenceId });
  requireCore(isCompletedNode(project, sequenceId), 'TARGET_NOT_COMPLETED',
    'The designated final product has no confirmed DNA result yet', { sequenceId });
  return { ...copy(project), target: sequenceId };
}

export function clearTarget<Project extends TargetProject>(project: Project) {
  const next = copy(project);
  delete next.target;
  return next;
}

export function followTarget<Project extends TargetProject>(project: Project, fromId: number, toId: number) {
  if (project.target !== fromId) return project;
  return { ...project, target: toId };
}

// Stored ids remain the actual invalidated steps, including retained old sources.
function storedPendingIds(project: TargetProject) {
  const ids = nodeIds(project);
  return [...new Set((project.pendingRecompute || []).filter(id => ids.has(id)))].sort((a, b) => a - b);
}

// Explicit acceptance without recompute is durable project content, alongside pendingRecompute:
// a kept id is no longer pending, while its stale confirmed output remains the current version.
// plain project fields, so save, reopen and Undo/Redo need no separate mechanism.
function storedKeptIds(project: TargetProject) {
  const ids = nodeIds(project);
  return [...new Set((project.keptCurrentVersion || []).filter(id => ids.has(id)))].sort((a, b) => a - b);
}

/** Read-only explicit keep status; a kept id is never also pending. */
export function keptCurrentVersionIds(project: TargetProject) {
  return storedKeptIds(project);
}

/** Record explicit acceptance without recompute; use after clearing the pending status. */
export function markKeptCurrentVersion<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  const kept = [...new Set([...storedKeptIds(project), ...ids])];
  return { ...project, keptCurrentVersion: kept };
}

/** Drop kept marks for removed or recomputed nodes; an empty list stays an empty array. */
export function clearKeptCurrentVersion<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  const drop = new Set(ids);
  const kept = storedKeptIds(project).filter(id => !drop.has(id));
  return { ...project, keptCurrentVersion: kept };
}

/** Read-only pending status names current visible versions, never hidden cards. */
export function pendingIds(project: TargetProject) {
  return storedPendingIds(project);
}

function withPending<Project extends TargetProject>(project: Project, ids: number[]) {
  const next = { ...project };
  next.pendingRecompute = ids;
  return next;
}

export function clearPending<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  const drop = new Set(ids);
  const next = storedPendingIds(project).filter(id => !drop.has(id));
  return withPending(project, next);
}

/**
 * A changed node's actual input/output content moved: its executable consumers
 * and all of their downstream steps are stale. The changed nodes themselves are
 * current and are removed from pending. Unfinished consumers are still recorded;
 * recompute surfaces them rather than silently skipping.
 */
/** A kept or rebuilt node never carries a baseline: acceptance/rebuild ends its lifetime. */
export function clearKeepBaselines<Project extends TargetProject>(project: Project, ids: readonly number[]): Project {
  const drop = new Set(ids);
  if (!(project.keepInputBaselines?.length)) return { ...project, keepInputBaselines: project.keepInputBaselines || [] };
  return { ...project, keepInputBaselines: project.keepInputBaselines.filter(baseline => !drop.has(baseline.sequenceId ?? -1)) };
}

/**
 * Direct construction inputs consumed by a step, split by real kind:
 * DNA material inputs vs primer-library inputs (including overlap-PCR primers).
 * Primer and source/sequence IDs are disjoint in validated projects, so unfinished
 * material placeholders stay classified as materials rather than primers.
 */
export function directConsumption(project: TargetProject, id: number) {
  const source = project.strategy.sources.find(candidate => candidate.id === id);
  const primerSet = new Set(project.strategy.primers.map(primer => primer.id));
  const materialIds: number[] = [], primerIds: number[] = [];
  for (const edge of source?.input || []) {
    if (primerSet.has(edge.sequence)) primerIds.push(edge.sequence);
    else materialIds.push(edge.sequence);
  }
  for (const primerId of [source?.forward_primer, source?.reverse_primer]) {
    if (primerId != null) primerIds.push(primerId);
  }
  return { materialIds, primerIds };
}

// Record each completed consumer's earliest confirmed input baseline from the
// consumption this project still names. An existing earliest anchor is never
// overwritten; an ID-only baseline (from an earlier replacement) upgrades its
// basisHistoryId once before an in-place mutation overwrites a retained input.
function recordKeepBaselines(project: TargetProject, ids: readonly number[], entryId?: string) {
  const recorded = (project.keepInputBaselines || []).map(baseline => ({
    sequenceId: baseline.sequenceId ?? 0,
    basisHistoryId: baseline.basisHistoryId ?? '',
    basisSequenceIds: [...(baseline.basisSequenceIds || [])],
    basisPrimerIds: [...(baseline.basisPrimerIds || [])],
  }));
  for (const id of ids) {
    if (!isCompletedNode(project, id)) continue;
    const existing = recorded.find(baseline => baseline.sequenceId === id);
    if (existing) {
      if (entryId && !existing.basisHistoryId) existing.basisHistoryId = entryId;
      continue;
    }
    const { materialIds, primerIds } = directConsumption(project, id);
    if (!materialIds.length && !primerIds.length) continue;
    recorded.push({ sequenceId: id, basisHistoryId: entryId ?? '', basisSequenceIds: materialIds, basisPrimerIds: primerIds });
  }
  return recorded;
}

/**
 * Record the earliest confirmed input baseline BEFORE inputs change. Real content/
 * primer invalidation entries (in-place edit, reference adoption, primer change,
 * completed-node replacement, placeholder completion) capture pre-change consumption
 * on completed consumers; existing earliest anchors are preserved.
 */
export function retainInputBaseline<Project extends TargetProject>(project: Project, changedIds: readonly number[], entryId?: string) {
  const next = copy(project);
  const consumers = downstreamIds(next, changedIds);
  next.keepInputBaselines = recordKeepBaselines(next as TargetProject, consumers, entryId);
  // Restore the shared-history anchor recomputation reads on the live recipe, so the
  // recompute proof path keeps resolving the confirmed pre-change input.
  if (entryId) for (const id of consumers) {
    const recipe = next.replayRecipes?.[id];
    if (recipe && !recipe.basisHistoryId) recipe.basisHistoryId = entryId;
  }
  return next;
}

/** Drop baselines belonging to removed consumers without touching surviving consumers. */
function pruneRemovedKeepBaselines<Project extends TargetProject>(project: Project, removedIds: readonly number[] = []): Project {
  const existing = nodeIds(project);
  const removed = new Set(removedIds);
  const keep = (project.keepInputBaselines || []).filter(baseline => {
    const id = baseline.sequenceId;
    return id != null && existing.has(id) && !removed.has(id);
  });
  return keep.length === (project.keepInputBaselines?.length ?? 0) ? project
    : { ...project, keepInputBaselines: keep.map(baseline => ({ sequenceId: baseline.sequenceId ?? 0,
      basisHistoryId: baseline.basisHistoryId ?? '', basisSequenceIds: [...(baseline.basisSequenceIds || [])], basisPrimerIds: [...(baseline.basisPrimerIds || [])] })) };
}

export function markPendingConsumers<Project extends TargetProject>(project: Project, changedIds: readonly number[]) {
  const changed = [...changedIds];
  // A material that becomes pending again loses its explicit-keep record: the two
  // states are mutually exclusive for the same node id.
  const pending = new Set(storedPendingIds(clearPending(project, changed)));
  for (const id of downstreamIds(project, changed)) pending.add(id);
  return clearKeptCurrentVersion(withPending(project, [...pending].sort((a, b) => a - b)), [...pending]);
}

/**
 * Replace a node in the current scheme: consumers now consume the replacement,
 * the explicit target follows it, the old node stays as source/provenance, and
 * the affected downstream becomes stale. The replacement itself is current.
 */
export function adoptReplacement<Project extends TargetProject>(project: Project, oldId: number, newId: number, { invalidate = true, supersede = false } = {}) {
  let next = copy(project);
  next.strategy.sources = next.strategy.sources.map(source => (source.input).some(edge => edge.sequence === oldId)
    ? { ...source, input: source.input.map(edge => edge.sequence === oldId ? { ...edge, sequence: newId } : edge) }
    : source);
  if (next.replayRecipes) {
    for (const consumer of consumerIds(project, oldId)) {
      const recipe: NonNullable<TargetProject['replayRecipes']>[number] | undefined = next.replayRecipes[consumer];
      if (!recipe) continue;
      next.replayRecipes = { ...next.replayRecipes, [consumer]: { ...copy(recipe),
        ...(invalidate && !recipe.basisSequenceIds.length && (recipe.sequenceIds || []).includes(oldId)
          ? { basisSequenceIds: copy(recipe.sequenceIds) } : {}),
        inputIds: (recipe.inputIds || []).map(id => id === oldId ? newId : id),
        sequenceIds: (recipe.sequenceIds || []).map(id => id === oldId ? newId : id) } };
    }
  }
  if (next.target === oldId) next.target = newId;
  const oldRecipe = next.replayRecipes?.[oldId];
  const released = oldRecipe ? oldRecipe.basisSequenceIds.filter((basis, index) => basis !== oldRecipe.sequenceIds[index]) : [];
  if (oldRecipe) oldRecipe.basisSequenceIds = [];
  next = cleanupRecomputeBasis(next, released);
  next = clearPending(next, [oldId, newId]);
  next = invalidate ? markPendingConsumers(next, [newId]) : next;
  return supersede ? removeSupersededNode(next, oldId) : next;
}

// The old result of a replaced operation is no longer part of the current scheme.
// Remove it when nothing needs it as provenance/material; history keeps the old
// state for Undo/Redo; only current inputs and replay baselines retain the old id.
function removeSupersededNode<Project extends TargetProject>(project: Project, oldId: number) {
  if (project.target === oldId || consumerIds(project, oldId).length
    || Object.values(project.replayRecipes || {}).some(recipe => !recipe.basisHistoryId && recipe.basisSequenceIds?.includes(oldId))
    || (project.keepInputBaselines || []).some(baseline => !baseline.basisHistoryId && baseline.basisSequenceIds?.includes(oldId))
  ) return project;
  const next = copy(project);
  next.strategy.sources = next.strategy.sources.filter(source => source.id !== oldId);
  next.strategy.sequences = next.strategy.sequences.filter(sequence => sequence.id !== oldId);
  next.strategy.files = (next.strategy.files).filter(file => file.sequence_id !== oldId);
  next.attachmentRefs = (next.attachmentRefs || [])
    .filter(ref => (ref.sequenceId ?? ref.sequence_id) !== oldId);
  if (next.replayRecipes) {
    const { [oldId]: _superseded, ...retained } = next.replayRecipes;
    next.replayRecipes = retained;
  }
  // The removed node drops its explicit-keep record and own keep baseline.
  if (next.keptCurrentVersion) {
    next.keptCurrentVersion = storedKeptIds(next).filter(id => id !== oldId);
  }
  return clearKeepBaselines(next, [oldId]);
}

/** Release only replaced baseline nodes, never unchanged members of the input list. */
export function cleanupRecomputeBasis<Project extends TargetProject>(project: Project, releasedIds: readonly number[] = []) {
  for (const id of new Set(releasedIds)) {
    const next = removeSupersededNode(project, id);
    if (next !== project) Object.assign(project, next);
  }
  return project;
}

/** Explicit acceptance ends this baseline's lifetime without changing the DNA. */
export function acceptCurrentVersion<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  const next = copy(clearPending(project, ids));
  const pending = new Set(next.pendingRecompute || []), released: number[] = [];
  for (const [id, recipe] of Object.entries(next.replayRecipes || {})) {
    if (pending.has(Number(id))) continue;
    released.push(...recipe.basisSequenceIds.filter((basis, index) => basis !== recipe.sequenceIds[index]));
    recipe.basisSequenceIds = [];
    delete recipe.basisHistoryId;
  }
  const clearIds: number[] = [];
  for (const baseline of next.keepInputBaselines || []) {
    if (baseline.sequenceId == null || pending.has(baseline.sequenceId)) continue;
    if (!baseline.basisHistoryId) released.push(...(baseline.basisSequenceIds || []));
    clearIds.push(baseline.sequenceId);
  }
  // An explicit keep accepts the current output, so its retained input baseline
  // ends here and releases any superseded node kept alive only for it.
  return cleanupRecomputeBasis(clearKeepBaselines(next, clearIds), released);
}

/** Recomputed outputs are current at the same node id; their stale mark clears. */
export function adoptRecompute<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  return acceptCurrentVersion(project, ids);
}

/**
 * A successfully rebuilt step is current now: drop its stale mark, its
 * explicit-keep record and its retained input baseline together. prepareRecompute
 * and replayProject share this rule so the two rebuild paths cannot diverge on
 * the baseline lifecycle.
 */
export function finishRebuild<Project extends TargetProject>(project: Project, ids: readonly number[]) {
  const done = new Set(ids);
  const next = clearPending(project, [...done]);
  return clearKeptCurrentVersion(clearKeepBaselines(next, [...done]), [...done]);
}

/** Dependency order for a set of pending steps; fails instead of guessing on a cycle. */
export function pendingOrder(project: TargetProject, ids: readonly number[]) {
  const sources = new Map((project.strategy.sources).map(source => [source.id, source]));
  const order: number[] = [], remaining = new Set(ids);
  while (remaining.size) {
    const ready = [...remaining].filter(id => (sources.get(id)?.input || [])
      .every(edge => !remaining.has(edge.sequence))).sort((a, b) => a - b);
    requireCore(ready.length, 'RECOMPUTE_DEPENDENCY_CYCLE',
      'Pending steps form a dependency cycle and cannot be recomputed in order', { ids: [...remaining] });
    for (const id of ready) { remaining.delete(id); order.push(id); }
  }
  return order;
}

/**
 * Current pending work scoped to the target's executable ancestry. Pending steps
 * outside that chain stay pending (unconnected work is never pruned or guessed
 * away). With pending work but no resolved target, callers must ask for a target.
 */
export function pendingScope(project: TargetProject) {
  const target = resolveTarget(project);
  const pending = pendingIds(project);
  if (!pending.length) return { target, pending, scope: [], needsTarget: false };
  if (target.status !== 'resolved') return { target, pending, scope: [], needsTarget: true };
  const ancestry = upstreamIds(project, [target.sequenceId]);
  const scope = pending.filter(id => ancestry.has(id));
  return { target, pending, scope: scope.length ? pendingOrder(project, scope) : [], needsTarget: false };
}

/** Projection-facing summary: one target, stale marks, and completion honesty. */
export function describeScheme(project: TargetProject) {
  const target = resolveTarget(project);
  const pending = pendingIds(project);
  const kept = keptCurrentVersionIds(project);
  const unfinished = unfinishedIds(project);
  const unconnected = unconnectedIds(project);
  const ancestry = target.status === 'resolved' ? upstreamIds(project, [target.sequenceId]) : new Set();
  const recomputable = pending.filter(id => ancestry.has(id));
  return { target, terminals: terminalIds(project), pending, kept, recomputable, unfinished, unconnected,
    pendingTarget: target.sequenceId != null && pending.includes(target.sequenceId),
    complete: target.status === 'resolved' && pending.length === 0 && unfinished.length === 0 && unconnected.length === 0 };
}

/** Deleting a branch must not leave target/pending pointing at removed nodes. */
export function clearDeletedSchemeRefs<Project extends TargetProject>(project: Project, removedIds: readonly number[]) {
  const removed = new Set(removedIds);
  if (project.target != null && removed.has(project.target)) delete project.target;
  if (project.pendingRecompute) {
    const pending = storedPendingIds(project).filter(id => !removed.has(id));
    project.pendingRecompute = pending;
  }
  if (project.keptCurrentVersion) {
    const kept = storedKeptIds(project).filter(id => !removed.has(id));
    if (kept.length) project.keptCurrentVersion = kept; else project.keptCurrentVersion = [];
  }
  const released = [];
  const recipes = project.replayRecipes;
  if (recipes) for (const [id, recipe] of Object.entries(recipes)) {
    if (!removed.has(Number(id)) && !recipe.basisSequenceIds?.some(id => removed.has(id))) continue;
    released.push(...(recipe.basisSequenceIds || []).filter((basis, index) => basis !== recipe.sequenceIds[index]));
    if (removed.has(Number(id))) delete recipes[id];
    else recipe.basisSequenceIds = [];
  }
  for (const baseline of project.keepInputBaselines || []) {
    if (baseline.sequenceId == null || !removed.has(baseline.sequenceId)) continue;
    if (!baseline.basisHistoryId) released.push(...(baseline.basisSequenceIds || []));
  }
  // Drop only baselines owned by removed consumers; surviving consumers keep theirs
  // and retain any shared superseded node until the last consumer releases it.
  const withoutBaselines = pruneRemovedKeepBaselines(project, [...removed]);
  Object.assign(project, withoutBaselines);
  return cleanupRecomputeBasis(project, released);
}



type Material = Partial<Molecule>;
const sequenceLayer = (data: Material) => ({
  sequence: data.sequence, circular: !!data.circular, strandedness: data.strandedness,
  isProtein: !!data.isProtein, isRna: !!data.isRna, proteinSequence: data.proteinSequence, noSequence: !!data.noSequence,
  ...endGeometry(data), endChemistry: normalizeEndChemistry(data.endChemistry), duplex: data.duplex, methylation: data.methylation,
});
export const sequenceLayerMoleculeFields = new Set(Object.keys(sequenceLayer({})));

/** Construction inputs only; all other molecule fields are attachments/metadata. */
export function biologicalContentChanged(before?: Material | null, after?: Material | null) {
  return !sameContent(sequenceLayer(before ?? {}), sequenceLayer(after ?? {}));
}
