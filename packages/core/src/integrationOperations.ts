
import { businessError } from '@molbench/protocol/errors';
import { readDto } from '@molbench/protocol/messageCodec';
import { assertJson } from './document/shared.ts';
import { validateSpan, validateLocation, rangeLength } from '@molbench/protocol/coordinates';
export { summarizePrimerBinding } from './biologicalChecks.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import designTypeStrategies from '@molbench/utils/designTypeStrategies';
import type { ExtensionMap } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectModel.ts';

type BuildInput = Parameters<typeof designTypeStrategies.gibson_assembly.buildRequest>[0];
type TemplateMolecules = Parameters<typeof designTypeStrategies.simple_pair.buildRequest>[0]['moleculesById'];
type DesignOptions = Record<string, unknown>;
type DesignCommand = {
  method?: string;
  templates?: readonly unknown[];
  options?: DesignOptions;
  spacers?: readonly unknown[];
};

export { primerCheckRoutes } from './primerChecks.ts';
export const coordinateSystem = 'canonical unrolled half-open spans and explicit interbase boundaries';
const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
export function buildPrimerDesign(strategy: ValidatedProject['strategy'], command: DesignCommand) {
  const method = command.method || 'gibson_assembly';
  if (method !== 'gibson_assembly' && method !== 'simple_pair' && method !== 'homologous_recombination' && method !== 'gateway_bp' && method !== 'ebic') throw businessError('UNSUPPORTED_DESIGN_METHOD');
  if (command.options !== undefined && !object(command.options)) throw businessError('INVALID_REQUEST', {}, { field: 'options' });
  if (command.templates !== undefined && !Array.isArray(command.templates)) throw businessError('INVALID_REQUEST', {}, { field: 'templates' });
  const options = command.options || {};
  assertJson(options, 'options');
  if (options.circular != null && typeof options.circular !== 'boolean') throw businessError('INVALID_REQUEST', {}, { field: 'options.circular' });
  const templates = command.templates?.map((template, index) => readDto('PrimerDesignTemplate', template, 'templates[' + index + ']'));
  const spacers = command.spacers;
  if (spacers !== undefined && (!Array.isArray(spacers) || !spacers.every((value): value is string => typeof value === 'string'))) throw businessError('INVALID_REQUEST', {}, { field: 'spacers' });
  if (!Array.isArray(templates) || !templates.length) throw businessError('DESIGN_TEMPLATES_REQUIRED');
  if (method === 'simple_pair' && templates.length !== 1) throw businessError('SIMPLE_PAIR_TEMPLATE_COUNT');
  if (method === 'homologous_recombination' && templates.length !== 2) throw businessError('HR_TEMPLATE_COUNT');
  if (method === 'gateway_bp' && templates.length !== 1) throw businessError('GATEWAY_BP_TEMPLATE_COUNT');
  if (method === 'ebic' && templates.length !== 1) throw businessError('EBIC_TEMPLATE_COUNT');
  const moleculesById: { -readonly [Id in keyof TemplateMolecules]: TemplateMolecules[Id] } = {};
  const rois: Array<BuildInput['rois'][number]> = [];
  const orientations: Array<BuildInput['fragmentOrientations'][number]> = [];
  const sequenceIds: Array<BuildInput['sequenceIds'][number]> = [];
  for (const [index, ref] of templates.entries()) {
    const sequence = strategy.sequences.find(x => x.id === ref.sequenceId);
    if (!sequence) throw businessError('DESIGN_TEMPLATE_NOT_FOUND', { v0: ref.sequenceId ?? '?' });
    const data = recordMolecule(sequence); moleculesById[sequence.id] = data;
    sequenceIds.push(sequence.id);
    const context = { length: data.sequence.length, circular: !!data.circular };
    const location = ref.location ?? { operator: 'join', parts: [{ span: validateSpan(ref.span ?? { start: 0, end: data.sequence.length }, context), strand: ref.strand ?? 1 }] };
    validateLocation(location, context);
    // A pure-insertion site (a single boundary part) is the zero-length exception;
    // span replacement keeps requiring a nonempty footprint.
    const boundaryOnly = location.parts.length === 1 && location.parts[0].boundary !== undefined;
    if (rangeLength(location, context) === 0 && !boundaryOnly) throw businessError('INVALID_RANGE');
    if (ref.strand !== undefined && ref.strand !== 1 && ref.strand !== -1) throw businessError('INVALID_STRAND');
    // Only HR fixes the amplification roles (insert amplified, target not); every other
    // method keeps the amplify flag the caller supplied.
    if (method === 'homologous_recombination') ref.amplify = index === 0;
    rois.push({ location }); orientations.push(ref.strand === -1 ? 'reverse' : 'forward');
  }
  const paramsForRequest: ExtensionMap = { ...(method === 'ebic' ? { max_inside: 50, max_outside: 20, target_tm: 61, target_tm_tolerance: 3, padding_left: 1000, padding_right: 1000 } : { minimal_hybridization_length: 15, target_tm: 60 }), ...(method === 'gibson_assembly' || method === 'homologous_recombination' ? { homology_length: 30 } : {}), ...options };
  if (options.overlap !== undefined) { paramsForRequest.homology_length = options.overlap; delete paramsForRequest.overlap; }
  if (options.targetTm !== undefined) { paramsForRequest.target_tm = options.targetTm; delete paramsForRequest.targetTm; }
  if (options.targetTmTolerance !== undefined) { paramsForRequest.target_tm_tolerance = options.targetTmTolerance; delete options.targetTmTolerance; }
  if (method === 'ebic') {
    if (options.maxInside !== undefined) { paramsForRequest.max_inside = options.maxInside; delete options.maxInside; }
    if (options.maxOutside !== undefined) { paramsForRequest.max_outside = options.maxOutside; delete options.maxOutside; }
    if (options.paddingLeft !== undefined) { paramsForRequest.padding_left = options.paddingLeft; delete options.paddingLeft; }
    if (options.paddingRight !== undefined) { paramsForRequest.padding_right = options.paddingRight; delete options.paddingRight; }
  }
  if (method === 'ebic' && options.ebic_settings !== undefined) {
    if (!object(options.ebic_settings)) throw businessError('INVALID_REQUEST', {}, { field: 'options.ebic_settings' });
    paramsForRequest.ebic_settings = options.ebic_settings;
  }
  const built = designTypeStrategies[method].buildRequest({ sequences: strategy.sequences, sequenceIds, rois, fragmentOrientations: orientations,
    spacers: spacers || Array(method === 'simple_pair' || method === 'homologous_recombination' || method === 'gateway_bp' ? 2 : templates.length + (options.circular === false ? 1 : 0)).fill(''), isAmplified: templates.map(t => t.amplify !== false), moleculesById, paramsForRequest, circularAssembly: options.circular ?? true });
  return { ...built, requestData: { ...built.requestData, settings: strategy.globalPrimerSettings }, templates };
}
