import type { Annotation, Annotations, Molecule, Primer, PrimerCheck } from '@molbench/protocol/schema';
import type { SequencedMolecule } from './sequenceValidation.ts';
import { dnaNonEmpty } from './sequenceValidation.ts';
import { businessError } from '@molbench/protocol/errors';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { splitSpan, validateLocation, rangeLength } from './coordinates.ts';

interface ManualPrimerOptions {
  primers?: readonly Primer[];
  baseAnnotation?: Annotation | null;
  baseSequenceData?: SequencedMolecule | null;
}
interface PrimerPreservationOptions extends ManualPrimerOptions {
  events?: readonly { before?: Molecule | null; after?: Molecule | null }[];
  explicitPrimerWindows?: readonly Annotation['id'][];
}
// Template locations are canonical; bases always describe the complete physical oligo.
const singleQualifier = (value: unknown): unknown => Array.isArray(value) && value.length === 1 ? value[0] : undefined;
// The one complete-oligo resolver: an explicit library reference wins; otherwise the
// annotation's own bases, then the GenBank primer_sequence/sg_primer_sequence qualifiers.
export function physicalPrimerSequence(annotation: Readonly<Annotation>, primers: readonly Pick<Primer, 'id' | 'sequence'>[] = []) {
  const own = annotation.bases ?? singleQualifier(annotation.notes?.primer_sequence) ?? singleQualifier(annotation.notes?.sg_primer_sequence);
  const library = referencedPrimer(annotation, primers);
  const sequence = library?.sequence ?? own;
  const conflict = library?.sequence && [annotation.bases, singleQualifier(annotation.notes?.primer_sequence), singleQualifier(annotation.notes?.sg_primer_sequence)]
    .some(value => typeof value === 'string' && value.toUpperCase() !== library.sequence?.toUpperCase());
  return { sequence: typeof sequence === 'string' ? sequence : undefined,
    reason: conflict ? 'PROJECTION_PRIMER_SEQUENCE_CONFLICT' : undefined };
}
// A standard-file export carries each physical oligo as its own bases, so the
// GenBank /primer_sequence written from them reopens as the same complete primer.
export function withPhysicalPrimerSequences<Value extends Annotation>(primers: readonly Value[], library: readonly Pick<Primer, 'id' | 'sequence'>[] = []): Value[] {
  return primers.map(annotation => {
    const { sequence } = physicalPrimerSequence(annotation, library);
    return sequence && referencedPrimer(annotation, library) && annotation.bases !== sequence ? { ...annotation, bases: sequence } : annotation;
  });
}
export function referencedPrimer<Value extends Pick<Primer, 'id'>>(annotation: Pick<Annotation, 'primerId'> & Record<string, unknown> = {}, primers: readonly Value[] = []) {
  // Labels, equal bases and annotation IDs never establish physical-library identity.
  return annotation.primerId == null ? undefined
    : primers.find(primer => primer.id === annotation.primerId);
}
function selectedOligo(data: SequencedMolecule, annotation: Annotation): string {
  const context = { length: data.sequence.length, circular: !!data.circular };
  const location = validateLocation(annotation.location, context);
  return location.parts.map(part => {
    if (!part.span) return '';
    const sequence = splitSpan(part.span, context).map(span => data.sequence.slice(span.start, span.end)).join('');
    return part.strand === -1 ? getReverseComplementSequenceString(sequence) : sequence;
  }).join('').toUpperCase();
}
export function manualPrimerSequence(annotation: Annotation, data: SequencedMolecule, { primers = [], baseAnnotation, baseSequenceData }: ManualPrimerOptions = {}): string {
  const model = referencedPrimer(annotation, primers) || (baseAnnotation && referencedPrimer(baseAnnotation, primers));
  const sequence = (annotation.bases ?? baseAnnotation?.bases ?? model?.sequence
    ?? (baseAnnotation && baseSequenceData ? selectedOligo(baseSequenceData, baseAnnotation) : selectedOligo(data, annotation))).toUpperCase();
  if (!sequence || !dnaNonEmpty.test(sequence)) throw businessError('INVALID_PRIMER_SEQUENCE');
  return sequence;
}
const sameWindow = (a: Pick<Annotation, 'location' | 'primerBindsOn'> | null | undefined, b: Pick<Annotation, 'location' | 'primerBindsOn'> | null | undefined) => JSON.stringify(a?.location) === JSON.stringify(b?.location) && a?.primerBindsOn === b?.primerBindsOn;
const findAnnotation = (data: Molecule | null | undefined, id: Annotation['id']) => (Array.isArray(data?.primers) ? data.primers : Object.values(data?.primers || {})).find(primer => primer.id === id);
// DNA transformations may shift/crop a primer, not redefine its physical oligo.
// Annotation-only steps explicitly moving the window retain strict manual semantics.
type PrimerPreservationInput = { [Key in keyof Annotation]: Key extends 'bases' ? Annotation[Key] | null : Annotation[Key] };
export function preserveExistingPrimer<Input extends PrimerPreservationInput>(annotation: Input, data: SequencedMolecule, { primers = [], baseAnnotation, baseSequenceData, events = [], explicitPrimerWindows = [] }: PrimerPreservationOptions = {}) {
  if (!baseAnnotation || !baseSequenceData) return null;
  const model = referencedPrimer(baseAnnotation, primers);
  if (annotation.primerId !== undefined && model
    && String(annotation.primerId) !== String(model.id)) return null;
  const original = (baseAnnotation.bases ?? model?.sequence ?? selectedOligo(baseSequenceData, baseAnnotation)).toUpperCase();
  if (annotation.bases != null && annotation.bases.toUpperCase() !== original) return null;
  const dnaChanged = data.sequence !== baseSequenceData.sequence;
  const explicitWindow = dnaChanged ? explicitPrimerWindows.includes(annotation.id) || events.some(event => {
    if (!event.before || !event.after || event.before.sequence !== event.after.sequence) return false;
    const before = findAnnotation(event.before, annotation.id), after = findAnnotation(event.after, annotation.id);
    return before && after && !sameWindow(before, after);
  }) : !sameWindow(annotation, baseAnnotation);
  if (explicitWindow) return null;
  // Only an existing explicit reference is preserved. Attaching a library primer that
  // merely looked similar is what the build-written primer_bind qualifier replaced.
  const keepReference = model ? { primerId: model.id } : {};
  return !model && !dnaChanged && JSON.stringify(annotation) === JSON.stringify(baseAnnotation) ? annotation
    : { ...annotation, bases: original, ...keepReference };
}
// Both live checks and historical readers split the frozen oligo, never the current template.
export function manualPrimerSegments({ sequence, location, primerBindsOn }: Pick<PrimerCheck, 'sequence' | 'location' | 'primerBindsOn'>) {
  const span = location?.parts.length === 1 ? location.parts[0].span : undefined;
  if (!span || span.end <= span.start) throw businessError('INVALID_PRIMER_WINDOW');
  const length = span.end - span.start;
  if (typeof sequence !== 'string') throw businessError('INVALID_PRIMER_SEQUENCE');
  if (sequence.length < length) throw businessError('PRIMER_SHORTER_THAN_WINDOW');
  if (primerBindsOn !== '3prime' && primerBindsOn !== '5prime') throw businessError('INVALID_PRIMER_GEOMETRY');
  return { annealingSequence: primerBindsOn === '3prime' ? sequence.slice(-length) : sequence.slice(0, length),
    tail: primerBindsOn === '3prime' ? sequence.slice(0, -length) : '',
    extension3Prime: primerBindsOn === '5prime' ? sequence.slice(length) : '' };
}

export function manualPrimerPartition(annotation: Annotation, data: SequencedMolecule, { primers = [], baseAnnotation, baseSequenceData }: ManualPrimerOptions = {}) {
  const context = { length: data.sequence.length, circular: !!data.circular };
  const location = validateLocation(annotation.location, context);
  if (!annotation.name?.trim() || location.parts.length !== 1 || !location.parts[0].span
    || ![1, -1].includes(location.parts[0].strand) || !rangeLength(location, context)) throw businessError('INVALID_PRIMER_WINDOW');
  const sequence = manualPrimerSequence(annotation, data, { primers, baseAnnotation, baseSequenceData });
  const primerBindsOn = annotation.primerBindsOn ?? '3prime';
  return { name: annotation.name, sequence, location, primerBindsOn, ...manualPrimerSegments({ sequence, location, primerBindsOn }),
    coordinateConvention: 'canonical-location', provenance: 'manual-explicit-window' };
}

// Merge the primers a PCR step projects into the node's own annotations. A
// build-written primer_bind already carries its library id, so the two projections
// are the same binding when the explicit reference and window agree; anything else is
// a separate annotation. Inherited bindings are never given a library id by name.
export function mergePCRPrimerAnnotations<Id extends Annotation['id']>(primers: (Annotation & { id: Id })[] | Record<string, Annotation & { id: Id }> | null | undefined, pcrPrimers: readonly (Annotation & { id: Id })[]): (Annotation & { id: Id | string })[];
export function mergePCRPrimerAnnotations(primers: Annotations | null | undefined, pcrPrimers: readonly Annotation[]): Annotation[];
export function mergePCRPrimerAnnotations(primers: Annotations | null | undefined, pcrPrimers: readonly Annotation[]): Annotation[] {
  const merged = (Array.isArray(primers) ? primers : Object.values(primers || {})).map(primer => ({ ...primer }));
  const sameBinding = (a: Annotation, b: Annotation) => JSON.stringify(a.location) === JSON.stringify(b.location)
    && (typeof a.bases !== 'string' || !b.bases || a.bases.toUpperCase() === b.bases.toUpperCase());
  const usedIds = new Set(merged.map(primer => String(primer.id)));
  for (const [index, primer] of pcrPrimers.entries()) {
    if (merged.some(existing => existing.primerId !== undefined
      && existing.primerId === primer.primerId && sameBinding(existing, primer))) continue;
    let id = primer.id;
    if (usedIds.has(String(id))) id = String(primer.id) + ':pcr:' + index;
    while (usedIds.has(String(id))) id = String(id) + ':pcr';
    merged.push({ ...primer, id }); usedIds.add(String(id));
  }
  return merged;
}
