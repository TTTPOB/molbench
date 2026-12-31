import type { MutableRefObject, RefObject } from 'react';
import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { sequenceShortcuts, acceptsSequenceShortcut } from '../workspace/workbenchShortcuts.ts';
import { invokeSequenceCommand, type SequenceMenuCommand } from './sequenceToolCommands';

export default function SequenceCommandShortcuts({ definitions, owner, onError }: {
  definitions: MutableRefObject<Record<string, SequenceMenuCommand>>;
  owner: RefObject<HTMLDivElement | null>; onError: (cause: unknown) => void;
}) {
  useCommandShortcuts(sequenceShortcuts, (id: string) => {
    void invokeSequenceCommand(definitions.current[id], onError);
  }, (event, binding) => {
    if (event.target !== document.activeElement) return false;
    const editor = owner.current?.closest('.veEditor') ?? owner.current?.closest('.cloning-workbench')?.querySelector('.main-sequence-editor .veEditor');
    return (editor?.contains(event.target instanceof Node ? event.target : null) || owner.current?.contains(event.target instanceof Node ? event.target : null)) && acceptsSequenceShortcut(event, binding);
  }, id => !definitions.current[id].isDisabled());
  return null;
}
