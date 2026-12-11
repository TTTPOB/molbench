import { useSyncExternalStore } from 'react';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';

/** Observe the effective source published with the current viewport. */
export function useCurrentEditorSource() {
  const { getCurrentEditorSource, subscribeEditorSource } = useWorkbenchView();
  return useSyncExternalStore(subscribeEditorSource, getCurrentEditorSource, getCurrentEditorSource);
}
