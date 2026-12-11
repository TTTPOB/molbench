import type { Annotations, BindingEvidence, Molecule, PrimerBinding, PrimerCheck } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectEnvelope.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { enumerateCurrentPrimerReferences } from './primerReferences.ts';

type BindingRead = Pick<PrimerBinding, 'primerId' | 'templateBasis' | 'oligoFeatures'> & Partial<Pick<PrimerCheck, 'bindingSearch'>>;

/** Copy executable/provenance ancestry; remap only defined model relationships.
 * Local annotation IDs, attachment byte IDs, coordinates and opaque JSON stay exact.
 */
export function remapCopiedBranch(project: ValidatedProject, rootId: number) {
  const strategy = project.strategy, ids = new Set([rootId]);
  const sourcesById = new Map<unknown, ValidatedProject['strategy']['sources'][number]>(strategy.sources.map(source => [source.id, source]));
  for (const id of ids) {
    const source = sourcesById.get(id);
    for (const edge of [...(source?.input || []), ...(source?.assembly || [])]) {
      const parent = sourcesById.get(edge.sequence);
      if (parent) ids.add(parent.id);
    }
    for (const basis of project.replayRecipes?.[id]?.basisSequenceIds || []) ids.add(basis);
    const keepBaseline = (project.keepInputBaselines || []).find(baseline => baseline.sequenceId === id);
    if (keepBaseline && !keepBaseline.basisHistoryId) {
      for (const basis of keepBaseline.basisSequenceIds || []) ids.add(basis);
    }
  }
  const sources = [...ids].map(id => sourcesById.get(id)).filter((source): source is NonNullable<typeof source> => Boolean(source));
  const sequences = [...ids].map(id => strategy.sequences.find(sequence => sequence.id === id)).filter((sequence): sequence is NonNullable<typeof sequence> => Boolean(sequence));
  const replayRecipes = Object.fromEntries(Object.entries(project.replayRecipes || {}).filter(([id]) => ids.has(Number(id))));
  const view = { strategy: { sources, sequences, primers: strategy.primers }, replayRecipes };
  const primerIds = new Set(enumerateCurrentPrimerReferences(view).map(reference => reference.primerId));
  for (const source of sources) for (const mapping of source.project_reference?.carried_primers ?? []) primerIds.add(mapping.local_primer_id);
  for (const baseline of project.keepInputBaselines || []) {
    if (baseline.sequenceId != null && ids.has(baseline.sequenceId) && !baseline.basisHistoryId) {
      for (const primerId of baseline.basisPrimerIds || []) primerIds.add(primerId);
    }
  }
  const primers = strategy.primers.filter(primer => primerIds.has(primer.id));
  const selectedIds = [...sources, ...sequences, ...primers].map(record => record.id);
  const shift = Math.max(0, ...strategy.sources.map(source => source.id), ...strategy.sequences.map(sequence => sequence.id), ...strategy.primers.map(primer => primer.id)) + 1 - Math.min(...selectedIds);
  const idMap = new Map<unknown, number>(selectedIds.map(id => [id, id + shift]));
  const remap = <Id>(id: Id) => idMap.get(id) ?? id;
  const fields = (object: Record<string, unknown> | null | undefined, keys: readonly string[]) => {
    if (object) for (const key of keys) if (object[key] != null) object[key] = remap(object[key]);
  };
  const search = (value: BindingEvidence | null | undefined) => {
    fields(value, ['template_sequence_id']);
    fields(value?.templateBasis, ['sequenceId']);
  };
  const remapBinding = (binding: BindingRead) => {
    fields(binding, ['primerId', 'templateId', 'template_sequence_id', 'sourceId']);
    fields(binding.templateBasis, ['sequenceId']);
    search(binding.bindingSearch);
    annotations(binding.oligoFeatures);
  };
  const bindings = (values: readonly BindingRead[] | null | undefined) => {
    for (const binding of values || []) remapBinding(binding);
  };
  const annotations = (collection: Annotations | null | undefined) => {
    for (const annotation of Object.values(collection || {})) {
      fields(annotation, ['primerId']);
      search(annotation.bindingSearch);
      annotations(annotation.oligoFeatures);
    }
  };
  const molecule = (data: Molecule | null | undefined) => {
    if (!data) return;
    fields(data, ['id']);
    for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) annotations(data[collection]);
  };
  const source = (value: ValidatedProject['strategy']['sources'][number]) => {
    fields(value, ['id', 'forward_primer', 'reverse_primer']);
    for (const edge of [...(value.input || []), ...(value.assembly || [])]) fields(edge, ['sequence']);
    if (value.provenance?.parents) value.provenance.parents = value.provenance.parents.map(remap);
    for (const mapping of value.project_reference?.carried_primers ?? []) fields(mapping, ['local_primer_id']);
  };
  const ref = (value: Record<string, unknown>) => fields(value, ['sequenceId', 'sequence_id']);
  const copiedSources = structuredClone(sources);
  copiedSources.forEach(source);
  const copiedSequences = structuredClone(sequences);
  for (const sequence of copiedSequences) {
    fields(sequence, ['id']); molecule(sequence.molecular_content); bindings(sequence.primerBindings);
  }
  const copiedPrimers = structuredClone(primers);
  for (const primer of copiedPrimers) {
    fields(primer, ['id']); annotations(primer.oligoFeatures); search(primer.bindingSearch); bindings(primer.bindings);
  }
  const membership: ReadonlySet<unknown> = ids;
  const files = structuredClone((strategy.files).filter(file => membership.has(file.sequenceId ?? file.sequence_id)));
  const attachmentRefs = structuredClone((project.attachmentRefs || []).filter(value => membership.has(value.sequenceId ?? value.sequence_id)));
  files.forEach(ref); attachmentRefs.forEach(ref);
  const recipes: NonNullable<ValidatedProject['replayRecipes']> = {};
  for (const [id, original] of Object.entries(replayRecipes)) {
    const recipe = structuredClone(original);
    recipe.inputIds = recipe.inputIds.map(remap); recipe.sequenceIds = recipe.sequenceIds.map(remap);
    recipe.basisSequenceIds = recipe.basisHistoryId
      ? structuredClone(original.basisSequenceIds.length ? original.basisSequenceIds : original.sequenceIds)
      : recipe.basisSequenceIds.map(remap);
    for (const primer of recipe.primers) { fields(primer, ['id']); search(primer.bindingSearch); bindings(primer.bindings); }
    fields(recipe.sourceParameters, ['forward_primer', 'reverse_primer']);
    recipes[remap(Number(id))] = recipe;
  }
  // Mirror replayRecipes: a history-backed baseline stays anchored to the same shared
  // history entry (where the original un-remapped IDs live), while an ID-only baseline
  // remaps onto the copied branch's superseded nodes and primers.
  const copiedBaselines = (project.keepInputBaselines || []).filter(baseline => membership.has(baseline.sequenceId)).map(baseline => baseline.basisHistoryId
    ? {
        sequenceId: remap(baseline.sequenceId) ?? baseline.sequenceId,
        basisHistoryId: baseline.basisHistoryId,
        basisSequenceIds: [...(baseline.basisSequenceIds || [])],
        basisPrimerIds: [...(baseline.basisPrimerIds || [])],
      }
    : {
        sequenceId: remap(baseline.sequenceId) ?? baseline.sequenceId,
        basisHistoryId: '',
        basisSequenceIds: (baseline.basisSequenceIds || []).filter(id => membership.has(id)).map(remap),
        basisPrimerIds: (baseline.basisPrimerIds || []).map(remap),
      });
  return { sources: copiedSources, sequences: copiedSequences, primers: copiedPrimers, files,
    attachmentRefs, replayRecipes: recipes, keepInputBaselines: copiedBaselines, copiedSequenceId: remap(rootId) };
}
