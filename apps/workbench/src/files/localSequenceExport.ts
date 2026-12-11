import { fragmentGeometry, type FragmentSelection } from '@molbench/protocol/fragmentSelection';
import { reverseComplementFragment } from '@molbench/core/editor/fragmentSelection';
import { CoreError } from '@molbench/core/document/shared';
import { t } from '@molbench/i18n';
import { splitSpan, validateSpan, rangeLength } from '@molbench/protocol/coordinates';
import { reverseComplementSpan } from '@molbench/utils/canonicalSequenceEdits';
import type { Annotation, Annotations, Span, Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { PrimerPaint } from '@molbench/core/editor/types';
import { businessError } from '@molbench/protocol/errors';
import { primerSequenceFromColumns } from '@molbench/utils/primerDuplex';
import { primerBindingView, primerCandidateWindowRanges } from '@molbench/ui/components/primers/primerBindingProjection';

const list = (value: Annotations | null | undefined): Annotation[] => Array.isArray(value) ? value : Object.values(value || {});
const intersects = (location: Location | null | undefined, span: Span, context: CoordinateContext) => {
  if (!location) throw businessError("INVALID_PRIMER_BINDINGS");
  return location.parts.some(part => part.span && splitSpan(part.span, context).some(a => splitSpan(span, context).some(b => a.start < b.end && b.start < a.end)));
};

// One complete native template view. The original requested selection remains
// explicit/highlighted; intersecting site structures may add native context rows.
export function localSequenceExportProjection<Paint extends PrimerPaint>(template: SequencedMolecule, span: Span, strand = 1, primerDisplayProjection?: Readonly<Record<string, Paint>>,fragment?:FragmentSelection) {
  const length = template.sequence.length;
  const context = { length, circular: !!template.circular };
  validateSpan(span, context);
  if (![1, -1].includes(strand)) throw new CoreError('EXPORT_RANGE_INVALID', t('collab:business.EXPORT_RANGE_INVALID'));
  const queryPrimers = Object.values(primerDisplayProjection || {}).flatMap(projection => {
    if (!projection.queryAnnotation) return [];
    const { onQueryLocate, ...annotation } = projection.queryAnnotation;
    return [annotation];
  });
  const originals = [...list(template.primers), ...queryPrimers].filter(primer => {
    const projection = primerDisplayProjection?.[String(primer.id)];
    // Include hidden sites only while removing their mirrored primer_bind features.
    if (projection?.hidden) return true;
    return intersects(projection?.status === 'ready' ? projection.templateLocation : primer.location, span, context);
  });
  const included = new Set(originals.map(annotation => annotation.id));
  const selectedPaint = primerDisplayProjection && Object.fromEntries(Object.entries(primerDisplayProjection).filter(([id, projection]) => !projection.queryAnnotation || included.has(id)));
  const view = primerBindingView(template, originals, strand === -1, selectedPaint);
  const projectedFragment=fragment?(strand===-1?reverseComplementFragment(fragment,context):fragment):undefined;
  const selectedSpan = projectedFragment?fragmentGeometry(projectedFragment,context).union:strand === -1 ? reverseComplementSpan(span, context) : span;
  const selection = { operator: 'join', parts: [{ span: selectedSpan, strand: 0 }] };
  const windowRanges = splitSpan(selectedSpan, context);
  let originStart = selectedSpan.end > length ? selectedSpan.start : null;
  const visible = view.sequenceData.primers.map((annotation, index) => ({ annotation, original: originals[index] }))
    .filter(({ original }) => !primerDisplayProjection?.[String(original.id)]?.hidden);
  view.sequenceData.primers = visible.map(({ annotation }) => annotation);
  const completeOligos = visible.map(({ annotation, original }) => {
    const search = annotation.bindingSearch;
    const candidate = annotation.bindingCandidateIndex == null ? undefined : search?.candidates[annotation.bindingCandidateIndex];
    const projection = view.primerDisplayProjection?.[String(annotation.id)];
    const fresh = search && !search.stale && candidate?.renderable && candidate.duplex?.columns?.length
      && (!projection || projection.status === 'ready' && projection.provenance === 'saved-computed');
    const savedCandidate = fresh && candidate?.duplex ? { ...candidate, duplex: candidate.duplex } : null;
    const windowCandidate = projection?.status === 'ready' ? { strand: projection.strand, duplex: { columns: projection.columns } } : savedCandidate;
    if (windowCandidate) {
      const candidateRanges = primerCandidateWindowRanges(windowCandidate, length);
      windowRanges.push(...candidateRanges);
      if (candidateRanges.length > 1 && rangeLength(span, context) !== length) originStart = Math.min(originStart ?? length, candidateRanges[0].start);
    }
    if (!original.location || !annotation.location) throw businessError("INVALID_PRIMER_BINDINGS");
    return { id: annotation.id, name: annotation.name, bases: projection?.status === 'ready' ? primerSequenceFromColumns(projection.columns, projection.physicalSequence ?? original.bases) : original.bases || original.bindingSearch?.primer || '',
      originalStrand: original.location.parts[0]?.strand ?? 0, strand: annotation.location.parts[0]?.strand ?? 0,
      candidate: savedCandidate, projection, stale: !!search && !fresh };
  });
  // Order the native row union around the displayed requested start, so a
  // circular window remains tail→head even when a terminal fray adds a row.
  const orderedRanges = template.circular && originStart !== null
    ? [{ start: originStart, end: length }, { start: 0, end: originStart }].flatMap(order => windowRanges.map(part => ({ start: Math.max(order.start, part.start), end: Math.min(order.end, part.end) })).filter(part => part.start < part.end).sort((a, b) => a.start - b.start))
    : [...windowRanges].sort((a, b) => a.start - b.start);
  return { ...view, windowRanges: orderedRanges, selection, fragment:projectedFragment, selectedLength: rangeLength(span, context), completeOligos,
    width: Math.ceil(Math.max(960, ...completeOligos.map(primer => Math.max(primer.candidate?.duplex.columns.length || 0, primer.bases.length) * 12 + 180))) };
}
