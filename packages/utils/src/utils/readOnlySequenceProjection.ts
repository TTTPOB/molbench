import type { Annotation, Location, LocationPart, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { TranslationBase } from './translation.ts';
import type { SequencedMolecule } from './sequenceValidation.ts';
import { expandOrContractRangeByLength } from '@molbench/utils/coordinates';
import { getAminoAcidDataForEachBaseOfDna, parseCodonStart, cdsTranslationPolicy } from './translation.ts';
import { annotationFromOve, sequenceDataToOve, normalizeLocation } from './coordinates.ts';
import { applyCanonicalSequenceEdit, transformAnnotationLocation, changeLocationTopology, reverseComplementLocation, reverseComplementSpan } from './canonicalSequenceEdits.ts';

const annotations = <A>(value: A[] | Record<string, A> | null | undefined): A[] => Array.isArray(value) ? value : Object.values(value || {});
const directed = (annotation: Annotation): annotation is Annotation & { location: Location } => {
  const location = annotation.location;
  if (!location || !location.parts.length) return false;
  const strand = location.parts[0].strand;
  return (strand === 1 || strand === -1) && location.parts.every(part => part.strand === strand);
};

// Codons can cross exon jumps that have no single genomic Span. Group the mature
// per-base facts in coding order, joining only physically adjacent codon bases.
function originalCodonLocations(aminoAcids: readonly TranslationBase[], strand: number, context: CoordinateContext) {
  const groups = new Map<number, (Pick<TranslationBase, 'sequenceIndex'> & { positionInCodon: number })[]>();
  for (const sliver of aminoAcids) {
    const { aminoAcidIndex, positionInCodon, sequenceIndex } = sliver;
    if (aminoAcidIndex === null || positionInCodon === null) continue;
    const base = { sequenceIndex, positionInCodon }, group = groups.get(aminoAcidIndex);
    if (group) group.push(base);
    else groups.set(aminoAcidIndex, [base]);
  }
  return new Map([...groups].map(([index, bases]) => {
    const parts: (LocationPart & { span: Span })[] = [];
    let previous: { position: number; span: Span } | undefined;
    for (const { sequenceIndex: position } of bases.sort((a, b) => a.positionInCodon - b.positionInCodon)) {
      const adjacent = previous && (context.circular
        ? (position - previous.position + context.length) % context.length === (strand === 1 ? 1 : context.length - 1)
        : position - previous.position === strand);
      if (previous && adjacent) {
        const { span } = previous, size = span.end - span.start;
        if (strand === 1) span.end += 1;
        else { span.start = position; span.end = position + size + 1; }
      } else {
        const span = { start: position, end: position + 1 };
        parts.push({ span, strand });
        previous = { position, span };
      }
      previous.position = position;
    }
    return [index, normalizeLocation({ operator: 'join', parts }, context)] as const;
  }));
}

/** Return only a canonical molecule. Translation analysis never enters document content. */
export function projectSequenceWindow(template: SequencedMolecule, span: Span, { strand = 1 }: { strand?: number } = {}) {
  let projected = applyCanonicalSequenceEdit(template, { add: [], update: [], remove: [], kind: 'extract', span }).sequenceData;
  if (projected.circular) projected = applyCanonicalSequenceEdit(projected, { add: [], update: [], remove: [], kind: 'topology', circular: false }).sequenceData;
  if (strand === -1) projected = applyCanonicalSequenceEdit(projected, { add: [], update: [], remove: [], kind: 'reverseComplement' }).sequenceData;
  return projected;
}

/** Derive local slivers from full-template codons, retaining phase at clipped edges. */
export function translateSequenceWindow(template: SequencedMolecule, span: Span, { strand = 1 }: { strand?: number } = {}) {
  const source = template, length = source.sequence.length;
  const context = { length, circular: !!source.circular };
  const windowLength = span.end - span.start;
  const localContext = { length: windowLength, circular: false };
  const clip = (location: Location) => {
    const projected = transformAnnotationLocation(location, { kind: 'extract', span }, context);
    return projected && context.circular && windowLength === length
      ? changeLocationTopology(projected, false, { length: windowLength, circular: true }) : projected;
  };
  const candidates = annotations(source.translations).filter(directed);
  const cdsIds = new Set(annotations(source.features).flatMap((feature, index) => feature.type === 'CDS' && directed(feature) ? [feature.id ?? 'readonly-feature-' + index] : []));
  for (const [index, feature] of annotations(source.features).entries()) {
    if (feature.type === 'CDS' && directed(feature) && !candidates.some(item => item.id === feature.id)) {
      candidates.push({ ...feature, id: feature.id ?? 'readonly-feature-' + index });
    }
  }
  // Mature translation accepts OVE geometry only at this explicit library boundary.
  const ove = sequenceDataToOve({ sequence: source.sequence, circular: source.circular, translations: candidates, extraLines: [] });
  const translations = annotations(ove.translations).flatMap((translation, index) => {
    translation.id ??= 'readonly-translation-' + index;
    const codonStartValues = translation.notes?.codon_start;
    const firstCodonStart: unknown = Array.isArray(codonStartValues) ? codonStartValues[0] : codonStartValues;
    const cds = cdsIds.has(translation.id) ? cdsTranslationPolicy(translation) : undefined;
    if (cds && !cds.supported) return [];
    const codonStart = cds ? cds.codonStart : parseCodonStart(firstCodonStart);
    if (codonStart === null || codonStart < 1 || codonStart > 3) return [];
    const forward = translation.strand === 1;
    const range: NonNullable<Parameters<typeof getAminoAcidDataForEachBaseOfDna>[2]> & { forward: boolean } = {
      ...(translation.locations?.length ? translation : expandOrContractRangeByLength(translation, -(codonStart - 1), forward, length)), forward,
    };
    const aminoAcids = getAminoAcidDataForEachBaseOfDna(source.sequence, range.forward, range, false, cds);
    const originalLocations = originalCodonLocations(aminoAcids, range.forward ? 1 : -1, context);
    const annotation = annotationFromOve({ ...range, notes: { ...range.notes, codon_start: ['1'] } }, context);
    let location = clip(annotation.location);
    if (!location) return [];
    // Visit coding/envelope slivers, not every plasmid base once for every CDS.
    const clippedCodons = new Map([...originalLocations].map(([index, location]) => [index, clip(location)] as const));
    const slivers = aminoAcids.flatMap(sliver => {
      const local = (sliver.sequenceIndex - span.start + length) % length;
      if (local >= windowLength) return [];
      const { codonRange, ...metadata } = sliver;
      const originalCodonLocation = sliver.aminoAcidIndex === null ? null : originalLocations.get(sliver.aminoAcidIndex) ?? null;
      const clipped = sliver.aminoAcidIndex === null ? undefined : clippedCodons.get(sliver.aminoAcidIndex);
      const codonSpan = clipped?.parts.find(piece => piece.span && piece.span.start <= local && local < piece.span.end)?.span ?? null;
      return [{ ...metadata, sequenceIndex: local, codonSpan, originalCodonLocation, originalCodonContext: context }];
    }).sort((a, b) => a.sequenceIndex - b.sequenceIndex);
    if (strand === -1) {
      location = reverseComplementLocation(location, localContext);
      slivers.reverse();
      for (const sliver of slivers) {
        sliver.sequenceIndex = windowLength - sliver.sequenceIndex - 1;
        if (sliver.codonSpan) sliver.codonSpan = reverseComplementSpan(sliver.codonSpan, localContext);
      }
    }
    return [{ ...annotation, location, translationType: 'CDS Feature', aminoAcids: slivers }];
  });
  return { coordinateContext: localContext, translations };
}
