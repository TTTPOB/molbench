import { manualPrimerSequence, referencedPrimer } from '@molbench/utils/manualPrimer';
import { equal } from './document/shared.ts';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import type { Annotation, Molecule, PrimerChange } from '@molbench/protocol/schema';
import { getNextUniqueId } from './document/projectGraph.ts';
import type { ValidatedProject } from './document/projectModel.ts';
import type { PrimerProposals } from './document/primerProposalTypes.ts';

type DraftSequence = Molecule & { sequence: string };
type ProposalStrategy = Pick<ValidatedProject['strategy'], 'sources' | 'sequences' | 'primers'>;

export function buildPrimerProposals(strategy: ProposalStrategy, sequenceData: DraftSequence, baseSequenceData?: DraftSequence | null, primerChanges: PrimerChange[] = []): PrimerProposals {
  const id = getNextUniqueId(strategy);
  // The core validates these proposals against the draft and resolves model identity.
  const pendingKeys = new Set(primerChanges.map(change => change.editKey));
  const primers: Annotation[] = annotationList(sequenceData.primers).filter((annotation: Annotation) => !pendingKeys.has(annotation.primerEditKey));
  const newPrimers: PrimerProposals['newPrimers'] = primers.map((annotation, index) => {
    const baseAnnotation = annotationList(baseSequenceData?.primers).find((p: Annotation) => p.id === annotation.id);
    if (baseAnnotation && equal(annotation, baseAnnotation) && !referencedPrimer(annotation, strategy.primers)) return null;
    const sequence: string = manualPrimerSequence(annotation, sequenceData, { primers: strategy.primers, baseAnnotation, baseSequenceData });
    return { id: id + index + 1, annotationId: annotation.id, name: annotation.name, sequence };
  }).filter((primer): primer is NonNullable<typeof primer> => Boolean(primer));
  primerChanges.forEach((change, index) => newPrimers.push({ id: id + primers.length + index + 1,
    editKey: change.editKey, name: change.name, sequence: change.sequence }));
  return { newPrimers };
}
