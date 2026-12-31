import React from 'react';
import type { SearchQuery } from '@molbench/core/sequenceSearch';
import type { FindState } from '@molbench/core/editor/viewTypes';
import type { RequestedFacts } from '../background/index.ts';

const queryKey = ({ searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed }: SearchQuery) =>
  JSON.stringify([searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed]);
const wrap = (index: number, length: number) => ((index % length) + length) % length;

/** Keep keyboard steps tied to the query and content that were visible when requested. */
export function useFindNavigation<Hit>({ find, search, scope, write, select, selectOnRefresh = false, reading }: {
  find: FindState;
  search: RequestedFacts<{ readonly hits: readonly Hit[] }>;
  scope: object | undefined;
  write: (patch: Partial<FindState>) => void;
  select: (hit: Hit) => void;
  selectOnRefresh?: boolean;
  reading: object | number | undefined;
}) {
  const pendingNavigation = React.useRef<{ scope: object | undefined; query: string; steps: number } | null>(null);
  const query = queryKey(find);
  const request = React.useRef({ scope, query, reading });
  const hits = search.phase === 'ready' ? search.value.hits : undefined;
  const lastHits = React.useRef<typeof hits>(undefined);
  const matchesTotal = hits?.length ?? 0;
  const matchNumber = find.matchNumber >= 0 && find.matchNumber < matchesTotal ? find.matchNumber : 0;
  const selectMatch = React.useCallback((index: number) => {
    const hit = hits?.[index];
    if (!hit || !find.isOpen) return;
    if (index !== find.matchNumber) write({ matchNumber: index });
    select(hit);
  }, [hits, find.isOpen, find.matchNumber, write, select]);

  React.useLayoutEffect(() => {
    // Capture after the query write itself. Later browsing supersedes navigation, not the results.
    if (!find.isOpen || request.current.scope !== scope || request.current.query !== query) {
      request.current = { scope, query, reading };
    }
    const intent = pendingNavigation.current;
    if (!find.isOpen || search.phase === 'unrequested' || (intent && (intent.scope !== scope || intent.query !== query))) {
      pendingNavigation.current = null;
    }
    const refreshed = hits !== lastHits.current;
    lastHits.current = hits;
    if (search.phase !== 'ready' || !find.isOpen) return;
    const queued = pendingNavigation.current;
    pendingNavigation.current = null;
    if (!matchesTotal || request.current.reading !== reading) return;
    if (queued) selectMatch(wrap(matchNumber + queued.steps, matchesTotal));
    // A content refresh alone must not take the main caret back from an accepted edit.
    else if (selectOnRefresh && refreshed) selectMatch(matchNumber);
  }, [find.isOpen, search.phase, scope, query, hits, matchesTotal, matchNumber, selectMatch, selectOnRefresh, reading]);

  return {
    matchesTotal,
    onChange(patch: Partial<FindState>) {
      const nextQuery = queryKey({ ...find, ...patch });
      if (nextQuery === query) write(patch);
      else {
        pendingNavigation.current = { scope, query: nextQuery, steps: 0 };
        write({ ...patch, matchNumber: 0 });
      }
    },
    onMatchNumber: selectMatch,
    onPendingNavigation(step: number) {
      const intent = request.current.reading === reading ? pendingNavigation.current : null;
      request.current.reading = reading;
      pendingNavigation.current = { scope, query, steps: (intent && intent.scope === scope && intent.query === query ? intent.steps : 0) + step };
    },
  };
}
