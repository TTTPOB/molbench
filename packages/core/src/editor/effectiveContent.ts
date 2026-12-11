import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { annotations, type Content } from './types.ts';

/** A pane-owned read projection, never another writable molecule or revision. */
export function createEffectiveContent() {
  let previous: SequencedMolecule | undefined;
  let value: Content | undefined;
  return (molecule: SequencedMolecule): Content => {
    if (molecule === previous && value) return value;
    const next: Content = { molecule, length: moleculeLength(molecule), sequence: molecule.noSequence ? '' : molecule.sequence, circular: !!molecule.circular,
      features: annotations(molecule.features), parts: annotations(molecule.parts), primers: annotations(molecule.primers) };
    previous = molecule;
    value = next;
    return next;
  };
}
