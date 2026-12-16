import type { MutableRefObject, RefObject } from 'react';
import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { sequenceShortcuts, acceptsSequenceShortcut } from '../workspace/workbenchShortcuts.ts';
import type { SequenceMenuCommand } from './NativeSequenceMenu';

export default function SequenceCommandShortcuts({ definitions, owner, onError }: {
  definitions: MutableRefObject<Record<string, SequenceMenuCommand>>;
  owner: RefObject<HTMLDivElement | null>; onError: (cause: unknown) => void;
}) {
  useCommandShortcuts(sequenceShortcuts, (id: string) => {
    const reason = definitions.current[id].isDisabled();
    if (reason) { onError(reason); return; }
    onError(null);
    try {
      const result = definitions.current[id].handler();
      Promise.resolve(result).catch(onError);
    } catch (cause) { onError(cause); }
  }, (event: KeyboardEvent) => {
    const editor = owner.current?.closest('.veEditor') ?? owner.current?.closest('.cloning-workbench')?.querySelector('.main-sequence-editor .veEditor');
    return (editor?.contains(event.target instanceof Node ? event.target : null) || owner.current?.contains(event.target instanceof Node ? event.target : null)) && acceptsSequenceShortcut(event);
  }, id => !definitions.current[id].isDisabled());
  return null;
}
