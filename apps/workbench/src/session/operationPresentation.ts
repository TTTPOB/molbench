import type { createSessionMirror } from './mirror.ts';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';

type State = ReturnType<ReturnType<typeof createSessionMirror>['getState']>;
type Replay = SessionSnapshot['workspace']['openedDocuments'][number]['replayResult'];

/**
 * Each owner presents: live preview > current replay result > the cursor's operation
 * confirmed during this browser session, unless the user dismissed that entry.
 * Material views share their owner's presenter. Human and Agent commits are equal.
 * Refresh starts a new presenter: pre-existing history never reopens result panels.
 */
export function createOperationPresentation(initial: Pick<State, 'history'>) {
  const existingEntries = new Set(initial.history.entries.map(entry => entry.id));
  const dismissedEntries = new Set<string>();
  return {
    read(state: Pick<State, 'history' | 'preview'>, replay: Replay | null) {
      if (state.preview) return { kind: 'preview' as const, preview: state.preview };
      if (replay) return { kind: 'replay' as const, replay };
      const entry = state.history.entries[state.history.cursor];
      if (entry?.operation?.candidateId && !existingEntries.has(entry.id) && !dismissedEntries.has(entry.id)) {
        return { kind: 'committed' as const, entry };
      }
      return { kind: 'empty' as const };
    },
    dismiss(entryId: string) { dismissedEntries.add(entryId); },
  };
}
