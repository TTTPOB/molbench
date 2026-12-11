import type { ValidatedProject } from './projectEnvelope.ts';
import { downstreamIds } from './projectTarget.ts';
import { businessError } from '@molbench/protocol/errors';

/** Shared impact report for in-place material and primer input edits. */
export function inputImpact(project: ValidatedProject, inputIds: readonly number[]) {
  const affected = new Set(downstreamIds(project, inputIds));
  return project.strategy.sources.filter(source => affected.has(source.id))
    .map(source => ({ sourceId: source.id, type: source.type, name: source.output_name ?? null }));
}

export function requireInputImpactConsent(affectedSteps: ReturnType<typeof inputImpact>, confirmed: unknown) {
  if (affectedSteps.length && confirmed !== true) {
    throw businessError('INPUT_IMPACT_CONFIRMATION_REQUIRED', { count: affectedSteps.length }, { affectedSteps });
  }
}
