import { t, errorDisplayMessage } from '@molbench/i18n';
import { validateSpan, validateLocation, rangeLength, CoordinateError } from '@molbench/protocol/coordinates';
import { getPcrTemplateSequenceId } from '@molbench/core/document/projectGraph';
import { recordMolecule } from '@molbench/utils/sequenceRecord';

import { businessError } from '@molbench/protocol/errors';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { PrimerDesignTemplate } from '@molbench/protocol/schema';
import type { buildPrimerDesign } from '@molbench/core/integrationOperations';

type TaskStrategy = Pick<ProjectSnapshotData, 'sources' | 'sequences'>;
type TaskSource = TaskStrategy['sources'][number];
type TaskTemplate = PrimerDesignTemplate & { name?: string; length: number; circular: boolean };
type TaskCommandInput = { templates: readonly TaskTemplate[]; method: NonNullable<Parameters<typeof buildPrimerDesign>[1]['method']>; tm?: number | string; annealing?: number | string; homology?: number | string; circular?: boolean; spacers?: readonly string[]; gateway?: { left_site: string; right_site: string; left_strand: 1 | -1; right_strand: 1 | -1; filler_bases: string }; maxInside?: number | string; maxOutside?: number | string; targetTm?: number | string; targetTmTolerance?: number | string; paddingLeft?: number | string; paddingRight?: number | string; ebicSettings?: Record<string, unknown> };

const gibsonTypes: readonly TaskSource['type'][] = ['GibsonAssemblySource', 'InFusionSource', 'InVivoAssemblySource'];
export function taskPrimerTemplates(strategy: TaskStrategy, sourceId: TaskSource['id'], assemblyId?: number | '') {
  const source = strategy.sources.find(item => item.id === sourceId);
  if (!source) throw new Error(errorDisplayMessage(businessError('STEP_NOT_FOUND', { v0: sourceId })));
  const downstream = strategy.sources.filter(item => item.input.some(input => input.sequence === sourceId));
  const assemblies = downstream.filter(item => gibsonTypes.includes(item.type));
  const assembly = assemblies.find(item => item.id === assemblyId);
  const template = (sequenceId: ReturnType<typeof getPcrTemplateSequenceId>, pcrSourceId: TaskSource['id'] | undefined, strand = 1) => {
    const sequence = strategy.sequences.find(item => item.id === sequenceId);
    if (!sequence || sequence.type === 'TemplateSequence') throw new Error(t('ui:template_sequence_pending', { id: sequenceId }));
    const data = recordMolecule(sequence);
    return { sequenceId: sequence.id, ...(pcrSourceId !== undefined ? { sourceId: pcrSourceId } : {}), span: { start: 0, end: data.sequence.length }, strand, amplify: pcrSourceId !== undefined, name: data.name || `DNA #${sequenceId}`, length: data.sequence.length, circular: !!data.circular };
  };
  const pcrTemplate = (pcr: TaskSource, consumingInput?: TaskSource['input'][number]) => {
    const templateInput = pcr.input.length === 1 ? pcr.input[0] : pcr.input[1];
    const strand = (templateInput.reverse_complemented ? -1 : 1) * (consumingInput?.reverse_complemented ? -1 : 1);
    return template(getPcrTemplateSequenceId(pcr), pcr.id, strand);
  };
  const templates = assembly ? assembly.input.map(input => {
    const pcr = strategy.sources.find(item => item.id === input.sequence && item.type === 'PCRSource');
    const output = strategy.sequences.find(item => item.id === input.sequence);
    const designPcr = pcr && (pcr.id === sourceId || !output || output.type === 'TemplateSequence');
    return designPcr ? pcrTemplate(pcr, input) : template(input.sequence, undefined, input.reverse_complemented ? -1 : 1);
  }) : [pcrTemplate(source)];
  return { templates, assemblies, restriction: downstream.find(item => item.type === 'RestrictionAndLigationSource'), assembly };
}

/** EBIC design template: the single insertion-site template, with no preselected amplification role. */
export function ebicTaskTemplate(strategy: TaskStrategy, templateId: TaskStrategy['sequences'][number]['id']) {
  const sequence = strategy.sequences.find(item => item.id === templateId);
  if (!sequence) throw new Error(t('ui:hr_sequence_not_available'));
  if (sequence.type === 'TemplateSequence') throw new Error(t('ui:hr_sequence_pending'));
  const data = recordMolecule(sequence);
  return { sequenceId: sequence.id, span: { start: 0, end: data.sequence.length }, strand: 1, amplify: true, name: data.name || `DNA #${sequence.id}`, length: data.sequence.length, circular: !!data.circular } as TaskTemplate;
}

/** HR design templates: the insert fragment (amplified) and the HR target (insertion site). */
export function hrTaskTemplates(strategy: TaskStrategy, insertId: TaskSource['input'][number]['sequence'], targetId: TaskSource['input'][number]['sequence']) {
  const insert = strategy.sequences.find(item => item.id === insertId);
  const target = strategy.sequences.find(item => item.id === targetId);
  if (!insert || !target) throw new Error(t('ui:hr_sequence_not_available'));
  if (insert.type === 'TemplateSequence' || target.type === 'TemplateSequence') throw new Error(t('ui:hr_sequence_pending'));
  const insertData = recordMolecule(insert);
  const targetData = recordMolecule(target);
  // The HR target defaults to a single-base replacement window centred on the molecule,
  // which the boundary mode turns into its insertion site and the span mode edits directly.
  const targetMidpoint = Math.floor(targetData.sequence.length / 2);
  return {
    templates: [
      { sequenceId: insert.id, span: { start: 0, end: insertData.sequence.length }, strand: 1, amplify: true, name: insertData.name || `DNA #${insert.id}`, length: insertData.sequence.length, circular: !!insertData.circular },
      { sequenceId: target.id, span: { start: targetMidpoint, end: targetMidpoint + 1 }, location: { operator: 'join', parts: [{ boundary: { position: targetMidpoint }, strand: 1 }] }, strand: 1, amplify: false, name: targetData.name || `DNA #${target.id}`, length: targetData.sequence.length, circular: !!targetData.circular },
    ] as TaskTemplate[],
  };
}

export function primerTaskCommand({ templates, method, tm, annealing, homology, circular, spacers, gateway, maxInside, maxOutside, targetTm, targetTmTolerance, paddingLeft, paddingRight, ebicSettings }: TaskCommandInput) {
  if (method === 'ebic') {
    const nonNegative = [maxInside, maxOutside, targetTmTolerance, paddingLeft, paddingRight];
    const positive = [targetTm];
    if (!(nonNegative.every(value => value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0)
      && positive.every(value => value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0))) throw new Error(t('ui:primer_design_positive_parameters'));
  }
  else if (![tm, annealing, ...(method === 'gibson_assembly' || method === 'homologous_recombination' ? [homology] : [])].every(value => value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0)) throw new Error(t('ui:primer_design_positive_parameters'));
  for (const item of templates) {
    try {
      const context = { length: item.length, circular: item.circular };
      const range = item.location ? validateLocation(item.location, context) : validateSpan(item.span, context);
      // A pure-insertion HR site is a single interbase boundary (zero-length by design);
      // every other range must still cover at least one base.
      const boundaryOnly = 'parts' in range && range.parts !== undefined && range.parts.length === 1 && range.parts[0].boundary !== undefined;
      if (!rangeLength(range, context) && !boundaryOnly) throw new CoordinateError('COORDINATE_EMPTY_RANGE');
    }
    catch (error) {
      if (!(error instanceof CoordinateError)) throw error;
      if (error.code === 'COORDINATE_EMPTY_RANGE') throw error;
      throw new Error(t('ui:primer_roi_within_template'));
    }
  }
  const options: Record<string, unknown> = method === 'ebic'
    ? {
        max_inside: Number(maxInside),
        max_outside: Number(maxOutside),
        target_tm: Number(targetTm),
        target_tm_tolerance: Number(targetTmTolerance),
        padding_left: Number(paddingLeft),
        padding_right: Number(paddingRight),
        ...(ebicSettings ? { ebic_settings: ebicSettings } : {}),
      }
    : {
        target_tm: Number(tm),
        minimal_hybridization_length: Number(annealing),
        ...(method === 'gibson_assembly' || method === 'homologous_recombination' ? { homology_length: Number(homology) } : {}),
        ...(method === 'gibson_assembly' ? { circular } : {}),
        ...((method === 'homologous_recombination' || method === 'gateway_bp') && spacers ? { spacers } : {}),
        ...(method === 'gateway_bp' && gateway ? { left_site: gateway.left_site, right_site: gateway.right_site, left_strand: gateway.left_strand, right_strand: gateway.right_strand, filler_bases: gateway.filler_bases } : {}),
      };
  return { method, templates: templates.map(({ name, length, circular: templateCircular, ...item }) => item), options };
}

/** One amplification insert for the Gateway BP form; the template is the PCR template. */
export function gatewayTaskTemplate(strategy: TaskStrategy, insertId: TaskSource['input'][number]['sequence']): TaskTemplate {
  const insert = strategy.sequences.find(item => item.id === insertId);
  if (!insert || insert.type === 'TemplateSequence') throw new Error(t('ui:gateway_sequence_pending'));
  const data = recordMolecule(insert);
  return { sequenceId: insert.id, span: { start: 0, end: data.sequence.length }, strand: 1, amplify: true, name: data.name || `DNA #${insert.id}`, length: data.sequence.length, circular: !!data.circular };
}
