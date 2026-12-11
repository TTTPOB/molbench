import type { Entry, SystemTitle } from '@molbench/protocol/schema';
import { lookupMaterialName } from '@molbench/utils/materialNames';
import type { ValidatedProject } from './projectEnvelope.ts';

type Projection = {
  system?: (label: SystemTitle) => string | null | undefined;
  material?: (name: string, recordIndex: number | null) => string;
  combine?: (operation: string, materials: readonly string[]) => string;
};

/** One display projection for a history label. Storage and identity never depend on its language. */
export function displayLabel(entry: Pick<Entry, 'title' | 'system_title' | 'targetId' | 'operation'>, project?: ValidatedProject, format: Projection = {}) {
  if (entry.title !== undefined) return entry.title;
  const label = entry.system_title;
  if (!label) return undefined;
  const operation = format.system?.(label) ?? label.code ?? '';
  const ids = entry.operation?.outputIds?.length ? entry.operation.outputIds : entry.targetId == null ? [] : [entry.targetId];
  const names = project ? [...new Set(ids.flatMap(id => {
    const sequence = project.strategy.sequences.find(sequence => sequence.id === id);
    const source = project.strategy.sources.find(source => source.id === id);
    if (!sequence && !source) return [];
    const { name, recordIndex } = lookupMaterialName(id, sequence?.molecular_content ?? {}, project);
    return name ? [format.material?.(name, recordIndex) ?? name + (recordIndex === null ? '' : ' [' + recordIndex + ']')] : [];
  }))] : [];
  return names.length ? format.combine?.(operation, names) ?? operation + ' · ' + names.join(', ') : operation;
}
