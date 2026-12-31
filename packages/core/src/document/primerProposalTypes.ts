import type { Annotation, Primer, PrimerChange } from '@molbench/protocol/schema';

type ProposedPrimer = {
  id: number;
  annotationId?: Annotation['id'];
  editKey?: PrimerChange['editKey'];
  name: Annotation['name'];
  sequence: Primer['sequence'];
};

export type PrimerProposals = { newPrimers: ProposedPrimer[] };
