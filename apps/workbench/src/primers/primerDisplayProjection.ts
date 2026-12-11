import type { Annotation, Molecule, Primer, BindingEvidence, BindingCandidate, DuplexColumn, Location, Span } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { hasSequence } from '@molbench/utils/sequenceValidation';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { CoreError } from '@molbench/core/document/shared';
import { t } from '@molbench/i18n';
import { physicalPrimerSequence } from '@molbench/utils/manualPrimer';
import { validateLocation, validateSpan } from '@molbench/protocol/coordinates';
// Read-only paint evidence. Never attach these results to canonical sequenceData.
type ProjectionTemplate = Pick<Molecule, 'id' | 'sequence' | 'circular' | 'primers' | 'features' | 'overhang_crick_3prime' | 'overhang_watson_3prime'>;
type CompleteProjectionTemplate = Pick<SequencedMolecule, keyof ProjectionTemplate>;
const projectionVersion = 'computed-sites-v1';
const ready: 'ready' = 'ready';
export function projectionFailure(error: unknown, fallback = 'PROJECTION_STRUCTURE_INVALID') {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
  const message = error && typeof error === 'object' && 'message' in error ? error.message : undefined;
  return { reason: typeof code === 'string' && code ? code : fallback, message: typeof message === 'string' ? message : undefined };
}
const complements: Record<string, string | undefined> = { A: 'T', T: 'A', C: 'G', G: 'C', N: 'N', R: 'Y', Y: 'R', S: 'S', W: 'W', K: 'M', M: 'K', B: 'V', V: 'B', D: 'H', H: 'D' };
const ambiguousBase = (base: string | null | undefined) => base != null && 'NRYSWKMBDHV'.includes(base);
const complement = (base: string | undefined) => base === undefined ? undefined : complements[base];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const direction = (annotation: Readonly<Annotation>) => annotation.location?.parts[0]?.strand ?? 0;
function check(condition: unknown, reason: string): asserts condition { if (!condition) throw new CoreError(reason, t('collab:business.' + reason)); }
function positions(span: Span, length: number, strand: number) {
  const out = Array.from({ length: span.end - span.start }, (_, i) => (span.start + i) % length);
  return strand === 1 ? out : out.reverse();
}
function locationPositions(location: Annotation['location'], context: CoordinateContext) {
  const validated = validateLocation(location, context);
  return validated.parts.flatMap(part => part.span ? positions(part.span, context.length, part.strand) : []);
}
// Validate complete physical indices and actual template bases, not just a footprint.
function validateCandidate(data: CompleteProjectionTemplate, primer: string, search: BindingEvidence, candidate: BindingCandidate | null | undefined) {
  check(!search.stale && search.primer?.toUpperCase() === primer, "PROJECTION_CALCULATION_STALE");
  check(same(search.template_overhangs, [data.overhang_crick_3prime ?? 0, data.overhang_watson_3prime ?? 0]),
    "PROJECTION_ENDS_CHANGED");
  check(candidate?.renderable && (candidate.strand === 1 || candidate.strand === -1), "PROJECTION_SITE_NOT_RENDERABLE");
  const duplex = candidate.duplex, columns = duplex?.columns;
  check(duplex && Array.isArray(columns) && columns.length, "PROJECTION_COLUMNS_MISSING");
  const physical = columns.filter(column => column.primer_index !== null);
  check(physical.length === primer.length && physical.every((column, i): column is DuplexColumn & { primer_index: number } => column.primer_index === i
    && column.primer_base?.toUpperCase() === primer[i]), "PROJECTION_PRIMER_INDICES_INVALID");
  let previous: number | null = null;
  const seen = new Set<number>();
  for (const column of columns) {
    const p = column.template_position;
    check(typeof column.paired === 'boolean' && typeof column.state === 'string' && ['match', 'mismatch', 'primer_bulge', 'template_bulge', 'unpaired', 'ambiguous'].includes(column.state), "PROJECTION_PAIRING_STATE_INVALID");
    if (p !== null) {
      check(typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < data.sequence.length && !seen.has(p), "PROJECTION_TEMPLATE_COORDINATES_INVALID");
      if (previous !== null) check(data.circular
        ? (p - previous + data.sequence.length) % data.sequence.length === (candidate.strand === 1 ? 1 : data.sequence.length - 1)
        : p - previous === candidate.strand, "PROJECTION_TEMPLATE_ORDER_INVALID");
      seen.add(p); previous = p;
      check(column.template_base?.toUpperCase() === (candidate.strand === 1
        ? complement(data.sequence[p].toUpperCase()) : data.sequence[p].toUpperCase()), "PROJECTION_TEMPLATE_BASE_MISMATCH");
    } else check(column.template_base === null, "PROJECTION_UNLOCATED_TEMPLATE_BASE");
    if (column.primer_index === null) check(column.primer_base === null && p !== null, "PROJECTION_EMPTY_COLUMN");
    if (column.paired) check(column.primer_index !== null && p !== null && column.state === 'match'
      && complement(column.primer_base?.toUpperCase()) === column.template_base?.toUpperCase(), "PROJECTION_NONCOMPLEMENTARY_PAIR");
    else check(column.state !== 'match', "PROJECTION_UNPAIRED_MATCH");
    if (ambiguousBase(column.template_base) || column.state === 'ambiguous') check(p !== null
      && ambiguousBase(column.template_base) && column.state === 'ambiguous' && !column.paired, "PROJECTION_AMBIGUOUS_TEMPLATE_BASE");
    if (column.state === 'template_bulge') check(column.primer_index === null && p !== null, "PROJECTION_TEMPLATE_BULGE_INDEX");
    if (column.state === 'primer_bulge') check(column.primer_index !== null && p === null, "PROJECTION_PRIMER_BULGE_POSITION");
    if (column.state === 'mismatch') check(column.primer_index !== null && p !== null
      && complement(column.primer_base?.toUpperCase()) !== column.template_base?.toUpperCase(), "PROJECTION_MISMATCH_BASES_INVALID");
  }
  const paired = physical.filter(column => column.paired);
  check(paired.length, "PROJECTION_NO_PAIRED_BASES");
  const first = columns.indexOf(paired[0]), last = columns.indexOf(paired[paired.length - 1]);
  const core = columns.slice(first, last + 1).filter((column): column is DuplexColumn & { template_position: number } => typeof column.template_position === 'number');
  const start = (candidate.strand === 1 ? core[0] : core[core.length - 1]).template_position;
  const templateLocation: Location = { operator: 'join', parts: [{ span: { start, end: start + core.length }, strand: candidate.strand }] };
  const context = { length: data.sequence.length, circular: !!data.circular };
  const candidateLocation = validateLocation(candidate.templateLocation, context);
  check(candidateLocation.parts.length > 0 && candidateLocation.parts.every(part => part.span && part.strand === candidate.strand)
    && same(locationPositions(candidate.templateLocation, context), locationPositions(templateLocation, context)), "PROJECTION_TEMPLATE_RANGES_MISMATCH");
  check(candidate.primerSpan?.start === paired[0].primer_index && candidate.primerSpan?.end === paired[paired.length - 1].primer_index + 1,
    "PROJECTION_PRIMER_RANGES_MISMATCH");
  validateSpan(candidate.primerSpan, { length: primer.length, circular: false });
  const geometry = duplex.structure_source === 'seeded-semiglobal', thermodynamics = candidate.thermodynamics;
  check(thermodynamics && (geometry
    ? columns.some(column => column.state === 'ambiguous') && candidate.thermodynamics?.status === 'unsupported'
      && ['tm_c', 'dg_cal_mol', 'dh_cal_mol', 'ds_cal_mol_k'].every(key => thermodynamics[key] === null)
    : candidate.thermodynamics?.status === 'calculated' && Number.isFinite(candidate.thermodynamics.tm_c)),
  "PROJECTION_THERMODYNAMICS_MISSING");
  return { columns, structure_source: duplex.structure_source, strand: candidate.strand, templateLocation: candidateLocation, thermodynamics,
    threePrime: candidate.three_prime, discovery: candidate.discovery };
}
function computedEvidence<Base>(search: BindingEvidence, candidate: ReturnType<typeof validateCandidate>, base: Base) {
  return { ...base, algorithm: search.algorithm, implementation: candidate.thermodynamics?.implementation ?? search.algorithm?.implementation,
    settings: candidate.thermodynamics?.effective_settings };
}

/** One display-only input list: an ordinary primer_bind is a footprint, never an oligo. */
export function primerDisplayInputs(sequenceData?: Pick<Molecule, 'primers' | 'features'> | null): Pick<Parameters<typeof projectPrimerDuplex>[0], 'annotation'>[] {
  return Object.values(sequenceData?.primers ?? {}).map(annotation => ({ annotation }));
}

/** Display filtering never changes calculated facts or failure/pending states. */
export function filterPrimerDisplayProjections<Projection extends { status: string; thermodynamics?: { tm_c?: number | null } | null }>(projections: Readonly<Record<string, Projection>>, minimumDisplayedTm: number) {
  return Object.fromEntries(Object.entries(projections).map(([id, projection]) => [id,
    projection.status === 'nohit' ? { ...projection, hidden: true }
      : projection.status === 'ready' && typeof projection.thermodynamics?.tm_c === 'number' && Number.isFinite(projection.thermodynamics.tm_c)
        ? { ...projection, hidden: projection.thermodynamics.tm_c < minimumDisplayedTm } : projection]));
}

/** All validated sites for an explicit physical primer, independent of source annotations. */
type ProjectionPrimer = Pick<Primer, 'name' | 'sequence'> & { key?: string | number };
function candidateSite(data: CompleteProjectionTemplate, physical: string, search: BindingEvidence, candidate: BindingCandidate, primerKey: string | number, candidateIndex: number) {
  const result = validateCandidate(data, physical.toUpperCase(), search, candidate);
  return structuredClone({ ...result, physicalSequence: physical, paintId: `primer-computed:${encodeURIComponent(String(primerKey))}:${candidateIndex}`,
    primerKey, candidateIndex, status: ready, provenance: 'readonly-computed',
    evidence: computedEvidence(search, result, { projectionVersion: 'primer-candidates-v1' }) });
}
function candidateFailure(candidateIndex: number, candidate: BindingCandidate, error: unknown) {
  return structuredClone({ candidateIndex, ...projectionFailure(error),
    ...(candidate.limitation ? { details: { limitation: candidate.limitation } } : {}),
    ...(candidate.thermodynamics ? { thermodynamics: candidate.thermodynamics } : {}) });
}
export function projectPrimerCandidates({ sequenceData, primer, searchResult }: { sequenceData?: ProjectionTemplate | null; primer?: ProjectionPrimer | null; searchResult?: BindingEvidence | null }) {
  const sites: ReturnType<typeof candidateSite>[] = [], failures: ReturnType<typeof candidateFailure>[] = [];
  const finish = <Status extends string>(status: Status, reason?: string, params?: { count?: number; distance?: number }) => ({ status, sites, failures, ...(reason ? { reason, message: t('collab:business.' + reason, params) } : {}),
    ...(searchResult?.reason ? { details: { upstreamReason: searchResult.reason } } : {}) });
  const physicalSequence = primer?.sequence, physical = physicalSequence?.toUpperCase() ?? '';
  if (!physicalSequence || !physical || !hasSequence(sequenceData) || !sequenceData.sequence.length) return finish('unavailable', "PROJECTION_COMPLETE_INPUT_REQUIRED");
  if (!searchResult) return finish('needs-compute', "PROJECTION_CALCULATION_PENDING");
  if (searchResult.status !== 'hits') return finish((searchResult.status === 'nohit' || searchResult.status === 'unsupported') ? searchResult.status : 'unavailable',
    searchResult.status === 'nohit' ? 'NO_BINDING_AT_THRESHOLD' : 'BINDING_INPUT_UNSUPPORTED');
  if (!dnaNonEmpty.test(physical) || !dnaNonEmpty.test(sequenceData.sequence)) return finish('unavailable', "PROJECTION_INPUT_ALPHABET_UNSUPPORTED");
  if (!Array.isArray(searchResult.candidates)) return finish('unavailable', "PROJECTION_CANDIDATES_MISSING");
  const primerKey = primer?.key ?? physical;
  searchResult.candidates.forEach((candidate, candidateIndex) => {
    try {
      sites.push(candidateSite(sequenceData, physicalSequence, searchResult, candidate, primerKey, candidateIndex));
    } catch (error) {
      failures.push(candidateFailure(candidateIndex, candidate, error));
    }
  });
  return finish(sites.length ? 'ready' : 'unavailable', sites.length ? undefined : "PROJECTION_NO_VALID_CANDIDATES");
}

/** One ephemeral paint result for one original annotation. No fetch, mutation or cache. */
export function projectPrimerDuplex({ sequenceData: data, annotation, searchResult, primers = [] }: { sequenceData?: ProjectionTemplate | null; annotation: Readonly<Annotation>; searchResult?: BindingEvidence | null; primers?: readonly Primer[] }) {
  const evidence = { projectionVersion };
  const { sequence: physicalSequence, reason: sequenceReason } = physicalPrimerSequence(annotation, primers);
  const primer = physicalSequence?.toUpperCase();
  const base = { annotationId: annotation.id, evidence, physicalSequence,
    ...(sequenceReason ? { reason: sequenceReason, message: t('collab:business.' + sequenceReason) } : {}) };
  const unavailable = <Status extends string>(status: Status, reason: string, provenance = 'readonly-computed') => ({ ...base, status, provenance, reason, message: t('collab:business.' + reason),
    ...(searchResult?.reason ? { details: { upstreamReason: searchResult.reason } } : {}) });
  if (!primer || !dnaNonEmpty.test(primer)) return unavailable('unavailable', "PROJECTION_PHYSICAL_PRIMER_REQUIRED");
  if (!hasSequence(data) || !data.sequence.length || !dnaNonEmpty.test(data.sequence)) return unavailable('unavailable', "PROJECTION_TEMPLATE_ALPHABET_UNSUPPORTED");
  if (!annotation.location || (direction(annotation) !== 1 && direction(annotation) !== -1) || annotation.location.parts.some(part => part.strand !== direction(annotation))) return unavailable('unavailable', "PROJECTION_ANNOTATION_DIRECTION_INVALID");
  if (annotation.bindingStale) return unavailable('needs-compute', 'PROJECTION_CALCULATION_STALE');
  let annotationRanges;
  try { annotationRanges = locationPositions(annotation.location, { length: data.sequence.length, circular: !!data.circular }); }
  catch (error) { const failure = projectionFailure(error); return { ...unavailable('unavailable', failure.reason), message: failure.message }; }
  let savedReason: string | undefined, saved: ReturnType<typeof validateCandidate> | undefined;
  if (annotation.bindingSearch) {
    try {
      const search = annotation.bindingSearch, candidate = annotation.bindingCandidateIndex == null ? undefined : search.candidates[annotation.bindingCandidateIndex];
      const result = validateCandidate(data, primer, search, candidate);
      check(result.strand === direction(annotation) && same(locationPositions(result.templateLocation, { length: data.sequence.length, circular: !!data.circular }), annotationRanges), "PROJECTION_SAVED_SITE_MISMATCH");
      saved = result;
      if (!searchResult) return structuredClone({ ...base, ...result, status: ready, provenance: 'saved-computed',
        evidence: computedEvidence(search, result, base.evidence) });
    } catch (error) { savedReason = projectionFailure(error).reason; }
  }
  if (!searchResult) return unavailable('needs-compute', 'PROJECTION_SOURCE_REQUIRES_COMPUTATION');
  // Search responses omit low-Tm candidates; absence cannot prove a structural disagreement.
  const missingRecordedSite = () => unavailable('nohit', "PROJECTION_RECORDED_SITE_HIDDEN");
  if (searchResult.status === 'nohit') return missingRecordedSite();
  if (searchResult.status !== 'hits') return unavailable(searchResult.status === 'unsupported' ? 'unsupported' : 'unavailable', 'PROJECTION_BINDING_UNAVAILABLE');
  const valid: ReturnType<typeof validateCandidate>[] = [], matched: (ReturnType<typeof validateCandidate> & { candidate: BindingCandidate })[] = [];
  let invalidCandidate = false;
  for (const candidate of searchResult.candidates) {
    try {
      const result = validateCandidate(data, primer, searchResult, candidate);
      valid.push(result);
      if (result.strand !== direction(annotation)) continue;
      // The recorded footprint locates the site, but only the current calculation defines its geometry.
      if (result.columns.some(column => column.template_position != null && annotationRanges.includes(column.template_position))) matched.push({ ...result, candidate });
    } catch { invalidCandidate = true; }
  }
  // Remote-only results may also have omitted a lower-Tm local candidate.
  if (!matched.length && !invalidCandidate && valid.length && valid.every(result => result.strand !== direction(annotation)
    || !result.columns.some(column => typeof column.template_position === 'number'
      && annotationRanges.includes(column.template_position)))) return missingRecordedSite();
  if (matched.length !== 1) return { ...unavailable(matched.length > 1 || valid.length ? 'ambiguous' : 'unavailable',
    matched.length > 1 ? "PROJECTION_MULTIPLE_SITE_CANDIDATES" : "PROJECTION_SITE_NOT_FOUND"),
    candidateLocations: valid.map(candidate => candidate.templateLocation) };
  const { candidate, ...result } = matched[0];
  const pairedKeys = (columns: readonly DuplexColumn[]) => columns.filter(column => column.paired).map(column => `${column.primer_index}:${column.template_position}`).sort();
  const recordedPairs = saved ? pairedKeys(saved.columns) : undefined;
  const different = !same(annotationRanges, locationPositions(result.templateLocation, { length: data.sequence.length, circular: !!data.circular })) || (recordedPairs && !same(recordedPairs, pairedKeys(result.columns)));
  const recordedPositions = saved ? saved.columns.filter((column): column is DuplexColumn & { primer_index: number; template_position: number } => typeof column.primer_index === 'number' && typeof column.template_position === 'number')
    .map(column => [column.primer_index, column.template_position]) : [];
  const currentPositions = new Map(result.columns.filter((column): column is DuplexColumn & { primer_index: number; template_position: number } => typeof column.primer_index === 'number' && typeof column.template_position === 'number')
    .map(column => [column.primer_index, column.template_position]));
  const shifts = recordedPositions.flatMap(([index, position]) => {
    const current = currentPositions.get(index);
    if (current === undefined || current === position) return [];
    const distance = Math.abs(current - position);
    return [data.circular ? Math.min(distance, data.sequence.length - distance) : distance];
  });
  const reason = shifts.length ? 'PROJECTION_PAIRING_MOVED' : 'PROJECTION_PAIRING_DIFFERS';
  const params = shifts.length ? { count: shifts.length, distance: Math.max(...shifts) } : undefined;
  const sourceComparison = !saved ? undefined : result.structure_source === 'seeded-semiglobal'
    ? { status: 'unknown', reason: 'PROJECTION_SOURCE_PAIRING_UNKNOWN', message: t('collab:business.PROJECTION_SOURCE_PAIRING_UNKNOWN') }
    : { status: different ? 'different' : 'same', ...(different ? { reason, ...(params && { params }), message: t('collab:business.' + reason, params) } : {}) };
  return structuredClone({ ...base, ...result, status: ready, provenance: 'readonly-computed', sourceComparison,
    evidence: computedEvidence(searchResult, result, { ...base.evidence, ...(savedReason ? { savedReason } : {}) }) });
}
