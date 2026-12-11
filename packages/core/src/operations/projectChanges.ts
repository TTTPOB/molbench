import type { Project, Source, PrimerSettings } from '@molbench/protocol/schema';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { businessError } from '@molbench/protocol/errors';
import { readDto } from '@molbench/protocol/messageCodec';
import { assertStepInputDependencies, getNextUniqueId } from '../document/projectGraph.ts';
import { validateProject, validateSourceCuts } from '../document/projectEnvelope.ts';
import { remapCopiedBranch } from '../document/remapCopiedBranch.ts';
import { designateTarget, clearDeletedSchemeRefs, downstreamIds, markPendingConsumers, pendingIds, acceptCurrentVersion, markKeptCurrentVersion, isCompletedNode } from '../document/projectTarget.ts';
import { retainedInputUnchanged } from './keepInputs.ts';
import { prepareAnnotationChange } from './annotationChanges.ts';
import { uniquePrimerName } from '../document/primerEdits.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';
import { deletionImpact } from '@molbench/protocol/deletionImpact';
import { writeMaterialName } from '../document/editAdapter.ts';

const clone = <T>(value: T): T => structuredClone(value);
const target = (strategy: ValidatedProject['strategy'], id: number) => {
  const source = strategy.sources.find(item => item.id === id);
  if (!source) throw businessError('PROJECT_STEP_NOT_FOUND', { v0: id });
  return source;
};
function unfinished(strategy: ValidatedProject['strategy'], id: number) {
  const source = target(strategy, id);
  if (strategy.sequences.some(item => item.id === id && item.type !== 'TemplateSequence')) {
    throw businessError('COMPLETED_STEP_IMMUTABLE');
  }
  return source;
}

export function branchImpact(project: ValidatedProject, sourceId: number) {
  const { sources, sequences, files } = project.strategy;
  const pending = [target(project.strategy, sourceId)], sourceIds = new Set<number>();
  for (let source = pending.pop(); source !== undefined; source = pending.pop()) {
    if (sourceIds.has(source.id)) continue;
    sourceIds.add(source.id);
    // Only real input edges cascade. Manual provenance is not a dependency.
    if (sequences.some(item => item.id === source.id)) {
      pending.push(...sources.filter(item => item.input.some(edge => edge.sequence === source.id)));
    }
  }
  for (const [id, recipe] of Object.entries(project.replayRecipes || {})) {
    if (!sourceIds.has(Number(id)) && recipe.basisSequenceIds.some(basis => sourceIds.has(basis))) {
      throw businessError('RECOMPUTE_BASIS_IN_USE', { id });
    }
  }
  for (const baseline of project.keepInputBaselines || []) {
    const id = baseline.sequenceId;
    if (id != null && !sourceIds.has(id) && !baseline.basisHistoryId && (baseline.basisSequenceIds || []).some(basis => sourceIds.has(basis))) {
      throw businessError('RECOMPUTE_BASIS_IN_USE', { id });
    }
  }
  const sequenceIds = sequences.filter(item => sourceIds.has(item.id)).map(item => item.id);
  const attachmentIds = [...new Set([
    ...files.filter(file => sequenceIds.some(id => id === (file.sequence_id))).map(file => file.attachmentId).filter(Boolean),
    ...project.attachmentRefs.filter(ref => sequenceIds.some(id => id === (ref.sequenceId ?? ref.sequence_id))).map(ref => ref.attachmentId),
  ])];
  const sourceIdList = [...sourceIds];
  return { sourceIds: sourceIdList, sequenceIds, attachmentIds };
}

// A branch delete removes whole nodes and their current evidence links. Everything the
// report names is still readable from the pre-change project, so a dry run does not
// force the caller to resolve ids by hand. Registry bytes survive, so attachment
// references are reported retained instead of lost.
function branchDeletionImpact(project: ValidatedProject, impact: ReturnType<typeof branchImpact>, branchId: number) {
  const strategy = project.strategy;
  const sequenceName = (id: number) => {
    const sequence = strategy.sequences.find(item => item.id === id);
    return sequence && sequence.type !== 'TemplateSequence' ? projectBaseSequenceData(project, id)?.name ?? null : null;
  };
  const sourceName = (id: number) => strategy.sources.find(item => item.id === id)?.output_name ?? null;
  return deletionImpact([
    ...(impact.sourceIds.length ? [{ what: 'source', ids: impact.sourceIds, names: impact.sourceIds.map(sourceName), count: impact.sourceIds.length, where: { branchId } }] : []),
    ...(impact.sequenceIds.length ? [{ what: 'sequence', ids: impact.sequenceIds, names: impact.sequenceIds.map(sequenceName), count: impact.sequenceIds.length, where: { branchId } }] : []),
    ...(impact.attachmentIds.length ? [{ what: 'attachmentReference', ids: impact.attachmentIds, count: impact.attachmentIds.length,
      names: impact.attachmentIds.map(id => (strategy.files).find(file => file.attachmentId === id)?.file_name ?? null),
      where: { branchId }, retained: true }] : []),
  ]);
}
function deleteBranch(project: ValidatedProject, sourceId: number) {
  const impact = branchImpact(project, sourceId), strategy = project.strategy;
  strategy.sources = strategy.sources.filter(item => !impact.sourceIds.includes(item.id));
  strategy.sequences = strategy.sequences.filter(item => !impact.sequenceIds.includes(item.id));
  strategy.files = (strategy.files).filter(file => !impact.sequenceIds.some(id => id === (file.sequence_id)));
  project.attachmentRefs = (project.attachmentRefs).filter(ref => !impact.sequenceIds.some(id => id === (ref.sequenceId ?? ref.sequence_id)));
  clearDeletedSchemeRefs(project, [...impact.sourceIds, ...impact.sequenceIds]);
  return impact;
}

type ProjectChangeInput =
  | { operation: 'previewCreateStep'; params?: Record<string, unknown>; inputIds?: readonly number[]; type?: Source['type'] }
  | { operation: 'previewUpdateStep'; sourceId: number; params?: Record<string, unknown>; inputIds?: readonly number[]; type?: Source['type']; replace?: boolean }
  | { operation: 'previewInsertStep'; sourceId: number; type?: Source['type']; position?: string; inputIndex?: number }
  | { operation: 'previewDeleteBranch'; sourceId: number }
  | { operation: 'previewCopyBranch'; sequenceId: number; replaceSourceId?: number }
  | { operation: 'previewRenameMaterial'; sequenceId: number; name?: string }
  | { operation: 'previewProjectDetails'; name?: Project['name']; description?: string; globalPrimerSettings?: Partial<PrimerSettings> }
  | { operation: 'previewMarkDownstreamPending' | 'previewKeepCurrentVersion'; sequenceId: number }
  | { operation: 'previewDesignateTarget'; sequenceId?: number | null }
  | ({ operation: 'previewAnnotationChange' } & Parameters<typeof prepareAnnotationChange>[2]);
export type ProjectChangeSummary = Partial<ReturnType<typeof branchImpact>> & {
  targetId?: number | null; insertedSourceId?: number; copiedSequenceId?: number; copiedSourceIds?: number[]; name?: string;
  deletionImpact?: ReturnType<typeof deletionImpact>;
  downstream?: { sequenceId: number; pendingIds: NonNullable<Project['pendingRecompute']> };
  keptCurrentVersion?: { sequenceId: number; clearedPendingIds: NonNullable<Project['pendingRecompute']> };
  targetSequenceId?: Project['target'] | null;
  annotations?: Omit<ReturnType<typeof prepareAnnotationChange>, 'featureCoordinateConvention' | 'deletionImpact'>;
  featureCoordinateConvention?: ReturnType<typeof prepareAnnotationChange>['featureCoordinateConvention'];
};
export type ProjectChangeOptions = { readBaseline?: (entryId: string) => Project };
export function prepareProjectChange(original: ValidatedProject, command: ProjectChangeInput, options: ProjectChangeOptions = {}) {
  const project = clone(original), strategy = project.strategy;
  const summary: ProjectChangeSummary = 'sequenceId' in command ? { targetId: command.sequenceId }
    : 'sourceId' in command ? { targetId: command.sourceId } : {};
  const operation = command.operation;
  switch (command.operation) {
    case 'previewCreateStep': {
      const id = getNextUniqueId(strategy);
      const source = { restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...clone(command.params || {}), id, input: (command.inputIds || []).map(sequence => ({ sequence })), type: command.type ?? null };
      readDto('Source', source, 'params');
      validateSourceCuts(source);
      strategy.sources.push(source);
      summary.insertedSourceId = id;
      break;
    }
    case 'previewUpdateStep': {
      const source = unfinished(strategy, command.sourceId);
      if (command.inputIds) assertStepInputDependencies(strategy, source.id, command.inputIds);
      // replace:true drops every old field the caller does not restate; name them so the
      // report says which parameters are lost instead of only "replaced".
      const cleared = command.replace
        ? Object.keys(source).filter(key => !['id', 'input', 'type', ...Object.keys(command.params || {})].includes(key))
        : [];
      if (cleared.length) summary.deletionImpact = deletionImpact([{ what: 'stepField', names: cleared, count: cleared.length, where: { sourceId: source.id } }]);
      const input = command.inputIds ? command.inputIds.map(sequence => source.input.find(edge => edge.sequence === sequence) || { sequence }) : source.input;
      const params = clone(command.params || {});
      // The operation type comes from the explicit choice, never the parameter bag.
      delete params.type;
      const resolvedType = command.type === undefined ? source.type : command.type;
      const next = { ...(command.replace ? { restriction_enzymes: [], assembly: [], recombinases: [], options: [] } : source), ...params, id: source.id, input: clone(input), ...(resolvedType !== undefined ? { type: resolvedType } : {}) };
      readDto('Source', next, 'params');
      validateSourceCuts(next);
      strategy.sources[strategy.sources.indexOf(source)] = next;
      break;
    }
    case 'previewInsertStep': {
      const source = unfinished(strategy, command.sourceId), id = getNextUniqueId(strategy);
      let input;
      if (command.position === 'before-input') {
        if (command.type !== 'PCRSource') throw businessError('UNSUPPORTED_INSERT_STEP');
        if (typeof command.inputIndex !== 'number') throw businessError('SOURCE_INPUT_MISSING');
        const edge = source.input[command.inputIndex];
        if (!Number.isInteger(command.inputIndex) || !edge) throw businessError('SOURCE_INPUT_MISSING');
        input = [{ sequence: edge.sequence }];
        // Keep assembly order and fragment metadata on the consuming edge.
        source.input[command.inputIndex] = { ...edge, sequence: id };
      } else if (command.position === 'between') {
        input = source.input;
        source.input = [{ sequence: id }];
      } else throw businessError('INSERT_POSITION_REQUIRED');
      strategy.sources.push({ id, input, restriction_enzymes: [], assembly: [], recombinases: [], options: [], type: command.type ?? null });
      strategy.sequences.push({ id, type: 'TemplateSequence', primerBindings: [] });
      // The placeholder now sits on the consumer's actual input path; the old
      // consumer result is stale until the placeholder is built and replayed.
      Object.assign(project, markPendingConsumers(project, [id]));
      summary.insertedSourceId = id;
      break;
    }
    case 'previewDeleteBranch': {
      const report = branchDeletionImpact(project, branchImpact(project, command.sourceId), command.sourceId);
      if (report) summary.deletionImpact = report;
      Object.assign(summary, deleteBranch(project, command.sourceId));
      break;
    }
    case 'previewCopyBranch': {
      target(strategy, command.sequenceId);
      const sequence = strategy.sequences.find(item => item.id === command.sequenceId);
      if (!sequence || sequence.type === 'TemplateSequence') throw businessError('COMPLETED_MATERIAL_REQUIRED');
      const copied = remapCopiedBranch(project, sequence.id);
      if (command.replaceSourceId !== undefined) {
        unfinished(strategy, command.replaceSourceId);
        const report = branchDeletionImpact(project, branchImpact(project, command.replaceSourceId), command.replaceSourceId);
        if (report) summary.deletionImpact = report;
        Object.assign(summary, deleteBranch(project, command.replaceSourceId));
      }
      strategy.sources.push(...copied.sources);
      strategy.sequences.push(...copied.sequences);
      for (const primer of copied.primers) {
        primer.name = uniquePrimerName(primer.name, strategy.primers);
        strategy.primers.push(primer);
      }
      strategy.files.push(...copied.files);
      (project.attachmentRefs ||= []).push(...copied.attachmentRefs);
      if (project.replayRecipes) Object.assign(project.replayRecipes, copied.replayRecipes);
      // Merge the copied branch's direct-input baselines against their new ids; the
      // original branch keeps its own earliest anchors (verify checks stay unchanged).
      project.keepInputBaselines = [...(project.keepInputBaselines || []), ...copied.keepInputBaselines];
      summary.copiedSequenceId = copied.copiedSequenceId;
      summary.copiedSourceIds = copied.sources.map(item => item.id);
      break;
    }
    case 'previewRenameMaterial': {
      writeMaterialName(project, command.sequenceId, command.name);
      break;
    }
    case 'previewProjectDetails': {
      if (command.name !== undefined) {
        const name = typeof command.name === 'string' ? command.name.trim() : '';
        if (!name) throw businessError('INVALID_PROJECT_NAME');
        project.name = name;
        summary.name = name;
      }
      if (command.description !== undefined) {
        if (typeof command.description !== 'string') throw businessError('INVALID_PROJECT_DESCRIPTION');
        strategy.description = command.description;
      }
      if (command.globalPrimerSettings !== undefined) {
        for (const value of Object.values(command.globalPrimerSettings)) if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) throw businessError('INVALID_PRIMER_SETTINGS');
        strategy.globalPrimerSettings = { ...strategy.globalPrimerSettings, ...command.globalPrimerSettings };
      }
      break;
    }
    case 'previewMarkDownstreamPending': {
      target(strategy, command.sequenceId);
      const affected = downstreamIds(project, [command.sequenceId]);
      if (!affected.length) throw businessError('NO_DOWNSTREAM_STEPS');
      // A manual downstream-pending signal names no input change, so it deliberately
      // records no input baseline; the pending state alone carries these.
      Object.assign(project, markPendingConsumers(project, [command.sequenceId]));
      summary.downstream = { sequenceId: command.sequenceId, pendingIds: affected };
      break;
    }
    case 'previewKeepCurrentVersion': {
      target(strategy, command.sequenceId);
      if (!pendingIds(project).includes(command.sequenceId)) {
        throw businessError('MATERIAL_NOT_PENDING_RECOMPUTE');
      }
      if (!strategy.sequences.some(sequence => sequence.id === command.sequenceId && sequence.type !== 'TemplateSequence')) {
        throw businessError('KEEP_CURRENT_VERSION_UNAVAILABLE');
      }
      // Owner decision 2026-12-09: keeping is forbidden when this step's actual
      // sequence-layer inputs (bases, topology, ends and the primers used here)
      // differ from the inputs confirmed when the current output was computed.
      // A direct input that is still pending or not finished means the old output
      // was computed from an input chain that no longer exists here either.
      // source.input may name a primer-library entry, which is not a DNA node:
      // only material nodes are checked for completion/pending; library inputs
      // compare against the step's recorded primer inputs instead (review 5).
      const pending = new Set(pendingIds(project));
      const source = strategy.sources.find(candidate => candidate.id === command.sequenceId);
      const libraryIds = new Set(strategy.primers.map(primer => primer.id));
      for (const edge of source?.input || []) {
        if (libraryIds.has(edge.sequence)) continue;
        if (!isCompletedNode(project, edge.sequence) || pending.has(edge.sequence)) {
          throw businessError('KEEP_CURRENT_VERSION_INPUT_CHANGED');
        }
      }
      if (!retainedInputUnchanged(project, command.sequenceId, options.readBaseline)) {
        throw businessError('KEEP_CURRENT_VERSION_INPUT_CHANGED');
      }

      const before = project.pendingRecompute;
      const kept = acceptCurrentVersion(project, [command.sequenceId]);
      Object.assign(project, kept);
      const marked = markKeptCurrentVersion(project, [command.sequenceId]);
      Object.assign(project, marked);
      summary.keptCurrentVersion = { sequenceId: command.sequenceId,
        clearedPendingIds: before.filter(id => !(project.pendingRecompute).includes(id)) };
      break;
    }
    case 'previewDesignateTarget': {
      if (command.sequenceId == null) {
        delete project.target;
        summary.targetSequenceId = null;
      } else {
        project.target = designateTarget(project, command.sequenceId).target;
        summary.targetSequenceId = project.target;
      }
      break;
    }
    case 'previewAnnotationChange': {
      const { featureCoordinateConvention, deletionImpact: removedAnnotations, ...annotations } = prepareAnnotationChange(original, project, command);
      summary.annotations = annotations;
      summary.featureCoordinateConvention = featureCoordinateConvention;
      if (removedAnnotations) summary.deletionImpact = removedAnnotations;
      break;
    }
    default: throw businessError('UNKNOWN_PROJECT_CHANGE', { v0: operation });
  }
  const validated = validateProject(project);
  const labels = { previewCreateStep: { code: 'CREATE_STEP', params: {} }, previewUpdateStep: { code: 'SAVE_STEP', params: {} }, previewInsertStep: { code: 'INSERT_STEP', params: {} },
    previewDeleteBranch: { code: 'DELETE_BRANCH', params: {} }, previewCopyBranch: { code: 'COPY_BRANCH', params: {} }, previewRenameMaterial: { code: 'RENAME_MATERIAL', params: {} }, previewProjectDetails: { code: 'SAVE_PROJECT_DETAILS', params: { name: validated.name ?? '' } },
    previewDesignateTarget: { code: 'DESIGNATE_TARGET', params: {} },
    previewMarkDownstreamPending: { code: 'MARK_DOWNSTREAM_PENDING', params: {} },
    previewKeepCurrentVersion: { code: 'KEEP_CURRENT_VERSION', params: {} },
    previewAnnotationChange: { code: 'ANNOTATION_CHANGE', params: {} } };
  return { kind: 'project', project: validated, label: labels[command.operation], ...summary } satisfies { kind: 'project' } & Record<string, unknown>;
}
