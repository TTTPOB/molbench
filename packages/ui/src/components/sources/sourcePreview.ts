import type { computeOperationCandidates } from '@molbench/core/executeOperation';
import type { acquireMaterial } from '@molbench/core/operations/materialRequests';

export type MaterialInput = Parameters<typeof acquireMaterial>[1];
export type OperationInput = Parameters<typeof computeOperationCandidates>[0]['command'];
export type PreviewOperation = (command: OperationInput) => Promise<unknown>;
