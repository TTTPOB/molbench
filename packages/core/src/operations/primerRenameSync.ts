import type { Annotation, PrimerBinding, MoleculeRecord } from '@molbench/protocol/schema';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import type { NormalizedSequenceData } from '../document/editAdapter.ts';
import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
import { copy } from '../document/shared.ts';
import { normalizeSequenceData, writeInPlaceSequenceData } from '../document/editAdapter.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';

const annotationsOf = (data: NormalizedSequenceData) => MOLECULE_ANNOTATION_COLLECTIONS.flatMap(collection =>
  (Array.isArray(data?.[collection]) ? data[collection] : []).map(annotation => ({ annotation, collection })));

const samePrimer = (record: Pick<Annotation, 'primerId'> | null | undefined, primerId: number) => record?.primerId !== undefined && record.primerId !== null
  && String(record.primerId) === String(primerId);

// Binding records sit on the sequence, not in the annotation collections, and they carry
// their own label. A record whose physical binding is renamed must not keep showing the
// old name, so it is renamed in the same pass.
type BindingRename = { annotationId: string | null; from: PrimerBinding['name'] | null; to: string };
function renameBindingRecords(records: NonNullable<MoleculeRecord['primerBindings']>, primerId: number, name: string, report: BindingRename[]) {
  return records.map(record => {
    let next = record;
    if (record && typeof record === 'object') {
      if (samePrimer(record, primerId) && record.name !== name) {
        report.push({ annotationId: record.annotationId === undefined || record.annotationId === null ? null : String(record.annotationId),
          from: record.name ?? null, to: name });
        next = { ...record, name };
      }
    }
    return next;
  });
}

/**
 * Keep a renamed library primer's label in sync with the records that reference it: the
 * annotations in canonical content and the physical binding records stored on each
 * molecule.
 *
 * Only an explicit `primerId` counts: an inherited or imported binding that merely looks
 * like the same oligo is a different annotation and keeps its own label. The edit is a
 * pure annotation change — each affected node keeps its id, DNA and topology, so the
 * caller can apply it inside the rename transaction and one Undo restores both the bank
 * entry and every label.
 *
 * Returns one entry per affected molecule so the preview and result can name exactly
 * which annotations and binding records changed.
 */
export function syncPrimerRenameAnnotations(project: ValidatedProject, primerId: number, name: string) {
  const renamed = [];
  for (const sequence of project.strategy.sequences) {
    if (sequence.type === 'TemplateSequence') continue;
    const before = projectBaseSequenceData(project, sequence.id);
    const data = normalizeSequenceData(copy(before));
    const report = [];
    for (const { annotation, collection } of annotationsOf(data)) {
      if (!samePrimer(annotation, primerId) || annotation.name === name) continue;
      report.push({ annotationId: String(annotation.id), collection, from: annotation.name ?? null, to: name });
      annotation.name = name;
    }
    const bindings: BindingRename[] = [];
    const primerBindings = renameBindingRecords(sequence.primerBindings, primerId, name, bindings);
    if (!report.length && !bindings.length) continue;
    if (report.length) {
      writeInPlaceSequenceData(project, sequence.id, data, bindings.length ? { primerBindings } : {});
    } else {
      // Only a binding record changed: leave the molecule's content untouched.
      const index = project.strategy.sequences.findIndex(item => item.id === sequence.id);
      project.strategy.sequences[index] = { ...project.strategy.sequences[index], primerBindings: copy(primerBindings) };
    }
    renamed.push({ sequenceId: sequence.id, name: before.name ?? null, annotations: report,
      ...(bindings.length ? { bindings } : {}) });
  }
  return renamed;
}
