import type { Annotation, Annotations, Molecule, MoleculeRecord, PrimerBinding, PrimerCheck, Project, Source, Strategy } from '@molbench/protocol/schema';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';

type ReferenceProject = Pick<Project, 'replayRecipes'> & Partial<Pick<Project, 'primerDesigns'>> & {
  strategy: Pick<Strategy, 'sources' | 'sequences'>;
};
type ReferenceBinding = Pick<PrimerBinding, 'primerId'> | Pick<PrimerCheck, 'primerId' | 'bindings'>;
type ReferenceContext = { kind: 'construction' | 'annotation' | 'binding-record'; sourceId?: Source['id']; sequenceId?: MoleculeRecord['id'];
  collection?: typeof MOLECULE_ANNOTATION_COLLECTIONS[number]; annotationId?: Annotation['id'] | null; annotationKey?: string };
const primerReference = (primerId: number, path: string, context: ReferenceContext) => ({ primerId, path, ...context });

/** Known physical-primer relationships in the current project, not past history states.
 * Saved design footprints retain their bank relationships even after their DNA is deleted.
 * Annotation IDs and opaque metadata are not library-primer references.
 */
export function enumerateCurrentPrimerReferences(project: ReferenceProject) {
  const references: ReturnType<typeof primerReference>[] = [];
  const dnaIds = new Set<unknown>(project.strategy.sequences.map(sequence => sequence.id));
  const add = (primerId: PrimerBinding['primerId'], path: string, context: ReferenceContext = { kind: 'construction' }) => { if (primerId != null) references.push(primerReference(primerId, path, context)); };
  const bindings = (values: ReferenceBinding[] | null | undefined, path: string, context: ReferenceContext = { kind: 'construction' }) => {
    for (const [index, binding] of (values || []).entries()) {
      add(binding.primerId, path + '[' + index + '].primerId', context);
      if ('bindings' in binding) bindings(binding.bindings, path + '[' + index + '].bindings', context);
    }
  };
  const annotations = (values: Annotations | null | undefined, path: string, context: ReferenceContext = { kind: 'construction' }) => {
    for (const [key, annotation] of Object.entries(values || {})) {
      add(annotation.primerId, path + '[' + key + '].primerId', { ...context, annotationId: annotation.id ?? null, annotationKey: key });
      annotations(annotation.oligoFeatures, path + '[' + key + '].oligoFeatures');
    }
  };
  const molecule = (data: Molecule | null | undefined, path: string, context: ReferenceContext = { kind: 'construction' }) => {
    for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) annotations(data?.[collection], path + '.' + collection, { ...context, collection });
  };
  for (const [index, source] of project.strategy.sources.entries()) {
    const path = 'strategy.sources[' + index + ']';
    for (const [edge, input] of (source.input).entries()) {
      if (!dnaIds.has(input.sequence)) add(input.sequence, path + '.input[' + edge + '].sequence', { kind: 'construction', sourceId: source.id });
    }
    for (const field of ['forward_primer', 'reverse_primer'] as const) add(source[field], path + '.' + field, { kind: 'construction', sourceId: source.id });
    for (const [index, fragment] of (source.assembly || []).entries()) {
      if (!dnaIds.has(fragment.sequence)) add(fragment.sequence, path + '.assembly[' + index + '].sequence', { kind: 'construction', sourceId: source.id });
    }
  }
  for (const [index, sequence] of project.strategy.sequences.entries()) {
    const path = 'strategy.sequences[' + index + ']';
    molecule(sequence.molecular_content, path + '.molecular_content', { kind: 'annotation', sequenceId: sequence.id });
    bindings(sequence.primerBindings, path + '.primerBindings', { kind: 'binding-record', sequenceId: sequence.id });
  }
  for (const [index, design] of (project.primerDesigns || []).entries()) {
    const path = 'primerDesigns[' + index + ']';
    for (const [pairIndex, pair] of (design.pairs || []).entries()) {
      add(pair.forwardPrimerId, path + '.pairs[' + pairIndex + '].forwardPrimerId');
      add(pair.reversePrimerId, path + '.pairs[' + pairIndex + '].reversePrimerId');
    }
    for (const primerId of design.primerIds || []) add(primerId, path + '.primerIds');
    bindings(design.bindings, path + '.bindings');
    for (const pair of design.pairChecks || []) for (const primerId of pair.primerIds || []) add(primerId, path + '.pairChecks.primerIds');
  }
  for (const [id, recipe] of Object.entries(project.replayRecipes || {})) {
    for (const primer of recipe.primers) add(primer.id, 'replayRecipes[' + id + '].primers.id');
  }
  return references;
}
