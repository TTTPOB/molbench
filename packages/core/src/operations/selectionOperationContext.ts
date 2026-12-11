import type { Molecule, Span } from '@molbench/protocol/schema';
import { contiguousSpan } from '@molbench/protocol/coordinates';
import type { ViewSelection } from '../editor/viewTypes.ts';
import type { Analysis } from '../editor/types.ts';
import { cleavageEndpoint, fragmentSelection, naturalEndpoint } from '../editor/fragmentSelection.ts';
import type { InputPreparation, TaskPrimerDesign } from './operationTask.ts';

export type SelectionPreparation =
  | { kind: 'primers'; primerIds: [number, number]; names: [string, string]; span: Span; annealingTm: [number | null, number | null]; tmDifference: number | null; tmWarning: boolean }
  | { kind: 'restriction'; enzymes: string[] }
  | { kind: 'design'; primerDesign: TaskPrimerDesign };
export interface SelectionOperationPlan {
  method: string;
  sequenceId: number;
  choices: SelectionPreparation[];
}
interface Context {
  sequenceId: number;
  molecule: Readonly<Molecule>;
  selection: ViewSelection | null | undefined;
  analysis?: Pick<Analysis, 'primers' | 'cutsites'>;
}

/** Compare cached binding-site temperatures, not a generic full-primer ideal-complement calculation. */
export function annealingTmDifference(first: number | null | undefined, second: number | null | undefined) {
  const temperature = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? value : null;
  const annealingTm: [number | null, number | null] = [temperature(first), temperature(second)];
  const tmDifference = annealingTm[0] === null || annealingTm[1] === null ? null : Math.abs(annealingTm[0] - annealingTm[1]);
  return { annealingTm, tmDifference, tmWarning: tmDifference !== null && tmDifference > 5 };
}

/** Read existing footprints and cut geometry. Selection changes never request biological analysis. */
export function selectionOperationPlans({ sequenceId, molecule, selection, analysis }: Context): SelectionOperationPlan[] {
  if (!Number.isSafeInteger(sequenceId) || selection?.sequenceId !== sequenceId || molecule.isProtein || molecule.isRna || !molecule.sequence?.length || !selection.location) return [];
  const context = { length: molecule.sequence.length, circular: !!molecule.circular };
  const span = contiguousSpan(selection.location, context);
  if (!span || span.end <= span.start) return [];
  const mod = (position: number) => (position % context.length + context.length) % context.length;
  const at = (position: number, boundary: number) => context.circular ? mod(position) === mod(boundary) : position === boundary;
  const bindings = (analysis?.primers ?? []).flatMap(({ annotation, paint }) => {
    if (typeof annotation.primerId !== 'number') return [];
    const location = paint.templateLocation ?? annotation.location;
    const footprint = location && contiguousSpan(location, context);
    if (!footprint) return [];
    const strand = paint.strand ?? location?.parts[0]?.strand;
    const candidate = annotation.bindingCandidateIndex == null ? undefined : annotation.bindingSearch?.candidates[annotation.bindingCandidateIndex];
    // Both sources are recorded site-duplex results; input_scope describes the calculation inputs, not an ideal oligo Tm.
    const thermodynamics = paint.thermodynamics ?? (annotation.bindingSearch?.stale ? undefined : candidate?.thermodynamics);
    return [{ id: annotation.primerId, name: annotation.name ?? String(annotation.primerId), span: footprint, strand,
      temperature: thermodynamics?.status === 'calculated' ? thermodynamics.tm_c : null }];
  });
  const pairs: SelectionPreparation[] = [];
  for (const forward of bindings.filter(binding => binding.strand === 1)) {
    for (const reverse of bindings.filter(binding => binding.strand === -1)) {
      // A selected amplicon uses the outer 5′ boundaries; a selected gap uses the inward 3′ boundaries.
      const outer = at(forward.span.start, span.start) && at(reverse.span.end, span.end);
      const inner = at(forward.span.end, span.start) && at(reverse.span.start, span.end);
      if (!outer && !inner) continue;
      const forwardLength = forward.span.end - forward.span.start, reverseLength = reverse.span.end - reverse.span.start;
      const start = outer ? span.start : span.start - forwardLength, end = outer ? span.end : span.end + reverseLength;
      if (start >= end - reverseLength || start + forwardLength > end || end - start > context.length) continue;
      const actual = { start: context.circular ? mod(start) : start, end: (context.circular ? mod(start) : start) + end - start };
      const [first, second] = selection.location.parts[0]?.strand === -1 ? [reverse, forward] : [forward, reverse];
      if (pairs.some(pair => pair.kind === 'primers' && pair.primerIds[0] === first.id && pair.primerIds[1] === second.id && pair.span.start === actual.start && pair.span.end === actual.end)) continue;
      pairs.push({ kind: 'primers', primerIds: [first.id, second.id], names: [first.name, second.name], span: actual,
        ...annealingTmDifference(first.temperature, second.temperature) });
    }
  }
  const digests: SelectionPreparation[] = [];
  const addDigest = (enzymes: string[]) => {
    const unique = [...new Set(enzymes)];
    if (!unique.length) return;
    if (!digests.some(choice => choice.kind === 'restriction' && choice.enzymes.length === unique.length && choice.enzymes.every(name => unique.includes(name)))) digests.push({ kind: 'restriction', enzymes: unique });
  };
  const fragment = selection.fragment;
  if (fragment) addDigest([fragment.left, fragment.right].flatMap(end => end.source.kind === 'cut' ? [end.source.enzymeName] : []));
  else {
    const ends = [
      ...(analysis?.cutsites ?? []).flatMap(site => [cleavageEndpoint(site), cleavageEndpoint(site, true)].filter(end => end !== null)),
      ...(!context.circular ? [naturalEndpoint(molecule, 'left'), naturalEndpoint(molecule, 'right')] : []),
    ];
    const left = ends.filter(end => at(end.top.position, span.start) || at(end.bottom.position, span.start));
    const right = ends.filter(end => at(end.top.position, span.end) || at(end.bottom.position, span.end));
    for (const start of left) for (const end of right) {
      const selected = fragmentSelection(sequenceId, start, end, molecule);
      const actual = selected?.location && contiguousSpan(selected.location, context);
      if (actual?.start === span.start && actual.end === span.end) addDigest([start, end].flatMap(endpoint => endpoint.source.kind === 'cut' ? [endpoint.source.enzymeName] : []));
    }
  }
  const design: SelectionPreparation = { kind: 'design', primerDesign: { span, strand: selection.location.parts[0]?.strand === -1 ? -1 : 1 } };
  const preparationChoices = [...pairs, ...digests];
  return [
    { method: 'pcr', sequenceId, choices: pairs.length ? pairs : [design] },
    ...(digests.length ? [{ method: 'restriction', sequenceId, choices: digests }] : []),
    ...['restriction_ligation', 'gibson', 'overlap_pcr', 'golden_gate'].map(method => ({ method, sequenceId, choices: preparationChoices.length ? preparationChoices : [design] })),
  ];
}

/** The same preparation plan fills a direct operation or the first input of a composite task. */
export function selectionOperationRequest(plan: SelectionOperationPlan, choice: SelectionPreparation, selection: ViewSelection) {
  const preparation: InputPreparation = choice.kind === 'restriction' ? { inputIndex: 0, method: 'restriction', formValues: { enzymes: choice.enzymes } }
    : choice.kind === 'primers' ? { inputIndex: 0, method: 'pcr', primerIds: choice.primerIds }
    : { inputIndex: 0, method: 'pcr', primerDesign: choice.primerDesign };
  const parameters: Record<string, unknown> = plan.method === 'pcr' || plan.method === 'restriction'
    ? choice.kind === 'primers' ? { primerIds: choice.primerIds } : choice.kind === 'restriction' ? { formValues: preparation.formValues } : { primerDesign: choice.primerDesign }
    : { inputPreparations: [preparation] };
  if (choice.kind === 'primers') parameters.selectionPrimerPair = choice;
  return { method: plan.method, inputIds: [plan.sequenceId], selection: structuredClone(selection), parameters, prepareSelection: choice.kind === 'design' };
}
