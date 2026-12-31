import { sequenceSummary } from '../sequenceSummary.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import type { Primer, Span } from '@molbench/protocol/schema';
import { equal } from '../document/shared.ts';
import { businessError } from '@molbench/protocol/errors';
import { validateSpanShape } from '@molbench/protocol/coordinates';
import { type ValidatedProject, validateProject } from '../document/projectModel.ts';
import { applyOperationCandidate } from '../document/editAdapter.ts';
import { retainReplayRecipe } from '../document/replayProvenance.ts';
import { computeOperationCandidates } from '../executeOperation.ts';
import { buildPrimerDesign } from '../integrationOperations.ts';
import { createApi } from '../runtime/api.ts';
import { projectMolecule } from '../sequenceProjection.ts';
import { primerDesign as buildDesignRecord } from '../builders/index.ts';
import { linkTaskPrimerPairs } from '../taskPrimerCandidates.ts';
import { preparePrimerLibraryChange } from './primerLibrary.ts';

type OperationCommand = Parameters<typeof computeOperationCandidates>[0]['command'];
type Computation = Awaited<ReturnType<typeof computeOperationCandidates>>;
type OperationCandidate = Computation['candidates'][number];
type Request = NonNullable<Parameters<typeof computeOperationCandidates>[0]['request']>;

export type TaskPrimerDesign = {
  span: Span;
  strand?: 1 | -1;
  options?: Record<string, unknown>;
  spacers?: readonly string[];
  result?: { requestData: ReturnType<typeof buildPrimerDesign>['requestData']; params: ReturnType<typeof buildPrimerDesign>['params']; primers: Primer[] };
};

export type InputPreparation = Pick<OperationCommand, 'primerIds' | 'source' | 'formValues' | 'options'> & {
  inputIndex: number;
  method: 'direct' | 'pcr' | 'restriction';
  primerDesign?: TaskPrimerDesign;
  candidateIndex?: number;
};

export type OperationTaskCommand = OperationCommand & {
  inputPreparations?: readonly InputPreparation[];
  primerDesign?: TaskPrimerDesign;
};

export type OperationTaskStep = {
  method: string;
  inputIds: readonly number[];
  sourceId: number;
  outputId: number;
  status: 'succeeded';
  candidateCount: number;
};

function invalid(field: string): never {
  throw businessError('INVALID_REQUEST', {}, { field });
}

/** Cache the real design response against the existing builder's exact biological request. */
export async function resolveTaskPrimerDesign(project: ValidatedProject, inputIds: readonly number[], design: TaskPrimerDesign, request: Request = fetch) {
  if (inputIds.length !== 1) throw businessError('SINGLE_INPUT_REQUIRED', { v0: 'pcr' });
  const built = buildPrimerDesign(project.strategy, {
    method: 'simple_pair', templates: [{ sequenceId: inputIds[0], span: validateSpanShape(design.span), strand: design.strand ?? 1 }],
    options: design.options, spacers: design.spacers,
  });
  if (design.result && equal(design.result.requestData, built.requestData) && equal(design.result.params, built.params)) return { ...design, result: design.result };
  const response = await createApi({ request })('primer_design/simple_pair', built.requestData, built.params);
  const primers = response.primers.filter((primer): primer is Primer => !!primer);
  if (primers.length !== 2) throw businessError('INCOMPLETE_PRIMER_PAIR');
  return { ...design, result: { requestData: built.requestData, params: built.params, primers } };
}

/** Resolve only the design stage; the project and primer bank remain unchanged until final confirmation. */
export async function resolveTaskPrimerDesigns(project: ValidatedProject, command: OperationTaskCommand, request: Request = fetch) {
  const inputIds = command.inputIds ?? [];
  const parameters: Pick<OperationTaskCommand, 'primerDesign' | 'inputPreparations'> = {};
  if (command.primerDesign) parameters.primerDesign = await resolveTaskPrimerDesign(project, inputIds, command.primerDesign, request);
  if (command.inputPreparations) {
    const preparations: InputPreparation[] = [];
    for (const preparation of command.inputPreparations) preparations.push(preparation.primerDesign
      ? { ...preparation, primerDesign: await resolveTaskPrimerDesign(project, [inputIds[preparation.inputIndex]], preparation.primerDesign, request) } : preparation);
    parameters.inputPreparations = preparations;
  }
  return parameters;
}

async function designPrimers(project: ValidatedProject, inputIds: readonly number[], design: TaskPrimerDesign, request: Request) {
  const resolved = await resolveTaskPrimerDesign(project, inputIds, design, request);
  const built = buildPrimerDesign(project.strategy, { method: 'simple_pair', templates: [{ sequenceId: inputIds[0], span: design.span, strand: design.strand ?? 1 }], options: design.options, spacers: design.spacers });
  const library = preparePrimerLibraryChange(project, { add: resolved.result.primers });
  const primers = library.project.strategy.primers.filter(primer => library.addedIds.includes(primer.id));
  library.project.primerDesigns.push(buildDesignRecord({
    method: built.endpoint, params: built.params, templates: built.templates,
    pairs: linkTaskPrimerPairs(library.project, built.templates, primers, built.endpoint),
  }));
  return { project: library.project, primerIds: library.addedIds };
}

function applyResult(project: ValidatedProject, candidate: OperationCandidate, computed: Computation) {
  const applied = candidate.kind === 'project'
    ? { project: candidate.project, outputId: candidate.outputId }
    : applyOperationCandidate(project, candidate);
  retainReplayRecipe(applied.project, candidate, computed, applied);
  return { project: validateProject(applied.project), outputId: applied.outputId };
}

/** Compute one preparation route without touching the controller, graph or history.
 * Multiple preparation products require an explicit choice before the main operation.
 * Each ready candidate contains only the selected intermediates and one final product.
 */
export async function prepareOperationTask({ project: original, command, request = fetch }: {
  project: ValidatedProject;
  command: OperationTaskCommand;
  request?: Request;
}) {
  const inputIds = [...(command.inputIds ?? [])];
  const preparations = command.inputPreparations ?? [];
  if (!Array.isArray(preparations)) invalid('inputPreparations');
  const seen = new Set<number>();
  for (const preparation of preparations) {
    const index = preparation.inputIndex;
    if (!Number.isSafeInteger(index) || index < 0 || index >= inputIds.length || seen.has(index)) invalid('inputPreparations.inputIndex');
    if (!['direct', 'pcr', 'restriction'].includes(preparation.method)) invalid('inputPreparations.method');
    seen.add(index);
  }

  let project = original;
  const steps: OperationTaskStep[] = [];
  const warnings: unknown[] = [];
  for (const preparation of preparations) {
    if (preparation.method === 'direct') continue;
    const { inputIndex, candidateIndex, primerDesign, ...parameters } = preparation;
    const originalInput = inputIds[inputIndex];
    let primerIds = preparation.primerIds;
    if (primerDesign) {
      if (preparation.method !== 'pcr' || primerIds !== undefined) invalid('inputPreparations.primerDesign');
      ({ project, primerIds } = await designPrimers(project, [originalInput], primerDesign, request));
    }
    const computed = await computeOperationCandidates({ project, request, command: {
      ...parameters, inputIds: [originalInput], primerIds,
    } });
    const selectedIndex = candidateIndex ?? (computed.candidates.length === 1 ? 0 : undefined);
    if (selectedIndex === undefined) {
      return {
        status: 'selection_required' as const, inputIndex,
        candidates: computed.candidates.map(({ index, source, sequence, warnings }) => ({ index, source, sequence, warnings })),
        warnings: [...warnings, ...computed.warnings],
      };
    }
    const candidate = computed.candidates[selectedIndex];
    if (!Number.isSafeInteger(selectedIndex) || !candidate) invalid('inputPreparations.candidateIndex');
    const applied = applyResult(project, candidate, computed);
    project = applied.project;
    inputIds[inputIndex] = applied.outputId;
    steps.push({ method: preparation.method, inputIds: [originalInput], sourceId: applied.outputId, outputId: applied.outputId,
      status: 'succeeded', candidateCount: computed.candidates.length });
    warnings.push(...computed.warnings);
  }

  const { inputPreparations: _preparations, primerDesign, ...operation } = command;
  let primerIds = command.primerIds;
  if (primerDesign) {
    if (command.method !== 'pcr' || primerIds !== undefined) invalid('primerDesign');
    ({ project, primerIds } = await designPrimers(project, inputIds, primerDesign, request));
  }
  const computed = await computeOperationCandidates({ project, request, command: { ...operation, inputIds, primerIds } });
  const allWarnings = [...warnings, ...computed.warnings];
  const candidates = computed.candidates.map(candidate => {
    const applied = applyResult(project, candidate, computed);
    const route: OperationTaskStep[] = [...steps, { method: command.method, inputIds, sourceId: applied.outputId, outputId: applied.outputId,
      status: 'succeeded', candidateCount: computed.candidates.length }];
    return {
      ...candidate, kind: 'project' as const, project: applied.project, outputId: applied.outputId,
      source: { ...candidate.source, id: applied.outputId },
      sequence: projectMolecule(applied.project, applied.outputId).sequence,
      outputIds: route.map(step => step.outputId), steps: route, warnings: allWarnings,
    };
  });
  return { status: 'ready' as const, candidates, warnings: allWarnings, method: computed.method, label: computed.label, inputs: computed.inputs };
}

type ReadyOperationTask = Extract<Awaited<ReturnType<typeof prepareOperationTask>>, { status: 'ready' }>;
export function operationTaskPreviewCandidate(candidate: ReadyOperationTask['candidates'][number]) {
  return { candidateId: crypto.randomUUID(), kind: 'project' as const, project: candidate.project, outputId: candidate.outputId,
    outputIds: candidate.outputIds, steps: candidate.steps, sequence: candidate.sequence, source: candidate.source,
    label: candidate.label, warnings: candidate.warnings, ...sequenceSummary(candidate.sequence, recordMolecule(candidate.sequence)) };
}
