

import { businessError } from '@molbench/protocol/errors';
import type { Molecule } from '@molbench/protocol/schema';
import { equal } from './document/shared.ts';

export const unknownEndChemistry = () => ({ watson5Prime: 'unknown', crick5Prime: 'unknown' });
export function normalizeEndChemistry<Value>(value?: Value) {
  const { watson5Prime, crick5Prime } = { ...unknownEndChemistry(), ...value };
  if (watson5Prime !== 'P' && watson5Prime !== 'OH' && watson5Prime !== 'unknown') throw businessError('INVALID_FIVE_PRIME_STATE');
  if (crick5Prime !== 'P' && crick5Prime !== 'OH' && crick5Prime !== 'unknown') throw businessError('INVALID_FIVE_PRIME_STATE');
  return { watson5Prime, crick5Prime };
}

export function endGeometry(data: Pick<Molecule, 'overhang_crick_3prime' | 'overhang_watson_3prime'>) {
  return { overhang_crick_3prime: data.overhang_crick_3prime ?? 0,
    overhang_watson_3prime: data.overhang_watson_3prime ?? 0 };
}
export function terminalSourceBasis(data: Molecule) {
  return JSON.stringify([data.sequence, !!data.circular, endGeometry(data), normalizeEndChemistry(data.endChemistry)]);
}

// OVE base edits describe a complementary union sequence, not a physical chain.
// Internal edits leave existing exposed ends intact. Only a change touching an
// exposed terminal region needs the explicit strand tool.
export { preserveEndStateForBaseEdit, extractedEndState } from '@molbench/utils/canonicalSequenceEdits';

export function assertTerminalPreviewCurrent(preview: { edit: { expectedSequenceData: unknown } }, data: unknown) {
  if (!equal(preview.edit.expectedSequenceData, data)) throw businessError('TERMINAL_PREVIEW_STALE');
}
