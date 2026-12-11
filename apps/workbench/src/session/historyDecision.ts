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
export function installHistoryDecision({ r, c, w }: { r: { save: () => Promise<unknown> }; c: HistoryController; w: DecisionWorkspace }) {
  const decide = async <Input extends Record<string, unknown>, Result>(command: Input, apply: (value: Input) => Result, failure: unknown, code: string): Promise<Awaited<Result>> => {
    w.decisionPending = true;
    try {
      const state = c.getState();
      // Only committed redo is lost for good; a draft's own fine steps need no save.
      const { details } = businessErrorData(failure);
      const committedRedo = code === 'REDO_TRUNCATION_REQUIRED' && 'futureCount' in details && Number(details.futureCount) > 0;
      const needsSave = (committedRedo || code === 'HISTORY_CAPACITY_REQUIRED') && state.savedRevision !== state.baseState.revision;
      const inputImpact = code === 'INPUT_IMPACT_CONFIRMATION_REQUIRED';
      const affected = 'affectedSteps' in details && Array.isArray(details.affectedSteps) ? details.affectedSteps : [];
      const impactMessage = affected.map((step: { sourceId: number; name?: string | null }) => '#' + step.sourceId + (step.name ? ' · ' + step.name : '')).join('\n');
      const choice = await w.requestDecision({
        title: inputImpact ? t('collab:inputImpact.title') : t(code === 'REDO_TRUNCATION_REQUIRED' ? 'collab:historyDecision.redoTitle' : 'collab:historyDecision.trimTitle'),
        message: inputImpact ? t('collab:inputImpact.message') + '\n' + impactMessage : t(code === 'REDO_TRUNCATION_REQUIRED' ? 'collab:workbenchCreateRuntime.discardRedo' : 'collab:workbenchCreateRuntime.trimHistory'),
        options: [{ value: 'continue', label: inputImpact ? t('collab:inputImpact.confirm') : t(needsSave && !state.draft ? 'collab:historyDecision.saveContinue' : 'collab:historyDecision.continue'), destructive: !inputImpact, primary: true },
          { value: 'cancel', label: t('collab:documentSessions.cancel') }],
      });
      if (choice !== 'continue') throw new HistoryDecisionCancelled();
      if (needsSave) {
        // An unresolved overlay is not an exportable project. Never cancel it or
        // navigate it behind the user's back just to manufacture a save receipt.
        if (state.draft) throw new CoreError('REDO_SAVE_REQUIRED', t('collab:historyDecision.saveBeforeNavigation'));
        if (!await r.save()) throw new CoreError('REDO_SAVE_REQUIRED', t('collab:historyDecision.saveRequired'));
        if (c.getState().savedRevision !== c.getState().baseState.revision) throw new CoreError('REDO_SAVE_REQUIRED', t('collab:historyDecision.saveRequired'));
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
