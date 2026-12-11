import { classNameToEndPointMap } from '@molbench/utils/sourceFunctions';
import type { TaskDraft } from '../document/controller.ts';
import type { NewSourceDraft } from './materialRequests.ts';
import { molecularTypes } from './molecularRequests.ts';

/** UI task kinds resolve here; the stored task always uses an algorithm method. */
export function taskMethodDefaults(kind: string) {
  const definitions: Record<string, { method: string; type: string; taskType?: string }> = {
    pcr: { method: 'pcr', type: 'PCRSource' },
    restriction: { method: 'restriction', type: 'RestrictionEnzymeDigestionSource' },
    restriction_ligation: { method: 'restriction_and_ligation', type: 'RestrictionAndLigationSource', taskType: 'restriction_ligation' },
    golden_gate: { method: 'restriction_and_ligation', type: 'RestrictionAndLigationSource', taskType: 'golden_gate' },
    gibson: { method: 'gibson_assembly', type: 'GibsonAssemblySource' },
    overlap_pcr: { method: 'gibson_assembly', type: 'OverlapExtensionPCRLigationSource' },
  };
  const definition = definitions[kind];
  if (!definition) return { method: kind, parameters: {} };
  return { method: definition.method, parameters: { sourceType: definition.type, source: { type: definition.type }, ...(definition.taskType ? { taskType: definition.taskType } : {}) } };
}

/** Recover a new task's form without manufacturing an assigned graph identity. */
export function operationTaskSource(task: TaskDraft): NewSourceDraft {
  const supplied: Partial<NewSourceDraft> = task.parameters.source && typeof task.parameters.source === 'object' ? task.parameters.source as NewSourceDraft : { input: [] };
  const type = supplied.type ?? (typeof task.parameters.sourceType === 'string' ? task.parameters.sourceType : molecularTypes[task.method as keyof typeof molecularTypes] ?? null);
  return { ...supplied, type, id: undefined, input: task.inputIds.map(sequence => ({ sequence })) };
}

export function sourceTaskMethod(type: string | null | undefined): string {
  if (!type) return '';
  if (type === 'UploadedFileSource') return 'file';
  if (type === 'ManuallyTypedSource') return 'manual';
  if (type === 'GenomeCoordinatesSource') return 'genome';
  if (type === 'CollectionSource') return 'collection';
  if (type === 'CopySequence') return 'copy';
  const endpoint = classNameToEndPointMap[type as keyof typeof classNameToEndPointMap];
  return endpoint === 'repository_id' ? 'repository' : endpoint === 'restriction_enzyme_digestion' ? 'restriction' : endpoint ?? '';
}
