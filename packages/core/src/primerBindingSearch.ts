
import { businessError } from '@molbench/protocol/errors';
import { PRIMER_BINDING_DEFAULTS } from '@molbench/protocol/primerBindingDefaults';
import { t } from '@molbench/i18n/runtime';
import { algorithmErrorDetail } from '@molbench/i18n/runtime';
import { unknownText } from './primerDisplayText.ts';
import { endGeometry } from './endState.ts';
import type { AlgorithmApi, AlgorithmResponseFor } from './runtime/api.ts';
import type { Molecule, MoleculeRecord, PrimerBindingsResponse, PrimerBindingsBatchResponse, PrimerChange, PrimerSettings } from '@molbench/protocol/schema';

type SearchOptions = {
  sequenceId?: Molecule['id'];
  sequenceData: Molecule;
  templateSequence?: MoleculeRecord | null;
  minimum3PrimeMatch?: number;
  allowIsolatedMismatch?: boolean;
  minimum5PrimeMatch?: number | null;
  minTm?: number;
  settings?: PrimerSettings | null;
  api: AlgorithmApi;
};
type SearchRoute = 'primer_bindings' | 'primer_bindings_batch';

// Human dialogs, designed primers and Agent checks use the same full-template search.
async function searchBindings<Route extends SearchRoute>({ sequenceId, sequenceData, payload, route,
  minimum3PrimeMatch = PRIMER_BINDING_DEFAULTS.minimum3PrimeMatch, allowIsolatedMismatch = PRIMER_BINDING_DEFAULTS.allowIsolatedMismatch, minimum5PrimeMatch = PRIMER_BINDING_DEFAULTS.minimum5PrimeMatch, minTm = PRIMER_BINDING_DEFAULTS.minTm, settings, api }: SearchOptions & { payload: Record<string, unknown>; route: Route }): Promise<AlgorithmResponseFor<Route>> {
  if (!sequenceData || typeof sequenceData.sequence !== 'string') throw businessError('BINDING_COMPLETE_TEMPLATE_REQUIRED');
  if (!Number.isInteger(minimum3PrimeMatch) || minimum3PrimeMatch < 1
    || (minimum5PrimeMatch !== null && (!Number.isInteger(minimum5PrimeMatch) || minimum5PrimeMatch < 1))) {
    throw businessError('INVALID_TERMINAL_MATCH_LENGTH');
  }
  if (!Number.isFinite(minTm)) throw businessError('INVALID_BINDING_MIN_TM');
  const sequence = { ...sequenceData, id: sequenceId ?? sequenceData.id };
  return api(route, {
    sequence, ...payload, minimum_3prime_match: minimum3PrimeMatch,
    allow_isolated_mismatch: allowIsolatedMismatch, minimum_5prime_match: minimum5PrimeMatch, min_tm: minTm,
    ...(settings ? { settings } : {})
  });
}

export function searchPrimerBindings({ primer, ...options }: SearchOptions & { primer: string }) {
  return searchBindings({ ...options, route: 'primer_bindings', payload: { primer } });
}

// Page-local calculation state only; never canonical, history or a saved project.
type BatchSlot = {
  token?: symbol;
  resolved?: { basis: string; sequence: string; results: PrimerBindingsBatchResponse['results'] };
};
const batchStates = new WeakMap<SearchOptions['api'], Map<Molecule['id'], BatchSlot>>();
export async function searchPrimerBindingsBatch({ primers, ...options }: SearchOptions & {
  primers: string[]; sequenceData: Molecule & { sequence: string };
}) {
  let cache = batchStates.get(options.api);
  if (!cache) { cache = new Map(); batchStates.set(options.api, cache); }
  const key = options.sequenceId ?? options.sequenceData.id;
  const basis = JSON.stringify({
    circular: !!options.sequenceData.circular,
    ends: endGeometry(options.sequenceData), settings: options.settings,
    minimum3PrimeMatch: options.minimum3PrimeMatch, minimum5PrimeMatch: options.minimum5PrimeMatch,
    allowIsolatedMismatch: options.allowIsolatedMismatch, minTm: options.minTm
  });
  const slot = cache.get(key) || {};
  const before = slot.resolved;
  const sequence = options.sequenceData.sequence;
  let incremental;
  if (before?.basis === basis) {
    let start = 0, end = before.sequence.length, nextEnd = sequence.length;
    while (start < end && start < nextEnd && before.sequence[start] === sequence[start]) start++;
    while (end > start && nextEnd > start && before.sequence[end - 1] === sequence[nextEnd - 1]) { end--; nextEnd--; }
    incremental = {
      previous_sequence: before.sequence, previous_results: before.results,
      circular: !!options.sequenceData.circular, settings: options.settings || {},
      splice: { ...(end === start ? { boundary: { position: start } } : { span: { start, end } }), insert: sequence.slice(start, nextEnd) }
    };
  }
  const token = Symbol();
  slot.token = token;
  cache.set(key, slot);
  while (cache.size > 8) cache.delete(cache.keys().next().value);
  const { results } = await searchBindings({ ...options, route: 'primer_bindings_batch', payload: { primers, ...(incremental ? { incremental } : {}) } });
  if (slot.token === token) slot.resolved = { basis, sequence, results };
  return results;
}

// Map the dialog's physical-oligo payload to the shared controller command.
type DialogFields = Pick<PrimerChange, 'editKey' | 'name' | 'sequence' | 'oligoFeatures' | 'endChemistry' | 'bindingSearch'> & {
  originalPrimerId?: PrimerChange['primerId'];
  annotationId?: PrimerChange['originalLocalAnnotationId'];
  notes?: PrimerChange['notes'] | string;
  attach?: boolean;
};
export function dialogPrimerChange<Input extends Partial<Record<keyof DialogFields, unknown>>>(input: Input) {
  const value = <Key extends keyof DialogFields>(key: Key): Input[Key] => input[key];
  const editKey = value('editKey'), originalPrimerId = value('originalPrimerId'), annotationId = value('annotationId'), name = value('name'), sequence = value('sequence');
  const notes = value('notes'), oligoFeatures = value('oligoFeatures'), endChemistry = value('endChemistry'), bindingSearch = value('bindingSearch'), attach = value('attach');
  return {
    editKey, name, sequence, ...(endChemistry ? { endChemistry } : {}), ...(notes !== undefined ? { notes } : {}), ...(oligoFeatures !== undefined ? { oligoFeatures } : {}),
    attachmentMode: attach ? 'all-hits' : 'oligo-only',
    ...(originalPrimerId !== undefined ? { primerId: originalPrimerId } : {}),
    ...(annotationId !== undefined ? { originalLocalAnnotationId: annotationId } : {}),
    ...(bindingSearch ? { bindingSearch } : {})
  };
}

export function bindingSearchRows(search: Pick<PrimerBindingsResponse, 'status' | 'reason' | 'reason_details' | 'algorithm' | 'candidates'> | null | undefined, name = '') {
  if (!search) return [{ status: 'unknown', label: t('collab:business.BINDING_NOT_CALCULATED', { v0: name }) }];
  const prefix = t('collab:business.CURRENT_TEMPLATE_BINDING', { v0: name ? name + t('collab:shared.colon') : '', v1: search.algorithm?.min_tm ?? '?' });
  if (search.status !== 'hits') return [{ status: search.status, label: `${prefix}${t('collab:shared.semicolon')}${search.status === 'nohit' ? t('collab:business.NO_BINDING_AT_THRESHOLD') : t('collab:business.BINDING_INPUT_UNSUPPORTED')}${search.reason_details || search.reason ? `${t('collab:shared.colon')}` + algorithmErrorDetail(search.reason_details || search.reason, name) : ''}` }];
  const candidates = search.candidates;
  return candidates.map((candidate, i) => {
    const thermo = candidate.thermodynamics;
    const duplex = candidate.duplex;
    const terminal = candidate.three_prime;
    const discovery = candidate.discovery;
    if (!thermo || !duplex || !terminal || (!candidate.renderable && !discovery)) {
      throw businessError('PROJECTION_SOURCE_RECORD_INCOMPLETE');
    }
    const columns = duplex.columns;
    const mismatches = columns.filter(column => column.state === 'mismatch').length;
    const bulges = columns.filter(column => ['primer_bulge', 'template_bulge'].some(state => state === column.state)).length;
    const unknowns = columns.filter(column => column.state === 'ambiguous');
    const geometry = duplex.structure_source === 'seeded-semiglobal';
    let tm;
    if (geometry) tm = t('collab:business.TM_TEMPLATE_AMBIGUOUS');
    else if (thermo.status === 'calculated') {
      if (thermo.tm_c == null) throw businessError('PROJECTION_SOURCE_RECORD_INCOMPLETE');
      tm = `${thermo.tm_c.toFixed(1)}°C`;
    } else tm = t('collab:business.TM_UNAVAILABLE', { v0: thermo.reason || candidate.limitation || thermo.status });
    const qualification = geometry ? t('collab:business.GEOMETRIC_CANDIDATE', { count: unknowns.length }) : '';
    return {
      status: candidate.renderable ? geometry ? 'unknown' : 'checked' : 'unsupported',
      label: t('collab:business.BINDING_SITE_SUMMARY', { v0: prefix, v1: i + 1, v2: candidates.length, v3: candidate.strand === -1 ? t('collab:business.REVERSE_LABEL') : t('collab:business.FORWARD_LABEL'), v4: JSON.stringify(candidate.renderable ? candidate.templateLocation : discovery?.templateLocation), v5: tm, v6: qualification, v7: mismatches, v8: bulges, v9: terminal.paired_run_length == null ? unknownText() : terminal.terminal_mismatch ? t('collab:business.THREE_PRIME_UNPAIRED') : t('collab:business.PAIRED_RUN_LENGTH', { v0: terminal.paired_run_length }) })
    };
  });
}
