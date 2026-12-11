import type { Identifier, Molecule, MoleculeRecord } from '@molbench/protocol/schema';
import type { SequencedMolecule } from './sequenceValidation.ts';

/** Node identity belongs to the record; algorithm identity is a transient projection. */
export function moleculeRecord<Content extends SequencedMolecule>(data: Content, { id = data.id, primerBindings = [] }: { id?: Identifier | null; primerBindings?: MoleculeRecord['primerBindings'] } = {}) {
  if (id == null) throw new TypeError('A molecule record needs a node id');
  const content: { [Key in keyof Content as Key extends 'id' ? never : Key]: Content[Key] } = { ...data };
  Reflect.deleteProperty(content, 'id');
  return { id, type: 'TextFileSequence', molecular_content: content, primerBindings };
}

export function recordMolecule<Content extends Molecule>(record: MoleculeRecord & { molecular_content?: Content | null }) {
  if (!record.molecular_content) throw new TypeError('A materialized molecule record needs canonical content');
  return { ...record.molecular_content, id: record.id };
}
