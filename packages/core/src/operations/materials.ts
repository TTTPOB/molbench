import type { MoleculeRecord, Source, MaterialFileOrigin } from '@molbench/protocol/schema';
import { readDto } from '@molbench/protocol/messageCodec';
import { hasSequence } from '@molbench/utils/sequenceValidation';
import { validateProject, validateSourceCuts } from '../document/projectEnvelope.ts';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { businessError } from '@molbench/protocol/errors';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { sequenceSummary } from '../sequenceSummary.ts';

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const nextId = ({ sources, sequences, primers }: Record<'sources' | 'sequences' | 'primers', readonly { id: number }[]>) => Math.max(0, ...[sources, sequences, primers].flatMap(entries => entries.map(x => x.id))) + 1;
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
type MaterialRecord = ReturnType<typeof readMaterialRecord>;

function materialSummary({ source, sequence }: Pick<MaterialRecord, 'source' | 'sequence'>) {
  const data = recordMolecule(sequence);
  return sequenceSummary(sequence, { ...data, name: source.output_name || data.name });
}

// IDs and every selected native pair are fixed in one proposed project, before confirmation.
// Null labels use a localized default at render time; supplied titles are user data.
export function prepareMaterialImport(project: ValidatedProject, { records, selectedRecords, targetSourceId, label = null }: { records?: readonly unknown[]; selectedRecords?: readonly number[]; targetSourceId?: number; label?: unknown }) {
  if (!Array.isArray(records) || !records.length) throw businessError('MATERIAL_NATIVE_PAIR_REQUIRED');
  const checkedRecords = records.map((value, index) => readMaterialRecord(value, 'records[' + index + ']'));
  if (checkedRecords.some(record => record.sequence.type === 'TemplateSequence')) throw businessError('MATERIAL_NATIVE_PAIR_REQUIRED');
  selectedRecords ??= checkedRecords.map((_, index) => index);
  if (!Array.isArray(selectedRecords) || new Set(selectedRecords).size !== selectedRecords.length || selectedRecords.some(index => !Number.isInteger(index) || !records[index])) throw businessError('MATERIAL_RECORD_INVALID');
  const proposed = copy(project);
  let sources: (Source & { id: number })[] = proposed.strategy.sources;
  let sequences: (MoleculeRecord & { id: number })[] = proposed.strategy.sequences;
  const origins = new Map<string, MaterialFileOrigin & { sequenceIds: number[]; recordIndices: number[] }>();
  const target = sources.find(source => source.id === targetSourceId);
  if (targetSourceId !== undefined && !target) throw businessError('STEP_NOT_FOUND', { v0: targetSourceId });
  const previous = sequences.find(sequence => sequence.id === targetSourceId);
  const fillTarget = target && (!previous || previous.type === 'TemplateSequence');
  if (!sequences.length && targetSourceId === undefined) sources = sources.filter(source => source.type !== null);
  const imported = selectedRecords.map((recordIndex, index) => {
    const record = checkedRecords[recordIndex], id = index === 0 && fillTarget ? target.id : nextId({ sources, sequences, primers: proposed.strategy.primers });
    const source = { ...copy(record.source), id }, sequence = { ...copy(record.sequence), id };
    if (index === 0 && fillTarget) {
      sources = sources.map(item => item.id === id ? source : item);
      if (previous) sequences = sequences.map(item => item.id === id ? sequence : item);
      else sequences.push(sequence);
    } else { sources.push(source); sequences.push(sequence); }
    const importedRecord = { source, sequence, recordIndex, ...materialSummary({ source, sequence }), id, ...(record.origin ? { origin: copy(record.origin) } : {}) };
    if (record.origin) {
      const key = JSON.stringify(record.origin);
      const origin = origins.get(key);
      if (origin) { origin.sequenceIds.push(id); origin.recordIndices.push(record.recordIndex ?? recordIndex); }
      else origins.set(key, readDto('MaterialFileOrigin', { ...copy(record.origin), sequenceIds: [id], recordIndices: [record.recordIndex ?? recordIndex] }, 'records[' + recordIndex + '].origin'));
    }
    return importedRecord;
  });
  if (origins.size) proposed.materialFiles = [...proposed.materialFiles, ...origins.values()];
  return { kind: 'project', project: validateProject({ ...proposed, strategy: { ...proposed.strategy, sources, sequences } }), label,
    materialRecords: copy(checkedRecords.map(record => ({ ...record, summary: materialSummary(record) }))), selectedRecords: [...selectedRecords], imported,
    ...(targetSourceId !== undefined ? { targetSourceId } : {}),
    ...(imported.length === 1 ? { source: imported[0].source, sequence: imported[0].sequence, ...materialSummary(imported[0]) } : {}),
    canCommit: imported.length > 0, warnings: [...new Set(checkedRecords.flatMap(record => [...(record.warnings ?? []), ...(record.origin?.warning ? [record.origin.warning] : [])]))] } satisfies { kind: 'project' } & Record<string, unknown>;
}
