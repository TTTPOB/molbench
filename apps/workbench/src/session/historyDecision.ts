import { t } from '@molbench/i18n';
import { CoreError } from '@molbench/core/document/shared';
import { businessErrorData } from '@molbench/protocol/errors';
import type { WorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import type { createSessionMirror } from './mirror.ts';
type HistoryController = Pick<ReturnType<typeof createSessionMirror>, 'getState' | 'dispatch'>;
type DecisionWorkspace = Pick<WorkbenchView, 'requestDecision'> & { decisionPending?: boolean };

// A rejected operation, not a failure message: local text-only form reporters stay empty.
export class HistoryDecisionCancelled extends Error {
  constructor() { super(''); this.name = 'HistoryDecisionCancelled'; }
}

export function isHistoryDecisionCancelled(cause: unknown): cause is HistoryDecisionCancelled {
  return cause instanceof HistoryDecisionCancelled;
}

export function assertDecisionIdle(workspace: Pick<DecisionWorkspace, 'decisionPending'>) {
  if (workspace.decisionPending) throw new CoreError('OPERATION_IN_PROGRESS', t('collab:business.OPERATION_IN_PROGRESS'));
}

// Successful editor events remain synchronous. Only destructive history consent yields.
export function installHistoryDecision({ r, c, w }: { r: { save: (candidateId?: string) => Promise<unknown> }; c: HistoryController; w: DecisionWorkspace }) {
  const decide = async <Input extends Record<string, unknown>, Result>(command: Input, apply: (value: Input) => Result, failure: unknown, code: string): Promise<Awaited<Result>> => {
    w.decisionPending = true;
    try {
      const state = c.getState();
      // Only committed redo is lost for good; a draft's own fine steps need no save.
      const { details } = businessErrorData(failure);
      const committedRedo = code === 'REDO_TRUNCATION_REQUIRED' && 'futureCount' in details && Number(details.futureCount) > 0;
      const needsSave = (committedRedo || code === 'HISTORY_CAPACITY_REQUIRED') && state.savedRevision !== state.baseState.revision;
      // Never navigate or export an unresolved overlay on the user's behalf.
      if (needsSave && state.draft) {
        await w.requestDecision({
          title: t(!state.history.requiresDraftResolution ? 'collab:historyDecision.saveFirstTitle'
            : code === 'HISTORY_CAPACITY_REQUIRED' ? 'collab:historyDecision.draftAtCapacityTitle'
            : 'collab:historyDecision.unresolvedDraftTitle'),
          message: t(state.history.requiresDraftResolution ? 'collab:historyDecision.unresolvedDraftBody' : 'collab:historyDecision.saveRestoredOverlay'),
          options: [{ value: 'cancel', label: t('collab:historyDecision.back'), primary: true }],
        });
        throw new HistoryDecisionCancelled();
      }
      const inputImpact = code === 'INPUT_IMPACT_CONFIRMATION_REQUIRED';
      const affected = 'affectedSteps' in details && Array.isArray(details.affectedSteps) ? details.affectedSteps : [];
      const impactMessage = affected.map((step: { sourceId: number; name?: string | null }) => '#' + step.sourceId + (step.name ? ' · ' + step.name : '')).join('\n');
      const choice = await w.requestDecision({
        title: inputImpact ? t('collab:inputImpact.title') : t(code === 'REDO_TRUNCATION_REQUIRED' ? 'collab:historyDecision.redoTitle' : 'collab:historyDecision.trimTitle'),
        message: inputImpact ? t('collab:inputImpact.message') + '\n' + impactMessage
          : code !== 'REDO_TRUNCATION_REQUIRED' ? t('collab:workbenchCreateRuntime.trimHistory')
          : !committedRedo ? t('collab:historyDecision.discardDraftRedo')
          : needsSave ? t('collab:historyDecision.saveThenDiscardRedo')
          : t('collab:historyDecision.discardCommittedRedo'),
        options: [{ value: 'continue', label: inputImpact ? t('collab:inputImpact.confirm') : t(needsSave && !state.draft ? 'collab:historyDecision.saveContinue' : 'collab:historyDecision.continue'), destructive: !inputImpact, primary: true },
          { value: 'cancel', label: t('collab:documentSessions.cancel') }],
      });
      if (choice !== 'continue') throw new HistoryDecisionCancelled();
      if (needsSave) {
        const detailsId = command.operation === 'commitCandidate' && typeof command.candidateId === 'string'
          && state.preview?.method === 'previewProjectDetails' ? command.candidateId : undefined;
        try {
          const saved = await r.save(state.descriptionDraft !== null ? detailsId : undefined);
          if (detailsId !== undefined && saved === undefined) throw new HistoryDecisionCancelled();
          if (!saved || c.getState().savedRevision !== c.getState().baseState.revision) throw new CoreError('REDO_SAVE_REQUIRED', t('collab:historyDecision.saveRequired'));
        } catch (error) {
          if (detailsId !== undefined && ['DOCUMENT_SAVE_CANCELLED', 'DOCUMENT_FIRST_SAVE_CANCELLED'].includes(businessErrorData(error).code)) throw new HistoryDecisionCancelled();
          throw error;
        }
      }
      // Clear the gate only for the synchronous retry, after all consent and IO.
      w.decisionPending = false;
      return await run(inputImpact ? { ...command, confirmAffectedSteps: true } : { ...command, allowTruncate: true, allowTrim: true }, async value => apply(value));
    } finally { w.decisionPending = false; }
  };
  const confirmDetachingReference = async <Input extends Record<string, unknown>, Result>(command: Input, apply: (value: Input) => Result, failure: unknown): Promise<Awaited<Result>> => {
    const { params, details } = businessErrorData(failure);
    const state = c.getState();
    const targetId = typeof params === 'object' && 'targetId' in params ? params.targetId : undefined;
    const reference = state.project.strategy.sources.find(source => source.id === targetId)?.project_reference;
    if (!reference) throw failure;
    const name = reference.rooted.rel_path.split('/').at(-1);
    const affected = 'affectedSteps' in details && Array.isArray(details.affectedSteps) ? details.affectedSteps : [];
    const impact = affected.map((step: { sourceId: number; name?: string | null }) => '#' + step.sourceId + (step.name ? ' · ' + step.name : '')).join('\n');
    w.decisionPending = true;
    try {
      const choice = await w.requestDecision({
        title: t('collab:projectReferences.detachEdit', { name }),
        message: t('collab:projectReferences.detachEditBody', { name }) + (impact ? '\n' + t('collab:projectReferences.affectedSteps') + '\n' + impact : ''),
        options: [{ value: 'continue', label: t('collab:projectReferences.detachAndEdit'), primary: true }, { value: 'cancel', label: t('ui:cancel') }],
      });
      if (choice !== 'continue') throw new HistoryDecisionCancelled();
      w.decisionPending = false;
      return await run({ ...command, baseState: command.baseState ?? state.baseState, detachReference: true,
        ...(command.operation === 'confirmDraft' && affected.length ? { confirmAffectedSteps: true } : {}) }, async value => apply(value));
    } finally { w.decisionPending = false; }
  };
  const recover = <Input extends Record<string, unknown>, Result>(command: Input, apply: (value: Input) => Result, failure: unknown): Promise<Awaited<Result>> => {
    const code = businessErrorData(failure).code;
    if ((command.actor || 'human') !== 'human') throw failure;
    if (code === 'REFERENCE_DETACH_REQUIRED' && !command.detachReference && ['confirmDraft', 'previewDraft', 'previewEdit'].includes(String(command.operation))) {
      return confirmDetachingReference(command, apply, failure);
    }
    if (!['REDO_TRUNCATION_REQUIRED', 'HISTORY_CAPACITY_REQUIRED', 'INPUT_IMPACT_CONFIRMATION_REQUIRED'].includes(code)) throw failure;
    return decide(command, apply, failure, code);
  };
  const dispatch = <Input extends Record<string, unknown>>(command: Input) => {
    assertDecisionIdle(w);
    try { return c.dispatch(command); }
    catch (failure) { return recover(command, c.dispatch, failure); }
  };
  const run = async <Input extends Record<string, unknown>, Result>(command: Input, apply: (value: Input) => Promise<Result>): Promise<Awaited<Result>> => {
    assertDecisionIdle(w);
    try { return await apply(command); }
    catch (failure) { return recover(command, apply, failure); }
  };
  return { dispatch, run };
}
