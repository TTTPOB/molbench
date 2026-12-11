import type { PrimerCheck, PrimerDesignBinding, PrimerDesignTemplate, PrimerPairCheck, ThermodynamicResult } from '@molbench/protocol/schema';
import type { ValidatedProject } from './document/projectEnvelope.ts';
import { validateBindingSearchGeometry, type ValidatedBindingSearch } from './document/annotationGeometry.ts';
import type { AlgorithmResponseFor } from './runtime/api.ts';
import { PRIMER_BINDING_STATUS, PRIMER_BINDING_PROVENANCE } from '@molbench/protocol/primerBindingRecords';
import { businessError } from '@molbench/protocol/errors';
import { PRIMER_BINDING_DEFAULTS } from '@molbench/protocol/primerBindingDefaults';
import { algorithmErrorDetail, t } from '@molbench/i18n/runtime';
import { summarizePrimerBinding, exactBindingLocations, authoritativePrimerBindings, knownPrimerBindings } from './biologicalChecks.ts';
import { searchPrimerBindings, bindingSearchRows } from './primerBindingSearch.ts';
import { bindingStatusText, provenanceText, unknownText } from './primerDisplayText.ts';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { manualPrimerSegments } from '@molbench/utils/manualPrimer';
import primersToTabularFile from '@molbench/utils/primersToTabularFile';
import { formatDeltaG, formatGcContent, formatMeltingTemperature } from '@molbench/utils/primerDetailsFormatting';

export const primerCheckRoutes = { details: 'primer_details', heterodimer: 'primer_heterodimer' } as const;
type SearchOptions = Parameters<typeof searchPrimerBindings>[0];
type KnownPartition = PrimerCheck & Pick<ReturnType<typeof knownPrimerBindings>[number], 'annealingSequence' | 'tail'>;
type CheckOptions = Pick<SearchOptions, 'settings' | 'api' | 'minimum3PrimeMatch' | 'allowIsolatedMismatch' | 'minimum5PrimeMatch' | 'minTm'> & {
  primers: readonly ValidatedProject['strategy']['primers'][number][];
  templates?: readonly (PrimerDesignTemplate & { data?: Parameters<typeof summarizePrimerBinding>[1]; templateSequence?: SearchOptions['templateSequence'] } | null)[];
  knownBindings?: readonly (PrimerDesignBinding | KnownPartition[] | null | undefined)[];
  project?: ValidatedProject;
};
type CheckedPrimer = PrimerCheck & Pick<CheckOptions['primers'][number], 'name'> & { fullPrimer: AlgorithmResponseFor<'primer_details'> };
const completeStatus = (value: ThermodynamicResult | null | undefined) => value?.status === 'calculated' || value?.status === 'no-structure' ? 'checked' : value?.status === 'unsupported' ? 'unavailable' : 'unknown';
// Only state a provenance field that exists; absent fields are not reported.
const sourceText = (value: ThermodynamicResult | null | undefined) => {
  if (!value) return '';
  const parts = [];
  if (value.method) parts.push(t('collab:business.PRIMER_METHOD_DESCRIPTION', { v0: value.method }));
  if (value.implementation) parts.push(t('collab:business.PRIMER_IMPLEMENTATION_DESCRIPTION', { v0: value.implementation.package, v1: value.implementation.version }));
  if (value.input_scope) parts.push(t('collab:business.PRIMER_INPUT_DESCRIPTION', { v0: value.input_scope === 'complete-physical-inputs' ? t('collab:business.COMPLETE_PHYSICAL_INPUT') : value.input_scope, v1: value.input_lengths ? '(' + value.input_lengths.join('/') + ' nt)' : '' }));
  return parts.join(t('collab:shared.semicolon'));
};
const structureText = (value: ThermodynamicResult | null | undefined) => {
  const result = value?.status === 'calculated' ? `Tm=${formatMeltingTemperature(value.melting_temperature)}°C, ΔG=${formatDeltaG(value.deltaG)} cal/mol`
    : value?.status === 'no-structure' ? t('collab:business.STRUCTURE_NOT_DETECTED')
      : value?.status === 'unsupported' ? t('collab:business.STRUCTURE_UNSUPPORTED', { v0: value.reason_details ? algorithmErrorDetail(value.reason_details) : value.reason || t('collab:business.REASON_NOT_PROVIDED') }) : t('collab:business.RESULT_NOT_CALCULATED');
  const source = sourceText(value);
  return source ? result + t('collab:shared.semicolon') + source : result;
};
const idealTm = (value: AlgorithmResponseFor<'primer_details'> | null | undefined) => value?.melting_temperature_status === 'calculated' ? formatMeltingTemperature(value.melting_temperature) + '°C' : t('collab:business.RESULT_UNAVAILABLE_PREFIX') + (value?.melting_temperature_reason_details ? algorithmErrorDetail(value.melting_temperature_reason_details) : value?.melting_temperature_reason || t('collab:business.NOT_CALCULATED'));
const idealSource = (value: AlgorithmResponseFor<'primer_details'> | null | undefined) => [value?.melting_temperature_method, value?.implementation?.version].filter(Boolean).join(' / ');
export function primerCheckRows(primers: readonly CheckedPrimer[], pairs: readonly PrimerPairCheck[]) {
  return [
    ...primers.flatMap(item => [
      ...(item.bindings?.length > 1 ? item.bindings : [item]).map(binding => ({ status: item.fullPrimer.melting_temperature_status === 'unsupported' || binding.annealingRegion?.melting_temperature_status === 'unsupported' ? 'unavailable' : item.fullPrimer.melting_temperature_status === 'calculated' ? 'checked' : 'unknown', label: t('collab:business.PRIMER_CHECK_SUMMARY', { v0: item.name, v1: binding.annealingSequence ?? unknownText(), v2: binding.tail === '' ? t('collab:business.KNOWN_EMPTY_TAIL') : binding.tail ?? unknownText(), v3: bindingStatusText(binding.bindingStatus), v4: provenanceText(binding.provenance), v5: binding.templateId ?? unknownText(), v6: idealTm(binding.annealingRegion), v7: binding.annealingRegion ? formatGcContent(binding.annealingRegion.gc_content) : unknownText(), v8: idealTm(item.fullPrimer), v9: idealSource(item.fullPrimer) ? t('collab:shared.parenthesized', { v1: idealSource(item.fullPrimer) }) : '' }) })),
      ...(Object.hasOwn(item, 'bindingSearch') ? bindingSearchRows(item.bindingSearch, item.name) : []),
      ...(item.historicalBindings || []).map(binding => {
        const segments = binding.primerBindsOn ? manualPrimerSegments(binding) : binding;
        return { status: 'unknown', label: t('collab:business.PRIMER_HISTORICAL_SUMMARY', { v0: item.name, v1: provenanceText(binding.provenance), v2: binding.templateId, v3: segments.annealingSequence ?? unknownText(), v4: segments.tail ?? unknownText() }) };
      }),
      ...([[t('collab:business.HAIRPIN_LABEL'), item.fullPrimer.hairpin], [t('collab:business.SELF_DIMER_LABEL'), item.fullPrimer.homodimer]] as const).map(([name, value]) => ({ status: completeStatus(value), label: `${item.name} ${name}${t('collab:shared.colon')}${structureText(value)}` })),
    ]),
    ...pairs.map(pair => ({ status: completeStatus(pair.heterodimer), label: t('collab:business.HETERODIMER_CHECK', { names: pair.names.join(' × '), result: structureText(pair.heterodimer) }) })),
  ];
}
function canonicalDesignBinding(binding: PrimerDesignBinding): KnownPartition {
  // Response-slot indexes have already resolved identities in the command.
  const { primer_index: _primerIndex, template_index: _templateIndex, template_sequence_id, template_strand, annealing_sequence, tail, ...record } = binding;
  return { locations: [], bindings: [], historicalBindings: [], ...record, templateId: template_sequence_id,
    templateStrand: template_strand, annealingSequence: annealing_sequence, tail, provenance: PRIMER_BINDING_PROVENANCE.backendDesign };
}
export async function checkPrimerSet({ primers, templates = [], knownBindings = [], project, settings, api, minimum3PrimeMatch = PRIMER_BINDING_DEFAULTS.minimum3PrimeMatch, allowIsolatedMismatch = PRIMER_BINDING_DEFAULTS.allowIsolatedMismatch, minimum5PrimeMatch = PRIMER_BINDING_DEFAULTS.minimum5PrimeMatch, minTm = PRIMER_BINDING_DEFAULTS.minTm }: CheckOptions) {
  const authoritative = project ? authoritativePrimerBindings(project) : [];
  const checked = await Promise.all(primers.map(async (primer, i) => {
    const template = templates[i];
    const inferred = summarizePrimerBinding(primer, template?.data || null);
    const explicit = knownBindings[i];
    const savedRecords = authoritative.filter(binding => binding.primerId === primer.id && (!template || binding.templateId === template.sequenceId));
    const known: KnownPartition[] = (explicit ? (Array.isArray(explicit) ? explicit : [canonicalDesignBinding(explicit)])
      : savedRecords.filter(binding => binding.bindingSource === 'design' || binding.bindingSource === 'pcr'))
      .filter(binding => binding.bindingStatus !== PRIMER_BINDING_STATUS.stale && binding.provenance !== PRIMER_BINDING_PROVENANCE.manualWindow
        && !['manual', 'manual-history', 'algorithm-snapshot'].some(source => source === binding.bindingSource));
    const historicalBindings = savedRecords.filter(binding => binding.bindingStatus === PRIMER_BINDING_STATUS.stale || binding.bindingSource === 'manual-history' || binding.bindingSource === 'algorithm-snapshot');
    const bindingSearch = template?.data
      ? await searchPrimerBindings({ sequenceId: template.sequenceId, sequenceData: template.data, templateSequence: template.templateSequence || project?.strategy.sequences?.find(sequence => sequence.id === template.sequenceId), primer: primer.sequence, minimum3PrimeMatch, allowIsolatedMismatch, minimum5PrimeMatch, minTm, settings, api }) : null;
    const details = new Map<string, Promise<AlgorithmResponseFor<'primer_details'>>>();
    const getDetails = (sequence: string, sequence_scope = 'complete-primer') => {
      const key = sequence_scope + ':' + sequence;
      let pending = details.get(key);
      if (!pending) { pending = api(primerCheckRoutes.details, { sequence, settings, sequence_scope }); details.set(key, pending); }
      return pending;
    };
    const bindings = await Promise.all(known.map(async saved => {
      const templateId = saved.templateId ?? template?.sequenceId;
      if (template && templateId !== undefined && template.sequenceId !== templateId) throw businessError('PRIMER_TEMPLATE_IDENTITY_MISMATCH', { v0: primer.name });
      const annealingSequence = saved.annealingSequence.toUpperCase();
      const tail = saved.tail.toUpperCase(), extension3Prime = (saved.extension3Prime || '').toUpperCase();
      if ((tail + annealingSequence + extension3Prime) !== primer.sequence.toUpperCase()) throw businessError('PRIMER_SEGMENTATION_MISMATCH', { v0: primer.name });
      const model = project?.strategy.sequences?.find(item => item.id === templateId);
      const data = template?.data ?? (model ? recordMolecule(model) : null);
      const locations = data ? exactBindingLocations(annealingSequence, data) : saved.locations || [];
      const provenance = saved.provenance || PRIMER_BINDING_PROVENANCE.savedDesign;
      return { ...saved, primerId: primer.id, name: primer.name, sequence: primer.sequence, templateId: templateId ?? null,
        templateStrand: saved.templateStrand ?? template?.strand ?? null, templateLocation: saved.templateLocation ?? template?.location ?? (template?.span ? { operator: 'join', parts: [{ span: template.span, strand: template.strand ?? 1 }] } : null),
        annealingSequence, tail, ...(extension3Prime ? { extension3Prime } : {}), locations, provenance,
        bindingStatus: !data ? saved.bindingStatus || PRIMER_BINDING_STATUS.templateUnavailable
          : !locations.length ? PRIMER_BINDING_STATUS.noExact
            : locations.length === 1 ? PRIMER_BINDING_STATUS.exact : PRIMER_BINDING_STATUS.ambiguous,
        explanation: t('collab:business.KNOWN_SEGMENTATION_SCOPE', { v0: provenanceText(provenance) }),
        annealingRegion: await getDetails(annealingSequence, 'annealing-region') };
    }));
    const single = bindings.length === 1 ? bindings[0] : null;
    return { ...inferred, primerId: primer.id, name: primer.name, annealingSequence: null, tail: null, locations: [], annealingRegion: null,
      bindingStatus: bindings.length > 1 ? PRIMER_BINDING_STATUS.multiple : PRIMER_BINDING_STATUS.unknown,
      explanation: bindings.length > 1 ? t('collab:business.MULTIPLE_PRIMER_SOURCES') : t('collab:business.PRIMER_DESIGN_FOOTPRINT_UNKNOWN'),
      templateId: template?.sequenceId ?? null, templateStrand: template?.strand ?? null, templateLocation: template?.location ?? (template?.span ? { operator: 'join', parts: [{ span: template.span, strand: template.strand ?? 1 }] } : null),
      ...single, bindings, historicalBindings, ...(bindingSearch ? { bindingSearch } : {}), fullPrimer: await getDetails(primer.sequence) };
  }));
  const tasks = [];
  // Check all full-oligo pairs, including tails; do not infer an experimental PASS.
  for (let i = 0; i < primers.length; i++) for (let j = i + 1; j < primers.length; j++) tasks.push((async () => ({ primerIds: [primers[i].id, primers[j].id], names: [primers[i].name, primers[j].name], heterodimer: await api(primerCheckRoutes.heterodimer, { sequence1: primers[i].sequence, sequence2: primers[j].sequence, settings }) }))());
  const pairChecks = await Promise.all(tasks);
  return { primerChecks: checked, pairChecks, checks: primerCheckRows(checked, pairChecks), limitations: t('collab:business.PRIMER_THERMAL_IMPLEMENTATION') };
}
function statusExportRecord(check: PrimerCheck) {
  return { templateId: check.templateId, bindingSource: 'check-status' as const,
    bindingStatus: PRIMER_BINDING_STATUS.checkStatus, status: check.status, error: check.error };
}
function siteExportRecord(check: PrimerCheck, search: ValidatedBindingSearch, candidate: NonNullable<PrimerCheck['bindingSearch']>['candidates'][number] | null, index: number) {
  return { templateId: search.template_sequence_id,
    bindingSource: 'algorithm-snapshot' as const, bindingStatus: PRIMER_BINDING_STATUS.algorithmResult, provenance: search.algorithm.name,
    bindingCandidate: candidate, siteIndex: candidate ? index : null, algorithm: search.algorithm,
    searchStatus: search.status, templateBasis: search.templateBasis, status: check.status ?? search.status, error: check.error };
}
export function exportPrimerTsv(project: ValidatedProject) {
  const cell = (value: unknown) => String(value ?? 'unknown').replace(/[\t\r\n]/g, ' ');
  const authoritative = authoritativePrimerBindings(project);
  const savedChecks = (project.primerDesigns || []).flatMap(design => design.bindings || []);
  if (!project.strategy.primers.length) return '';
  const baseRows = primersToTabularFile(project.strategy.primers.map(primer => {
    const check = savedChecks.findLast(item => item.primerId === primer.id && item.sequence?.toUpperCase() === primer.sequence.toUpperCase());
    return { ...primer, length: primer.sequence.length, ...(check?.fullPrimer || {}) };
  }), [], '\t').split('\n');
  const baseFields = baseRows[0].split('\t');
  const siteFields = ['record_kind', 'search_status', 'site_index', 'site_strand', 'site_template_location', 'site_primer_span', 'site_tm_c', 'site_thermodynamics_status', 'site_thermodynamics', 'site_duplex', 'site_three_prime', 'search_algorithm', 'search_template_basis', 'site_renderable', 'site_limitation', 'site_discovery', 'binding_check_status', 'binding_check_error'];
  const header = baseRows[0] + '\tannealing_sequence\ttail\ttarget\tbinding_status\tbinding_provenance\textension_3prime\t' + siteFields.join('\t');
  const lines = baseRows.slice(1).flatMap((row, i) => {
    const primer = project.strategy.primers[i];
    const records: (PrimerCheck | ReturnType<typeof statusExportRecord> | ReturnType<typeof siteExportRecord>)[] = authoritative.filter(binding => binding.primerId === primer.id);
    const snapshots = savedChecks.filter(check => check.primerId === primer.id && check.sequence?.toUpperCase() === primer.sequence.toUpperCase() && (check.bindingSearch || check.status));
    for (const check of snapshots) {
      const search = check.bindingSearch ? validateBindingSearchGeometry(check.bindingSearch) : null;
      if (!search) {
        records.push(statusExportRecord(check));
        continue;
      }
      const sites = search.candidates.length ? search.candidates : [null];
      sites.forEach((candidate, index) => records.push(siteExportRecord(check, search, candidate, index)));
    }
    return (records.length ? records : [null]).map(record => {
      const footprint = record && 'locations' in record ? record : null;
      const scientific = record && ('locations' in record || 'bindingCandidate' in record) ? record : null;
      const binding = footprint?.primerBindsOn ? { ...footprint, ...manualPrimerSegments(footprint) } : footprint;
      const cells = row.split('\t');
      const bindingFields = { pcr_source_id: binding?.sourceId, binding_length: binding?.annealingSequence?.length, binding_melting_temperature: binding?.annealingRegion?.melting_temperature == null ? null : formatMeltingTemperature(binding.annealingRegion.melting_temperature), binding_gc_content: binding?.annealingRegion?.gc_content == null ? null : formatGcContent(binding.annealingRegion.gc_content) };
      for (const [field, value] of Object.entries(bindingFields)) cells[baseFields.indexOf(field)] = cell(value);
      const site = scientific?.bindingCandidate;
      const json = (value: unknown) => value == null ? null : JSON.stringify(value);
      const siteCells = [record?.bindingSource === 'algorithm-snapshot' ? 'saved-site-snapshot' : record?.bindingSource === 'check-status' ? PRIMER_BINDING_STATUS.checkStatus : 'source-footprint',
        scientific?.searchStatus, scientific?.siteIndex, site?.strand, json(site?.templateLocation), json(site?.primerSpan),
        site?.thermodynamics?.status === 'calculated' ? site.thermodynamics.tm_c : null,
        site?.thermodynamics?.status, json(site?.thermodynamics), json(site?.duplex), json(site?.three_prime),
        json(scientific?.algorithm), json(scientific?.templateBasis), site?.renderable, site?.limitation, json(site?.discovery), record?.status, record?.error].map(cell).join('\t');
      return cells.join('\t') + '\t' + [binding?.annealingSequence, binding?.tail,
        record ? `DNA ${record.templateId}; strand ${binding?.templateStrand ?? 'unknown'}; range ${JSON.stringify(binding?.templateLocation)}; binding ${JSON.stringify(binding?.locations)}` : null,
        record?.bindingStatus ?? 'unknown', scientific?.provenance, binding?.extension3Prime ?? (record ? '' : null)].map(cell).join('\t') + '\t' + siteCells;
    });
  });
  return [header, ...lines].join('\n') + '\n';
}
