import type { Annotation } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { rangeLength, toDisplay, type CoordinateContext } from '@molbench/protocol/coordinates';

export const annotationPropertyId = (annotation: Annotation): string => {
  if (annotation.id == null) throw businessError('INVALID_ANNOTATIONS');
  return String(annotation.id);
};
export const annotationPropertyName = (annotation: Annotation): string => annotation.name ?? '';
export const annotationPropertySize = (annotation: Annotation, context: CoordinateContext): number | null => annotation.location ? rangeLength(annotation.location, context) : null;
export const annotationPropertyLocation = (annotation: Annotation, context: CoordinateContext): string => annotation.location?.parts.map(part => {
  const value = toDisplay(part.span ?? part.boundary, context);
  return value.position === undefined ? value.start + '–' + value.end : String(value.position);
}).join(', ') ?? '';
export interface DuplicateAnnotationOptions { ignoreName: boolean; ignoreLocation: boolean; ignoreStrand: boolean }

/** Preserve operator and every ordered part; an envelope is never an annotation's identity. */
export function duplicateAnnotations(records: readonly Annotation[], options: DuplicateAnnotationOptions, identity?: (annotation: Annotation) => string): Annotation[] {
  const seen = new Set<string>();
  return records.filter(annotation => {
    const location = annotation.location;
    const key = JSON.stringify([
      identity?.(annotation),
      options.ignoreName ? null : annotation.name,
      location ? [location.operator, location.parts.map(part => [
        options.ignoreLocation ? null : part.span ? [part.span.start, part.span.end] : [part.boundary.position],
        options.ignoreStrand ? null : part.strand,
      ])] : null,
    ]);
    if (seen.has(key)) return true;
    seen.add(key); return false;
  });
}
