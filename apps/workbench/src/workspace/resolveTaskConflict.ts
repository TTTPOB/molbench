import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { t } from '@molbench/i18n';
import type { DocumentData } from '../session/viewportState.ts';
import { CoordinateError } from '@molbench/protocol/coordinates';
import { primerLocationText } from '@molbench/core/editor/primerPresentation';
import type { Decisions } from '@molbench/ui/components/WorkbenchViewContext';
import { operationTaskSource } from '@molbench/core/operations/taskMethods';
import type { TaskPrimerDesign, InputPreparation } from '@molbench/core/operations/operationTask';
import { taskDisplayName } from '@molbench/ui/components/sources/sourceDisplayName';
import { projectSnapshotData } from '@molbench/core/sequenceProjection';
import { equal } from '@molbench/core/document/shared';
import materialDisplayName from '@molbench/ui/hooks/materialDisplayName';

function taskParameterInput(key: string, value: unknown): unknown {
  const designInput = (design: TaskPrimerDesign | null | undefined) => {
    if (!design) return design;
    const { result: _result, ...input } = design;
    return input;
  };
  if (key === 'primerDesign') return designInput(value as TaskPrimerDesign | null);
  if (key === 'inputPreparations' && Array.isArray(value)) return (value as InputPreparation[]).map(preparation => ({
    ...preparation, ...(preparation.primerDesign ? { primerDesign: designInput(preparation.primerDesign) } : {}),
  }));
  return value;
}

export async function resolveTaskConflict(
  runtime: { snapshot: Pick<DocumentData['snapshot'], 'taskDraft' | 'project'>; discardTaskDraft: () => Promise<unknown> },
  requested: { targetSourceId: number | null; method: string; inputIds: readonly number[]; selection?: ViewSelection; parameters: Record<string, unknown> },
  requestDecision: Decisions['requestDecision'],
) {
  const { taskDraft: existing, project } = runtime.snapshot;
  if (!existing) return 'start';
  const expected = requested.parameters;
  const selectionIdentity = (selection: ViewSelection | undefined) => selection?.location
    ? { sequenceId: selection.sequenceId, location: selection.location, fragment: selection.fragment } : null;
  const currentSelection = selectionIdentity(existing.parameters.selection as ViewSelection | undefined);
  const nextSelection = selectionIdentity(requested.selection);
  const selectionChanged = !!requested.selection && !equal(currentSelection, nextSelection);
  // Reopening the same step is handled by openSource without rebuilding its form.
  const sameTask = requested.targetSourceId === null && existing.targetSourceId == null
    && existing.method === requested.method && equal(existing.inputIds, requested.inputIds)
    && Object.entries(expected).every(([key, value]) => key === 'selectionPrimerPair' || (key === 'source'
      ? equal(operationTaskSource(existing).type, (value as { type?: unknown })?.type)
      : key === 'sourceType' ? equal(operationTaskSource(existing).type, value) : equal(taskParameterInput(key, existing.parameters[key]), taskParameterInput(key, value))))
    && !selectionChanged;
  if (sameTask) return 'continue';
  const molecules = projectSnapshotData(project).moleculesById;
  const inputNames = (ids: readonly number[]) => ids.map(id => t('collab:selectionTaskConflict.input', {
    name: materialDisplayName(id, { name: molecules[id]?.name }, project), id,
  })).join(t('collab:shared.listSeparator')) || t('collab:selectionTaskConflict.noInputs');
  const describeInputs = (ids: readonly number[], selection: typeof currentSelection) => {
    const inputs = inputNames(ids);
    if (!selectionChanged) return inputs;
    if (!selection) return t('collab:selectionTaskConflict.noSelection', { inputs });
    const data = molecules[selection.sequenceId];
    // The task snapshot can outlive a change to its input material.
    let range = '';
    try {
      if (data) range = primerLocationText(selection.location, { length: data.sequence.length, circular: !!data.circular });
    } catch (error) {
      if (!(error instanceof CoordinateError)) throw error;
    }
    if (!range) return t('collab:selectionTaskConflict.unavailable', { inputs });
    return t('collab:selectionTaskConflict.withSelection', { inputs, id: selection.sequenceId, range });
  };
  const fragmentChanged = selectionChanged && currentSelection && nextSelection
    && equal(currentSelection.location, nextSelection.location) && !equal(currentSelection.fragment, nextSelection.fragment);
  const target = project.strategy.sources.find(source => source.id === existing.targetSourceId);
  const method = taskDisplayName(target?.type ?? operationTaskSource(existing).type, existing.parameters.taskType, {
    source: target, readMolecule: id => molecules[id],
  });
  const requestedTarget = project.strategy.sources.find(source => source.id === requested.targetSourceId);
  const requestedOperation = taskDisplayName((expected.source as { type?: string } | undefined)?.type, expected.taskType, {
    source: requestedTarget, readMolecule: id => molecules[id],
  });
  const describeTask = (source: typeof target, method: string, methodId: string) => source
    ? t('collab:selectionTaskConflict.editing', { target: inputNames([source.id]), method })
    : methodId ? t('collab:selectionTaskConflict.creating', { method }) : method;
  const choice = await requestDecision({
    title: t('collab:selectionTaskConflict.title'),
    message: t('collab:selectionTaskConflict.message', {
      method: describeTask(target, method, existing.method), inputs: describeInputs(existing.inputIds, currentSelection),
      requestedMethod: describeTask(requestedTarget, requestedOperation, requested.method), requestedInputs: describeInputs(requested.inputIds, nextSelection),
      difference: t(fragmentChanged ? 'collab:selectionTaskConflict.fragmentChanged' : selectionChanged ? 'collab:selectionTaskConflict.selectionChanged' : 'collab:selectionTaskConflict.operationChanged'),
    }),
    options: [
      { value: 'continue', label: t('collab:selectionTaskConflict.continueExisting'), primary: true },
      { value: 'discard', label: requestedTarget ? t('collab:selectionTaskConflict.discardEdit', { id: requestedTarget.id })
        : requested.method ? t('collab:selectionTaskConflict.discardStart', { method: requestedOperation }) : t('collab:selectionTaskConflict.discardChoose'), destructive: true },
      { value: 'cancel', label: t('collab:selectionTaskConflict.cancel') },
    ],
  });
  if (choice !== 'discard') return choice === 'continue' ? 'continue' : 'cancel';
  // Stay inside this invocation; acquiring its busy gate again would reject the user's choice.
  await runtime.discardTaskDraft();
  return 'start';
}
