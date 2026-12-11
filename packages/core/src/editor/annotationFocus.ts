import type { EditEvent } from '@molbench/protocol/schema';
import type { AnnotationFocus } from './viewTypes.ts';

/** Remove authored annotations only; a computed focus never becomes a DNA edit. */
export function focusedAnnotationEvents(focus: AnnotationFocus): EditEvent[] {
  const removals = new Map<string, (number | string)[]>();
  for (const { collection, id, stored } of focus.items) {
    if (!collection || !stored) continue;
    const ids = removals.get(collection);
    if (ids) ids.push(id); else removals.set(collection, [id]);
  }
  return [...removals].map(([collection, remove]) => ({ kind: 'annotations', collection, add: [], update: [], remove }));
}
