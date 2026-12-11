import { merge } from 'lodash-es';
import { annotationViewDefaults } from '@molbench/core/editor/viewTypes';

const mergedFields = new Set([...Object.keys(annotationViewDefaults), 'propertiesTool', 'findTool']);

/** Preserve partial view projections without mutating the previous snapshot. */
export function projectViewPatch(state: Readonly<Record<string, unknown>>, patch: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(patch)) {
    result[field] = mergedFields.has(field) ? merge({}, state[field], value) : value;
  }
  return result;
}
