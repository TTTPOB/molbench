import { MOLECULE_ANNOTATION_COLLECTIONS } from '@molbench/protocol/schema';
export { getFeatureTypes, getFeatureToColorMap } from '@teselagen/sequence-utils';

// Display content changes layout and history, never biological analysis inputs.
export const analysisInputKey = (value: unknown) => JSON.stringify(value, (key, child) => key === 'molbench_hidden' ? undefined : child);

const contentHash = (text: string, seed: number) => {
  let hash = seed >>> 0;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
};

export const freshAnnotationId = (used: Set<string>) => {
  let id = crypto.randomUUID();
  while (used.has(id)) id = crypto.randomUUID();
  used.add(id);
  return id;
};

/** Assign missing identities once; every copy of a repeated id gets a new identity. */
export function stableAnnotationIds<T extends object>(data: T) {
  const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
  // Normalize record identities only; malformed inputs remain for the caller's schema reader.
  const entries = MOLECULE_ANNOTATION_COLLECTIONS.flatMap(collection => {
    const value: unknown = Reflect.get(data, collection);
    if (value === null || typeof value !== 'object') return [];
    const items: unknown[] = Object.values(value);
    return items.filter(record).map(annotation => ({ collection, annotation }));
  });
  const counts = new Map<string, number>();
  for (const { annotation } of entries) if (annotation.id != null && annotation.id !== '') {
    const id = String(annotation.id);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const used = new Set([...counts].filter(([, count]) => count === 1).map(([id]) => id));
  const ordinals = new Map<string, number>();
  for (const { collection, annotation } of entries) {
    if (annotation.id != null && annotation.id !== '') {
      if ((counts.get(String(annotation.id)) ?? 0) > 1) annotation.id = freshAnnotationId(used);
      continue;
    }
    const identity = JSON.stringify([collection, annotation.type ?? null, annotation.name ?? null, annotation.location]);
    const ordinal = ordinals.get(identity) ?? 0;
    ordinals.set(identity, ordinal + 1);
    const key = identity + '#' + ordinal;
    const id = 'annotation-' + contentHash(key, 0x811c9dc5) + contentHash(key, 0x9e3779b9);
    annotation.id = used.has(id) ? freshAnnotationId(used) : id;
    used.add(String(annotation.id));
  }
  return data;
}
