import { manualPrimerSequence, referencedPrimer } from '@molbench/utils/manualPrimer';
import { equal } from './document/shared.ts';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import type { Annotation, Molecule, Primer, PrimerChange } from '@molbench/protocol/schema';
import type { nextId } from './runtime/values.ts';
import type { normalizeSequenceData } from './document/editAdapter.ts';

type DraftSequence = Molecule & Pick<ReturnType<typeof normalizeSequenceData>, 'sequence'>;

type ProposedPrimer = {
  id: number;
  annotationId?: Annotation['id'];
  editKey?: PrimerChange['editKey'];
  name: Annotation['name'];
  sequence: Primer['sequence'];
};

export function buildPrimerProposals(strategy: Parameters<typeof nextId>[0], sequenceData: DraftSequence, baseSequenceData?: DraftSequence | null, primerChanges: PrimerChange[] = []) {
  const id = Math.max(0, ...[...strategy.sources, ...strategy.sequences, ...strategy.primers].map(item => item.id)) + 1;
  // The core validates these proposals against the draft and resolves model identity.
  const pendingKeys = new Set(primerChanges.map(change => change.editKey));
  const primers: Annotation[] = annotationList(sequenceData.primers).filter((annotation: Annotation) => !pendingKeys.has(annotation.primerEditKey));
  const newPrimers: ProposedPrimer[] = primers.map((annotation, index) => {
    const baseAnnotation = annotationList(baseSequenceData?.primers).find((p: Annotation) => p.id === annotation.id);
    if (baseAnnotation && equal(annotation, baseAnnotation) && !referencedPrimer(annotation, strategy.primers)) return null;
    const sequence: string = manualPrimerSequence(annotation, sequenceData, { primers: strategy.primers, baseAnnotation, baseSequenceData });
    return { id: id + index + 1, annotationId: annotation.id, name: annotation.name, sequence };
  }).filter((primer): primer is NonNullable<typeof primer> => Boolean(primer));
  primerChanges.forEach((change, index) => newPrimers.push({ id: id + primers.length + index + 1,
    editKey: change.editKey, name: change.name, sequence: change.sequence }));
  return { newPrimers };
}
