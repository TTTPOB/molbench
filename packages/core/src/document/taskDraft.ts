import { readCanonicalDto } from '@molbench/protocol/messageCodec';
import type { MetadataLossNotice } from '@molbench/utils/metadataLosses';
import type { OperationSequence, OperationSource } from './candidateContracts.ts';
import { commandFields, requireCore } from './shared.ts';

export type TaskPreparationSelection = {
  inputIndex: number;
  candidates: { index: number; source: OperationSource; sequence: OperationSequence; warnings: MetadataLossNotice[] }[];
  warnings: unknown[];
};
export type TaskDraft = { method: string; targetSourceId: number | null; inputIds: number[]; parameters: Record<string, unknown> & { preparationSelection?: TaskPreparationSelection }; previewId: string | null };
export function readTaskDraft(value: unknown): TaskDraft | null {
  if (value == null) return null;
  const task = readCanonicalDto('TaskDraft', value);
  requireCore(typeof task.method === 'string' && (task.targetSourceId === null || Number.isSafeInteger(task.targetSourceId))
    && Array.isArray(task.inputIds) && task.inputIds.every(Number.isSafeInteger)
    && commandFields(task.parameters), 'INVALID_COMMAND', 'Task draft needs method, target, input references and parameters');
  return { method: task.method, targetSourceId: task.targetSourceId as number | null, inputIds: task.inputIds, parameters: task.parameters, previewId: task.previewId ?? null };
}
