// Read-only step summary for the process graph details dialog. Every value comes
// from recorded project state; nothing here runs analysis or edits project data.

import { validateContext } from '@molbench/protocol/coordinates';
import { recordedPCR, recordedPCRBindingLength } from '@molbench/core/document/projectGraph';
import { recordedSpanLength, recordedSpanToDisplay } from './cloningSchematic/schematicSpan.ts';
import { cloningSchematicModel } from './cloningSchematic/cloningSchematicModel';

import type { Source, ReplayRecipe } from '@molbench/protocol/schema';
import type { CloningSchematicModel } from './cloningSchematic/cloningSchematicModel';

type ModelOptions = Parameters<typeof cloningSchematicModel>[0];
type DetailsOptions = Omit<ModelOptions, 'source'> & {
  source: ModelOptions['source'] & Pick<Source, 'minimal_homology' | 'recombinases'> & Partial<Pick<Source, 'minimal_annealing' | 'reaction_type'>> & { id: number };
  product: ReturnType<ModelOptions['readMolecule']>;
  recipe?: Pick<ReplayRecipe, 'params'> | null;
};

const toCount = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value)) return Number(value);
  return null;
};

const assemblyTypes = new Set<Source['type']>(['LigationSource', 'GibsonAssemblySource', 'OverlapExtensionPCRLigationSource',
  'InFusionSource', 'InVivoAssemblySource', 'GatewaySource', 'CreLoxRecombinationSource', 'RecombinaseSource',
  'RestrictionAndLigationSource']);

// A PCR source records [forward primer, template, reverse primer]; assembly
// operations record their fragments in assembly order.
export function inputRole(type: Source['type'], index: number) {
  if (type === 'PCRSource') return ['forwardPrimer', 'template', 'reversePrimer'][index] || 'fragment';
  if (type === 'OligoHybridizationSource') return 'primer';
  if (type === 'CRISPRSource') return index === 0 ? 'template' : index === 1 ? 'fragment' : 'primer';
  if (type === 'HomologousRecombinationSource') return index === 0 ? 'template' : 'fragment';
  if (type === 'RestrictionEnzymeDigestionSource') return index === 0 ? 'template' : 'fragment';
  return 'fragment';
}

function cutEnzymes(source: DetailsOptions['source']) {
  return [source?.left_edge, source?.right_edge]
    .map(edge => edge?.enzyme).filter(Boolean);
}

type OperationParam =
  | { id: 'enzymes' | 'reactionType' | 'recombinases'; value: string }
  | { id: 'minimalAnnealing' | 'minimalHomology'; value: number }
  | { id: 'assemblyOrder'; value: Pick<CloningSchematicModel['inputs'][number], 'name' | 'reverseComplemented'>[] };

export function recordedLength(source: Partial<Pick<Source, 'minimal_annealing' | 'minimal_homology'>>, recipe: DetailsOptions['recipe'], field: 'minimal_annealing' | 'minimal_homology') {
  return toCount(source[field] ?? recipe?.params?.[field]);
}

function operationParams({ source, recipe, fragments }: Pick<DetailsOptions, 'source' | 'recipe'> & { fragments: readonly Pick<CloningSchematicModel['inputs'][number], 'name' | 'reverseComplemented'>[] }) {
  const params: OperationParam[] = [];
  const enzymes = [...new Set([...source.restriction_enzymes,
    ...cutEnzymes(source)])];
  if (enzymes.length) params.push({ id: 'enzymes', value: enzymes.join(', ') });
  const annealing = recordedLength(source, recipe, 'minimal_annealing');
  if (annealing !== null) params.push({ id: 'minimalAnnealing', value: annealing });
  const homology = recordedLength(source, recipe, 'minimal_homology');
  if (homology !== null) params.push({ id: 'minimalHomology', value: homology });
  if (source?.reaction_type) params.push({ id: 'reactionType', value: String(source.reaction_type) });
  const recombinases = source.recombinases
    .map(item => item?.name).filter(Boolean);
  if (recombinases.length) params.push({ id: 'recombinases', value: recombinases.join(', ') });
  if (assemblyTypes.has(source?.type) && fragments.length > 1) {
    params.push({ id: 'assemblyOrder',
      value: fragments.map(({ name, reverseComplemented }) => ({ name, reverseComplemented })) });
  }
  return params;
}

function productSummary({ product }: Pick<DetailsOptions, 'product'>) {
  const length = toCount(product?.sequence?.length);
  if (length === null) return null;
  return {
    length,
    circular: Boolean(product?.circular),
    leftOverhang: toCount(product?.overhang_crick_3prime) ?? 0,
    rightOverhang: toCount(product?.overhang_watson_3prime) ?? 0,
  };
}

/**
 * Build the dialog summary of one recorded step.
 * `product` is this step's recorded molecule, `readMolecule` reads its inputs,
 * `recipe` is the recorded replay request of this step, and `nameOf`
 * resolves a material display name.
 */
export function stepDetails({ source, product, readMolecule, primers = [], recipe = null, nameOf = (id) => `#${id}` }: DetailsOptions) {
  const primerById = new Map(primers.map(primer => [primer.id, primer]));
  const schematic = cloningSchematicModel({ source, readMolecule: id => id === source.id ? product : readMolecule(id), primers, nameOf });
  const edges = source.input;
  const pcr = recordedPCR(source);
  const pcrTemplate = source?.type === 'PCRSource' ? edges[1] : null;

  const inputs = edges.map((edge, index) => {
    const id = edge?.sequence;
    const primer = primerById.get(id);
    const record = schematic?.pcr ? (index === 1 ? schematic.pcr.template : null) : schematic?.inputs[index];
    const range = record?.usedSpan;
    const context = range && record ? validateContext({ length: record.length, circular: !!record.circular }) : null;
    return {
      retained: range && context ? { ...recordedSpanToDisplay(range, context), wrap: range.end > context.length,
        length: recordedSpanLength(range, context) } : null,
      id,
      index,
      role: inputRole(source?.type, index),
      isPrimer: Boolean(primer),
      name: primer?.name || nameOf(id),
      length: typeof primer?.sequence === 'string' ? primer.sequence.length : toCount(id == null ? undefined : readMolecule(id)?.sequence?.length),
      reverseComplemented: Boolean(edge?.reverse_complemented),
    };
  });

  for (const [index, binding] of (pcr || []).entries()) {
    if (source.type === 'PCRSource') break;
    const primer = primerById.get(binding.primerId);
    inputs.push({ id: binding.primerId, index: edges.length + index, role: index ? 'reversePrimer' : 'forwardPrimer',
      isPrimer: true, name: primer?.name || nameOf(binding.primerId), length: primer?.sequence?.length ?? null,
      reverseComplemented: false, retained: null });
  }
  const primerInputs = inputs.flatMap(item => {
    const primer = primerById.get(item.id);
    if (!primer) return [];
    const sequence = typeof primer.sequence === 'string' ? primer.sequence : null;
    const binding = pcr?.find(entry => entry.primerId === item.id && entry.strand === (item.role === 'reversePrimer' ? -1 : 1));
    const templateLocation = binding?.binding ?? null;
    const tailLength = binding && sequence !== null ? sequence.length - recordedPCRBindingLength(binding, { sequence }) : null;
    return [{
      id: item.id,
      role: item.role,
      name: primer.name || nameOf(item.id),
      length: primer.sequence?.length,
      tail: tailLength === null || sequence === null ? null : sequence.slice(0, tailLength),
      sequence,
      binding: templateLocation && binding
        ? { name: nameOf(binding.template.sequence), location: templateLocation }
        : null,
    }];
  });

  const fragments = inputs.filter(item => !item.isPrimer && item.id !== pcrTemplate?.sequence);
  return {
    params: operationParams({ source, recipe, fragments }),
    inputs,
    primers: primerInputs,
    product: productSummary({ product }),
  };
}
