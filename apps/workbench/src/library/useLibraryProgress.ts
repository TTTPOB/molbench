import { useCallback, useSyncExternalStore } from 'react';
import type { BrowserRootsClient, BrowserRootsState } from './browserRoots.ts';

export type LibraryProgressSource = Pick<BrowserRootsClient, 'subscribeProgress' | 'getProgress' | 'getCoverage'>;
const empty: BrowserRootsState['progress'] = {};
const noop = () => () => {};

export type LibraryMoves = Pick<BrowserRootsClient, 'subscribeProgress' | 'getMoveState' | 'moveEntry' | 'retryMoveRecord'>;
export function useLibraryMoves(source?: LibraryMoves) {
  return useSyncExternalStore(source?.subscribeProgress ?? noop, source?.getMoveState ?? (() => undefined));
}

/** Numeric discovery/indexing updates never invalidate the workspace context. */
export function useLibraryProgress(source?: LibraryProgressSource, fallback = empty) {
  return useSyncExternalStore(source?.subscribeProgress ?? noop, source?.getProgress ?? (() => fallback));
}

const emptyCoverage: BrowserRootsState['coverage'] = [];
export function useLibraryCoverage(source?: LibraryProgressSource, fallback: readonly BrowserRootsState['coverage'][number][] = emptyCoverage) {
  return useSyncExternalStore(source?.subscribeProgress ?? noop, source?.getCoverage ?? (() => fallback));
}

/** The sidebar does not display the last-walk timestamp, only whether a complete index exists. */
export function useRootCoverage(rootId: string, source?: LibraryProgressSource, fallback?: BrowserRootsState['coverage'][number]) {
  const read = useCallback(() => {
    const coverage = source ? source.getCoverage().find(root => root.rootId === rootId) : fallback;
    return coverage ? JSON.stringify([coverage.status, coverage.total, coverage.indexed, coverage.failed, !!coverage.lastCompleteWalkAt]) : undefined;
  }, [source, rootId, fallback]);
  useSyncExternalStore(source?.subscribeProgress ?? noop, read);
  return source ? source.getCoverage().find(root => root.rootId === rootId) : fallback;
}

/** Root actions need phase/error transitions, not every completed-entry number. */
export function useRootProgressStatus(rootId: string, source?: LibraryProgressSource, fallback?: BrowserRootsState['progress'][string], quiet = false) {
  const visible = useCallback(() => {
    const progress = source ? source.getProgress()[rootId] : fallback;
    // A known index stays usable during a silent check; only real uploads or failures change its chrome.
    return quiet && progress?.phase !== 'failed' && !(progress?.phase === 'uploading' && progress.total > 0) ? undefined : progress;
  }, [source, rootId, fallback, quiet]);
  const read = useCallback(() => {
    const progress = visible();
    return progress ? JSON.stringify([progress.phase, progress.total, progress.error, progress.errorCode]) : undefined;
  }, [visible]);
  useSyncExternalStore(source?.subscribeProgress ?? noop, read);
  return visible();
}

export function useRootProgress(rootId: string, source?: LibraryProgressSource, fallback?: BrowserRootsState['progress'][string]) {
  const read = useCallback(() => source ? source.getProgress()[rootId] : fallback, [source, rootId, fallback]);
  return useSyncExternalStore(source?.subscribeProgress ?? noop, read);
}
