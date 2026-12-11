import type { Annotation, PrimerBinding } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectEnvelope.ts';
import { requireCore } from './shared.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { enumerateCurrentPrimerReferences } from './primerReferences.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';
import { writeInPlaceSequenceData } from './editAdapter.ts';

type PrimerReference = ReturnType<typeof enumerateCurrentPrimerReferences>[number];
type AffectedMolecule = { sequenceId: ReturnType<typeof projectBaseSequenceData>['id']; name: string;
  annotations: Pick<PrimerReference, 'annotationId' | 'annotationKey' | 'collection' | 'primerId'>[]; bindingRecordCount: number };

/** Pure impact report shared by previews, UI confirmation and future CLI dry runs. */
export function computePrimerDeletionImpact(project: ValidatedProject, primerIds: Iterable<number>) {
  const selected = new Set(primerIds), blockedUses: PrimerReference[] = [];
  const molecules = new Map<PrimerReference['sequenceId'], AffectedMolecule>();
  const references = enumerateCurrentPrimerReferences(project).filter(reference => selected.has(reference.primerId));
  for (const reference of references) {
    if (reference.kind === 'construction') { blockedUses.push(reference); continue; }
    let molecule = molecules.get(reference.sequenceId);
    if (!molecule) {
      const data = projectBaseSequenceData(project, reference.sequenceId);
      molecule = { sequenceId: data.id, name: data.name ?? String(reference.sequenceId), annotations: [], bindingRecordCount: 0 };
      molecules.set(reference.sequenceId, molecule);
    }
    if (reference.kind === 'annotation') {
      const duplicate = molecule.annotations.some(annotation => annotation.collection === reference.collection
        && (reference.annotationId !== null ? annotation.annotationId === reference.annotationId : annotation.annotationKey === reference.annotationKey));
      if (!duplicate) molecule.annotations.push({ annotationId: reference.annotationId, annotationKey: reference.annotationKey, collection: reference.collection, primerId: reference.primerId });
    }
    else molecule.bindingRecordCount += 1;
  }
  const affected = [...molecules.values()];
  return { primerIds: [...selected], bindingAnnotationCount: affected.reduce((sum, molecule) => sum + molecule.annotations.length, 0),
    moleculeCount: affected.length, molecules: affected, blockedUses };
}

/** Apply the already-reported cascade to the editable candidate, never the input project. */
export function removePrimerBindingAnnotations(project: ValidatedProject, impact: ReturnType<typeof computePrimerDeletionImpact>) {
  const ids = new Set<unknown>(impact.primerIds);
  const removeBindings = (values: PrimerBinding[] | null | undefined) => (values || []).filter(binding => !ids.has(binding.primerId));
  for (const molecule of impact.molecules) {
    const data = structuredClone(projectBaseSequenceData(project, molecule.sequenceId));
    for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
      const annotations = data[collection];
      if (!annotations) continue;
      const keep = (annotation: Annotation) => !ids.has(annotation.primerId);
      data[collection] = Array.isArray(annotations) ? annotations.filter(keep)
        : Object.fromEntries(Object.entries(annotations).filter(([, annotation]) => keep(annotation)));
    }
    const record = project.strategy.sequences.find(sequence => sequence.id === molecule.sequenceId);
    requireCore(record, 'DNA_NOT_FOUND', 'The target molecule is missing');
    writeInPlaceSequenceData(project, molecule.sequenceId, data,
      record.primerBindings ? { primerBindings: removeBindings(record.primerBindings) } : {});
  }
  return project;
}
