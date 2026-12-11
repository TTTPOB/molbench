import { primerSelectionRange } from './primerSelectionRange';
import type { NativePrimerAnnotation, NativePrimerProjection } from './primerSelectionRange';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
type Projections = Readonly<Record<string, NativePrimerProjection>>;

// Map glyphs show biological footprints, never full physical-oligo paint occupancy.
export function mapPrimerAnnotation(annotation: NativePrimerAnnotation, projection: NativePrimerProjection | null | undefined, context: CoordinateContext) {
  const original = annotation.paintOriginalAnnotation || annotation;
  const evidence = projection ?? annotation.primerDisplayDuplex;
  const candidate = !annotation.bindingSearch?.stale && annotation.bindingCandidateIndex != null ? annotation.bindingSearch?.candidates?.[annotation.bindingCandidateIndex] : undefined;
  const columns = evidence ? evidence.status === 'ready' ? evidence.columns : [] : candidate?.renderable ? candidate.duplex?.columns : [];
  const site = { ...annotation };
  const bindingRange = primerSelectionRange(original, projection, context);
  if (bindingRange) delete site.locations;
  return { ...site, ...bindingRange, primerBindingRange: bindingRange, paintOriginalAnnotation: original,
    mapPrimer: true, mapPrimerAmbiguous: columns?.some(column => column.state === 'ambiguous' || column.template_base?.toUpperCase() === 'N'),
    ...(projection && { primerDisplayDuplex: projection }) };
}

export function mapPrimerAnnotations(annotations: readonly NativePrimerAnnotation[] | Readonly<Record<string, NativePrimerAnnotation>> | null | undefined, projections: Projections | null | undefined, context: CoordinateContext) {
  const sites = Object.values(annotations || {});
  const ids = new Set(sites.map(site => site.id));
  for (const projection of Object.values(projections || {})) {
    if (projection.hidden !== true && projection.queryAnnotation && !ids.has(projection.queryAnnotation.id)) sites.push(projection.queryAnnotation);
  }
  return sites.filter(site => site.molbench_hidden !== true && (site.id == null || projections?.[site.id]?.hidden !== true)).map(site => mapPrimerAnnotation(site, site.id == null ? undefined : projections?.[site.id], context));
}
