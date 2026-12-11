import { splitSpan, toOve, validateLocation } from '@molbench/protocol/coordinates';
import { resolvePrimerSelection } from '@molbench/utils/primerSelection';
import { annotationFromOve } from '@molbench/utils/coordinates';
import type { annotationToOve } from '@molbench/utils/coordinates';
import type { Annotation, Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { PrimerPaint } from '@molbench/core/editor/types';

export type NativePrimerProjection = Omit<PrimerPaint, 'queryAnnotation'> & { queryAnnotation?: NativePrimerAnnotation };
export type NativePrimerAnnotation = ReturnType<typeof annotationToOve> & Pick<Annotation, 'bindingSearch' | 'bindingCandidateIndex'> & {
  paintOriginalAnnotation?: NativePrimerAnnotation;
  primerDisplayDuplex?: NativePrimerProjection;
  molbench_hidden?: boolean;
};

// Binding evidence remains canonical. Forward-axis pieces exist only while
// laying out native rows; they never replace an authored Location.
export function primerLocationRanges(location: Location, context: CoordinateContext) {
  validateLocation(location, context);
  const parts = location.parts.every(part => part.strand === -1)
    ? location.parts.slice().reverse() : location.parts;
  return parts.flatMap(part => part.span ? splitSpan(part.span, context) : []);
}

function canonicalTarget(annotation: NativePrimerAnnotation, projection: NativePrimerProjection | null | undefined, context: CoordinateContext) {
  const original = annotation.paintOriginalAnnotation || annotation;
  return resolvePrimerSelection(annotationFromOve(original, context), projection ?? annotation.primerDisplayDuplex, context);
}

export function primerTemplateRanges(annotation: NativePrimerAnnotation, projection: NativePrimerProjection | null | undefined, context: CoordinateContext) {
  const target = canonicalTarget(annotation, projection, context);
  if (target.source !== 'current') return null;
  if (!target.location) throw new Error('A current primer footprint requires its location.');
  return primerLocationRanges(target.location, context);
}

export function primerSelectionRange(annotation: NativePrimerAnnotation, projection: NativePrimerProjection | null | undefined, context: CoordinateContext) {
  const target = canonicalTarget(annotation, projection, context);
  return target.span ? { ...toOve(target.span, context), forward: target.strand !== -1 } : null;
}
