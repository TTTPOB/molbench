import { readDto } from '@molbench/protocol/messageCodec';
import { businessError } from '@molbench/protocol/errors';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { hasSequence } from '@molbench/utils/sequenceValidation';
import { clone } from '../runtime/values.ts';
import { sequenceSummary } from '../sequenceSummary.ts';
import { validateSourceCuts } from './projectModel.ts';

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export function readMaterialRecord(value: unknown, field: string) {
  if (!object(value)) throw businessError('INVALID_REQUEST', {}, { field });
  const source = readDto('Source', value.source, field + '.source'), record = readDto('MoleculeRecord', value.sequence, field + '.sequence');
  validateSourceCuts(source, field + '.source', () => { throw businessError('INVALID_REQUEST', {}, { field: field + '.source' }); });
  const content = record.molecular_content;
  if (!hasSequence(content)) throw businessError('INVALID_REQUEST', {}, { field: field + '.sequence.molecular_content.sequence' });
  const sequence = { ...record, molecular_content: content };
  const { origin, warnings, recordIndex } = value;
  if (origin != null && !object(origin)) throw businessError('INVALID_REQUEST', {}, { field: field + '.origin' });
  if (warnings !== undefined && !Array.isArray(warnings)) throw businessError('INVALID_REQUEST', {}, { field: field + '.warnings' });
  if (recordIndex !== undefined && (typeof recordIndex !== 'number' || !Number.isSafeInteger(recordIndex))) throw businessError('INVALID_REQUEST', {}, { field: field + '.recordIndex' });
  return { ...value, source, sequence, ...(origin !== undefined ? { origin } : {}), ...(warnings !== undefined ? { warnings } : {}), ...(recordIndex !== undefined ? { recordIndex } : {}) };
}
export type MaterialRecord = ReturnType<typeof readMaterialRecord>;

export function materialSummary({ source, sequence }: Pick<MaterialRecord, 'source' | 'sequence'>) {
  const data = recordMolecule(sequence);
  return sequenceSummary(sequence, { ...data, name: source.output_name || data.name });
}

export function importedMaterial(record: MaterialRecord, id: number, recordIndex: number) {
  const source = { ...clone(record.source), id }, sequence = { ...clone(record.sequence), id };
  return { source, sequence, recordIndex, ...materialSummary({ source, sequence }), id, ...(record.origin ? { origin: clone(record.origin) } : {}) };
}
