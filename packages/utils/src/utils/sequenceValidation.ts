import { businessError } from '@molbench/protocol/errors';
import type { Molecule } from '@molbench/protocol/schema';

// All variants derive from this alphabet. Callers own normalization, type checks,
// required-field checks and context-specific business errors. Concrete bases come
// first and the unresolved base N comes last.
const DNA_BASES = 'ACGTRYSWKMBDHVN';
const concreteBases = DNA_BASES.slice(0, 4);
export const dna = new RegExp(`^[${DNA_BASES}]*$`, 'i');
export const dnaNonEmpty = new RegExp(`^[${DNA_BASES}]+$`, 'i');
export const alignmentRow = new RegExp(`^[${DNA_BASES}-]+$`, 'i');
// Exact homology and other inputs that require concrete bases.
export const concreteDna = new RegExp(`^[${concreteBases}]*$`, 'i');
export const concreteDnaNonEmpty = new RegExp(`^[${concreteBases}]+$`, 'i');

export type SequencedMolecule = Molecule & { sequence: NonNullable<Molecule['sequence']> };

// This capability check proves only string presence; alphabet and DTO validation stay with their owners.
export function hasSequence<Value>(value: Value): value is Value & { sequence: string } {
  return value !== null && typeof value === 'object' && 'sequence' in value && typeof value.sequence === 'string';
}

export function materialName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || /\s/.test(name)) throw businessError('INVALID_MATERIAL_NAME');
  return name;
}

export function assertDna(data: Record<string, unknown>): asserts data is SequencedMolecule {
  if (data.isProtein || data.isRna || data.noSequence) throw businessError('INVALID_SEQUENCE_DTO');
  if (!hasSequence(data) || !dna.test(data.sequence)) throw businessError('INVALID_DNA_SEQUENCE');
}
