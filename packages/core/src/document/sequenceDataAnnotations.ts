import { businessError } from '@molbench/protocol/errors';
import { MOLECULE_ANNOTATION_COLLECTIONS, type Annotation, type Molecule } from '@molbench/protocol/schema';
import { requireCore } from './shared.ts';


// Normalize at input boundaries, before either current state or history is built.
export function normalizeNotes<Value>(notes: Value) {
  if (typeof notes === 'string') return { note: [notes] };
  if (!(notes == null || (typeof notes === 'object' && !Array.isArray(notes)))) throw businessError('INVALID_NOTES');
  return notes;
}

export function annotationList<Value extends Annotation>(collection?: Value[] | Record<string, Value> | null): Value[];
export function annotationList(collection: unknown): unknown[];
export function annotationList(collection: unknown = []): unknown[] {
  if (Array.isArray(collection)) return collection;
  requireCore(collection && (Object.getPrototypeOf(collection) === Object.prototype || Object.getPrototypeOf(collection) === null),
    'INVALID_ANNOTATIONS', 'Annotations must be an array or an ID-keyed dictionary');
  // Container normalization never changes canonical geometry, identity or qualifiers.
  return Object.values(Object(collection));
}

export type NormalizedAnnotationCollections<Value extends Annotation = Annotation> = {
  [Key in keyof Molecule]: Key extends (typeof MOLECULE_ANNOTATION_COLLECTIONS)[number] ? Value[] : Molecule[Key]
};

export function normalizeAnnotationFields(data: Record<string, unknown>) {
  for (const type of MOLECULE_ANNOTATION_COLLECTIONS) {
    if (Object.hasOwn(data, type)) data[type] = annotationList(data[type]).map(annotation => {
      const fields: Record<string, unknown> = Object(annotation);
      if (Object.hasOwn(fields, 'molbench_hidden') && typeof fields.molbench_hidden !== 'boolean') {
        throw businessError('ANNOTATION_VISIBILITY_INVALID', { v1: 'molbench_hidden' });
      }
      return Object.hasOwn(fields, 'notes') ? { ...fields, notes: normalizeNotes(fields.notes) } : annotation;
    });
  }
  return data;
}

export function normalizeAnnotationCollections(data: Molecule) {
  normalizeAnnotationFields(data);
  return data as NormalizedAnnotationCollections;
}
