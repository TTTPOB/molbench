import { concreteDnaNonEmpty, type SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { cdsTranslationPolicy, translatedCodon } from '@molbench/utils/translation';
import { PRIMER_BINDING_STATUS, PRIMER_BINDING_PROVENANCE } from '@molbench/protocol/primerBindingRecords';
import { businessError } from '@molbench/protocol/errors';
import { fromOve, splitSpan, validateSpan, validateLocation, normalizeLocation } from '@molbench/protocol/coordinates';
import { t } from '@molbench/i18n/runtime';
import { getReverseComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { findSequenceMatches } from '@teselagen/sequence-utils';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { annotationList } from './document/sequenceDataAnnotations.ts';
import { recordedPCR, recordedPCRBindingLength } from './document/projectGraph.ts';
import type { Annotation, Primer, PrimerCheck, Span } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectModel.ts';

type SequencedPrimer = Primer & { sequence: string };
type SequenceId = PrimerCheck['templateId'];
type BiologyProject = Partial<Pick<ValidatedProject, 'replayRecipes' | 'pendingRecompute'>> & {
  primerDesigns: Pick<ValidatedProject['primerDesigns'][number], 'id' | 'bindings'>[];
  strategy: Pick<ValidatedProject['strategy'], 'primers'> & {
    sources: Pick<ValidatedProject['strategy']['sources'][number], 'id' | 'type' | 'input'>[];
    sequences?: ValidatedProject['strategy']['sequences'];
  };
};
type Partition = PrimerCheck & { annealingSequence: string; tail: string };

export const featurePolicy = 'Canonical ordered locations; preserve unaffected annotations, trim/delete intersecting parts, retain read order; origin-spanning replacement inserts at the new origin.';

export function extractRange(data: SequencedMolecule, range: Span = { start: 0, end: data.sequence.length }, strand = 1): string {
  if (![1, -1].includes(strand)) throw businessError('INVALID_STRAND');
  const ranges = splitSpan(validateSpan(range, { length: data.sequence.length, circular: !!data.circular }), { length: data.sequence.length, circular: !!data.circular });
  const bases = ranges.map(part => data.sequence.slice(part.start, part.end)).join('').toUpperCase();
  return strand === -1 ? getReverseComplementSequenceString(bases) : bases;
}
function positionsToRanges(positions: number[]) {
  const groups: number[][] = [];
  for (const position of positions) {
    const last = groups.at(-1);
    if (last && Math.abs(last[last.length - 1] - position) === 1) last.push(position);
    else groups.push([position]);
  }
  return groups.map(group => ({ start: Math.min(...group), end: Math.max(...group) + 1 }));
}
function orientedPositions(data: SequencedMolecule, range: Span, strand: number) {
  const positions = splitSpan(range, { length: data.sequence.length, circular: !!data.circular }).flatMap(part => Array.from({ length: part.end - part.start }, (_, i) => part.start + i));
  return strand === -1 ? positions.reverse() : positions;
}
export function analyzeTerminalOverlaps(fragments: Array<{ data: SequencedMolecule; sequenceId: SequenceId; span?: Span | null; strand?: number }>, minimalHomology = 20) {
  if (!Number.isInteger(minimalHomology) || minimalHomology < 1) throw businessError('INVALID_MINIMAL_HOMOLOGY');
  if (fragments.length < 2) throw businessError('OVERLAP_FRAGMENTS_REQUIRED');
  const prepared = fragments.map(ref => {
    const range = ref.span || { start: 0, end: ref.data.sequence.length }, strand = ref.strand ?? 1;
    return { ...ref, strand, bases: extractRange(ref.data, range, strand), positions: orientedPositions(ref.data, range, strand) };
  });
  const pairs = [];
  for (let a = 0; a < prepared.length; a++) for (let b = 0; b < prepared.length; b++) {
    if (a === b) continue;
    const left = prepared[a], right = prepared[b];
    for (let length = Math.min(left.bases.length, right.bases.length); length >= minimalHomology; length--) {
      const sequence = left.bases.slice(-length);
      // Ambiguous symbols do not establish an exact biological homology.
      if (!concreteDnaNonEmpty.test(sequence) || sequence !== right.bases.slice(0, length)) continue;
      pairs.push({ left: { fragmentIndex: a, sequenceId: left.sequenceId, name: left.data.name, strand: left.strand, end: '3prime', location: normalizeLocation({ operator: 'join', parts: positionsToRanges(left.positions.slice(-length)).map(span => ({ span, strand: left.strand })) }, { length: left.data.sequence.length, circular: !!left.data.circular }), length: left.data.sequence.length, circular: !!left.data.circular, coordinateContext: { length: left.data.sequence.length, circular: !!left.data.circular } }, right: { fragmentIndex: b, sequenceId: right.sequenceId, name: right.data.name, strand: right.strand, end: '5prime', location: normalizeLocation({ operator: 'join', parts: positionsToRanges(right.positions.slice(0, length)).map(span => ({ span, strand: right.strand })) }, { length: right.data.sequence.length, circular: !!right.data.circular }), length: right.data.sequence.length, circular: !!right.data.circular, coordinateContext: { length: right.data.sequence.length, circular: !!right.data.circular } }, overlap: { sequence, length }, label: `${left.data.name || left.sequenceId} (${left.strand}) 3′ → ${right.data.name || right.sequenceId} (${right.strand}) 5′${t('collab:shared.colon')}${length}bp ${sequence}` });
    }
  }
  return { method: 'exact-terminal-overlap', minimalHomology, pairs, fragments: prepared.map(({ sequenceId, strand, bases, positions, data }) => ({ sequenceId, name: data.name, strand, bases, location: normalizeLocation({ operator: 'join', parts: positionsToRanges(positions).map(span => ({ span, strand })) }, { length: data.sequence.length, circular: !!data.circular }), length: data.sequence.length, circular: !!data.circular })), limitations: t('collab:business.TERMINAL_OVERLAP_LIMITATION') };
}

export function exactBindingLocations(anneal: string | null | undefined, data: Pick<SequencedMolecule, 'sequence' | 'circular'>) {
  const bases = data.sequence.toUpperCase(), length = bases.length;
  if (!anneal || anneal.length > length) return [];
  return findSequenceMatches(bases, anneal, { isCircular: !!data.circular, searchReverseStrand: true, isAmbiguous: false }).map((match: Parameters<typeof fromOve>[0] & { bottomStrand?: boolean }) => {
    const strand = match.bottomStrand ? -1 : 1;
    const span = fromOve(match, { length, circular: !!data.circular });
    return { location: { operator: 'join', parts: [{ span, strand }] }, coordinateContext: { length, circular: !!data.circular }, length: anneal.length };
  });
}
export function summarizePrimerBinding(primer: SequencedPrimer, templateData: SequencedMolecule | null = null) {
  return { primerId: primer.id, name: primer.name, sequence: primer.sequence.toUpperCase(),
    annealingSequence: null, tail: null, locations: [], bindingStatus: PRIMER_BINDING_STATUS.unknown,
    explanation: templateData ? t('collab:business.BINDING_RECOMPUTATION_REQUIRED') : t('collab:business.BINDING_TEMPLATE_UNSPECIFIED') };
}
export function extractLocation(data: Pick<SequencedMolecule, 'sequence' | 'circular'>, location: Annotation['location']) {
  const context = { length: data.sequence.length, circular: !!data.circular };
  const validated = validateLocation(location, context);
  return validated.parts.map(part => {
    if (!part.span) return '';
    const bases = splitSpan(part.span, context).map(span => data.sequence.slice(span.start, span.end)).join('');
    return part.strand === -1 ? getReverseComplementSequenceString(bases) : bases;
  }).join('');
}
export function cdsState(data: Pick<SequencedMolecule, 'sequence' | 'circular'>, feature: Annotation) {
  // Biology reports normalize their derived bases without rewriting the molecule.
  const bases = extractLocation(data, feature.location).toUpperCase();
  const policy = cdsTranslationPolicy(feature);
  const { rawStart, rawTable, codonStart, translationTable, starts } = policy;
  const location = validateLocation(feature.location, { length: data.sequence.length, circular: !!data.circular });
  const directions = new Set(location.parts.map(part => part.strand));
  const strand = directions.size === 1 && [1, -1].includes([...directions][0]) ? [...directions][0] : null;
  const mixedDirections = directions.size > 1;
  const supported = policy.supported && strand !== null && !mixedDirections;
  const coding = codonStart === null ? null : bases.slice(codonStart - 1);
  const startCodon = coding === null ? null : coding.slice(0, 3);
  const startCodonValid = startCodon !== null && supported && codonStart === 1 ? starts.includes(startCodon) : null;
  let translation = supported ? '' : null;
  if (supported && coding !== null) for (let index = 0; index + 2 < coding.length; index += 3) {
    translation += translatedCodon(coding.slice(index, index + 3), index === 0, policy).value;
  }
  const translated = translation;
  const state = { bases, strand, codonStart, translationTable, assumptions: { codonStart: rawStart === undefined ? 'GenBank default 1' : 'qualifier', translationTable: rawTable === undefined ? 'GenBank default standard table 1' : 'qualifier' }, translation: translated, startCodon, startCodonValid, partialCodonBases: coding === null ? null : coding.length % 3, internalStopPositions: translated === null ? null : Array.from(translated).flatMap((aa, i) => aa === '*' && i < translated.length - 1 ? [i + 1] : []), limitation: codonStart === null ? t('collab:editChecks.invalidCodonStart') : supported ? t('collab:business.CDS_TRANSLATION_SCOPE') : t('collab:business.CDS_TRANSLATION_UNSUPPORTED') };
  // An unparseable explicit qualifier is unsupported, never a second default.
  if (codonStart === null) {
    return { ...state, codonStart, translation: null };
  }
  return { ...state, codonStart };
}
// Only immutable controller snapshots qualify; editable analysis DTOs stay uncached.
const baselineCdsStates = new WeakMap<SequencedMolecule, WeakMap<Annotation, ReturnType<typeof cdsState>>>();
function baselineCdsState(data: SequencedMolecule, feature: Annotation) {
  if (!Object.isFrozen(data) || !Object.isFrozen(feature)) return cdsState(data, feature);
  let states = baselineCdsStates.get(data);
  if (!states) { states = new WeakMap(); baselineCdsStates.set(data, states); }
  let cached = states.get(feature);
  if (!cached) { cached = cdsState(data, feature); states.set(feature, cached); }
  // Check payloads remain independently editable without mutating the private baseline.
  return { ...cached, assumptions: { ...cached.assumptions },
    internalStopPositions: cached.internalStopPositions?.slice() ?? null };
}
function featureKey(feature: Annotation, index: number) { return feature.id ?? `${feature.type}:${feature.name || ''}:${index}`; }
export function authoritativePrimerBindings(project: BiologyProject, { templateIds = null, sequenceLength }: { templateIds?: Set<SequenceId> | null; sequenceLength?: number } = {}) {
  const relevant = (templateId: SequenceId) => !templateIds || templateIds.has(templateId);
  const primers = project.strategy.primers;
  const validPartition = (binding: PrimerCheck): binding is Partition => {
    const primer = primers.find(item => item.id === binding.primerId);
    return relevant(binding.templateId) && !!primer && typeof binding.tail === 'string'
      && !!binding.annealingSequence && (binding.tail + binding.annealingSequence + (binding.extension3Prime || '')).toUpperCase() === primer.sequence.toUpperCase();
  };
  const designed = project.primerDesigns.flatMap((design, index) => design.bindings.flatMap(binding => binding.bindings.length ? binding.bindings : [binding])
    .filter(validPartition).map(binding => ({ ...binding, provenance: binding.provenance || PRIMER_BINDING_PROVENANCE.savedDesign,
      bindingSource: 'design' as const, designId: design.id ?? index })));
  const pcr = project.strategy.sources.flatMap(source => (recordedPCR(source) || []).filter(binding => relevant(binding.template.sequence)).map(binding => {
    const templateId = binding.template.sequence;
    const template = project.strategy.sequences?.find(item => item.id === templateId);
    const data = template && sequenceLength === undefined ? recordMolecule(template) : null;
    const current = primers.find(item => item.id === binding.primerId);
    if (!current) throw businessError('DANGLING_PRIMER', { id: binding.primerId, path: 'source' });
    const saved = project.replayRecipes?.[source.id]?.primers.find(item => item.id === binding.primerId);
    const primer = saved?.sequence ? { ...current, sequence: saved.sequence } : current;
    const stale = project.pendingRecompute?.includes(source.id) || saved?.sequence != null && saved.sequence !== current.sequence;
    const length = recordedPCRBindingLength(binding, primer);
    const templateStrand = binding.template.reverse_complemented ? -binding.strand : binding.strand;
      const annealingSequence = primer.sequence.slice(-length).toUpperCase();
      const locations = data ? exactBindingLocations(annealingSequence, data) : [];
      return { bindings: [], historicalBindings: [], primerId: primer.id, sequence: primer.sequence, annealingSequence, tail: primer.sequence.slice(0, -length), templateId, sourceId: source.id,
        templateStrand, templateRange: source.type === 'PCRSource'
          ? { left: binding.template.left_location ?? null, right: binding.template.right_location ?? null }
          : { left: binding.strand === 1 ? binding.binding ?? null : null, right: binding.strand === -1 ? binding.binding ?? null : null }, locations,
        bindingStatus: stale ? PRIMER_BINDING_STATUS.stale : !data ? PRIMER_BINDING_STATUS.pcrFootprint : !locations.length ? PRIMER_BINDING_STATUS.noExact : locations.length === 1 ? PRIMER_BINDING_STATUS.exact : PRIMER_BINDING_STATUS.ambiguous,
        bindingSource: 'pcr' as const, provenance: source.type + ' ' + source.id };
  }));
  const manual = (project.strategy.sequences || []).flatMap(sequence => sequence.primerBindings.map(binding => ({ ...binding, templateId: sequence.id }))
    .filter(binding => relevant(binding.templateId)).map(binding => ({ locations: [], bindings: [], historicalBindings: [], ...binding,
      templateStrand: binding.location.parts[0]?.strand ?? 0, templateLocation: binding.location,
      bindingSource: binding.provenance === PRIMER_BINDING_PROVENANCE.manualWindow || !binding.algorithm ? 'manual-history' as const : 'algorithm-snapshot' as const,
      provenance: binding.provenance || PRIMER_BINDING_PROVENANCE.manualWindow,
      bindingStatus: binding.stale ? PRIMER_BINDING_STATUS.stale : binding.provenance === PRIMER_BINDING_PROVENANCE.manualWindow || !binding.algorithm ? PRIMER_BINDING_STATUS.historical : PRIMER_BINDING_STATUS.algorithmResult })));

  // Preserve every physical source/template. Callers must not silently select the first.
  return [...designed, ...pcr, ...manual];
}
export function knownPrimerBindings(project: BiologyProject, targetId: SequenceId, sequenceLength: number) {
  const templateIds = new Set<SequenceId>(targetId === undefined ? [] : [targetId]);
  return authoritativePrimerBindings(project, { templateIds, sequenceLength }).filter(binding => binding.bindingSource === 'design' || binding.bindingSource === 'pcr')
    .filter(binding => binding.bindingStatus !== PRIMER_BINDING_STATUS.stale);
}
export function analyzeEditBiology(before: SequencedMolecule, after: SequencedMolecule, { project = { strategy: { primers: [], sources: [] }, primerDesigns: [] }, targetId }: { project?: BiologyProject; targetId?: SequenceId } = {}) {
  const oldFeatures = annotationList(before.features), newFeatures = annotationList(after.features);
  const sameTemplate = before.sequence === after.sequence && !!before.circular === !!after.circular;
  const cdsInputs = (feature: Annotation) => {
    const { rawStart, rawTable } = cdsTranslationPolicy(feature);
    return JSON.stringify({ location: feature.location, rawStart, rawTable });
  };
  const existingCds = oldFeatures.flatMap((feature, index) => {
    if (feature.type !== 'CDS') return [];
    const current = newFeatures.find((item, i) => featureKey(item, i) === featureKey(feature, index));
    const oldState = baselineCdsState(before, feature);
    // Names and non-coding annotations do not change CDS bases or translation inputs.
    const newState = current?.type !== 'CDS' ? null : sameTemplate && cdsInputs(feature) === cdsInputs(current)
      ? { ...oldState, assumptions: { ...oldState.assumptions }, internalStopPositions: oldState.internalStopPositions?.slice() ?? null }
      : cdsState(after, current);
    const delta = newState && newState.codonStart !== null && oldState.codonStart !== null ? (newState.bases.length - newState.codonStart + 1) - (oldState.bases.length - oldState.codonStart + 1) : null;
    return [{ featureId: feature.id ?? null, name: feature.name || 'CDS', before: oldState, after: newState, lengthDelta: delta, frameScope: 'terminal-CDS-length-only', localPhase: { status: 'not-assessed', explanation: t('collab:business.CDS_LOCAL_PHASE_NOT_ASSESSED') }, frame: newState ? (newState.translation === null || oldState.translation === null || delta === null ? 'unknown' : delta % 3 ? 'shifted' : 'in-frame') : 'removed', translationChanged: newState ? (newState.translation === null || oldState.translation === null ? null : newState.translation !== oldState.translation) : true, additionalInternalStops: newState?.internalStopPositions && oldState.internalStopPositions ? Math.max(0, newState.internalStopPositions.length - oldState.internalStopPositions.length) : null }];
  });
  const addedCds = newFeatures.flatMap((feature, index) => feature.type === 'CDS' && !oldFeatures.some((item, i) => featureKey(item, i) === featureKey(feature, index))
    ? [{ featureId: feature.id ?? null, name: feature.name || 'CDS', before: null, after: cdsState(after, feature), frame: 'added', lengthDelta: null, translationChanged: true, additionalInternalStops: null }] : []);
  const cds = [...existingCds, ...addedCds];
  const known = knownPrimerBindings(project, targetId, before.sequence.length);
  const primerBinding = (project.strategy.primers).flatMap(primer => {
    const savedBindings = known.filter(item => item.primerId === primer.id);
    const partitions = new Set(savedBindings.map(item => JSON.stringify([item.annealingSequence, item.tail, ('extension3Prime' in item && item.extension3Prime) || ''])));
    const saved = partitions.size === 1 ? savedBindings[0] : null;
    // Never shorten a known annealing region to hide an edit-induced mismatch.
    const annealingSequence = saved?.annealingSequence ?? null;
    const beforeLocations = exactBindingLocations(annealingSequence, before), afterLocations = sameTemplate ? beforeLocations : exactBindingLocations(annealingSequence, after);
    return [{ primerId: primer.id, name: primer.name, sequence: primer.sequence, bindings: savedBindings, annealingSequence, tail: saved && annealingSequence ? saved.tail ?? primer.sequence.slice(0, -annealingSequence.length) : null, beforeLocations, afterLocations, status: !saved?.annealingSequence ? 'unknown' : !afterLocations.length ? 'lost' : afterLocations.length > 1 ? 'ambiguous' : beforeLocations.length === 1 && beforeLocations[0].location.parts[0].strand === afterLocations[0].location.parts[0].strand ? 'preserved' : 'changed', explanation: saved?.annealingSequence ? t('collab:business.PRIMER_FOOTPRINT_EXACT_COMPARISON') : t('collab:business.PRIMER_SEGMENTATION_UNKNOWN') }];
  });
  const descendants = new Set<SequenceId>(targetId === undefined ? [] : [targetId]), downstream = [];
  let added = true;
  while (added) {
    added = false;
    for (const source of project.strategy.sources) {
      if (descendants.has(source.id) || !(source.input).some(input => descendants.has(input.sequence))) continue;
      descendants.add(source.id); added = true;
      const primerIds = (source.input).map(input => input.sequence);
      downstream.push({ sourceId: source.id, outputId: source.id, type: source.type, status: 'historical-original-input', primerChecks: primerBinding.filter(check => primerIds.includes(check.primerId)), explanation: t('collab:business.DOWNSTREAM_HISTORY_PRESERVED') });
    }
  }
  return { cds, primerBinding, downstream, featurePolicy };
}
export function cdsCheckStatus(item: ReturnType<typeof analyzeEditBiology>['cds'][number]) {
  if (item.frame === 'shifted' || (item.additionalInternalStops ?? 0) > 0 || item.after?.startCodonValid === false) return 'fail';
  return item.after?.translation === null ? 'unavailable' : 'checked';
}
export function editCheckRows(checks: ReturnType<typeof analyzeEditBiology>) {
  return [
    ...checks.cds.map(item => ({ status: cdsCheckStatus(item), label: t('collab:business.CDS_EDIT_SUMMARY', { v0: item.name, v1: item.frame, v2: item.lengthDelta ?? '?', v3: item.before?.translation ?? 'unknown', v4: item.after?.translation ?? 'removed/unknown', v5: JSON.stringify(item.before?.internalStopPositions), v6: JSON.stringify(item.after?.internalStopPositions), v7: item.after?.startCodon ?? '?', v8: item.after?.startCodonValid ?? 'partial/unknown', v9: item.after?.translationTable ?? '?', v10: item.after?.codonStart ?? '?', v11: item.after?.limitation || 'annotation removed' }) })),
    ...checks.primerBinding.map(item => ({ status: 'checked', label: t('collab:business.PRIMER_EDIT_SUMMARY', { v0: item.name, v1: item.status, v2: item.annealingSequence === null ? t('collab:business.PRIMER_SEGMENTS_UNKNOWN') : t('collab:business.PRIMER_KNOWN_SEGMENTS', { v0: item.annealingSequence, v1: item.tail === '' ? t('collab:business.KNOWN_EMPTY_TAIL') : item.tail }), v3: JSON.stringify(item.beforeLocations), v4: JSON.stringify(item.afterLocations), v5: '' }) })),
    ...checks.downstream.map(item => ({ status: 'checked', label: t('collab:business.DOWNSTREAM_EDIT_SUMMARY', { v0: item.outputId, v1: item.primerChecks.map(check => `${check.name}=${check.status}`).join(', ') || t('collab:business.NO_DIRECT_PRIMER_REFERENCES') }) })),
  ];
}
