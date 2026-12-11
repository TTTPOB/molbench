import type { Source } from '@molbench/protocol/schema';
import type { ValidatedProject } from '../document/projectEnvelope.ts';
import { businessError } from '@molbench/protocol/errors';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { lookupMaterialName, uniqueMaterialName } from '@molbench/utils/materialNames';
import { assertStepInputDependencies } from '../document/projectGraph.ts';
// Mature Source form request builders, shared by human tasks and public commands.
export const molecularTypes = {
  gibson_assembly: 'GibsonAssemblySource', ligation: 'LigationSource', restriction: 'RestrictionEnzymeDigestionSource',
  restriction_and_ligation: 'RestrictionAndLigationSource', pcr: 'PCRSource', oligonucleotide_hybridization: 'OligoHybridizationSource',
  homologous_recombination: 'HomologousRecombinationSource', crispr: 'CRISPRSource', gateway: 'GatewaySource',
  cre_lox_recombination: 'CreLoxRecombinationSource', recombinase: 'RecombinaseSource',
  polymerase_extension: 'PolymeraseExtensionSource',
};
const assemblyTypes = ['GibsonAssemblySource', 'OverlapExtensionPCRLigationSource', 'InFusionSource', 'InVivoAssemblySource'];

export type MolecularSourceInput<Fragment = Source['input'][number]> = Record<string, unknown> & Pick<Source, 'id' | 'type' | 'output_name'> & Partial<Pick<Source, 'restriction_enzymes' | 'assembly' | 'recombinases' | 'options' | 'add_primer_features'>> & { input?: Fragment[] };
export type MolecularOptionsInput = Record<string, unknown> & Partial<Pick<Source, 'restriction_enzymes'>>;
type MolecularInput = {
  method: keyof typeof molecularTypes; inputIds?: readonly number[]; primerIds?: readonly number[]; targetSourceId?: number;
  source?: MolecularSourceInput;
  options?: MolecularOptionsInput;
  formValues?: {
    minimalAnnealing?: number | string; allowedMismatches?: number | string; minimalHomology?: number | string;
    addPrimerFeatures?: boolean; circularOnly?: boolean; enzymes?: Source['restriction_enzymes'];
    gatewaySettings?: { greedy?: boolean; reactionType?: Source['reaction_type']; onlyMultiSite?: boolean };
    recombinases?: Source['recombinases']; reverseRecombinase?: boolean; inputContainsGenome?: boolean;
    allowPartialOverlap?: boolean; bluntLigation?: boolean;
  };
};
export function buildRequest(project: ValidatedProject, { method, inputIds, primerIds, options = {}, formValues = {}, targetSourceId, source: supplied = {} }: MolecularInput) {
  const strategy = project.strategy;
  if (!Object.hasOwn(molecularTypes, method)) throw businessError('INVALID_MOLECULAR_METHOD');
  const currentSource = targetSourceId === undefined ? supplied : strategy.sources.find(source => source.id === targetSourceId);
  if (!currentSource) throw businessError('STEP_NOT_FOUND', { v0: targetSourceId });
  const retainedSource: Source = { input: [], restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...currentSource, ...(supplied.type !== undefined ? { type: supplied.type } : {}), ...(supplied.output_name !== undefined ? { output_name: supplied.output_name } : {}) };
  const type = retainedSource.type || molecularTypes[method];
  inputIds ??= retainedSource.input.map(ref => ref.sequence).filter((id): id is number => strategy.sequences.some(sequence => sequence.id === id));
  if (!Array.isArray(inputIds) || inputIds.some(id => !Number.isSafeInteger(id))) throw businessError('INVALID_INPUT_IDS');
  assertStepInputDependencies(strategy, targetSourceId, inputIds);
  const sequences = inputIds.map(id => {
    const sequence = strategy.sequences.find(sequence => sequence.id === id);
    if (!sequence || sequence.type === 'TemplateSequence') throw businessError('INPUT_SEQUENCE_NOT_FOUND', { v0: id });
    return recordMolecule(sequence);
  });
  const overlapPcr = type === 'OverlapExtensionPCRLigationSource';
  const oligo = method === 'oligonucleotide_hybridization';
  if (oligo && (typeof retainedSource.output_name !== 'string' || !retainedSource.output_name.trim())) throw businessError('MATERIAL_NAME_REQUIRED', { field: 'source.output_name' });
  if (!oligo && !sequences.length) throw businessError('INPUT_IDS_REQUIRED');
  if (['restriction', 'pcr', 'polymerase_extension'].includes(method) && sequences.length !== 1) throw businessError('SINGLE_INPUT_REQUIRED', { v0: method });
  const usedIds = [...strategy.sources, ...strategy.sequences, ...strategy.primers].map(item => item.id);
  const id = targetSourceId ?? supplied.id ?? Math.max(0, ...usedIds) + 1;
  if (!Number.isSafeInteger(id) || id <= 0 || targetSourceId === undefined && usedIds.includes(id)) throw businessError('INVALID_SOURCE_ID', { v0: id });
  const source: Source = { restriction_enzymes: [], assembly: [], recombinases: [], options: [], ...supplied, id, input: inputIds.map(sequence => ({ sequence })), ...(retainedSource.output_name !== undefined ? { output_name: retainedSource.output_name } : {}) };
  let requestPrimers: ValidatedProject['strategy']['primers'] | undefined;
  let guides: ValidatedProject['strategy']['primers'] | undefined;
  let params: Record<string, unknown> = {};
  const f = formValues;
  if (method === 'pcr' || oligo || method === 'crispr') {
    primerIds ??= (supplied.input || retainedSource.input).map(ref => ref.sequence).filter((id): id is number => strategy.primers.some(primer => primer.id === id));
    if (oligo && primerIds.length === 1) primerIds = [primerIds[0], primerIds[0]];
    if (!Array.isArray(primerIds) || (method === 'crispr' ? primerIds.length === 0 : primerIds.length !== 2)) throw businessError('PRIMER_REFERENCES_REQUIRED');
    const primers = primerIds.map(id => {
      const primer = strategy.primers.find(primer => primer.id === id);
      if (!primer) throw businessError('PRIMER_NOT_FOUND', { v0: id });
      return primer;
    });
    if (method === 'crispr') guides = primers;
    else {
      requestPrimers = primers;
      source.input = (oligo ? primerIds : [primerIds[0], inputIds[0], primerIds[1]]).map(sequence => ({ sequence }));
      params = { minimal_annealing: f.minimalAnnealing ?? 12,
        ...(!oligo ? { allowed_mismatches: f.allowedMismatches ?? 0 } : {}) };
      if (!oligo) source.add_primer_features = f.addPrimerFeatures ?? supplied.add_primer_features ?? false;
    }
  }
  if (assemblyTypes.includes(type) || method === 'gibson_assembly') {
    source.type = type;
    params = { minimal_homology: f.minimalHomology ?? 20, circular_only: f.circularOnly ?? false };
    if (overlapPcr) {
      primerIds ??= retainedSource.forward_primer != null || retainedSource.reverse_primer != null
        ? [retainedSource.forward_primer, retainedSource.reverse_primer].filter((id): id is number => id != null) : [];
      if (primerIds.length !== 0 && primerIds.length !== 2) throw businessError('PRIMER_REFERENCES_REQUIRED');
      if (primerIds.length) {
        requestPrimers = primerIds.map(id => {
          const primer = strategy.primers.find(primer => primer.id === id);
          if (!primer) throw businessError('PRIMER_NOT_FOUND', { v0: id });
          return primer;
        });
        [source.forward_primer, source.reverse_primer] = primerIds;
        params.minimal_annealing = f.minimalAnnealing ?? 12;
        params.allowed_mismatches = f.allowedMismatches ?? 0;
      } else {
        delete source.forward_primer; delete source.reverse_primer; delete source.overlap_pcr;
      }
    }
  } else if (method === 'restriction_and_ligation') {
    const enzymes = f.enzymes ?? supplied.restriction_enzymes;
    if (!enzymes?.length) throw businessError('RESTRICTION_ENZYMES_REQUIRED');
    source.restriction_enzymes = enzymes;
    params = { circular_only: f.circularOnly ?? false };
  } else if (method === 'restriction') {
    const enzymes = f.enzymes ?? options.restriction_enzymes;
    if (!enzymes?.length && supplied.left_edge == null && supplied.right_edge == null) throw businessError('RESTRICTION_ENZYMES_REQUIRED');
    params = enzymes ? { restriction_enzymes: enzymes } : {};
  } else if (method === 'gateway') {
    source.greedy = f.gatewaySettings?.greedy ?? supplied.greedy ?? false;
    source.reaction_type = f.gatewaySettings?.reactionType ?? supplied.reaction_type;
    if (!source.reaction_type) throw businessError('REACTION_TYPE_REQUIRED');
    params = { circular_only: f.circularOnly ?? true, only_multi_site: f.gatewaySettings?.onlyMultiSite ?? true };
  } else if (method === 'recombinase') {
    const recombinases = f.recombinases ?? supplied.recombinases;
    if (!recombinases?.length) throw businessError('RECOMBINASE_REQUIRED');
    source.recombinases = recombinases;
    params = { reverse_recombinase: f.reverseRecombinase ?? false, input_contains_genome: f.inputContainsGenome ?? false };
  } else if (method === 'ligation') {
    params = { allow_partial_overlap: f.allowPartialOverlap ?? false, circular_only: f.circularOnly ?? false, blunt: f.bluntLigation ?? false };
  } else if (method === 'homologous_recombination' || method === 'crispr') {
    if (sequences.length !== 2) throw businessError('RECOMBINATION_INPUTS_REQUIRED');
    params = { minimal_homology: f.minimalHomology ?? 40 };
  }
  // Exact AssemblyFragment histories are needed by replay, not reconstructed in React.
  const assemblyInput = supplied.input;
  if (assemblyInput?.some(ref => ref.type === 'AssemblyFragment')) {
    const known = new Set<NonNullable<Source['input']>[number]['sequence']>([...inputIds, ...(primerIds || [])]);
    if (assemblyInput.some(ref => !known.has(ref.sequence)) || inputIds.some(id => !assemblyInput.some(ref => ref.sequence === id))) throw businessError('COMPLETED_INPUT_REFERENCE_MISMATCH');
    source.input = structuredClone(assemblyInput);
  }
  params = { ...params, ...options };
  // HTML number inputs and public JSON numbers share the same backend request.
  for (const key of ['minimal_annealing', 'allowed_mismatches', 'minimal_homology']) {
    if (typeof params[key] === 'string' && params[key] !== '') params[key] = Number(params[key]);
  }
  if (!oligo && !retainedSource.output_name?.trim()) {
    const previous = strategy.sequences.find(sequence => sequence.id === targetSourceId && sequence.type !== 'TemplateSequence');
    const names = strategy.sequences.map(sequence => lookupMaterialName(sequence.id, sequence.molecular_content ?? {}, project).name ?? '');
    const inputName = lookupMaterialName(inputIds[0], sequences[0], project).name || 'DNA';
    const enzymes = options.restriction_enzymes ?? f.enzymes ?? source.restriction_enzymes;
    const enzymeNames = enzymes?.length ? enzymes : [source.left_edge?.enzyme, source.right_edge?.enzyme].filter(Boolean);
    const operationName = method === 'pcr' ? 'PCR'
      : method === 'restriction' ? enzymeNames.join('+') || method
        : method === 'gibson_assembly' ? type.replace(/Source$/, '').replace(/Assembly$/, '')
          : method;
    const baseName = (sequences.length === 1 ? `${inputName}_${operationName}` : operationName).replace(/\s+/g, '_');
    retainedSource.output_name = previous ? recordMolecule(previous).name
      : uniqueMaterialName(baseName, names);
    source.output_name = retainedSource.output_name;
  }
  const requestData = { source, sequences, ...(requestPrimers ? { primers: requestPrimers } : {}), ...(guides ? { guides } : {}) };
  return { method, requestData, params, retainedSource, sourceId: id, inputIds, targetSourceId, type };
}
