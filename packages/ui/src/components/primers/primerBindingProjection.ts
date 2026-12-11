import { t } from "@molbench/i18n";
import type { Annotation, Annotations, BindingEvidence, BindingCandidate, Duplex } from "@molbench/protocol/schema";
import type { CoordinateContext } from "@molbench/protocol/coordinates";
import type { SequencedMolecule } from "@molbench/utils/sequenceValidation";
import type { PrimerPaint } from "@molbench/core/editor/types";
import { isMappedPrimerColumn } from "@molbench/utils/primerDuplex";
import { applyCanonicalSequenceEdit, transformAnnotationLocation } from '@molbench/utils/canonicalSequenceEdits';
import { toDisplay } from '@molbench/protocol/coordinates';
import { sequenceDataToOve } from '@molbench/utils/coordinates';
import type { annotationToOve } from '@molbench/utils/coordinates';
import { businessError } from '@molbench/protocol/errors';
type NativePaints<Paint extends PrimerPaint> = Record<string, Omit<Paint, "queryAnnotation"> & { queryAnnotation?: ReturnType<typeof annotationToOve> }>;
type DisplayPaint<Paint extends PrimerPaint> = Omit<Paint, "status" | "strand" | "templateLocation" | "columns"> & PrimerPaint;

// The native paint DTO is created only at the final OVE rendering boundary.
export function primerPaintToOve<Paint extends PrimerPaint>(projections: Readonly<Record<string, Paint>>, sequenceData: Pick<SequencedMolecule, "sequence" | "circular">): NativePaints<Paint>;
export function primerPaintToOve<Paint extends PrimerPaint>(projections: Readonly<Record<string, Paint>> | null | undefined, sequenceData: Pick<SequencedMolecule, "sequence" | "circular">): NativePaints<Paint> | null | undefined;
export function primerPaintToOve<Paint extends PrimerPaint>(projections: Readonly<Record<string, Paint>> | null | undefined, sequenceData: Pick<SequencedMolecule, "sequence" | "circular">) {
  if (!projections) return projections;
  return Object.fromEntries(Object.entries(projections).map(([id, projection]) => {
    const { queryAnnotation, ...paint } = projection;
    const nativePrimers = queryAnnotation && sequenceDataToOve({ sequence: sequenceData.sequence, circular: !!sequenceData.circular, primers: [queryAnnotation], extraLines: [] }).primers;
    const nativeQuery = nativePrimers && Object.values(nativePrimers)[0];
    return [id, { ...paint, ...(nativeQuery ? { queryAnnotation: nativeQuery } : {}) }];
  }));
}

const list = (value: Annotations | null | undefined): Annotation[] => Array.isArray(value) ? value : Object.values(value || {});
const direction = (location: NonNullable<Annotation["location"]>) => location.parts[0]?.strand ?? 0;

// A pure display copy. Preserve physical oligo order and all calculated facts;
// only template positions/ranges and displayed strand change under whole-DNA RC.
export function reversePrimerBindingSearch(result: BindingEvidence, context: CoordinateContext): BindingEvidence {
  const { length } = context;
  const copy = structuredClone(result);
  copy.candidates = copy.candidates.map(candidate => {
    const { strand, duplex } = candidate;
    if (strand == null || !duplex) throw businessError("INVALID_PRIMER_BINDINGS");
    return { ...candidate, strand: -strand,
      templateLocation: transformAnnotationLocation(candidate.templateLocation, { kind: 'reverseComplement' }, context),
      duplex: { ...duplex, columns: duplex.columns.map(column => ({ ...column,
        template_position: column.template_position == null ? column.template_position : length - 1 - column.template_position })) } };
  });
  return copy;
}

export function primerBindingView<Paint extends PrimerPaint>(template: SequencedMolecule, primers: readonly Annotation[], reverse = false, primerDisplayProjection?: Readonly<Record<string, Paint>>) {
  const source = structuredClone(template);
  source.primers = structuredClone([...primers]);
  // Known mirrored primer features must not create a second letter track. Other
  // primer_bind features (without a corresponding focused primer) remain intact.
  source.features = list(source.features).filter(feature => !(String(feature.type).toLowerCase() === 'primer_bind' && primers.some(primer => {
    if (feature.id != null && feature.id === primer.id) return true;
    if (JSON.stringify(feature.location) !== JSON.stringify(primer.location) || !feature.location || !primer.location || direction(feature.location) !== direction(primer.location)) return false;
    if (feature.primerId != null && primer.primerId != null) return feature.primerId === primer.primerId;
    return feature.name === primer.name;
  })));
  const sequenceData = reverse ? applyCanonicalSequenceEdit(source, { add: [], update: [], remove: [], kind: 'reverseComplement' }).sequenceData : source;
  const displayedPrimers = list(sequenceData.primers).map((annotation, index) => ({ ...annotation,
    bases: primers[index].bases,
    ...(primers[index].bindingSearch && { bindingSearch: reverse ? reversePrimerBindingSearch(primers[index].bindingSearch, { length: template.sequence.length, circular: !!template.circular }) : structuredClone(primers[index].bindingSearch) }) }));
  sequenceData.primers = displayedPrimers;
  const length = template.sequence.length;
  const paint = primerDisplayProjection && Object.fromEntries(Object.entries(primerDisplayProjection).map(([id, projection]): [string, DisplayPaint<Paint>] => {
    if (!reverse || projection.status !== 'ready') return [id, projection];
    const { strand, templateLocation, columns, ...facts } = projection;
    return [id, { ...facts, status: 'ready', strand: -strand,
      templateLocation: transformAnnotationLocation(templateLocation, { kind: 'reverseComplement' }, { length, circular: !!template.circular }),
      columns: columns.map(column => ({ ...column,
        template_position: column.template_position == null ? column.template_position : length - 1 - column.template_position })) }];
  }));
  return { sequenceData: { ...sequenceData, primers: displayedPrimers, features: list(sequenceData.features) }, primerDisplayProjection: paint, ...(reverse ? { formatAxisLabel: (position: number) => toDisplay({ start: template.sequence.length - position - 1, end: template.sequence.length - position }, { length: template.sequence.length, circular: false }).start } : {}) };
}

export function primerCandidateWindowRanges(candidate: Pick<BindingCandidate, "strand"> & { duplex: Pick<Duplex, "columns"> }, length: number) {
  const columns = candidate.strand === -1 ? [...candidate.duplex.columns].reverse() : candidate.duplex.columns;
  const positioned = columns.filter(isMappedPrimerColumn);
  const first = positioned[0]?.template_position, last = positioned.at(-1)?.template_position;
  if (first === undefined || last === undefined) throw businessError("INVALID_PRIMER_BINDINGS");
  return first <= last ? [{ start: first, end: last + 1 }]
    : [{ start: first, end: length }, { start: 0, end: last + 1 }];
}

// Keep the complete DNA and original response. The temporary annotation points
// at one real candidate; canonical/saved DP columns are never rewritten.
export function primerBindingProjection(template: SequencedMolecule, result: BindingEvidence | null | undefined, candidateIndex: number, primer: string, name = t('ui:primer'), reverse = false) {
  const candidate = result?.candidates?.[candidateIndex];
  if (!result || !candidate?.renderable || !template?.sequence?.length) return null;
  const view = primerBindingView(template, [{ id: 'readonly-computed-primer', name, type: 'primer_bind',
    location: candidate.templateLocation,
    bases: primer, useLinkedOligo: true, bindingSearch: result, bindingCandidateIndex: candidateIndex }], reverse);
  const displayCandidate = view.sequenceData.primers[0].bindingSearch?.candidates[candidateIndex];
  if (!displayCandidate?.duplex) throw businessError("INVALID_PRIMER_BINDINGS");
  return { ...view, windowRanges: primerCandidateWindowRanges({ ...displayCandidate, duplex: displayCandidate.duplex }, template.sequence.length) };
}
