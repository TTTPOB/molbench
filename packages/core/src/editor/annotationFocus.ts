import { MOLECULE_ANNOTATION_COLLECTIONS, type EditEvent, type Identifier, type Molecule } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { annotationList } from '../document/sequenceDataAnnotations.ts';
import type { AnnotationFocusTarget } from './viewTypes.ts';

/** Keyboard focus and explicit single/batch actions produce one atomic removal. */
export function annotationRemovalEvents(sequenceId: Identifier, targets: readonly AnnotationFocusTarget[]): EditEvent[] {
  const removals = new Map<string, Identifier[]>();
  for (const target of targets) {
    const { collection, id, stored } = target;
    if (!stored || target.sequenceId !== sequenceId) throw businessError('INVALID_ANNOTATIONS');
    const ids = removals.get(collection);
    if (ids) ids.push(id); else removals.set(collection, [id]);
  }
  return [...removals].map(([collection, remove]) => ({ kind: 'annotations', collection, add: [], update: [], remove }));
}

/** The existing visibility and preview contracts accept only IDs. Refuse ambiguous projections. */
export function uniqueAnnotationIds(data: Molecule, targets: readonly Pick<AnnotationFocusTarget, 'collection' | 'id'>[]) {
  const matches = new Map<string, { collection: string; id: Identifier } | null>();
  for (const collection of MOLECULE_ANNOTATION_COLLECTIONS) {
    for (const { id } of annotationList(data[collection] ?? [])) {
      if (id == null) continue;
      const key = String(id);
      matches.set(key, matches.has(key) ? null : { collection, id });
    }
  }
  return targets.map(({ collection, id }) => {
    const match = matches.get(String(id));
    if (!match || match.collection !== collection || match.id !== id) throw businessError('INVALID_ANNOTATIONS');
    return id;
  });
}
