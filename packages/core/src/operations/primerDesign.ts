import type { Command } from '@molbench/protocol';
import type { PrimerDesignTemplate, TemplateBasis } from '@molbench/protocol/schema';
import { businessError } from '@molbench/protocol/errors';
import { dnaNonEmpty, type SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { primerDesign } from '../builders/index.ts';
import { getNextUniqueId } from '../document/projectGraph.ts';
import { validateProject, type ValidatedProject } from '../document/projectModel.ts';
import { uniquePrimerName } from '../document/primerEdits.ts';
import type { StoredCandidate } from '../document/candidateContracts.ts';
import { buildPrimerDesign } from '../integrationOperations.ts';
import { checkPrimerSet } from '../primerChecks.ts';
import type { AlgorithmApi } from '../runtime/api.ts';
import { clone } from '../runtime/values.ts';
import { linkTaskPrimerPairs } from '../taskPrimerCandidates.ts';
import { normalizePrimer, validatePrimer } from './primerLibrary.ts';

type DesignContext = {
  api: AlgorithmApi;
  selectedData: (id: unknown) => SequencedMolecule;
  templateBasis: (id: number | null | undefined) => TemplateBasis;
};
type DesignCandidate = Extract<StoredCandidate, { kind: 'primers' }>;
type CheckInput = Parameters<typeof checkPrimerSet>[0];

async function checkDesign({ api, selectedData, templateBasis }: DesignContext, project: ValidatedProject,
  primers: CheckInput['primers'], templateRefs: (PrimerDesignTemplate | null)[], knownBindings: CheckInput['knownBindings']) {
  const templates = templateRefs.map(ref => ref ? { ...ref, data: selectedData(ref.sequenceId) } : null);
  const checked = await checkPrimerSet({ primers, project, templates, knownBindings, settings: project.strategy.globalPrimerSettings, api });
  checked.primerChecks = checked.primerChecks.map((primer, i) => primer.bindingSearch ? {
    ...primer,
    bindingSearch: { ...primer.bindingSearch, templateBasis: templateBasis(templateRefs[i]?.sequenceId) }
  } : primer);
  return checked;
}

export function primerDesignPreviewCandidate({ project, built, primers, templateRefs, pairs, checked }: {
  project: ValidatedProject; built: ReturnType<typeof buildPrimerDesign>; primers: ReturnType<typeof validatePrimer>[];
  templateRefs: (PrimerDesignTemplate | null)[]; pairs: ReturnType<typeof linkTaskPrimerPairs>; checked: Awaited<ReturnType<typeof checkPrimerSet>>;
}) {
  return { candidateId: `primers-${crypto.randomUUID()}`, kind: 'primers' as const, project, label: { code: 'DESIGNED_PRIMERS_LABEL', params: { v0: built.endpoint, v1: primers.length } }, primers, templateRefs, pairs, ...checked, warnings: [] };
}

export async function preparePrimerDesign(original: ValidatedProject, command: Extract<Command, { operation: 'previewPrimerDesign' }>, context: DesignContext) {
  const built = buildPrimerDesign(original.strategy, command);
  const result = await context.api(`primer_design/${built.endpoint}`, built.requestData, built.params);
  const project = clone(original), start = getNextUniqueId(project.strategy);
  const primers = result.primers.filter((primer): primer is NonNullable<typeof primer> => !!primer).map((primer, i) => validatePrimer({ ...primer, id: start + i }, 'primers[' + i + ']'));
  for (const primer of primers) {
    primer.name = uniquePrimerName(primer.name, project.strategy.primers);
    project.strategy.primers.push(primer);
  }
  const originalIndices = result.primers.flatMap((primer, i) => primer ? [i] : []);
  const knownBindings = originalIndices.map(index => result.bindings?.find(binding => binding.primer_index === index));
  const templateRefs = knownBindings.map((binding, i) => {
    const ref = built.templates[binding?.template_index ?? Math.floor(originalIndices[i] / 2)];
    return ref || (binding ? { sequenceId: binding.template_sequence_id, strand: binding.template_strand } : null);
  });
  const checked = await checkDesign(context, project, primers, templateRefs, knownBindings);
  const pairs = linkTaskPrimerPairs(project, built.templates, primers, built.endpoint);

  const design = primerDesign({ method: built.endpoint, params: built.params, templates: built.templates, pairs, bindings: checked.primerChecks, pairChecks: checked.pairChecks });
  project.primerDesigns = [...(project.primerDesigns || []), design];
  return { method: 'primer_design', params: built.params, inputs: built.templates, candidates: [primerDesignPreviewCandidate({ project, built, primers, templateRefs, pairs, checked })] };
}

/** Recheck a private candidate copy; the active preview stays untouched until acceptance. */
export async function editPrimerDesign(candidate: DesignCandidate, command: Extract<Command, { operation: 'previewEditPrimerCandidate' }>, context: DesignContext) {
  const index = candidate.primers.findIndex(primer => primer.id === command.primerId);
  if (index < 0) throw businessError('WORKBENCH_COMMANDS_MISSING_CANDIDATE_PRIMER');
  const { name, sequence, notes, oligoFeatures } = command.change;
  if (typeof name !== 'string' || !name.trim() || typeof sequence !== 'string' || !dnaNonEmpty.test(sequence)) throw businessError('WORKBENCH_COMMANDS_INVALID_PRIMER');
  candidate.primers[index] = {
    ...normalizePrimer({
      ...candidate.primers[index], id: command.primerId, name: name.trim(), sequence,
      ...(notes !== undefined ? { notes } : {}), ...(oligoFeatures !== undefined ? { oligoFeatures } : {})
    }, 'change'), sequence
  };
  const project = candidate.project;
  project.strategy.primers = project.strategy.primers.map(primer => candidate.primers.find(item => item.id === primer.id) || primer);
  validateProject(project);
  const design = project.primerDesigns.pop();
  if (!design) throw businessError('WORKBENCH_COMMANDS_NOT_PRIMER_CANDIDATE');
  // The changed physical oligo no longer has the algorithm's original footprint.
  const knownBindings = candidate.primerChecks.map((primer, i) => i === index ? [] : primer.bindings);
  const checked = await checkDesign(context, project, candidate.primers, candidate.templateRefs, knownBindings);
  project.primerDesigns.push({ ...design, bindings: checked.primerChecks, pairChecks: checked.pairChecks });
  candidate.candidateId = `primers-${crypto.randomUUID()}`;
  Object.assign(candidate, checked);
}
