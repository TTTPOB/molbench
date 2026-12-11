import type { ValidatedProject } from './projectEnvelope.ts';
import { validateEnvelope, readNativeDocument } from './projectEnvelope.ts';
import { createTimeline } from './timeline.ts';

export function initialProjectPrimerSettings() {
  return { primer_dna_conc: 50, primer_salt_monovalent: 50, primer_salt_divalent: 1.5 };
}

/** Author conditions for a new project, never repair a stored project during validation. */
export function projectForNewDocument(project: ValidatedProject): ValidatedProject {
  return project.strategy.globalPrimerSettings === undefined
    ? { ...project, strategy: { ...project.strategy, globalPrimerSettings: initialProjectPrimerSettings() } } : project;
}

/** Export a molecule as a new project; the original document and its history stay untouched. */
export function createProjectEnvelope(input: unknown) {
  const envelope = validateEnvelope(input), document = { ...readNativeDocument(envelope.document), kind: 'project' };
  delete document.rootMoleculeId;
  const project = projectForNewDocument(envelope.project);
  return { ...envelope, document, project, history: createTimeline(project, { limit: envelope.history.limit }) };
}
