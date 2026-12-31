import isEqual from 'lodash-es/isEqual.js';
import type { Molecule } from '@molbench/protocol/schema';
import type { ValidatedDraft } from './draftModel.ts';
import type { ValidatedState } from './historyModel.ts';
import { projectBaseSequenceData } from '../sequenceProjection.ts';

export function withDraftMolecule(data: Molecule, { baseSequenceData: before, sequenceData: after }: ValidatedDraft): Molecule {
  const content = { ...data };
  // Keep authored changes; computed primer overlays are not stored-data patch roots.
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (Object.hasOwn(before, key) === Object.hasOwn(after, key) && isEqual(before[key], after[key])) continue;
    if (Object.hasOwn(after, key)) content[key] = after[key];
    else delete content[key];
  }
  return content;
}

function materialContent(state: ValidatedState, sequenceId: number) {
  const project = state.project, strategy = project.strategy;
  const sequence = strategy.sequences.find(item => item.id === sequenceId);
  if (!sequence) return null;
  const draft = state.draft?.targetId === sequenceId ? state.draft : null;
  const data = sequence.type === 'TemplateSequence' ? null : projectBaseSequenceData(project, sequenceId);
  const content = data && draft ? withDraftMolecule(data, draft) : data;
  return {
    sequence: { ...sequence, molecular_content: content },
    source: strategy.sources.find(item => item.id === sequenceId),
    files: strategy.files.filter(item => item.sequence_id === sequenceId),
    attachmentRefs: project.attachmentRefs.filter(item => (item.sequenceId ?? item.sequence_id) === sequenceId),
    replayRecipe: project.replayRecipes?.[sequenceId],
  };
}

export function materialContentDirty(current: ValidatedState, saved: ValidatedState | null, sequenceId: number): boolean {
  return saved === null || !isEqual(materialContent(current, sequenceId), materialContent(saved, sequenceId));
}
