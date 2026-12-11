import { validateCommandCoordinates as validateCoordinates } from '@molbench/protocol';

import type { OperationName } from '@molbench/protocol/operations';
import type { PublishedState } from './bridge.ts';
export function validateCommandCoordinates(params: Record<string, unknown>, state: PublishedState, operation: OperationName) {
  validateCoordinates(params, { operation, contextFor: sequenceId => {
    if (params.documentKey && params.documentKey !== state.activeDocument?.documentKey) return null;
    const sequence = state.workspace?.sequences?.find(value => value.id === sequenceId);
    return sequence ? { length: sequence.length, circular: sequence.topology === 'circular' } : null;
  } });
}
