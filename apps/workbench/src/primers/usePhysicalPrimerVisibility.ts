import React from 'react';
import type { Primer, Annotation } from '@molbench/protocol/schema';
import { physicalPrimerRows } from './physicalPrimers.ts';

// Group controls project content; no group choice or individual visibility map is retained.
type PhysicalRows<Value extends Annotation> = ReturnType<typeof physicalPrimerRows<Value>>;
export interface PhysicalPrimerVisibilityInput<Value extends Annotation> {
  primers?: readonly Primer[];
  sequenceData?: Parameters<typeof physicalPrimerRows<Value>>[0];
  setAnnotationsHidden: (ids: PhysicalRows<Value>[number]['annotationIds'], hidden: boolean) => unknown;
}
export default function usePhysicalPrimerVisibility<Value extends Annotation = Annotation>({ sequenceData, primers, setAnnotationsHidden }: PhysicalPrimerVisibilityInput<Value>) {
  const rows = React.useMemo(() => physicalPrimerRows(sequenceData, primers), [sequenceData, primers]);
  const setVisible = React.useCallback((keys: readonly PhysicalRows<Value>[number]['key'][], visible: boolean) => {
    const ids = rows.filter(row => keys.includes(row.key)).flatMap(row => row.annotationIds);
    if (ids.length) return setAnnotationsHidden(ids, !visible);
  }, [rows, setAnnotationsHidden]);
  return React.useMemo(() => ({ rows, setVisible, setAnnotationsHidden, hideAnnotation: (id: PhysicalRows<Value>[number]['annotationIds'][number]) => {
    const row = rows.find(item => item.annotationIds.some(value => String(value) === String(id)));
    if (row) return setAnnotationsHidden(row.annotationIds, true);
  } }), [rows, setVisible, setAnnotationsHidden]);
}
