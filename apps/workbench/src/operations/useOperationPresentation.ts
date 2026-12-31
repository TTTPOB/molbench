import { useCallback, useMemo, useReducer } from 'react';
import type { createCollabController, Candidate, Preview } from '@molbench/core/document/controller';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import { resolveTarget } from '@molbench/core/document/projectTarget';
import { candidateDisplayPreview, historyEntryTitle } from './candidateLabels.ts';

type State = Pick<ReturnType<ReturnType<typeof createCollabController>['getState']>, 'history' | 'project' | 'preview' | 'baseState'>;

/** Only actual execution outputs belong in result navigation, never content-difference products. */
export function committedOperation(state: State | null | undefined, entryId: string | undefined) {
  if (!state || state.preview || !entryId) return null;
  const entry = state.history.entries[state.history.cursor];
  if (entry?.id !== entryId || !entry.operation?.candidateId) return null;
  const products = (entry.operation.outputIds ?? []).flatMap(id => state.project.strategy.sequences.filter(sequence => sequence.id === id));
  const finalId = resolveTarget(state.project).sequenceId;
  const outputId = products.some(sequence => sequence.id === finalId) ? finalId : products.at(-1)?.id;
  const candidate: Candidate = { kind: 'project', candidateId: entry.operation.candidateId, project: state.project, outputId, outputIds: entry.operation.outputIds,
    name: historyEntryTitle(entry, state.project) };
  const presentation: Preview = { status: 'ready', previewId: entry.operation.previewId, baseState: state.baseState,
    method: entry.operation.method, candidates: [candidate] };
  return { entry, products, project: state.project, candidate, presentation: candidateDisplayPreview(presentation) };
}

/** The owner runtime holds session/dismissal facts; mounting or switching panels records nothing. */
export function useOperationPresentation(owner: Pick<WorkbenchDocumentRuntime, 'snapshot' | 'replayResult' | 'operationPresentation'> | null | undefined) {
  const [, refresh] = useReducer(value => value + 1, 0);
  const shown = owner?.operationPresentation.read(owner.snapshot, owner.replayResult);
  const committed = shown?.kind === 'committed' ? committedOperation(owner?.snapshot, shown.entry.id) : null;
  const committedEntryId = committed?.entry.id;
  const dismissCommitted = useCallback(() => {
    if (committedEntryId) owner?.operationPresentation.dismiss(committedEntryId);
    refresh();
  }, [owner, committedEntryId]);
  const livePreview = shown?.kind === 'preview' ? shown.preview : undefined;
  const preview = livePreview ? candidateDisplayPreview(livePreview) : committed?.presentation;
  const replayResult = shown?.kind === 'replay' ? shown.replay : null;
  return useMemo(() => ({ livePreview, preview, replayResult, committed, dismissCommitted }),
    [livePreview, preview, replayResult, committed, dismissCommitted]);
}
