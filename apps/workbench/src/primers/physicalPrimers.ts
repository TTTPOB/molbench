import { physicalPrimerSequence } from '@molbench/utils/manualPrimer';
import type { Primer, Annotation } from '@molbench/protocol/schema';

const list = <Value extends Annotation>(value: Value[] | Record<string, Value> | null | undefined): Value[] => Array.isArray(value) ? value : Object.values(value || {});
const single = (value: unknown): unknown => Array.isArray(value) && value.length === 1 ? value[0] : undefined;

// Physical identity is document-local. Neither a name nor equal bases establish identity.
export function physicalPrimerKey(annotation: Readonly<Annotation>) {
  const ref = annotation.snapgenePrimerRef ?? single(annotation.notes?.sg_primer_ref);
  if (typeof ref === 'string') return `sg:${ref}`;
  if (annotation.primerId !== undefined) return `primer:${annotation.primerId}`;
  return `annotation:${annotation.id}`;
}
function physicalPrimerRow<Value extends Annotation>(annotation: Readonly<Value>, key: ReturnType<typeof physicalPrimerKey>, primers: readonly Primer[]) {
  const { sequence: full, reason } = physicalPrimerSequence(annotation, primers);
  return { key, reason, name: annotation.name || '', full5to3Sequence: typeof full === 'string' ? full.toUpperCase() : '',
    annotationIds: new Array<Value['id']>(), visible: true, notes: annotation.notes || {},
    // Provenance for the annotation list filter: a binding this project linked to a
    // library primer, versus an inherited or imported one that only has a label.
    linked: false, libraryPrimerIds: new Array<NonNullable<Annotation['primerId']>>(), hiddenCount: 0 };
}
export function physicalPrimerRows<Value extends Annotation = Annotation>(sequenceData?: { primers?: Value[] | Record<string, Value> | null } | null, primers: readonly Primer[] = []) {
  const rows = new Map<string, ReturnType<typeof physicalPrimerRow<Value>>>();
  for (const annotation of list(sequenceData?.primers)) {
    const key = physicalPrimerKey(annotation);
    let row = rows.get(key);
    if (!row) {
      row = physicalPrimerRow(annotation, key, primers);
      rows.set(key, row);
    }
    row.reason ??= physicalPrimerSequence(annotation, primers).reason;
    row.annotationIds.push(annotation.id);
    if (annotation.primerId !== undefined && annotation.primerId !== null) {
      row.linked = true;
      if (!row.libraryPrimerIds.some(id => String(id) === String(annotation.primerId))) row.libraryPrimerIds.push(annotation.primerId);
    }
    if (annotation.molbench_hidden === true) { row.hiddenCount += 1; row.visible = false; }
  }
  return [...rows.values()].map(row => ({ ...row, partiallyHidden: row.hiddenCount > 0 && row.hiddenCount < row.annotationIds.length }));
}
