import { businessErrorData } from '@molbench/protocol/errors';

export interface WorkbenchStatus extends Record<string, unknown> {
  connected?: boolean; busy?: boolean; takenOver?: boolean; editResetPending?: boolean;
}
// Requests refused after a takeover repeat what the blocking takeover dialog already says.
function takeoverEcho(view: WorkbenchStatus) {
  return !!view.takenOver && !!view.error && businessErrorData(view.error).code === 'VIEWPORT_TAKEN_OVER';
}
export function interactionView<Status extends WorkbenchStatus>(view: Status): {
  connected: Status['connected']; busy: boolean; localBusy: boolean; error: Status['error']; documentNotice: Status['documentNotice'];
  referenceObservations: Status['referenceObservations']; recoveryFailures: Status['recoveryFailures']; sessionNotice: Status['sessionNotice']; pendingDocument: NonNullable<Status['pendingDocument']> | null;
};
export function interactionView(view: WorkbenchStatus) {
  return { connected: view.connected, busy: !!(view.busy || view.takenOver || view.editResetPending || !view.connected),
    localBusy: !!(view.busy || view.takenOver || view.editResetPending), error: takeoverEcho(view) ? '' : view.error, documentNotice: view.documentNotice,
    referenceObservations: view.referenceObservations, recoveryFailures: view.recoveryFailures, sessionNotice: view.sessionNotice, pendingDocument: view.pendingDocument || null };
}
interface InvocationRuntime {
  busy?: boolean; workspace: { decisionPending?: unknown }; error(error: unknown): void; publish(): void;
}
type SetStatus<State extends WorkbenchStatus> = (update: (value: State) => State) => void;
/** The same UI command gate is used by mounted and headless renderers. */
export async function invokeWorkbenchAction<R extends InvocationRuntime, T, State extends WorkbenchStatus = WorkbenchStatus>(reference: { current: R | null }, setStatus: SetStatus<State>, action: (runtime: R) => T | Promise<T>, errorTarget: 'global' | 'inline' = 'global'): Promise<T> {
  const runtime = reference.current;
  if (!runtime) {
    const error = Object.assign(new Error('WORKBENCH_UNINITIALIZED'), { code: 'WORKBENCH_UNINITIALIZED', params: {} });
    setStatus(value => ({ ...value, error: businessErrorData(error) })); throw error;
  }
  if (runtime.busy || runtime.workspace.decisionPending) {
    const error = Object.assign(new Error('WORKBENCH_BUSY'), { code: 'WORKBENCH_BUSY', params: {} }); runtime.error(error); throw error;
  }
  runtime.busy = true; setStatus(value => ({ ...value, busy: true }));
  try {
    const result = await action(runtime);
    setStatus(value => ({ ...value, error: '' }));
    return result;
  } catch (error) { if (errorTarget === 'global') runtime.error(error); throw error; }
  finally { runtime.busy = false; setStatus(value => ({ ...value, busy: false })); runtime.publish(); }
}
