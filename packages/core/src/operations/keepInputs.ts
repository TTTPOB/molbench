import type { Project } from '@molbench/protocol/schema';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { biologicalContentChanged, directConsumption } from '../document/projectTarget.ts';
import { sameContent } from '../document/shared.ts';
import { primerPhysicalContentChanged } from './primerLibrary.ts';

/** Shared history is resolved by the caller (controller), mirroring prepareRecompute. */
export type BaselineReader = (entryId: string) => Project;

/**
 * CRISPR guides are consumed as sequence only; PCR, annealing, overlap PCR and other
 * physical primer steps consume their 5'/3' end chemistry as a real build input,
 * matching primerPhysicalContentChanged.
 */
function consumesPrimerChemistry(
  source: { type?: string | null } | undefined,
  recipe: { method?: string; sourceType?: string } | undefined,
) {
  if (source?.type === 'CRISPRSource') return false;
  const method = recipe?.method ?? recipe?.sourceType;
  return method !== 'crispr' && method !== 'guide' && method !== 'CRISPRSource';
}

/**
 * Whether two recorded-primer entries match by kind: sequence always, and the 5'/3'
 * end chemistry only when the consuming step actually reads it.
 */
function sameRecordedPrimer(
  before: { sequence?: string; endChemistry?: unknown } | undefined,
  after: { sequence?: string; endChemistry?: unknown } | undefined,
  chemistry: boolean,
) {
  if (before == null || after == null) return false;
  if (!sameContent((before.sequence ?? '').toUpperCase(), (after.sequence ?? '').toUpperCase())) return false;
  if (!chemistry) return true;
  return !primerPhysicalContentChanged(
    { sequence: before.sequence ?? 'X', endChemistry: before.endChemistry as never },
    { sequence: after.sequence ?? 'X', endChemistry: after.endChemistry as never },
  );
}

/**
 * Resolve the project snapshot at the recorded history anchor. Fail closed when a
 * history anchor is recorded but the caller did not supply a baseline reader.
 */
function resolveBaselineProject(
  project: ValidatedProject,
  basisHistoryId: string,
  readBaseline: BaselineReader | undefined,
): ValidatedProject | null {
  if (!basisHistoryId) return project;
  if (!readBaseline) return null;
  return readBaseline(basisHistoryId) as ValidatedProject;
}

function matchesConsumption(
  project: ValidatedProject,
  readProject: ValidatedProject,
  source: ValidatedProject['strategy']['sources'][number],
  recipe: NonNullable<ValidatedProject['replayRecipes']>[number] | undefined,
  current: { materialIds: number[]; primerIds: number[] },
  recordedMaterials: readonly number[],
  recordedPrimers: readonly number[],
  basisHistoryId: string,
) {
  if (current.materialIds.length !== recordedMaterials.length || current.primerIds.length !== recordedPrimers.length) return false;
  for (let index = 0; index < recordedMaterials.length; index += 1) {
    const previous = readProject.strategy.sequences.find(sequence => sequence.id === recordedMaterials[index])?.molecular_content ?? null;
    const now = project.strategy.sequences.find(sequence => sequence.id === current.materialIds[index])?.molecular_content ?? null;
    if (previous == null || now == null || biologicalContentChanged(previous, now)) return false;
  }
  const chemistry = consumesPrimerChemistry(source, recipe);
  for (let index = 0; index < recordedPrimers.length; index += 1) {
    const baseId = recordedPrimers[index];
    // With a history anchor, the historical library IS the exact pre-change primer
    // (sequence and endChemistry, even for recipe-less steps). Without one, prefer the
    // recipe's recorded primer snapshot as a whole rather than mixing live fields.
    const historyPrimer = basisHistoryId ? readProject.strategy.primers.find(primer => primer.id === baseId) : undefined;
    const savedPrimer = (recipe?.primers || []).find(item => item.id === baseId);
    const livePrimer = !basisHistoryId ? readProject.strategy.primers.find(primer => primer.id === baseId) : undefined;
    const previous = historyPrimer ?? savedPrimer ?? livePrimer;
    const now = project.strategy.primers.find(primer => primer.id === current.primerIds[index]);
    if (!previous || !now || !sameRecordedPrimer(previous, now as never, chemistry)) return false;
  }
  return true;
}

/**
 * Whether this step's earliest recorded consumption still matches what it actually
 * consumes now, by real kind. DNA inputs compare by sequence layer; primer-library
 * inputs compare by sequence and (for chemistry-consuming steps) 5'/3' end chemistry.
 * Any differing direct input, changed consumption count/role, unresolved DNA input,
 * or missing baseline reader for a history-anchored baseline refuses the keep.
 */
export function retainedInputUnchanged(project: ValidatedProject, id: number, readBaseline: BaselineReader | undefined) {
  const source = project.strategy.sources.find(candidate => candidate.id === id);
  if (!source) return true;
  const record = project.keepInputBaselines?.find(baseline => baseline.sequenceId === id);
  const recipe = project.replayRecipes?.[id];
  const current = directConsumption(project, id);
  if (!record) {
    if (!recipe) return true;
    const basisHistoryId = recipe.basisHistoryId || '';
    const readProject = resolveBaselineProject(project, basisHistoryId, readBaseline);
    if (!readProject) return false;
    const recordedMaterials = recipe.basisSequenceIds.length ? recipe.basisSequenceIds : recipe.sequenceIds;
    const recordedPrimers = (recipe.primers || []).map(primer => primer.id).filter((primerId): primerId is number => primerId != null);
    return matchesConsumption(project, readProject, source, recipe, current, recordedMaterials, recordedPrimers, basisHistoryId);
  }
  const basisHistoryId = record.basisHistoryId || '';
  const readProject = resolveBaselineProject(project, basisHistoryId, readBaseline);
  if (!readProject) return false;
  return matchesConsumption(project, readProject, source, recipe, current, record.basisSequenceIds || [], record.basisPrimerIds || [], basisHistoryId);
}
