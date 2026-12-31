import type { MoleculeRecord, Source, MaterialFileOrigin } from '@molbench/protocol/schema';
import { readDto } from '@molbench/protocol/messageCodec';
import { validateProject, type ValidatedProject } from '../document/projectModel.ts';
import { businessError } from '@molbench/protocol/errors';
import { getNextUniqueId } from '../document/projectGraph.ts';
import { importedMaterial, materialSummary, readMaterialRecord } from '../document/materialRecord.ts';
import { clone } from '../runtime/values.ts';

// IDs and every selected native pair are fixed in one proposed project, before confirmation.
// Null labels use a localized default at render time; supplied titles are user data.
export function prepareMaterialImport(project: ValidatedProject, { records, selectedRecords, targetSourceId, label = null }: { records?: readonly unknown[]; selectedRecords?: readonly number[]; targetSourceId?: number; label?: unknown }) {
  if (!Array.isArray(records) || !records.length) throw businessError('MATERIAL_NATIVE_PAIR_REQUIRED');
  const checkedRecords = records.map((value, index) => readMaterialRecord(value, 'records[' + index + ']'));
  if (checkedRecords.some(record => record.sequence.type === 'TemplateSequence')) throw businessError('MATERIAL_NATIVE_PAIR_REQUIRED');
  selectedRecords ??= checkedRecords.map((_, index) => index);
  if (!Array.isArray(selectedRecords) || new Set(selectedRecords).size !== selectedRecords.length || selectedRecords.some(index => !Number.isInteger(index) || !records[index])) throw businessError('MATERIAL_RECORD_INVALID');
  const proposed = clone(project);
  let sources: (Source & { id: number })[] = proposed.strategy.sources;
  let sequences: (MoleculeRecord & { id: number })[] = proposed.strategy.sequences;
  const origins = new Map<string, MaterialFileOrigin & { sequenceIds: number[]; recordIndices: number[] }>();
  const target = sources.find(source => source.id === targetSourceId);
  if (targetSourceId !== undefined && !target) throw businessError('STEP_NOT_FOUND', { v0: targetSourceId });
  const previous = sequences.find(sequence => sequence.id === targetSourceId);
  const fillTarget = target && (!previous || previous.type === 'TemplateSequence');
  if (!sequences.length && targetSourceId === undefined) sources = sources.filter(source => source.type !== null);
  const imported = selectedRecords.map((recordIndex, index) => {
    const record = checkedRecords[recordIndex], id = index === 0 && fillTarget ? target.id : getNextUniqueId({ sources, sequences, primers: proposed.strategy.primers });
    const importedRecord = importedMaterial(record, id, recordIndex);
    const { source, sequence } = importedRecord;
    if (index === 0 && fillTarget) {
      sources = sources.map(item => item.id === id ? source : item);
      if (previous) sequences = sequences.map(item => item.id === id ? sequence : item);
      else sequences.push(sequence);
    } else { sources.push(source); sequences.push(sequence); }
    if (record.origin) {
      const key = JSON.stringify(record.origin);
      const origin = origins.get(key);
      if (origin) { origin.sequenceIds.push(id); origin.recordIndices.push(record.recordIndex ?? recordIndex); }
      else origins.set(key, readDto('MaterialFileOrigin', { ...clone(record.origin), sequenceIds: [id], recordIndices: [record.recordIndex ?? recordIndex] }, 'records[' + recordIndex + '].origin'));
    }
    return importedRecord;
  });
  if (origins.size) proposed.materialFiles = [...proposed.materialFiles, ...origins.values()];
  return { kind: 'project', project: validateProject({ ...proposed, strategy: { ...proposed.strategy, sources, sequences } }), label,
    materialRecords: clone(checkedRecords.map(record => ({ ...record, summary: materialSummary(record) }))), selectedRecords: [...selectedRecords], imported,
    ...(targetSourceId !== undefined ? { targetSourceId } : {}),
    ...(imported.length === 1 ? { source: imported[0].source, sequence: imported[0].sequence, ...materialSummary(imported[0]) } : {}),
    canCommit: imported.length > 0, warnings: [...new Set(checkedRecords.flatMap(record => [...(record.warnings ?? []), ...(record.origin?.warning ? [record.origin.warning] : [])]))] } satisfies { kind: 'project' } & Record<string, unknown>;
}
