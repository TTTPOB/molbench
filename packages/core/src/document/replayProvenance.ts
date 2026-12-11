import { readDto } from '@molbench/protocol/messageCodec';
import type { Project, Source } from '@molbench/protocol/schema';
type RecipeProject = Pick<Project, 'replayRecipes'> & { strategy: { sources: (Source & { id: number })[] } };
type Computation = Awaited<ReturnType<typeof import('../executeOperation.ts').computeOperationCandidates>>;
type RecipeRequest = Computation['request'] | ReturnType<typeof import('../operations/materialRequests.ts').buildMaterialRequest>['requestDescriptor'];
type RecipePreview = { request?: RecipeRequest } & Record<string, unknown>;
type RecipeOperationCandidate = { source: Pick<Source, 'type' | 'input'>; kind?: 'operation' };
type RecipeCandidate = RecipeOperationCandidate | { kind: Exclude<import('./controller.ts').Candidate['kind'], 'operation'> };
import { copy, snapshot, requireCore } from './shared.ts';
import { normalizeEndChemistry } from '../endState.ts';

const replayMethodNames = ['gibson_assembly', 'restriction', 'ligation', 'restriction_and_ligation',
  'pcr', 'polymerase_extension', 'oligonucleotide_hybridization',
  'homologous_recombination', 'crispr', 'gateway', 'cre_lox_recombination', 'recombinase'] as const;
export const replayMethods: ReadonlySet<string> = new Set(replayMethodNames);
export const isReplayRequest = (request: RecipeRequest): request is Extract<RecipeRequest, { method: typeof replayMethodNames[number] }> => replayMethods.has(request.method);

/** Keep request semantics and references, not another sequence/project snapshot. */
function qualifiedReplayRequest(preview: RecipePreview) {
  const request = snapshot(preview)?.request;
  if (!request || !isReplayRequest(request) || !request.requestData?.source) return null;
  const body = request.requestData;
  if ('multipart' in body && body.multipart) return null;
  return { request, body };
}

function recipeForRequest({ request, body }: NonNullable<ReturnType<typeof qualifiedReplayRequest>>, candidate: RecipeOperationCandidate) {
  const sourceParameters = Object.fromEntries(Object.entries(body.source).filter(([key]) => !['id', 'type', 'input', 'output_name', 'left_edge', 'right_edge', 'overlap_pcr'].includes(key)));
  const fields = Object.fromEntries(Object.entries(body).filter(([key]) => !['source', 'sequences', 'primers', 'guides'].includes(key)));
  const params = copy(request.params || {});
  const sequences = 'sequences' in body ? body.sequences : undefined;
  const guides = 'guides' in body ? body.guides : undefined;
  // A completed restriction request names its physical enzymes in cut edges, not query.
  // Retain those exact names when dropping old cut coordinates for a new search.
  if (request.method === 'restriction' && (body.source.left_edge || body.source.right_edge)) {
    params.restriction_enzymes = [...new Set([body.source.left_edge, body.source.right_edge].filter((edge): edge is NonNullable<typeof edge> => Boolean(edge)).map(edge => edge.enzyme))];
  }
  return readDto('ReplayRecipe', { schemaVersion: 1, sourceType: candidate.source.type, inputIds: (candidate.source.input).map(ref => ref.sequence), method: request.method, params, fields: copy(fields),
    sourceParameters: copy(sourceParameters), basisSequenceIds: [], sequenceIds: (sequences || []).map(sequence => sequence.id),
    primers: (body.primers || guides || []).map(primer => ({ id: primer.id, sequence: primer.sequence, bindings: [],
      endChemistry: normalizeEndChemistry(primer.endChemistry) })) }, 'replayRecipe');
}

export function replayRecipe(preview: RecipePreview, candidate: RecipeOperationCandidate) {
  const qualified = qualifiedReplayRequest(preview);
  return qualified ? recipeForRequest(qualified, candidate) : null;
}

export function pruneReplayRecipes<Project extends RecipeProject>(project: Project) {
  if (project.replayRecipes) {
    const sourceIds = new Set(project.strategy.sources.map(source => source.id));
    project.replayRecipes = Object.fromEntries(Object.entries(project.replayRecipes).filter(([id]) => sourceIds.has(Number(id))));
  }
  return project;
}

// The recipe belongs to the node that actually produced the output. Replacing a
// completed step creates a new node, so pass its id as outputId; the old node
// stays as source material and keeps its own accurate recipe.
export function retainReplayRecipe<Project extends RecipeProject>(project: Project, candidate: Pick<RecipeCandidate, 'kind'> & Record<string, unknown>, preview: RecipePreview, { outputId }: { outputId: number | null }) {
  if (candidate.kind && candidate.kind !== 'operation') return project;
  const qualified = qualifiedReplayRequest(preview);
  const id = outputId;
  if (qualified) {
    const source = project.strategy.sources.find(source => source.id === id);
    requireCore(source, 'REPLAY_SOURCE_MISSING', 'Cannot attach replay provenance to a missing source');
    const recipe = recipeForRequest(qualified, { kind: 'operation', source });
    project.replayRecipes = { ...(project.replayRecipes || {}), [source.id]: recipe };
  }
  return project;
}
