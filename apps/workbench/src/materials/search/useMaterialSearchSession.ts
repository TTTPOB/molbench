import { useLayoutEffect, useMemo } from 'react';
import type { searchRecords } from '@molbench/core/materialSearch/search';
import type { LibraryRoot, LibrarySearchResult } from '@molbench/protocol';
import { businessErrorData } from '@molbench/protocol/errors';
import { createMaterialSearchClient } from '../../searchClient.ts';

import type { StoredSearchScope } from './searchScope.ts';

type Inputs = {
  query: string; mode: string; mismatches: number | string; strands: string; ambiguous: boolean;
  selectedRoots: string[]; folder?: string;
};
const defaults: Inputs = { query: '', mode: 'auto', mismatches: 0, strands: 'both', ambiguous: false, selectedRoots: [] };
type Snapshot = Inputs & {
  basis?: string;
  request?: AbortController;
  result?: ReturnType<typeof searchRecords>;
  libraryResult?: LibrarySearchResult;
  error?: ReturnType<typeof businessErrorData>;
  stopped?: boolean;
};

// A request belongs to one scope, not to the panel that happened to start it.
class SearchSlot {
  private state: Snapshot = defaults;
  private listeners = new Set<() => void>();
  private client?: ReturnType<typeof createMaterialSearchClient>;
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(state: Snapshot) {
    this.state = state;
    this.listeners.forEach(listener => listener());
  }
  reset(changes: Partial<Inputs> = {}, stopped = false) {
    const { query, mode, mismatches, strands, ambiguous, selectedRoots, folder } = this.state;
    this.state.request?.abort();
    this.publish({ query, mode, mismatches, strands, ambiguous, selectedRoots, folder, ...changes, stopped });
  }
  dispose() {
    this.state.request?.abort();
    this.client?.dispose();
    this.client = undefined;
  }
  get localClient() { return this.client ??= createMaterialSearchClient(); }
  async run(basis: string, search: (signal: AbortSignal) => Promise<Pick<Snapshot, 'result' | 'libraryResult'>>) {
    this.reset();
    const request = new AbortController();
    const input = { ...this.state, basis };
    this.publish({ ...input, request });
    try {
      const response = await search(request.signal);
      if (!request.signal.aborted) this.publish({ ...input, ...response });
    } catch (cause) {
      if (!request.signal.aborted) this.publish({ ...input, error: businessErrorData(cause, 'MATERIAL_SEARCH_FAILED') });
    }
  }
}

export function useMaterialSearchSession(workspace: object | null | undefined, projectKey: string | undefined,
  documentKeys: readonly string[], roots: readonly LibraryRoot[]) {
  const store = useMemo(() => ({
    workspace, opened: new SearchSlot(), library: new SearchSlot(), projects: new Map<string, SearchSlot>(),
    last: undefined as SearchSlot | undefined, focusInput: false, request: undefined as object | undefined,
  }), [workspace]);
  useLayoutEffect(() => () => {
    store.opened.dispose(); store.library.dispose();
    store.projects.forEach(slot => slot.dispose());
  }, [store]);
  useLayoutEffect(() => {
    for (const [key, slot] of store.projects) {
      if (!documentKeys.includes(key)) {
        if (store.last === slot) store.last = undefined;
        slot.dispose(); store.projects.delete(key);
      }
    }
    const { selectedRoots } = store.library.getSnapshot();
    const attached = selectedRoots.filter(id => roots.some(root => root.rootId === id));
    if (attached.length !== selectedRoots.length) {
      // Never silently rerun a detached folder query over all remaining roots.
      store.library.reset({ selectedRoots: attached, folder: undefined }, true);
    }
  }, [store, documentKeys, roots]);
  return useMemo(() => {
    const project = projectKey ? store.projects.get(projectKey) ?? new SearchSlot() : undefined;
    if (projectKey && project) store.projects.set(projectKey, project);
    const slots = { opened: store.opened, library: store.library, project };
    const lastScope = (): StoredSearchScope | undefined => {
      if (store.last === store.opened) return 'opened';
      if (store.last === store.library) return 'library';
      if (project && store.last === project) return 'project';
    };
    return {
      ...slots,
      get last() { return lastScope(); },
      get canReturn() { return !!lastScope() && !!store.last?.getSnapshot().query.trim(); },
      get focusInput() { return store.focusInput; },
      focusQuery() { store.focusInput = true; },
      remember(scope?: StoredSearchScope) { store.last = scope && slots[scope]; store.focusInput = false; },
      close() {
        store.last?.reset({ ...defaults, folder: undefined });
        store.last = undefined;
      },
      pending(request: object) { return store.request !== request; },
      accept(request: object) {
        if (store.request === request) return false;
        store.request = request;
        return true;
      },
    };
  }, [store, projectKey]);
}
