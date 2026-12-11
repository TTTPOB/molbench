import type { Molecule } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { annotationList } from './sequenceDataAnnotations.ts';

export const visibilityCollections = ['features', 'parts', 'primers'] as const;

/** Change only the named annotations, preserving complete data for analysis and export. */
export function withAnnotationsHidden(data: Molecule, annotationIds: unknown, hidden: unknown) {
  if (typeof hidden !== 'boolean') throw businessError('ANNOTATION_VISIBILITY_INVALID', { v1: 'hidden' });
  if (!Array.isArray(annotationIds) || !annotationIds.length || annotationIds.some((id: unknown) =>
    !((typeof id === 'string' && id.length) || (typeof id === 'number' && Number.isFinite(id))))
    || new Set(annotationIds.map(String)).size !== annotationIds.length) {
    throw businessError('ANNOTATION_VISIBILITY_INVALID', { v1: 'annotationIds' });
  }
  const ids = new Set(annotationIds.map(String));
  const known = new Set(visibilityCollections.flatMap(type => annotationList(data[type]).map(annotation => String(annotation.id))));
  const unknown = [...ids].filter(id => !known.has(id));
  if (unknown.length) throw businessError('ANNOTATION_VISIBILITY_UNKNOWN_IDS', { v1: unknown.join(', ') }, { ids: unknown });
  const after = { ...data };
  for (const type of visibilityCollections) if (data[type]) {
    after[type] = annotationList(data[type]).map(annotation => ids.has(String(annotation.id))
      && (annotation.molbench_hidden === true) !== hidden ? { ...annotation, molbench_hidden: hidden } : annotation);
  }
  return after;
}
