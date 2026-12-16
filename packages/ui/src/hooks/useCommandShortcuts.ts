import React from 'react';
import useLatestCallback from './useLatestCallback';

type ShortcutBinding = { readonly id: string; readonly combos: readonly string[] };
type CommandListener = (event: KeyboardEvent) => void;

// All command consumers share one document keydown listener.
const listeners = new Map<CommandListener, (event: KeyboardEvent) => ShortcutBinding[]>();

// Inspect the same mounted scopes without dispatching a synthetic command.
export function availableCommandIds(event: KeyboardEvent) {
  return new Set([...listeners.values()].flatMap(read => read(event).map(binding => binding.id)));
}
const dispatch = (event: KeyboardEvent) => {
  for (const listener of listeners.keys()) listener(event);
};

function physicalCode(key: string) {
  if (/^[a-z]$/.test(key)) return 'Key' + key.toUpperCase();
  if (/^[0-9]$/.test(key)) return 'Digit' + key;
  return key === '\\' ? 'Backslash' : key.toUpperCase();
}

export default function useCommandShortcuts(
  bindings: readonly ShortcutBinding[],
  execute: (id: string, event: KeyboardEvent) => unknown,
  accept: (event: KeyboardEvent, binding: ShortcutBinding) => boolean | undefined = () => true,
  enabled: (id: string, event: KeyboardEvent) => boolean = () => true,
) {
  const run = useLatestCallback(execute), accepts = useLatestCallback(accept), isEnabled = useLatestCallback(enabled);
  const keys = React.useMemo(() => bindings.flatMap(binding => binding.combos.map(combo => {
    const parts = combo.split('+');
    const key = combo.slice(combo.lastIndexOf('+') + 1).toLowerCase();
    return { binding, key, code: physicalCode(key), ctrl: parts.includes('ctrl'), meta: parts.includes('meta'),
      alt: parts.includes('alt'), shift: parts.includes('shift') };
  })), [bindings]);
  React.useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      for (const key of keys) {
        if (event.ctrlKey !== key.ctrl || event.metaKey !== key.meta || event.altKey !== key.alt || event.shiftKey !== key.shift) continue;
        if (event.code ? event.code !== key.code : event.key.toLowerCase() !== key.key) continue;
        if (!accepts(event, key.binding)) continue;
        event.preventDefault();
        if (!event.repeat) run(key.binding.id, event);
      }
    };
    listeners.set(listener, event => bindings.filter(binding => accepts(event, binding) && isEnabled(binding.id, event)));
    if (listeners.size === 1) document.addEventListener('keydown', dispatch);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) document.removeEventListener('keydown', dispatch);
    };
  }, [bindings, keys, run, accepts, isEnabled]);
}
