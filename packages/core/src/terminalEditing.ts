import { t } from '@molbench/i18n/runtime';
import { prepareSequenceEdit } from './sequenceOperations.ts';
import { endGeometry, normalizeEndChemistry, terminalSourceBasis } from './endState.ts';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { normalizeEditEvent, normalizeSequenceData } from './document/sequenceData.ts';
import type { DuplexEndsRequest, EditDuplexEndsRequest, Molecule, TerminalEdit } from '@molbench/protocol/schema';
import type { AlgorithmApi } from './runtime/api.ts';

type TerminalInput<Data extends Molecule = Molecule> = { sequenceId: Molecule['id']; sequenceData: Data; api: AlgorithmApi };

export function terminalModel<Data extends Molecule>(sequenceId: Molecule['id'], data: Data) {
  return { ...data, id: sequenceId };
}

export async function inspectTerminalState({ sequenceId, sequenceData, api }: TerminalInput) {
  const request: Required<DuplexEndsRequest> = { sequence: terminalModel(sequenceId, sequenceData) };
  const result = await api('duplex_ends', request);
  const sequence = normalizeSequenceData(result.sequence);
  return { ...result, sequence, warnings: metadataLossNotices(result.metadataLosses) };
}

/** Project mature Dseq geometry through the existing annotated edit adapter. */
export async function previewTerminalEdit({ sequenceId, sequenceData, operation, api }: TerminalInput<Molecule & { sequence: string }> & {
  operation: TerminalEdit & Pick<Molecule, 'endChemistry'>;
}) {
  const geometry = operation.side !== undefined;
  const chemistry = normalizeEndChemistry(operation.endChemistry ?? sequenceData.endChemistry);
  if (geometry && operation.endChemistry === undefined && (operation.remove || operation.insert)) {
    if ((operation.side === 'left') === (operation.strand === 'watson')) {
      chemistry[operation.strand === 'watson' ? 'watson5Prime' : 'crick5Prime'] = 'unknown';
    }
  }
  const request: EditDuplexEndsRequest = { sequence: terminalModel(sequenceId, { ...sequenceData, endChemistry: chemistry }),
    ...(geometry ? { edit: { side: operation.side, strand: operation.strand, remove: operation.remove, insert: operation.insert } } : {}) };
  const result = await api('edit_duplex_ends', request);
  const editedSequence = normalizeSequenceData(result.sequence);
  const before = sequenceData.sequence, after = editedSequence.sequence;
  const events: Parameters<typeof prepareSequenceEdit>[1] = [];
  if (before !== after) events.push(normalizeEditEvent({ kind: 'ends', overhang_crick_3prime: 0, overhang_watson_3prime: 0 }, { length: before.length, circular: !!sequenceData.circular }));
  if (before !== after) {
    // The explicitly selected physical side anchors the retained core. No motif
    // search or RC-union reconstruction is used to infer an edited chain.
    let preserved = 0;
    if (operation.side === 'left') {
      while (preserved < Math.min(before.length, after.length)
        && before[before.length - preserved - 1] === after[after.length - preserved - 1]) preserved += 1;
      const end = before.length - preserved, insert = after.slice(0, after.length - preserved);
      events.push(normalizeEditEvent({ kind: 'splice', ...(end ? { span: { start: 0, end } } : { boundary: { position: 0 } }), insert }, { length: before.length, circular: !!sequenceData.circular }));
    } else {
      while (preserved < Math.min(before.length, after.length) && before[preserved] === after[preserved]) preserved += 1;
      events.push(normalizeEditEvent({ kind: 'splice', ...(preserved < before.length ? { span: { start: preserved, end: before.length } } : { boundary: { position: before.length } }), insert: after.slice(preserved) }, { length: before.length, circular: !!sequenceData.circular }));
    }
  }
  events.push(normalizeEditEvent({ kind: 'ends', ...endGeometry(editedSequence), endChemistry: editedSequence.endChemistry }, { length: after.length, circular: !!editedSequence.circular }));
  const data = prepareSequenceEdit(sequenceData, events).sequenceData;
  return { ...result, sequence: editedSequence, warnings: metadataLossNotices(result.metadataLosses), sequenceData: data, edit: { sequenceId, expectedSequenceData: structuredClone(sequenceData),
    sourceBasis: terminalSourceBasis(sequenceData), events, title: geometry ? t('collab:business.EDIT_PHYSICAL_STRAND_END') : t('collab:business.SET_PHYSICAL_FIVE_PRIME_STATE') } };
}
