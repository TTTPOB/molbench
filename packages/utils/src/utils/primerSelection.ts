import type { Annotation, BindingCandidate, Location, Span } from '@molbench/protocol/schema';
import { contiguousSpan, validateLocation, type CoordinateContext } from '@molbench/protocol/coordinates';
import { t } from '@molbench/i18n/runtime';

export type PrimerSelectionProjection = Partial<Pick<BindingCandidate, 'templateLocation' | 'strand'>> & { status: string; reason?: string; message?: string; candidateLocations?: readonly Location[] };
export type PrimerSelectionTarget =
  | { source: 'current' | 'recorded'; location: Location; span: Span; strand: number; reason: string | null; message: null }
  | { source: 'current' | 'recorded' | 'blocked'; location: Location | null; span: null; strand: number; reason: string | null; message: string };

export function currentPrimerCandidate(annotation: Annotation) {
  const search = annotation.bindingSearch;
  return !search?.stale && annotation.bindingCandidateIndex != null ? search?.candidates?.[annotation.bindingCandidateIndex] : undefined;
}

/** Resolve evidence once; a recorded site is not a substitute for a pending or conflicting current footprint. */
export function resolvePrimerSelection(annotation: Annotation, projection: PrimerSelectionProjection | null | undefined, context: CoordinateContext): PrimerSelectionTarget {
  const reason = projection?.reason ?? null;
  if (reason === 'PROJECTION_SITE_NOT_FOUND') return { source: 'blocked', location: null, span: null, strand: 0, reason, message: projection?.message ?? t('collab:business.PROJECTION_SITE_NOT_FOUND') };
  if (projection && (projection.status === 'pending' || projection.status === 'conflict' || projection.status === 'error')) {
    const message = projection.message ?? (projection.status === 'pending' ? t('collab:business.PROJECTION_RUNNING')
      : projection.status === 'error' ? t('collab:business.PROJECTION_REQUEST_FAILED') : t('ui:propertyTable.bindingConflict'));
    return { source: 'blocked', location: null, span: null, strand: 0, reason, message };
  }
  const candidate = currentPrimerCandidate(annotation);
  const current = projection ? projection.status === 'ready' ? projection : null : candidate?.renderable ? candidate : null;
  const location = validateLocation(current ? current.templateLocation : annotation.location, context);
  const span = contiguousSpan(location, context);
  if (projection?.status === 'ambiguous') {
    const matches = span && projection.candidateLocations?.some(candidate => {
      const candidateSpan = contiguousSpan(candidate, context);
      return candidateSpan?.start === span.start && candidateSpan.end === span.end
        && candidate.parts.every(part => part.strand === location.parts[0]?.strand);
    });
    if (!matches) return { source: 'blocked', location: null, span: null, strand: 0, reason, message: projection.message ?? t('collab:business.PROJECTION_MULTIPLE_SITE_CANDIDATES') };
  }
  const source = current ? 'current' : 'recorded', strand = current?.strand ?? location.parts[0]?.strand ?? 0;
  if (!span) return { source, location, span: null, strand, reason, message: t('collab:business.PRIMER_BINDING_DISJOINT_LOCATION') };
  return { source, location, span, strand, reason, message: null };
}
