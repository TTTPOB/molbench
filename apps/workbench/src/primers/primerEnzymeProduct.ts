import { computeOperationCandidates } from '@molbench/core/executeOperation';
import { project as buildProject } from '@molbench/core/builders';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { getPcrTemplateSequenceId } from '@molbench/core/document/projectGraph';

// Read-only calculation: reuse the regular PCR builder/API, never concatenate a product here.
import type { Primer, Source, PrimerDesignPair } from '@molbench/protocol/schema';
import type { Candidate } from '@molbench/core/document/controller';
// Transient calculation inputs may come from an unfinished PCR, not a stored design pair.
type ProductPair = Partial<Pick<PrimerDesignPair, 'templateId' | 'sourceId' | 'forwardPrimerId' | 'reversePrimerId'>>;
export interface PrimerEnzymeProductInput {
  sequenceData: Pick<Parameters<typeof moleculeRecord>[0], 'id' | 'sequence' | 'circular' | 'overhang_crick_3prime' | 'overhang_watson_3prime'>;
  bases: string;
  editedPrimerId?: Primer['id'];
  sources?: readonly Pick<Source, 'id' | 'type' | 'input'>[];
  primers?: readonly Pick<Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[];
  pcrContext?: { pair?: ProductPair | null; primers?: readonly Pick<Primer, 'id' | 'name' | 'sequence' | 'endChemistry'>[]; editedPrimerId?: Primer['id']; formValues?: Parameters<typeof import('@molbench/core/operations/molecularRequests').buildRequest>[1]['formValues'] };
  currentSourceId?: Source['id'] | null;
  currentPair?: ProductPair | null;
}
export async function calculatePrimerEnzymeProduct({ sequenceData, bases, editedPrimerId, sources = [], primers = [], pcrContext, currentSourceId, currentPair }: PrimerEnzymeProductInput) {
  if (!pcrContext) {
    const source = sources.find(source => source.id === currentSourceId && source.type === 'PCRSource')
      || sources.find(source => source.id === currentPair?.sourceId && source.type === 'PCRSource');
    const templateId = source && getPcrTemplateSequenceId(source);
    if (source && templateId === sequenceData.id) {
      const pair = currentPair?.sourceId === source.id ? currentPair : source.input.length === 3
        ? { templateId, forwardPrimerId: source.input[0].sequence, reversePrimerId: source.input[2].sequence } : null;
      pcrContext = { pair, primers };
    }
  }
  let pair = pcrContext?.pair;
  const bank = pcrContext?.primers || primers;
  editedPrimerId = pcrContext?.editedPrimerId ?? editedPrimerId;
  if (!pcrContext) {
    const matches = sources.filter(source => source.type === 'PCRSource' && source.input.length === 3
      && getPcrTemplateSequenceId(source) === sequenceData.id
      && [source.input[0].sequence, source.input[2].sequence].includes(editedPrimerId));
    if (matches.length !== 1) return null;
    pair = { forwardPrimerId: matches[0].input[0].sequence, reversePrimerId: matches[0].input[2].sequence };
  }
  if (!pair || pair.templateId !== undefined && pair.templateId !== sequenceData.id
    || ![pair.forwardPrimerId, pair.reversePrimerId].includes(editedPrimerId)) return null;
  const forward = bank.find(primer => primer.id === pair.forwardPrimerId), reverse = bank.find(primer => primer.id === pair.reversePrimerId);
  if (!forward?.sequence || !reverse?.sequence) return null;
  const selected = [forward, reverse];
  const template = moleculeRecord({ ...sequenceData, features: [], primers: [], extraLines: [] }, { id: 1 });
  const inputPrimers = selected.map((primer, index) => ({ id: index + 2, type: 'Primer', name: primer.name || 'primer',
    sequence: primer.id === editedPrimerId ? bases : primer.sequence,
    ...(primer.endChemistry !== undefined ? { endChemistry: primer.endChemistry } : {}) }));
  const result = await computeOperationCandidates({ project: buildProject({ materials: [template], primers: inputPrimers }),
    command: { method: 'pcr', inputIds: [1], primerIds: [2, 3], source: { id: 4, type: 'PCRSource' }, formValues: pcrContext?.formValues || {} } });
  // Multiple possible products are not silently collapsed to a guessed sequence.
  return result.candidates.length === 1 ? recordMolecule(result.candidates[0].sequence) : null;
}

export function candidatePrimerEnzymeContext(candidate: Pick<Candidate, 'primers' | 'pairs'> | null | undefined, primerId: Primer['id']) {
  return { editedPrimerId: primerId, primers: candidate?.primers || [],
    pair: candidate?.pairs?.find(pair => pair.forwardPrimerId === primerId || pair.reversePrimerId === primerId) };
}
