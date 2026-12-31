import type { Command } from '@molbench/protocol';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { businessError } from '@molbench/protocol/errors';
import { analyzeEditBiology, editCheckRows } from '../biologicalChecks.ts';
import { assertContentEditable } from '../document/editAdapter.ts';
import { inputImpact } from '../document/inputImpact.ts';
import type { ValidatedProject } from '../document/projectModel.ts';
import { biologicalContentChanged } from '../document/projectTarget.ts';
import { prepareSequenceEdit } from '../sequenceOperations.ts';

type EditCommand = Pick<Extract<Command, { operation: 'applyEdit' | 'previewEdit' }>, 'operation' | 'events'> & { detachReference?: boolean };

export function prepareDocumentEdit(project: ValidatedProject, targetId: number, command: EditCommand,
  selectedData: (id: number) => SequencedMolecule, independent: boolean) {
  if (!Array.isArray(command.events) || !command.events.length) throw businessError('INVALID_EDIT');
  if (command.events.some(event => ['annotations', 'properties'].includes(event.kind))) throw businessError('FEATURE_EDIT_UNSUPPORTED');
  const data = selectedData(targetId), edited = prepareSequenceEdit(data, command.events);
  const detachReference = command.detachReference === true;
  if (command.operation === 'applyEdit') assertContentEditable(project, targetId, data, edited.sequenceData,
    { independent, detachReference });
  const biologicalChecks = analyzeEditBiology(data, edited.sequenceData, { project, targetId });
  return { targetId, ...edited, biologicalChecks, checks: editCheckRows(biologicalChecks), ...(detachReference ? { detachReference } : {}) };
}

export function prepareEditCandidate(project: ValidatedProject, edited: ReturnType<typeof prepareDocumentEdit>) {
  const affectedSteps = biologicalContentChanged(edited.baseSequenceData, edited.sequenceData) ? inputImpact(project, [edited.targetId]) : [];
  return { candidateId: `edit-${crypto.randomUUID()}`, kind: 'edit' as const, ...edited, label: { code: 'IN_PLACE_EDIT', params: {} },
    length: edited.sequenceData.sequence.length, warnings: [], affectedSteps };
}
