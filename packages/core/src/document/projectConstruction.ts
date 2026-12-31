import type { ValidatedProject } from './projectModel.ts';

function initialProjectPrimerSettings() {
  return { primer_dna_conc: 50, primer_salt_monovalent: 50, primer_salt_divalent: 1.5 };
}

export function emptyProject(): ValidatedProject {
  return { strategy: { sources: [], sequences: [], primers: [], files: [], sourcesWithHiddenAncestors: [], description: '',
    globalPrimerSettings: initialProjectPrimerSettings() },
    attachmentRefs: [], primerDesigns: [], pendingRecompute: [], keptCurrentVersion: [], materialFiles: [], keepInputBaselines: [] };
}

/** Author conditions for a new project, never repair a stored project during validation. */
export function projectForNewDocument(project: ValidatedProject): ValidatedProject {
  return project.strategy.globalPrimerSettings === undefined
    ? { ...project, strategy: { ...project.strategy, globalPrimerSettings: initialProjectPrimerSettings() } } : project;
}
