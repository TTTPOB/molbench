import type { createSessionMirror } from './mirror.ts';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';

export type OperationPresentation = ReturnType<typeof createOperationPresentation>;

type State = ReturnType<ReturnType<typeof createSessionMirror>['getState']>;
type Replay = SessionSnapshot['workspace']['openedDocuments'][number]['replayResult'];

/**
 * Each owner presents: live preview > current replay result > the cursor's operation
 * confirmed during this browser session, unless dismissed or already acknowledged inline.
 * Material views share their owner's presenter; Agent results stay in the shared panel.
 * Refresh starts a new presenter: pre-existing history never reopens result panels.
 */
export function createOperationPresentation(initial: Pick<State, 'history'>) {
  const existingEntries = new Set(initial.history.entries.map(entry => entry.id));
  const dismissedEntries = new Set<string>();
  const inlineCandidates = new Set<string>();
  const inlinePreviews = new Set<(preview: State['preview']) => boolean>();
  let selectedCandidateId: string | null = null;
  return {
    selectCandidate(id: string | null) { selectedCandidateId = id; },
    selectedCandidate(preview: State['preview']) {
      return preview?.candidates.find(candidate => candidate.candidateId === selectedCandidateId)?.candidateId ?? null;
    },
    async withInlinePreview<T>(matches: (preview: State['preview']) => boolean, perform: () => Promise<T>) {
      inlinePreviews.add(matches);
      try { return await perform(); }
      finally { inlinePreviews.delete(matches); }
    },
    presentCommitInline(candidateId: string) {
      inlineCandidates.add(candidateId);
      return () => { inlineCandidates.delete(candidateId); };
    },
    isInlinePreview(preview: State['preview']) {
      return [...inlinePreviews].some(matches => matches(preview));
    },
    read(state: Pick<State, 'history' | 'preview'>, replay: Replay | null) {
      if (state.preview && !this.isInlinePreview(state.preview)) return { kind: 'preview' as const, preview: state.preview };
      if (replay) return { kind: 'replay' as const, replay };
      const entry = state.history.entries[state.history.cursor];
      if (entry?.operation?.candidateId && !inlineCandidates.has(entry.operation.candidateId) && !existingEntries.has(entry.id) && !dismissedEntries.has(entry.id)) {
        return { kind: 'committed' as const, entry };
      }
      return { kind: 'empty' as const };
    },
    dismiss(entryId: string) { dismissedEntries.add(entryId); },
  };
}
