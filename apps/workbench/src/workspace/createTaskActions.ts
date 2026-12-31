import { sourceTaskMethod, taskMethodDefaults } from '@molbench/core/operations/taskMethods';
import { businessError } from '@molbench/protocol/errors';
import { isStartingMaterialTask } from '../operations/startingMaterialTask';
import { resolveTaskConflict } from './resolveTaskConflict';
import { t, errorDisplayMessage } from '@molbench/i18n';
import type { Decisions, TaskLaunch, TaskDraftActions } from '@molbench/ui/components/WorkbenchViewContext';
import type { WorkbenchDocumentRuntime } from '../session/createRuntime.ts';
import type { NavigateContext } from './contextPanel.ts';

export interface TaskHost {
  scope(): { runtime: WorkbenchDocumentRuntime | null };
  current(): WorkbenchDocumentRuntime | null;
  invoke<T>(action: (runtime: WorkbenchDocumentRuntime) => T | Promise<T>, errorTarget?: 'global' | 'inline'): Promise<T>;
  requestDecision: Decisions['requestDecision'];
  navigateContext: NavigateContext;
  openStartingMaterial: TaskLaunch['openStartingMaterial'];
  onTaskCancelled?(trigger: HTMLElement): void;
}

export function createTaskActions(bindings: TaskHost, requireRuntime: () => WorkbenchDocumentRuntime): {
  taskLaunch: TaskLaunch;
  taskDraftActions: TaskDraftActions;
} {
  const active = () => bindings.scope().runtime;
  const preview = async (runtime: WorkbenchDocumentRuntime) => {
    await runtime.flushTaskDraft();
    return runtime.run({ operation: 'previewTaskDraft', content: 'full', humanConfirmation: true });
  };
  return {
    taskLaunch: {
      openOperationTask: (request, returnFocus) => {
        // The decision may outlive the selected range or the editor's current viewport.
        const requested = structuredClone(request);
        const trigger = returnFocus ?? document.activeElement;
        return bindings.invoke(async runtime => {
          const resolved = taskMethodDefaults(requested.method);
          const expected = { ...resolved.parameters, ...requested.parameters };
          const choice = await resolveTaskConflict(runtime, { ...requested, method: resolved.method, targetSourceId: null, parameters: expected }, bindings.requestDecision);
          if (choice === 'cancel' && trigger instanceof HTMLElement) bindings.onTaskCancelled?.(trigger);
          if (choice === 'continue' && bindings.current() === runtime) bindings.navigateContext({ type: 'open', view: 'design' });
          if (choice !== 'start') return;
          await runtime.updateTaskDraft({ method: resolved.method, targetSourceId: null, inputIds: [...requested.inputIds],
            parameters: { ...expected, ...(requested.selection ? { selection: requested.selection } : {}), ...(requested.prepareSelection ? { selectionPreparationPending: true } : {}) } });
          if (bindings.current() === runtime) bindings.navigateContext({ type: 'open', view: 'design' });
          if (requested.prepareSelection) {
            try {
              await preview(runtime);
            } catch (error) {
              // Keep the configured task and expose a retryable design failure in its own panel.
              await runtime.updateTaskDraft({ parameters: { selectionPreparationError: errorDisplayMessage(error) } });
            }
          }
        });
      },
      openStartingMaterial: bindings.openStartingMaterial,
    },
    taskDraftActions: {
      previewTaskDraft: () => bindings.invoke(preview, 'inline'),
      getTaskDraft: () => active()?.c.getState().taskDraft ?? null,
      subscribeTaskDraft: listener => active()?.c.subscribe(listener) ?? (() => {}),
      updateTaskDraft: command => requireRuntime().updateTaskDraft(command),
      chooseStartingSource: type => bindings.invoke(async runtime => {
        const request = { method: sourceTaskMethod(type), targetSourceId: null, inputIds: [], parameters: { sourceType: type, source: { type } } };
        const choice = await resolveTaskConflict(runtime, request, bindings.requestDecision);
        if (choice === 'start') await runtime.updateTaskDraft(request);
        if (choice === 'continue' && !isStartingMaterialTask(runtime.snapshot.taskDraft) && bindings.current() === runtime) {
          bindings.navigateContext({ type: 'open', view: 'design' });
        }
        return choice;
      }, 'inline'),
      discardTaskPreview: () => bindings.invoke(runtime => {
        const { taskDraft, preview } = runtime.c.getState();
        if (!preview || taskDraft?.previewId !== preview.previewId) throw businessError('STALE_PREVIEW');
        return runtime.run({ operation: 'discardPreview' });
      }, 'inline'),
      discardTaskDraft: () => bindings.invoke(async runtime => {
        if (isStartingMaterialTask(runtime.c.getState().taskDraft)) {
          const choice = await bindings.requestDecision({ title: t('ui:taskDraft.closeTitle'), message: t('ui:taskDraft.discardWarning'), options: [
            { value: 'cancel', label: t('ui:cancel') }, { value: 'discard', label: t('ui:taskDraft.discard'), destructive: true, primary: true },
          ] });
          if (choice !== 'discard') return false;
        }
        await runtime.discardTaskDraft();
        return true;
      }, 'inline'),
      flushTaskDraft: () => requireRuntime().flushTaskDraft(),
      openTaskTemplate: id => requireRuntime().openSequenceDocument(id),
      designTaskPrimers: command => bindings.invoke(runtime => runtime.run({ ...command, operation: 'previewPrimerDesign', content: 'full' })),
      findGatewaySites: async request => {
        const runtime = requireRuntime();
        return runtime.findGatewaySites(request);
      },
    },
  };
}
