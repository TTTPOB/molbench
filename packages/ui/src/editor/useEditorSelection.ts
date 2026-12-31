import { useCallback, useSyncExternalStore } from 'react';
import { useDocumentViewport } from '../components/WorkbenchViewContext';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';

const subscribeEmpty = () => () => {};

/**
 * Subscribe to the presented selection value, not the S0 version.
 * Selectors must return a primitive or an existing store-owned reference; allocating
 * a new object or array on each read would make useSyncExternalStore keep rendering.
 */
export function useEditorSelection<Value>(select: (selection: ViewSelection | null) => Value): Value {
  const owner = useDocumentViewport().getDocumentViewState();
  const read = useCallback(() => select(owner?.read('selection') ?? null), [owner, select]);
  return useSyncExternalStore(owner?.subscribe ?? subscribeEmpty, read, read);
}
