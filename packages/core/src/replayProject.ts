import { deletionImpact as normalizeDeletionImpact } from '@molbench/protocol/deletionImpact';
import { sequenceSummary } from './sequenceSummary.ts';
import type { Molecule, Source, ReplayRecipe, FileReference } from '@molbench/protocol/schema';
import { type ValidatedProject, validateProject } from './document/projectModel.ts';
import type { createApi } from './runtime/api.ts';
import { readMaterialRecord } from './document/materialRecord.ts';
import { readAlgorithmResponse } from './runtime/api.ts';
import { readAlgorithmError } from '@molbench/utils/error2String';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { isEqual } from 'lodash-es';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import { businessError, businessErrorData, algorithmPolicyError } from '@molbench/protocol/errors';
import { copy, CoreError, requireCore } from './document/shared.ts';
import { withDisambiguatedAnnotationIds } from './document/sequenceData.ts';
import { isMolecularMethod } from './molecularMethods.ts';
import { markPendingConsumers, pendingScope, cleanupRecomputeBasis, finishRebuild } from './document/projectTarget.ts';
import { projectBaseSequenceData, projectMolecule } from './sequenceProjection.ts';
import { recomputeAnnotationImpact } from './recomputeAnnotationImpact.ts';
import { locateProduct } from './productIdentity.ts';
import { normalizeEndChemistry, endGeometry } from './endState.ts';
import { moleculeRecord, recordMolecule } from '@molbench/utils/sequenceRecord';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';

type ReplayRequest = { method: string; requestData: unknown; params: NonNullable<ReplayRecipe['params']>; sourceId?: number };
type ReplayOptions = {
  project: ValidatedProject; replacements: Record<string, unknown>;
  targetSequenceId?: number; execute?: typeof executeReplayRequest; decode?: typeof projectBaseSequenceData;
  readBaseline?: (entryId: string) => ValidatedProject;
};
export async function executeReplayRequest({ method, requestData, params }: ReplayRequest, { request = fetch }: NonNullable<Parameters<typeof createApi>[0]> = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue;
    for (const item of Array.isArray(value) ? value : [value]) query.append(key, String(item));
  }
  const response = await request(`/api/${method}${query.size ? `?${query}` : ''}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(requestData),
  });
  if (!response.ok) {
    const { detail, body } = await readAlgorithmError(response, method);
    const policyError = algorithmPolicyError(detail);
    if (policyError) throw policyError;
    const message = typeof detail === 'string' ? detail : JSON.stringify(detail ?? body);
    // These concrete algorithm failures occur before candidates can be returned.
    // Preserve their actionable identity reason without reclassifying other failures.
    const reason = response.status === 400 && method === 'restriction' && message.startsWith('These enzymes do not cut: ')
      ? 'CUT_SITE_CHANGED' : response.status === 400 && method === 'pcr' && message === 'No pair of annealing primers was found. Try changing the annealing settings.'
        ? 'PRIMER_BINDING_CHANGED' : null;
    throw new CoreError(reason ? 'REPLAY_NO_MATCHING_PRODUCT' : 'REPLAY_ALGORITHM_FAILED', message,
      { status: response.status, detail: detail ?? body, ...(reason ? { reason, candidates: [] } : {}) });
  }
  return readAlgorithmResponse(response, method);
}

function dependencies(project: ValidatedProject, source: ValidatedProject['strategy']['sources'][number] | undefined) {
  requireCore(source, 'REPLAY_SOURCE_MISSING', 'A dependency has no replay source');
  const ids = new Set(project.strategy.sequences.map(sequence => sequence.id));
  return [...new Set(source.input.map(input => input.sequence).filter(id => ids.has(id)))];
}
function replayOrder(project: ValidatedProject, replacements: ReadonlySet<number>, targetSequenceId?: number) {
  const sources = new Map(project.strategy.sources.map(source => [source.id, source]));
  let scope: Set<number>;
  if (targetSequenceId !== undefined) {
    requireCore(project.strategy.sequences.some(sequence => sequence.id === targetSequenceId), 'REPLAY_TARGET_MISSING', `DNA ${targetSequenceId} is missing`);
    scope = new Set();
    const visit = (id: number) => {
      if (scope.has(id)) return;
      scope.add(id);
      if (!replacements.has(id)) for (const parent of dependencies(project, sources.get(id))) visit(parent);
    };
    visit(targetSequenceId);
  } else scope = new Set(sources.keys());
  const changed = new Set([...replacements].filter(id => scope.has(id)));
  let expanded;
  do {
    expanded = false;
    for (const source of sources.values()) if (scope.has(source.id) && !changed.has(source.id)
      && dependencies(project, source).some(id => changed.has(id))) { changed.add(source.id); expanded = true; }
  } while (expanded);
  const pending = new Set([...changed].filter(id => !replacements.has(id))), order = [];
  while (pending.size) {
    const ready = [...pending].filter(id => dependencies(project, sources.get(id)).every(parent => !pending.has(parent)));
    requireCore(ready.length, 'REPLAY_CYCLE', 'The affected graph has a dependency cycle');
    for (const id of ready) { pending.delete(id); order.push(id); }
  }
  return { order, replacements: [...replacements].filter(id => changed.has(id)) };
}

function roleIntent(input: ValidatedProject['strategy']['sources'][number]['input'], remap: (id: number) => number) {
  return (input || []).map(ref => ({ sequence: remap(ref.sequence),
    ...(typeof ref.reverse_complemented === 'boolean' ? { reverse_complemented: ref.reverse_complemented } : {}) }));
}
function matchesRoles(expected: ReturnType<typeof roleIntent>, actual: Source['input'], circular: boolean) {
  if (expected.length !== actual.length) return false;
  const match = (rotation: number) => expected.every((ref, index) => {
    const candidate = actual[(index + rotation) % actual.length];
    return candidate && ref.sequence === candidate.sequence && (ref.reverse_complemented === undefined
      || ref.reverse_complemented === (candidate.reverse_complemented ?? false));
  });
  return circular ? expected.some((_, rotation) => match(rotation)) : match(0);
}
function matchesIntent(original: ValidatedProject['strategy']['sources'][number], candidate: Source, remap: Parameters<typeof roleIntent>[1], circular: boolean): candidate is Source & { input: ValidatedProject['strategy']['sources'][number]['input'] } {
  return original.type === candidate.type && matchesRoles(roleIntent(original.input, remap), candidate.input || [], circular);
}

// Complete molecular content can identify an unchanged product among otherwise
// equivalent intents. Circular origin shifts are immaterial; strand direction and
// exposed-end geometry are not. Names, annotations and 5′ chemistry may be rebuilt.
function matchesProductDNA(previous: ReturnType<typeof projectBaseSequenceData>, candidate: ReturnType<typeof projectBaseSequenceData>) {
  if (!isEqual(endGeometry(previous), endGeometry(candidate))) return false;
  const oldDNA = previous.sequence.toUpperCase(), newDNA = candidate.sequence.toUpperCase();
  if (!oldDNA.length || oldDNA.length !== newDNA.length) return false;
  return previous.circular ? (newDNA + newDNA).includes(oldDNA) : newDNA === oldDNA;
}

// A replaced output no longer describes the current DNA. Drop current file and
// attachment references to it; the envelope registry still keeps the historical
// bytes, but they must never read as evidence for the new product.
function dropStaleEvidence(project: ValidatedProject, ids: number[]) {
  const drop = new Set<NonNullable<ValidatedProject['attachmentRefs']>[number]['sequence_id']>(ids);
  project.strategy.files = project.strategy.files.filter(file => !drop.has(file.sequence_id));
  project.attachmentRefs = project.attachmentRefs.filter(ref => !drop.has(ref.sequenceId ?? ref.sequence_id));
}

function replaceNode(project: ValidatedProject, id: number, source: ValidatedProject['strategy']['sources'][number], sequence: ReturnType<typeof moleculeRecord> & { id: number }) {
  const sourceIndex = project.strategy.sources.findIndex(item => item.id === id);
  const sequenceIndex = project.strategy.sequences.findIndex(item => item.id === id);
  requireCore(sourceIndex >= 0 && sequenceIndex >= 0, 'REPLAY_OUTPUT_MISSING', `Step ${id} has no retained node`);
  project.strategy.sources[sourceIndex] = source;
  // A rebuilt product resolves a repeated annotation id once, like any other product write.
  project.strategy.sequences[sequenceIndex] = withDisambiguatedAnnotationIds(sequence);
  dropStaleEvidence(project, [id]);
}

// Run one stored recipe against the current project and return the replacement
// content at the same node id. Shared by variant replay and explicit recompute.
async function runRecipe({ project, baselineProject, id, recipe, execute, decode }: {
  project: ValidatedProject; baselineProject: ValidatedProject; id: number; recipe: ReplayRecipe | null;
  execute: typeof executeReplayRequest; decode: typeof projectBaseSequenceData;
}) {
  const original = project.strategy.sources.find(source => source.id === id);
  const oldOutput = project.strategy.sequences.find(sequence => sequence.id === id);
  requireCore(original, 'REPLAY_SOURCE_MISSING', `Step ${id} has no source`);
  requireCore(oldOutput, 'REPLAY_OUTPUT_MISSING', `Step ${id} has no previously confirmed output`);
  requireCore(recipe?.schemaVersion === 1 && isMolecularMethod(recipe.method), 'REPLAY_PROVENANCE_MISSING',
    `Step ${id} has no supported executable recipe; original method and parameters cannot be guessed`);
  requireCore(recipe.sourceType === original.type && isEqual(recipe.inputIds, (original.input || []).map(ref => ref.sequence)),
    'REPLAY_PROVENANCE_MISMATCH', `Step ${id} no longer matches its confirmed input recipe`);
  requireCore(recipe.params && recipe.sourceParameters && Array.isArray(recipe.sequenceIds) && Array.isArray(recipe.primers),
    'REPLAY_PROVENANCE_INCOMPLETE', `Step ${id} has incomplete executable provenance`);
  const primers = recipe.primers.map(saved => {
    const primer = project.strategy.primers.find(item => item.id === saved.id);
    requireCore(saved.endChemistry, 'REPLAY_PROVENANCE_INCOMPLETE', `Step ${id} lacks original 5′ chemistry for primer ${saved.id}`);
    requireCore(primer, 'REPLAY_INPUT_MISSING', `Physical primer ${saved.id} is missing`);
    return copy(primer);
  });
  // Geometry in a completed Source is an old result, not a new input condition.
  const source = { ...copy(recipe.sourceParameters), id, type: original.type,
    input: (original.input || []).map(ref => ({ type: 'SourceInput', sequence: ref.sequence })),
    ...(original.output_name != null ? { output_name: original.output_name } : {}) };
  const sequences = recipe.sequenceIds.map(oldId => {
    const sequence = project.strategy.sequences.find(item => item.id === oldId);
    requireCore(sequence, 'REPLAY_INPUT_MISSING', `Input ${oldId} for step ${id} is missing`);
    return recordMolecule(sequence);
  });
  const body = { ...copy(recipe.fields), source, ...(recipe.sequenceIds.length ? { sequences } : {}),
    ...(primers.length ? recipe.method === 'crispr' ? { guides: primers } : { primers } : {}) };
  const requestData = body;
  const result = await execute({ method: recipe.method, params: copy(recipe.params), requestData, sourceId: id });
  requireCore(Array.isArray(result.sources) && Array.isArray(result.sequences) && result.sources.length === result.sequences.length,
    'REPLAY_INVALID_RESPONSE', `Step ${id} returned unpaired candidates`);
  const previous = decode(project, id), circular = !!previous.circular;
  const products = result.sources.map((_, index) => {
    const candidateSource = result.sources[index];
    const sequence = { ...moleculeRecord(copy(result.sequences[index]), { id }), id };
    const temporary = { strategy: { sources: [{ ...candidateSource, id }], sequences: [sequence] } };
    return { index, source: { ...copy(candidateSource), id }, sequence, data: decode(temporary, id) };
  });
  const candidates = products.filter((candidate): candidate is typeof candidate & { source: typeof candidate.source & { input: ValidatedProject['strategy']['sources'][number]['input'] } } => !!candidate.data.circular === circular
    && matchesIntent(original, candidate.source, id => id, circular)
    && (original.type !== 'RestrictionEnzymeDigestionSource' || isEqual(endGeometry(previous), endGeometry(candidate.data))));
  const inputs = recipe.sequenceIds.map((inputId, index) => ({ id: inputId,
    before: decode(baselineProject, recipe.basisSequenceIds?.[index] ?? inputId), after: decode(project, inputId) }));
  const located = locateProduct({ original, candidates, products, inputs });
  const positional = located?.matches;
  const available = positional ?? candidates;
  const reason = located?.reason;
  requireCore(!located || (located.matches.length > 0 && reason !== 'INPUT_ALIGNMENT_AMBIGUOUS'),
    (positional !== undefined && positional.length > 1) || reason === 'INPUT_ALIGNMENT_AMBIGUOUS' ? 'REPLAY_AMBIGUOUS_PRODUCT' : 'REPLAY_NO_MATCHING_PRODUCT',
    `Step ${id} cannot locate the original product in the changed inputs`, { reason,
      candidates: replayProductSummaries(reason === 'INPUT_ALIGNMENT_AMBIGUOUS' ? candidates : products) });
  requireCore(candidates.length, 'REPLAY_NO_MATCHING_PRODUCT', `Step ${id} has no product matching the original role order, direction and topology`,
    { reason: 'NO_STRUCTURAL_PRODUCT', candidates: replayProductSummaries(products) });
  const identical = !located && candidates.length > 1 ? candidates.filter(candidate => matchesProductDNA(previous, candidate.data)) : [];
  const chosen = available.length === 1 ? available[0] : identical.length === 1 ? identical[0] : null;
  requireCore(chosen, 'REPLAY_AMBIGUOUS_PRODUCT', `Step ${id} has ${available.length} matching products; no candidate was selected automatically`,
    { reason: reason ?? 'MULTIPLE_MATCHING_PRODUCTS', candidates: replayProductSummaries(available) });
  const { basisHistoryId: _basisHistoryId, ...currentRecipe } = recipe;
  const nextRecipe = { ...currentRecipe, basisSequenceIds: [] };
  // Carry no old sequence fields: all content/evidence describes the old product.
  // User names and step metadata remain on the retained source; attachment links
  // live on the project and replaceNode removes those that are now stale.
  return {
    original,
    source: { ...copy(original), ...chosen.source, id },
    sequence: chosen.sequence,
    recipe: { ...copy(nextRecipe), method: recipe.method, sequenceIds: recipe.sequenceIds, inputIds: chosen.source.input.map(ref => ref.sequence),
      primers: primers.map(primer => ({ id: primer.id, sequence: primer.sequence, bindings: [], endChemistry: normalizeEndChemistry(primer.endChemistry) })) },
    candidateCount: result.sources.length,
    warnings: metadataLossNotices(result.metadataLosses),
    data: chosen.data,
    inputs: [...inputs, ...recipe.primers.map((saved, index) => {
      requireCore(typeof saved.sequence === 'string', 'REPLAY_PROVENANCE_INCOMPLETE', `Step ${id} lacks original DNA for primer ${saved.id}`);
      return { id: primers[index].id, before: { sequence: saved.sequence, circular: false }, after: { sequence: primers[index].sequence, circular: false } };
    })],
  };
}

// The replaced node's current evidence files and attachment refs. The envelope
// registry keeps the bytes for history, so the report marks them retained.
function droppedEvidenceEntry(sequenceId: number, attachmentId: FileReference['attachmentId'], fileName: FileReference['file_name'] | null) {
  return { sequenceId, sourceId: sequenceId, outputId: sequenceId, attachmentId: attachmentId ?? null, fileName: fileName ?? null };
}

function droppedEvidence(project: ValidatedProject, id: number) {
  const evidence = new Map<string, ReturnType<typeof droppedEvidenceEntry>>();
  for (const file of project.strategy.files) {
    if (file.sequence_id !== id) continue;
    evidence.set(String(file.attachmentId ?? file.file_name), droppedEvidenceEntry(id, file.attachmentId, file.file_name));
  }
  for (const ref of project.attachmentRefs) {
    if ((ref.sequenceId ?? ref.sequence_id) !== id || evidence.has(String(ref.attachmentId))) continue;
    evidence.set(String(ref.attachmentId), droppedEvidenceEntry(id, ref.attachmentId, null));
  }
  return [...evidence.values()];
}

function replayProductSummaries(entries: Array<{ index: number; data: Pick<Molecule, 'circular'> & { sequence: string } }>) {
  return entries.map(({ index, data }) => ({ index, length: data.sequence.length, circular: !!data.circular }));
}

/**
 * Narrow only the contextual facts the viewport reads after an HTTP error transfer.
 */
export function isReplayFailureDetails(details: unknown): details is { reason?: string; candidates?: Array<Pick<ReturnType<typeof replayProductSummaries>[number], 'length'>> } {
  return details !== null && typeof details === 'object'
    && (!('reason' in details) || details.reason === undefined || typeof details.reason === 'string')
    && (!('candidates' in details) || details.candidates === undefined || (Array.isArray(details.candidates)
      && details.candidates.every(candidate => candidate !== null && typeof candidate === 'object' && typeof candidate.length === 'number')));
}

function replayStep(id: number, method: string, candidateCount: number) {
  return { sourceId: id, outputId: id, method, status: 'succeeded' as const, candidateCount };
}

function failure(error: unknown, { failedSourceId, steps }: { failedSourceId: number; steps: ReturnType<typeof replayStep>[] }) {
  return { status: 'failed' as const, failedSourceId, steps,
    error: businessErrorData(error, 'REPLAY_ALGORITHM_FAILED') };
}

/**
 * Replace materials and rebuild only the affected steps of the current scheme.
 * Every changed node keeps its identity, so consumers, recipes, target and
 * attachments stay attached to one scheme; consumers outside the rebuilt target
 * ancestry are marked pending instead of silently keeping old content.
 */
export async function replayProject({ project, replacements, targetSequenceId, execute = executeReplayRequest,
  decode = projectBaseSequenceData, readBaseline }: ReplayOptions) {
  validateProject(project);
  requireCore(replacements && typeof replacements === 'object' && !Array.isArray(replacements)
    && Object.keys(replacements).length, 'REPLAY_REPLACEMENTS_REQUIRED', 'Choose at least one existing material node and replacement DNA');
  const replacementIds = new Set(Object.keys(replacements).map(Number));
  for (const id of replacementIds) requireCore(project.strategy.sequences.some(sequence => sequence.id === id), 'REPLAY_REPLACEMENT_MISSING', `DNA ${id} is missing`);
  const scope = replayOrder(project, replacementIds, targetSequenceId);
  requireCore(scope.replacements.length, 'REPLAY_REPLACEMENTS_OUTSIDE_TARGET', 'None of the replacements is used by the selected target');
  const pairs = new Map(scope.replacements.map(id => {
    const value = replacements[id], field = 'replacements[' + id + ']';
    if (!value || typeof value !== 'object' || Array.isArray(value) || !('source' in value)
      || !value.source || typeof value.source !== 'object' || Array.isArray(value.source)) throw businessError('INVALID_REQUEST', {}, { field: field + '.source' });
    const source = { restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...value.source, id };
    return [id, readMaterialRecord({ ...value, source }, field)] as const;
  }));
  const changedIds = [...new Set([...scope.replacements, ...scope.order])];
  const next = copy(project), steps = [], droppedAttachmentRefs = [], warnings = [];
  const recipes = project.replayRecipes || {};
  let activeId = scope.replacements[0];
  try {
    for (const id of scope.replacements) {
      activeId = id;
      const pair = pairs.get(id);
      requireCore(pair?.source && pair?.sequence && Array.isArray(pair.source.input) && !pair.source.input.length,
        'INVALID_REPLACEMENT_PAIR', 'Replacement needs a complete independent native source/sequence pair');
      const source = { ...copy(pair.source), id, input: [] };
      const sequence = { ...copy(pair.sequence), id };
      const data = decode({ strategy: { sources: [source], sequences: [sequence] } }, id);
      requireCore(data.sequence?.length && dnaNonEmpty.test(data.sequence) && !data.isProtein && !data.isRna,
        'INVALID_REPLACEMENT_DNA', 'Replacement needs a complete, nonempty native DNA record');
      droppedAttachmentRefs.push(...droppedEvidence(next, id));
      replaceNode(next, id, source, sequence);
    }
    for (const id of scope.order) {
      activeId = id;
      const historyId = recipes[id]?.basisHistoryId;
      requireCore(!historyId || readBaseline, 'RECOMPUTE_BASELINE_MISSING', 'Shared history is required to rebuild the confirmed inputs');
      const baselineProject = historyId && readBaseline ? readBaseline(historyId) : project;
      const step = await runRecipe({ project: next, baselineProject, id, recipe: recipes[id] ?? null, execute, decode });
      warnings.push(...step.warnings);
      droppedAttachmentRefs.push(...droppedEvidence(next, id));
      replaceNode(next, id, step.source, step.sequence);
      next.replayRecipes = { ...(next.replayRecipes || {}), [id]: step.recipe };
      steps.push(replayStep(id, step.recipe.method, step.candidateCount));
    }
    // Anything downstream of a changed node that was not rebuilt is stale, never
    // silently valid. Unconnected and out-of-target pending work is preserved.
    const rebuiltKeepBases = (next.keepInputBaselines || [])
      .filter(baseline => changedIds.includes(baseline.sequenceId ?? -1) && !baseline.basisHistoryId)
      .flatMap(baseline => baseline.basisSequenceIds || []);
    const rebuilt = finishRebuild(next, changedIds);
    cleanupRecomputeBasis(rebuilt, [
      ...scope.order.flatMap(id => (recipes[id]?.basisSequenceIds || []).filter((basis, index) => basis !== recipes[id].sequenceIds[index])),
      ...rebuiltKeepBases,
    ]);
    const withPending = markPendingConsumers(rebuilt, changedIds);
    const selectedId = targetSequenceId === undefined ? (scope.order.at(-1) ?? scope.replacements[scope.replacements.length - 1]) : targetSequenceId;
    const validated = validateProject(withPending);
    return { status: 'ready' as const, project: validated, outputId: selectedId, idMap: Object.fromEntries(changedIds.map(id => [id, id])), steps,
      droppedAttachmentRefs, warnings };
  } catch (error) {
    // A failed preview has no proposed project that could be committed.
    return failure(error, { failedSourceId: activeId, steps });
  }
}

/**
 * Prepare an in-place recompute of the current target's stale ancestor chain.
 * The result is an ordinary project candidate: preview it, then commit it through
 * commitCandidate with the captured baseState. Pending work outside the chain is
 * preserved, and a missing/ambiguous target is reported instead of succeeding empty.
 */
export async function prepareRecompute({ project, execute = executeReplayRequest, decode = projectBaseSequenceData, readBaseline }: Pick<ReplayOptions, 'project' | 'execute' | 'decode' | 'readBaseline'>) {
  validateProject(project);
  const scope = pendingScope(project);
  if (scope.needsTarget) return { status: 'needs-target' as const, pending: scope.pending, target: scope.target,
    error: { code: 'RECOMPUTE_TARGET_REQUIRED', params: {}, details: {} } };
  if (!scope.scope.length) return { status: 'nothing' as const, pending: scope.pending, target: scope.target };
  const next = copy(project), recipes = project.replayRecipes || {}, steps = [], droppedAttachmentRefs = [], warnings = [];
  const annotationOverwrites = [], annotationRestorations = [];
  let activeId = scope.scope[0];
  try {
    for (const id of scope.scope) {
      activeId = id;
      requireCore(next.strategy.sequences.some(sequence => sequence.id === id && sequence.type !== 'TemplateSequence'),
        'RECOMPUTE_UNFINISHED_STEP', `Step ${id} is still unfinished; complete it before recomputing the chain`);
      const historyId = recipes[id]?.basisHistoryId;
      requireCore(!historyId || readBaseline, 'RECOMPUTE_BASELINE_MISSING', 'Shared history is required to rebuild the confirmed inputs');
      const baselineProject = historyId && readBaseline ? readBaseline(historyId) : project;
      const step = await runRecipe({ project: next, baselineProject, id, recipe: recipes[id] ?? null, execute, decode });
      // Rebuild the old-input annotation baseline only when this step's inputs
      // changed. Otherwise the new result is already that baseline.
      let baseline = step;
      const before = decode(project, id);
      const hasAnnotations = MOLECULE_ANNOTATION_COLLECTIONS.some(type => annotationList(before[type] ?? []).length || annotationList(step.data[type] ?? []).length);
      if (hasAnnotations && step.inputs.some(input => !isEqual(input.before, input.after))) {
        const oldInputs = copy(project), recipe = copy(recipes[id]);
        for (const [index, inputId] of recipe.sequenceIds.entries()) {
          const basisId = recipe.basisSequenceIds?.[index] ?? inputId;
          const oldInput = baselineProject.strategy.sequences.find(sequence => sequence.id === basisId);
          requireCore(oldInput, 'REPLAY_INPUT_MISSING', `Input ${basisId} for step ${id} is missing`);
          const at = oldInputs.strategy.sequences.findIndex(sequence => sequence.id === inputId);
          oldInputs.strategy.sequences[at] = { ...copy(oldInput), id: inputId };
        }
        recipe.basisSequenceIds = [];
        baseline = await runRecipe({ project: oldInputs, baselineProject: oldInputs, id, recipe, execute, decode });
      }
      const impact = recomputeAnnotationImpact({ before, baseline: baseline.data, after: step.data,
        original: step.original, baselineSource: baseline.source,
        source: step.source, inputs: step.inputs });
      if (impact.overwritten.count) annotationOverwrites.push({ sourceId: id, ...impact.overwritten });
      if (impact.restored.count) annotationRestorations.push({ sourceId: id, ...impact.restored });
      warnings.push(...step.warnings.map(warning => ({ ...warning, sourceId: id, outputId: id })));
      droppedAttachmentRefs.push(...droppedEvidence(next, id));
      replaceNode(next, id, step.source, step.sequence);
      next.replayRecipes = { ...(next.replayRecipes || {}), [id]: step.recipe };
      steps.push(replayStep(id, step.recipe.method, step.candidateCount));
    }
    const done = new Set(scope.scope);
    const pending = next.pendingRecompute.filter(id => !done.has(id));
    next.pendingRecompute = pending;
    const rebuiltKeepBases = (next.keepInputBaselines || [])
      .filter(baseline => done.has(baseline.sequenceId ?? -1) && !baseline.basisHistoryId)
      .flatMap(baseline => baseline.basisSequenceIds || []);
    // A successfully recomputed step is current now: drop its stale mark, explicit-keep
    // record and retained input baseline before releasing now-unreferenced basis nodes.
    const finalized = finishRebuild(next, [...done]);
    cleanupRecomputeBasis(finalized, [
      ...scope.scope.flatMap(id => (recipes[id]?.basisSequenceIds || []).filter((basis, index) => basis !== recipes[id].sequenceIds[index])),
      ...rebuiltKeepBases,
    ]);
    const validated = validateProject(finalized);
    const annotationOverwriteCount = annotationOverwrites.reduce((sum, entry) => sum + entry.count, 0);
    const annotationRestorationCount = annotationRestorations.reduce((sum, entry) => sum + entry.count, 0);
    return { status: 'ready' as const, project: validated, target: scope.target, steps, pending, annotationOverwrites, annotationOverwriteCount,
      annotationRestorations, annotationRestorationCount, droppedAttachmentRefs, warnings };
  } catch (error) {
    return failure(error, { failedSourceId: activeId, steps });
  }
}

function evidenceEntries(refs: ReturnType<typeof droppedEvidence>) {
  return refs.flatMap(ref => {
    const id = ref.attachmentId ?? ref.fileName;
    return id ? [{
      what: 'attachmentReference', ids: [id], names: [ref.fileName], count: 1,
      where: { sequenceId: ref.sequenceId }, retained: true
    }] : [];
  });
}

export function replayPreview(result: Awaited<ReturnType<typeof replayProject>>) {
  if (result.status !== 'ready') return { summary: result, preview: null };
  const { project, ...summary } = result;
  const { sequence } = projectMolecule(project, summary.outputId);
  const deletionImpact = normalizeDeletionImpact(evidenceEntries(summary.droppedAttachmentRefs));
  const previewId = crypto.randomUUID();
  const candidate = {
    candidateId: 'replay-' + previewId, kind: 'project' as const, project, outputId: summary.outputId, sequence,
    label: { code: 'NEW_VARIANT_BRANCH', params: {} }, ...sequenceSummary(sequence, recordMolecule(sequence)),
    replay: summary, warnings: summary.warnings, ...(deletionImpact ? { deletionImpact } : {})
  };
  return { summary, preview: { previewId, method: 'replay_project', label: { code: 'REPLAY_REPLACEMENT_VARIANT', params: {} }, candidates: [candidate] } };
}

export function recomputePreview(result: Extract<Awaited<ReturnType<typeof prepareRecompute>>, { status: 'ready' }>) {
  const { project, target, droppedAttachmentRefs, warnings, ...recompute } = result;
  const { steps, pending, annotationOverwrites, annotationRestorations, annotationOverwriteCount, annotationRestorationCount } = recompute;
  const deletionImpact = normalizeDeletionImpact([
    ...annotationOverwrites.map(entry => ({
      what: 'annotation', ids: entry.ids, names: entry.names, count: entry.count, where: { sourceId: entry.sourceId }
    })),
    ...evidenceEntries(droppedAttachmentRefs),
  ]);
  const candidate = {
    candidateId: 'recompute-' + crypto.randomUUID(), kind: 'project' as const, project,
    label: { code: 'RECOMPUTE_TARGET_CHAIN', params: {} }, steps, pending, outputIds: steps.map(step => step.outputId),
    ...(deletionImpact ? { deletionImpact } : {}),
    outputId: target.sequenceId, droppedAttachmentRefs, annotationOverwrites, annotationRestorations,
    warnings: [
      ...warnings,
      ...(annotationOverwriteCount ? [{ code: 'recompute_annotation_overwrite', count: annotationOverwriteCount }] : []),
      ...(annotationRestorationCount ? [{ code: 'recompute_annotation_restore', count: annotationRestorationCount }] : []),
    ]
  };
  return { method: 'recompute', candidates: [candidate], recompute };
}
