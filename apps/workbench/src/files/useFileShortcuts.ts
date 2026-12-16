import useCommandShortcuts from '@molbench/ui/hooks/useCommandShortcuts';
import { fileShortcuts } from '../workspace/workbenchShortcuts.ts';

// File commands intentionally work in inputs; their existing gate explains IME/forms.
export default function useFileShortcuts(execute: (command: (typeof fileShortcuts)[number]['id'], event: KeyboardEvent) => unknown, enabled: (id: string, event: KeyboardEvent) => boolean) {
  useCommandShortcuts(fileShortcuts, execute, undefined, enabled);
}
