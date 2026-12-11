import type { Identifier } from '@molbench/protocol/schema';

// Keep the anchor stable while extending a range, and export in displayed row order.
export function selectPrimerRows<Key extends Identifier>(
  keys: readonly Key[], selected: readonly Key[], anchor: Key | null | undefined, target: Key,
  { shiftKey, ctrlKey, metaKey }: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean } = {},
) {
  const additive = ctrlKey || metaKey;
  if (shiftKey && anchor != null && keys.includes(anchor)) {
    const [from, to] = [keys.indexOf(anchor), keys.indexOf(target)].sort((a, b) => a - b);
    const range = keys.slice(from, to + 1);
    return { selected: additive ? [...new Set([...selected, ...range])] : range, anchor };
  }
  return { selected: additive ? (selected.includes(target) ? selected.filter(key => key !== target) : [...selected, target]) : [target], anchor: target };
}
