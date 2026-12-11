import { isEqual } from 'lodash-es';
import type { Annotation, ExtensionValue, Molecule } from '@molbench/protocol/schema';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import { inputMaps, productAnnotationPositions } from './productIdentity.ts';

type CanonicalObject = { [key: string]: Array<string | CanonicalObject> };
type IdentityContext = Omit<Parameters<typeof productAnnotationPositions>[0], 'before' | 'after' | 'annotation' | 'coordinateMaps'>;
type SequencedMolecule = Molecule & Parameters<typeof inputMaps>[0];

const text = (value: unknown) => String(value).replace(/\s+/g, '');
const values = (value: unknown): Array<string | CanonicalObject> => (Array.isArray(value) ? value : [value]).map(value =>
  value && typeof value === 'object' ? canonical(value) : text(value)).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
function canonical(value: object): CanonicalObject {
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, values(value)]));
}

// Compare scientific annotation content, not parser defaults, annotation IDs or
// qualifier formatting. Qualifier arrays are unordered text values.
function firstQualifierValue(value: ExtensionValue | undefined) {
  if (typeof value === 'string' || Array.isArray(value)) return value[0];
  return value && typeof value === 'object' ? value['0'] : undefined;
}
export function annotationMeaning(annotation: Annotation) {
  const notes = { ...annotation.notes };
  const bases = annotation.bases ?? firstQualifierValue(notes.primer_sequence);
  if (bases && values(notes.primer_sequence ?? bases).every(value => value === text(bases))) delete notes.primer_sequence;
  if (annotation.primerDisplayMode && values(notes.primer_display_mode ?? annotation.primerDisplayMode).every(value => value === annotation.primerDisplayMode)) delete notes.primer_display_mode;
  return { type: annotation.type ?? 'misc_feature', name: annotation.name?.trim() ?? '',
    qualifiers: canonical(notes), ...(bases ? { bases: text(bases).toUpperCase() } : {}) };
}

const entries = (data: Molecule) => MOLECULE_ANNOTATION_COLLECTIONS.flatMap(collection => annotationList(data[collection] ?? []).map(annotation => ({ ...annotation, collection })));
type AnnotationEntry = ReturnType<typeof entries>[number];
const position = (annotation: Pick<Annotation, 'location'>) => ({ location: annotation.location });
const sameMeaning = (a: Annotation, b: Annotation) => isEqual(annotationMeaning(a), annotationMeaning(b));
function matcher(before: SequencedMolecule, after: SequencedMolecule, context: IdentityContext) {
  const coordinateMaps = new Map(context.inputs.map(input => [input.id,
    before.sequence.toUpperCase() === after.sequence.toUpperCase() ? [] : inputMaps(input.before, input.after)]));
  return (annotation: AnnotationEntry, available: AnnotationEntry[], meaning = true) => {
    const positions = productAnnotationPositions({ ...context, before, after, annotation, coordinateMaps });
    return positions.length > 0 && positions.every(expected => available.some(candidate =>
      (!meaning || sameMeaning(annotation, candidate)) && isEqual(expected, position(candidate))));
  };
}
const report = (annotations: AnnotationEntry[]) => ({ count: annotations.length, ids: annotations.map(a => String(a.id)),
  names: annotations.map(a => a.name || null), types: annotations.map(a => a.type ?? 'misc_feature') });

// The original recipe on its old inputs is the annotation baseline. An absent
// baseline annotation is a user deletion; a changed/new current annotation is a
// local edit. Neither ids nor ordinary algorithm inheritance differences are loss.
export function recomputeAnnotationImpact({ before, baseline, after, original, baselineSource, source, inputs }: IdentityContext & {
  before: SequencedMolecule; baseline: SequencedMolecule; after: SequencedMolecule; baselineSource: IdentityContext['source'];
}) {
  const current = entries(before), inherited = entries(baseline), next = entries(after);
  const oldContext = { original, source: baselineSource, inputs: inputs.map(input => ({ ...input, after: input.before })) };
  const toBaseline = matcher(before, baseline, oldContext);
  const toNext = matcher(before, after, { original, source, inputs });
  const baselineToNext = matcher(baseline, after, { original: baselineSource, source, inputs });
  const baselineToCurrent = matcher(baseline, before, { original: baselineSource, source: original,
    inputs: inputs.map(input => ({ ...input, after: input.before })) });
  const remainingBaseline = [...inherited], remainingNext = [...next];
  const edited: AnnotationEntry[] = [], lost: AnnotationEntry[] = [];
  for (const annotation of current) {
    const baselineIndex = remainingBaseline.findIndex(candidate => toBaseline(annotation, [candidate]));
    if (baselineIndex < 0) edited.push(annotation); else remainingBaseline.splice(baselineIndex, 1);
    const nextIndex = remainingNext.findIndex(candidate => toNext(annotation, [candidate]));
    if (nextIndex < 0) lost.push(annotation); else remainingNext.splice(nextIndex, 1);
  }
  const overwritten = edited.filter(annotation => lost.includes(annotation));
  const unpairedEdits = [...edited];
  const restored = remainingBaseline.filter(annotation => {
    // An edited label/type/qualifier at the same position, or a moved annotation,
    // is one replacement, not a second restoration of the original annotation.
    const editIndex = unpairedEdits.findIndex(candidate => baselineToCurrent(annotation, [candidate], false) || sameMeaning(annotation, candidate));
    if (editIndex >= 0) { unpairedEdits.splice(editIndex, 1); return false; }
    const nextIndex = remainingNext.findIndex(candidate => baselineToNext(annotation, [candidate]));
    if (nextIndex < 0) return false;
    remainingNext.splice(nextIndex, 1);
    return true;
  });
  return { overwritten: report(overwritten), restored: report(restored) };
}
