import type { Molecule } from '@molbench/protocol/schema';

/** Map coordinates exist independently of biological bases for sequence-less records. */
export function moleculeLength(molecule: Readonly<Pick<Molecule, 'sequence'>> & { readonly noSequence?: unknown; readonly size?: unknown }): number {
  return molecule.noSequence ? typeof molecule.size === 'number' ? molecule.size : 0 : (molecule.sequence ?? '').length;
}

// Calculated view tracks are rebuildable caches, not editable sequence content.
// Keep user translations while discarding their per-base rendering expansion.
export function sequenceContent(data: Molecule): Molecule {
  const { cutsites, orfs, filteredFeatures, filteredPrimers, filteredParts, translations, ...rest } = data;
  const content: Molecule = rest;
  if (translations) {
    const entries = Object.entries(translations)
      .filter(([, t]) => !t.isOrf && (!t.translationType || t.translationType === 'User Created'))
      .map(([id, { aminoAcids, translationType, ...translation }]) => [id, translation] as const);
    content.translations = Array.isArray(translations) ? entries.map(([, t]) => t) : Object.fromEntries(entries);
  }
  return content;
}
