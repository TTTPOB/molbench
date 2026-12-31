import type { Span, Source } from '@molbench/protocol/schema';
import { fragmentGeometry, validateFragmentShape, type FragmentEndpoint } from '@molbench/protocol/fragmentSelection';
import { businessError } from '@molbench/protocol/errors';
import { validateSpan } from '@molbench/protocol/coordinates';
import { validateProject, type ValidatedProject } from '../document/projectModel.ts';
import type { createApi } from '../runtime/api.ts';
import { computeOperationCandidates } from '../executeOperation.ts';
import { projectSequenceData, projectMolecule } from '../sequenceProjection.ts';
import { prepareSequenceEdit } from '../sequenceOperations.ts';
import { moleculeFromSequenceData, project as buildProject } from '../builders/index.ts';
import { applyOperationCandidate, writeMaterialName } from '../document/editAdapter.ts';
import { normalizeEditEvent } from '../document/sequenceData.ts';
import { retainReplayRecipe } from '../document/replayProvenance.ts';
import { sequenceSummary } from '../sequenceSummary.ts';
import { materialName } from '@molbench/utils/sequenceValidation';
import { lookupMaterialName, uniqueMaterialName } from '@molbench/utils/materialNames';
import { recordMolecule } from '@molbench/utils/sequenceRecord';

export type SelectionMaterialInput = { sequenceId: number; span?: Span; fragment?: unknown; name?: string };

/** Materialize only a real complete-digest candidate; never silently perform a partial digest. */
export async function prepareSelectionMaterial(project: ValidatedProject, command: SelectionMaterialInput, request: NonNullable<Parameters<typeof createApi>[0]>['request'], sourceKind: 'project' | 'molecule' = 'project') {
  if ((command.span === undefined) === (command.fragment === undefined)) throw businessError('SELECTION_MATERIAL_GEOMETRY_REQUIRED');
  const data = projectSequenceData(project, command.sequenceId);
  const context = { length: data.sequence.length, circular: !!data.circular };
  const name = materialName(command.name ?? uniqueMaterialName((data.name || 'DNA').replace(/\s+/g, '_') + '_fragment',
    project.strategy.sequences.map(sequence => lookupMaterialName(sequence.id, recordMolecule(sequence), project) ?? '')));
  let proposed: ValidatedProject, outputId: number;
  let destination: 'new-molecule' | 'current-document';
  let warnings: unknown[] = [];
  if (command.fragment !== undefined) {
    destination = sourceKind === 'molecule' ? 'new-molecule' : 'current-document';
    const fragment = validateFragmentShape(command.fragment), geometry = fragmentGeometry(fragment, context);
    const enzymes = [...new Set([fragment.left, fragment.right].flatMap(end => end.source.kind === 'cut' ? [end.source.enzymeName] : []))];
    if (!enzymes.length) throw businessError('SELECTION_MATERIAL_CUT_REQUIRED');
    const computed = await computeOperationCandidates({ project, request, command: { method: 'restriction', inputIds: [command.sequenceId], formValues: { enzymes }, source: { output_name: name } } });
    warnings = computed.warnings;
    // Natural boundaries are the original physical strand extents, not arbitrary range ends.
    const leftOverhang = data.overhang_crick_3prime ?? 0, rightOverhang = data.overhang_watson_3prime ?? 0;
    for (const [end, top, bottom] of [
      [fragment.left, Math.max(0, leftOverhang), Math.max(0, -leftOverhang)],
      [fragment.right, context.length + Math.min(0, rightOverhang), context.length - Math.max(0, rightOverhang)],
    ] as const) {
      if (end.source.kind === 'natural' && (end.top.position !== top || end.bottom.position !== bottom)) throw businessError('SELECTION_MATERIAL_DIGEST_MISMATCH');
    }
    const mod = (position: number) => context.circular ? (position % context.length + context.length) % context.length : position;
    const matches = (cut: Source['left_edge'], end: FragmentEndpoint, top: number, bottom: number) => end.source.kind === 'natural'
      ? cut == null
      : cut?.enzyme === end.source.enzymeName && cut.boundary?.position === mod(top) && cut.overhang === top - bottom;
    const candidates = computed.candidates.filter(candidate => matches(candidate.source.left_edge, fragment.left, geometry.watsonStart, geometry.crickStart)
      && matches(candidate.source.right_edge, fragment.right, geometry.watsonEnd, geometry.crickEnd));
    if (candidates.length !== 1) throw businessError('SELECTION_MATERIAL_DIGEST_MISMATCH', { count: candidates.length });
    const candidate = candidates[0];
    const applied = applyOperationCandidate(project, candidate);
    proposed = validateProject(applied.project); outputId = applied.outputId;
    retainReplayRecipe(proposed, candidate, computed, { outputId });
  } else {
    destination = 'new-molecule';
    const span = validateSpan(command.span, context);
    const edited = prepareSequenceEdit(data, [
      normalizeEditEvent({ kind: 'extract', span }), normalizeEditEvent({ kind: 'topology', circular: false }),
      normalizeEditEvent({ kind: 'ends', overhang_crick_3prime: 0, overhang_watson_3prime: 0, endChemistry: { watson5Prime: 'OH', crick5Prime: 'OH' } }),
    ]);
    // Names are material data; extraction always appends even when all bases are selected.
    edited.sequenceData.name = name;
    outputId = 1;
    proposed = buildProject({ materials: [moleculeFromSequenceData(edited.sequenceData, { id: outputId })], primers: project.strategy.primers });
  }
  writeMaterialName(proposed, outputId, name);
  const { sequence } = projectMolecule(proposed, outputId);
  return { kind: 'project' as const, project: proposed, destination, outputId, sequence, ...sequenceSummary(sequence, projectSequenceData(proposed, outputId)),
    label: { code: 'SELECTION_MATERIAL_CREATED', params: {} }, warnings };
}
