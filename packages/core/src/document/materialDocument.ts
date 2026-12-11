import type { ValidatedProject } from './projectEnvelope.ts';

type MaterialView = { kind: string; sequenceId?: number | null; name?: string | null };

/** A material tab follows one real node identity through shared Undo/Redo. */
export function currentMaterialDocument<View extends MaterialView>(document: View, project: ValidatedProject) {
  if (document.kind !== 'project-node') return document;
  return project.strategy.sequences.some(sequence => sequence.id === document.sequenceId) ? document : null;
}
