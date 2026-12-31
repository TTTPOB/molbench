import { businessError, displayId } from '@molbench/protocol/errors';
import { freeze } from 'immer';
import type { Source } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectModel.ts';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { normalizeEndChemistry } from './endState.ts';
import { projectSequencePrimers } from './document/projectGraph.ts';

// Stored molecular content is the only source of biological facts.
export function projectMolecule<Sequence extends { id: number; molecular_content?: SequencedMolecule | null }>(project: { strategy: { sequences: ReadonlyArray<Sequence> } }, sequenceId: unknown) {
  const sequence = project.strategy.sequences.find(item => item.id === sequenceId);
  const field = <Key extends keyof Sequence>(key: Key) => sequence?.[key];
  const content = field('molecular_content');
  if (!sequence || !content) throw businessError('DNA_NOT_FOUND', { v0: displayId(sequenceId) });
  return { sequence, content };
}
export function projectBaseSequenceData<Content extends SequencedMolecule>(project: { strategy: {
  sources: ReadonlyArray<Pick<ValidatedProject['strategy']['sources'][number], 'id' | 'output_name'>>;
  sequences: ReadonlyArray<{ id: number; molecular_content?: Content | null }>;
} }, sequenceId: unknown) {
  const { sequence, content: data } = projectMolecule(project, sequenceId);
  // Read projections share immutable annotation collections; OVE owns only its projection DTO.
  const source = project.strategy.sources.find(item => item.id === sequenceId);
  const name = source?.output_name ?? data.name;
  return freeze({ ...data, endChemistry: normalizeEndChemistry(data.endChemistry), id: sequence.id,
    ...(name !== undefined ? { name } : {}) }, true);
}

// Sequence DTOs are immutable; unrelated strategy edits retain their identity.
const baseSequenceCache = new WeakMap<ValidatedProject['strategy']['sequences'][number], {
  name: Source['output_name']; data: ReturnType<typeof projectBaseSequenceData<NonNullable<ValidatedProject['strategy']['sequences'][number]['molecular_content']>>>;
}>();
function baseSequenceData(project: ValidatedProject, sequence: ValidatedProject['strategy']['sequences'][number]) {
  const name = project.strategy.sources.find(source => source.id === sequence.id)?.output_name;
  let cached = baseSequenceCache.get(sequence);
  if (!cached || cached.name !== name) {
    cached = { name, data: projectBaseSequenceData(project, sequence.id) };
    baseSequenceCache.set(sequence, cached);
  }
  return cached.data;
}
function snapshotData(project: ValidatedProject) {
  const moleculesById = Object.fromEntries(project.strategy.sequences.filter(sequence => sequence.type === 'TextFileSequence')
    .map(sequence => [sequence.id, baseSequenceData(project, sequence)] as const));
  return { ...project.strategy, target: project.target, moleculesById, pendingRecompute: project.pendingRecompute, replayRecipes: project.replayRecipes, keepInputBaselines: project.keepInputBaselines };
}
const projectionCache = new WeakMap<ValidatedProject, ReturnType<typeof snapshotData>>();
export function projectSnapshotData(project: ValidatedProject) {
  let cached = projectionCache.get(project);
  if (!cached) { cached = snapshotData(project); projectionCache.set(project, cached); }
  return cached;
}

export type ProjectSnapshotData = ReturnType<typeof projectSnapshotData>;

// Canvas, inspection and export use the same complete physical binding projection.
export function projectSequenceData(project: ValidatedProject, sequenceId: unknown) {
  const native = projectSnapshotData(project);
  const data = projectBaseSequenceData(project, sequenceId);
  return freeze({ ...data, primers: projectSequencePrimers(native, data.id, data) }, true);
}
