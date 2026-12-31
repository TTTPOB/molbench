import { useSyncExternalStore } from 'react';
import { useEditorSourceView } from '@molbench/ui/components/WorkbenchViewContext';

/** Observe the effective source published with the current viewport. */
export function useCurrentEditorSource() {
  const { getCurrentEditorSource, subscribeEditorSource } = useEditorSourceView();
  return useSyncExternalStore(subscribeEditorSource, getCurrentEditorSource, getCurrentEditorSource);
}
