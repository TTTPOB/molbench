import type { Project, Strategy, Source, Identifier } from '@molbench/protocol/schema';

type MaterialGraph = Pick<Strategy, 'sources'> & Pick<Project, 'target' | 'replayRecipes'> & Partial<Pick<Project, 'keepInputBaselines'>>;

// Recompute and keep baselines retain old operation inputs, not current materials.
// Only executable inputs (or an explicit target) can keep that old version current.
export function supersededMaterialIds({ sources, target, replayRecipes, keepInputBaselines }: MaterialGraph = { sources: [] }) {
  const byId = new Map<Identifier | null | undefined, Source>(sources.map(source => [source.id, source]));
  const parents = new Set<Identifier | null | undefined>();
  if (replayRecipes) for (const recipe of Object.values(replayRecipes)) {
    if (recipe.basisHistoryId) continue;
    for (const [index, id] of recipe.basisSequenceIds.entries()) {
      if (id !== recipe.sequenceIds[index]) parents.add(id);
    }
  }
  if (keepInputBaselines) for (const baseline of keepInputBaselines) {
    if (baseline.basisHistoryId) continue;
    const current = new Set((byId.get(baseline.sequenceId)?.input || []).map(edge => edge.sequence));
    for (const id of baseline.basisSequenceIds || []) {
      if (!current.has(id)) parents.add(id);
    }
  }
  const current = new Set<Identifier | null | undefined>(sources.filter(source => !parents.has(source.id)).map(source => source.id));
  if (byId.has(target)) current.add(target);
  const queue = [...current];
  for (let index = 0; index < queue.length; index++) {
    const source = byId.get(queue[index]);
    if (!source) continue;
    for (const input of source.input) {
      if (!byId.has(input.sequence) || current.has(input.sequence)) continue;
      current.add(input.sequence);
      queue.push(input.sequence);
    }
  }
  return new Set([...parents].filter(id => byId.has(id) && !current.has(id)));
}

export function visibleProjectSources<S extends Source>(graph: Omit<MaterialGraph, 'sources'> & { sources: S[] }) {
  const superseded = supersededMaterialIds(graph);
  return graph.sources.filter(source => !superseded.has(source.id));
}
