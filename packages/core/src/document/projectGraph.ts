import type { Annotation, Location, Molecule, MoleculeRecord, PrimerBinding, Source as ProtocolSource } from '@molbench/protocol/schema';
import type { ValidatedProject } from './projectModel.ts';
import { businessError, displayId } from '@molbench/protocol/errors';
import { fromInsdc, rangeLength, validateLocation, CoordinateError } from '@molbench/utils/coordinates';
import { transformAnnotationLocation } from '@molbench/utils/canonicalSequenceEdits';
import { mergePCRPrimerAnnotations, withPhysicalPrimerSequences } from '@molbench/utils/manualPrimer';

type Strategy = ValidatedProject['strategy'];
type Source = Strategy['sources'][number];
type LibraryPrimer = Strategy['primers'][number];
type RenderPrimer = Pick<LibraryPrimer, 'id' | 'name' | 'sequence'>;
type PCRSourceView = Pick<ProtocolSource, 'type' | 'input'> & Partial<Pick<Source, 'forward_primer' | 'reverse_primer' | 'overlap_pcr'>>;
type HybridizationSource = PCRSourceView & Pick<Source, 'overhang_crick_3prime'>;

/** Normalize recorded PCR facts without inventing a fused-template entity. */
export function recordedPCR(source: PCRSourceView) {
  const forward = source.input[0], template = source.input[1], reverse = source.input[2];
  if (source.type === 'PCRSource' && source.input.length === 3 && forward?.sequence != null && template?.sequence != null && reverse?.sequence != null
    && (isCompletePCRSource(source) || (template.left_location != null && template.right_location != null))) return [
    { primerId: forward.sequence, template: { ...template, sequence: template.sequence }, binding: template.left_location,
      primerBinding: forward.right_location, strand: 1 as const },
    { primerId: reverse.sequence, template: { ...template, sequence: template.sequence }, binding: template.right_location,
      primerBinding: reverse.left_location, strand: -1 as const },
  ];
  const first = source.input[0], last = source.input[source.input.length - 1];
  if (source.type === 'OverlapExtensionPCRLigationSource' && source.overlap_pcr && source.forward_primer != null && source.reverse_primer != null && first?.sequence != null && last?.sequence != null) return [
    { primerId: source.forward_primer, template: { ...first, sequence: first.sequence }, binding: source.overlap_pcr.forward_binding,
      primerBinding: null, strand: 1 as const },
    { primerId: source.reverse_primer, template: { ...last, sequence: last.sequence }, binding: source.overlap_pcr.reverse_binding,
      primerBinding: null, strand: -1 as const },
  ];
  return null;
}

export function recordedPCRBindingLength(binding: NonNullable<ReturnType<typeof recordedPCR>>[number], primer: Pick<LibraryPrimer, 'sequence'>) {
  // INSDC stores explicit endpoints, so footprint length needs no template sequence.
  const context = { length: binding.primerBinding ? primer.sequence.length : Number.MAX_SAFE_INTEGER, circular: false };
  return rangeLength(fromInsdc(binding.primerBinding || binding.binding, context), context);
}
type PCRInput = Source['input'][number];
export type CompletePCRSource = Pick<Source, 'type' | 'input'> & {
  type: 'PCRSource'; input: [PCRInput & { type: 'AssemblyFragment' }, PCRInput, PCRInput];
};
type DisplaySequence = Partial<Molecule> & { sequence: string };
type PrimerProjection = Pick<Strategy, 'sources'> & Partial<Pick<ValidatedProject, 'pendingRecompute' | 'replayRecipes'>> & { primers: RenderPrimer[] };
type PrimerUsage = Pick<Strategy, 'sources'> & {
  primers: Pick<LibraryPrimer, 'id'>[];
  sequences?: (Pick<MoleculeRecord, 'id'> & { primerBindings: readonly Pick<PrimerBinding, 'primerId'>[] })[];
};
type NodeIds = { [Bank in 'sources' | 'sequences' | 'primers']: readonly Pick<Strategy[Bank][number], 'id'>[] };

function requirePrimer<Value extends Pick<LibraryPrimer, 'id'>>(primers: readonly Value[], id: unknown) {
  const primer = primers.find(value => value.id === id);
  if (!primer) throw businessError('DANGLING_PRIMER', { id: displayId(id), path: 'source.input' }, { primerId: id });
  return primer;
}

export function getSourcesTakingSequenceAsInput<Value extends Pick<Source, 'input'>>(sources: Value[], sequenceId: unknown) {
  return sources.filter((s) => s.input.some(({sequence}) => sequence === sequenceId));
}

export function isCompletePCRSource<Value extends Pick<ProtocolSource, 'type' | 'input'>>(source: Value): source is Value & CompletePCRSource {
  return source.type === 'PCRSource' && source.input.length === 3 && source.input.every(edge => typeof edge.sequence === 'number') && source.input[0].type === 'AssemblyFragment';
}

export function isCompleteOligoHybridizationSource<Value extends HybridizationSource>(source: Value): source is Value & { overhang_crick_3prime: NonNullable<Value['overhang_crick_3prime']> } {
  return source.type === 'OligoHybridizationSource' && source.input.length === 2 && source.overhang_crick_3prime !== undefined && source.overhang_crick_3prime !== null;
}

export function getPcrTemplateSequenceId(source: Pick<ProtocolSource, 'input'>) {
  return source.input.length === 1 ? source.input[0].sequence : source.input[1].sequence;
}

type InputGraph = { sources: readonly Pick<Source, 'id' | 'input'>[]; sequences: readonly Pick<Strategy['sequences'][number], 'id'>[] };

/** A step cannot consume its own output or any executable descendant. Other ancestors remain valid inputs. */
export function blockedStepInputIds({ sources, sequences }: InputGraph, targetSourceId?: number) {
  const blocked = new Set<number>();
  if (targetSourceId === undefined) return blocked;
  blocked.add(targetSourceId);
  const dnaIds = new Set(sequences.map(sequence => sequence.id));
  const queue = [targetSourceId];
  for (const id of queue) {
    if (!dnaIds.has(id)) continue;
    for (const source of sources) {
      if (!blocked.has(source.id) && source.input.some(edge => edge.sequence === id)) { blocked.add(source.id); queue.push(source.id); }
    }
  }
  return blocked;
}

export function assertStepInputDependencies(graph: InputGraph, targetSourceId: number | undefined, inputIds: readonly number[]) {
  const blocked = blockedStepInputIds(graph, targetSourceId);
  if (inputIds.some(id => blocked.has(id))) throw businessError('CYCLIC_STEP_INPUT', { id: targetSourceId });
}

export function getIdsOfSequencesWithoutChildSource(sources: readonly Pick<Source, 'input'>[], sequences: readonly Pick<Source, 'id'>[]) {
  let idsSequencesWithChildSource: number[] = [];
  sources.forEach((source) => {
    idsSequencesWithChildSource = idsSequencesWithChildSource.concat(source.input.map(({sequence}) => sequence));
  });
  const sequencesNotChildSource: Pick<Source, 'id'>[] = [];

  sequences.forEach((sequence) => {
    if (!idsSequencesWithChildSource.includes(sequence.id)) {
      sequencesNotChildSource.push(sequence);
    }
  });
  return sequencesNotChildSource.map((sequence) => sequence.id);
}

export function getInputSequencesFromSourceId<Value extends Pick<Strategy['sequences'][number], 'id'>>(project: { sources: Pick<Source, 'id' | 'input'>[]; sequences: Value[] }, sourceId: unknown) {
  const thisSource = project.sources.find((s) => s.id === sourceId);
  if (!thisSource) throw businessError('DNA_NOT_FOUND', { v0: displayId(sourceId) }, { sourceId });
  // Sequences must be returned in the same order as in the source input, primers (undefined) are filtered out
  return thisSource.input.map(({sequence}) => project.sequences.find((e) => e.id === sequence)).filter((e) => e !== undefined);
}

/** True if any recorded assembly input is linear (not circular). */
export function anyAssemblyInputIsLinear(source: Pick<Source, 'input'>, readMolecule: (id: number) => Pick<Molecule, 'circular'> | null | undefined) {
  const sequenceIds = source.input.map(({ sequence }) => sequence);
  // Primers can also be listed as inputs and have no molecule.
  return sequenceIds.some(id => { const data = readMolecule(id); return data && data.circular !== true; });
}

const formatPrimer = (primer: RenderPrimer, position: Location | null) => {
  const { name, sequence, id } = primer;
  return {
    id: `${id}`,
    primerId: id,
    name,
    location: position,
    type: 'primer_bind',
    primerBindsOn: '3prime',
    bases: sequence,
  };
};

export function pcrPrimerPositionsInInput(source: PCRSourceView, sequenceData: DisplaySequence, sequenceId?: number) {
  const pcr = recordedPCR(source);
  if (!pcr) throw new Error('Source is not a PCRSource');
  const context = { length: sequenceData.sequence.length, circular: !!sequenceData.circular };
  return pcr.filter(binding => sequenceId === undefined || binding.template.sequence === sequenceId).map(binding => {
    const location = fromInsdc(binding.binding, context);
    location.parts = location.parts.map(part => ({ ...part, strand: binding.strand }));
    return binding.template.reverse_complemented ? transformAnnotationLocation(location, { kind: 'reverseComplement' }, context) : location;
  });
}

export function pcrPrimerPositionsInOutput(primers: readonly Pick<LibraryPrimer, 'sequence'>[], sequenceData: DisplaySequence) {
  const [fwdPrimer, rvsPrimer] = primers;
  return [
    { operator: 'join', parts: [{ span: { start: 0, end: fwdPrimer.sequence.length }, strand: 1 }] },
    { operator: 'join', parts: [{ span: { start: sequenceData.sequence.length - rvsPrimer.sequence.length, end: sequenceData.sequence.length }, strand: -1 }] },
  ];
}

export function getPCRPrimers({ primers, sources, pendingRecompute = [], replayRecipes = {} }: PrimerProjection, sequenceId: number, sequenceData: DisplaySequence) {
  let out: (ReturnType<typeof formatPrimer> & { bindingStale?: boolean })[] = [];
  const recordedPrimer = (sourceId: number, primerId: number) => {
    const current = requirePrimer(primers, primerId);
    const saved = replayRecipes[sourceId]?.primers.find(primer => primer.id === primerId);
    return saved?.sequence ? { ...current, sequence: saved.sequence } : current;
  };
  const formatRecorded = (sourceId: number, primer: RenderPrimer, location: Location | null) => ({
    ...formatPrimer(primer, location), ...(pendingRecompute.includes(sourceId) ? { bindingStale: true } : {}),
  });

  // Get PCRs that have this sequence as input
  const sourcesInput = getSourcesTakingSequenceAsInput(sources, sequenceId);

  sourcesInput.forEach((sourceInput) => {
    const pcr = recordedPCR(sourceInput)?.filter(binding => binding.template.sequence === sequenceId);
    if (pcr?.length) {
      const pcrPrimers = pcr.map(binding => recordedPrimer(sourceInput.id, binding.primerId));
      let primerPositions;
      try { primerPositions = pcrPrimerPositionsInInput(sourceInput, sequenceData, sequenceId); }
      catch (error) {
        // Historical PCR footprints may be outside an edited template pending recompute.
        if (error instanceof CoordinateError) return;
        throw error;
      }
      out = out.concat(pcrPrimers.map((primer, i) => formatRecorded(sourceInput.id, primer, primerPositions[i])));
    }
  });

  // Get the PCR that have this sequence as output (if any)
  const sourceOutput = sources.find((s) => s.id === sequenceId);
  const outputPcr = sourceOutput && recordedPCR(sourceOutput);
  if (outputPcr) {
    const pcrPrimers = outputPcr.map(binding => recordedPrimer(sourceOutput.id, binding.primerId));
    const primerPositions = pcrPrimerPositionsInOutput(pcrPrimers, sequenceData);
    out = out.concat(pcrPrimers.map((primer, i) => formatRecorded(sourceOutput.id, primer, primerPositions[i])));
  }
  // Recorded PCR locations may outlive an upstream edit while the step awaits
  // recompute. They are derived display data, not annotations on the new template.
  const length = sequenceData.sequence.length;
  const context = { length, circular: !!sequenceData.circular };
  return out.filter(({ location }) => {
    try { return rangeLength(validateLocation(location, context), context) > 0; }
    catch (error) { if (error instanceof CoordinateError) return false; throw error; }
  });
}

// The main canvas, detail maps and full sequence view share one annotation
// projection: retain inherited/manual bindings and merge recorded PCR bindings.
export function projectSequencePrimers<Id extends Annotation['id']>(state: PrimerProjection, sequenceId: number, data: DisplaySequence & { primers?: (Annotation & { id: Id })[] | Record<string, Annotation & { id: Id }> | null }, usage?: Partial<Pick<ReturnType<typeof recordedStepMapUsage>, 'sourceIds' | 'primerIds'>>): (Annotation & { id: Id | string })[];
export function projectSequencePrimers(state: PrimerProjection, sequenceId: number, data: DisplaySequence, usage?: Partial<Pick<ReturnType<typeof recordedStepMapUsage>, 'sourceIds' | 'primerIds'>>): Annotation[];
export function projectSequencePrimers(state: PrimerProjection, sequenceId: number, data: DisplaySequence, usage?: Partial<Pick<ReturnType<typeof recordedStepMapUsage>, 'sourceIds' | 'primerIds'>>): Annotation[] {
  const sourceIds = usage?.sourceIds;
  const sources = sourceIds ? state.sources.filter(source => sourceIds.includes(source.id)) : state.sources;
  const projected = mergePCRPrimerAnnotations(data.primers, getPCRPrimers({ ...state, sources }, sequenceId, data));
  const primerIds: readonly unknown[] | undefined = usage?.primerIds;
  return primerIds ? projected.filter(annotation => primerIds.includes(annotation.primerId)) : projected;
}

// Standard GenBank/FASTA exports use the canvas binding projection, with every
// library-referenced oligo written out so the file reopens with its physical primers.
export function projectSequenceExport<Data extends DisplaySequence>(state: PrimerProjection, sequenceId: number, data: Data) {
  return { ...data, primers: withPhysicalPrimerSequences(projectSequencePrimers(state, sequenceId, data), state.primers) };
}

// A step map shows what that operation records, never all inherited bindings or
// other consumers of its template. Omitting this filter preserves the main editor.
export function recordedStepMapUsage(state: PrimerUsage, sourceId: number, ligation: Molecule['ligation'] | null | undefined) {
  const source = state.sources.find(item => item.id === sourceId);
  const record = state.sequences?.find(item => item.id === sourceId);
  const bindings = record?.primerBindings ?? [];
  const libraryIds = new Set(state.primers.map(primer => primer.id));
  const primerIds = [...(source ? source.input : []).map(edge => edge.sequence).filter(id => libraryIds.has(id)),
    source?.forward_primer, source?.reverse_primer, ...bindings.map(binding => binding.primerId)].filter(id => id != null);
  const enzymeNames = [...(source ? source.restriction_enzymes : []), source?.left_edge?.enzyme, source?.right_edge?.enzyme,
    ...(ligation?.inputCuts || []).flatMap(cut => [cut.left?.enzyme, cut.right?.enzyme])].filter(Boolean);
  return { primerIds: [...new Set(primerIds)], enzymeNames: [...new Set(enzymeNames)], sourceIds: source ? [source.id] : [] };
}

export function getNextUniqueId({ sources, sequences, primers }: NodeIds) {
  const allIds = [...sources.map((s) => s.id), ...sequences.map((e) => e.id), ...primers.map((p) => p.id)];
  if (allIds.length === 0) {
    return 1;
  }
  return Math.max(...allIds) + 1;
}


export function isAssemblyComplete(source: Partial<Pick<Source, 'input'>>) {
  return source.input?.some(({type}) => type === 'AssemblyFragment');
}

export function getPcrBindingInfo(primers: LibraryPrimer[], source: PCRSourceView & Pick<Source, 'id'>) {
  const pcr = recordedPCR(source);
  if (!pcr) throw new Error('Source has no recorded PCR bindings');
  const fwdPrimer = requirePrimer(primers, pcr[0].primerId);
  const rvsPrimer = requirePrimer(primers, pcr[1].primerId);
  const fwdLength = recordedPCRBindingLength(pcr[0], fwdPrimer);
  const rvsLength = recordedPCRBindingLength(pcr[1], rvsPrimer);
  return { sourceId: source.id, sourceType: source.type, fwdPrimer, rvsPrimer, fwdLength, rvsLength };
}

export function getPrimerBindingInfoFromSource(primers: LibraryPrimer[], source: Pick<Source, 'id'> & HybridizationSource) {
  if (recordedPCR(source)) return getPcrBindingInfo(primers, source);
  if (isCompleteOligoHybridizationSource(source)) {
    const fwdPrimer = requirePrimer(primers, source.input[0].sequence);
    const rvsPrimer = requirePrimer(primers, source.input[1].sequence);
    const fwdLength = fwdPrimer.sequence.length + source.overhang_crick_3prime;
    return { sourceId: source.id, sourceType: source.type, fwdPrimer, rvsPrimer, fwdLength, rvsLength: fwdLength };
  }
  return { sourceId: source.id, sourceType: source.type, fwdPrimer: null, rvsPrimer: null, fwdLength: 0, rvsLength: 0 };
}
