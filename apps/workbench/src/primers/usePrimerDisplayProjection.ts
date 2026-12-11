import { i18n, t, useTranslation } from '@molbench/i18n';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import React from 'react';
import { useBrowserPreference } from '../preferences/browserPreferences.ts';
import { primerDisplayInputs, projectPrimerDuplex, projectPrimerCandidates, filterPrimerDisplayProjections, projectionFailure } from './primerDisplayProjection.ts';
import type { Annotation, Primer, PrimerSettings, Location } from '@molbench/protocol/schema';
import type { searchPrimerBindingsBatch } from '@molbench/core/primerBindingSearch';
import type { installProjection } from '../session/projection.ts';
type InitialProjection = ReturnType<typeof projectPrimerDuplex>;
type CandidateSite = ReturnType<typeof projectPrimerCandidates>['sites'][number];
type SearchBatchInput = Omit<Parameters<typeof searchPrimerBindingsBatch>[0], 'sequenceData' | 'templateSequence' | 'api'>;
type CurrentRecord = NonNullable<ReturnType<ReturnType<typeof installProjection>['toolRecords']>['currentRecord']>;
export interface PrimerDisplayInput {
  record?: Partial<Pick<CurrentRecord, 'documentKey' | 'sequenceId'>> & { key: string; data: Parameters<typeof projectPrimerDuplex>[0]['sequenceData'] } | null;
  settings?: PrimerSettings | null;
  templateVersion?: number;
  oligos?: readonly Primer[];
  onSearchBatch?: (query: SearchBatchInput) => ReturnType<typeof searchPrimerBindingsBatch>;
  editing?: boolean;
}
const pendingStatus: 'pending' = 'pending';
function pendingProjection(annotation: Readonly<Annotation>, projection: InitialProjection) {
  return { annotationId: annotation.id, status: pendingStatus, provenance: 'readonly-computed', evidence: projection.evidence,
    reason: 'PROJECTION_RUNNING', message: t('collab:business.PROJECTION_RUNNING') };
}
type QueryInput = { primer: NonNullable<Parameters<typeof projectPrimerCandidates>[0]['primer']>; result: Parameters<typeof projectPrimerCandidates>[0]['searchResult']; onLocate?: (location: Location) => unknown };
function queryProjection(site: CandidateSite, primer: QueryInput['primer'], onLocate: QueryInput['onLocate']) {
  return { ...site, queryAnnotation: { id: site.paintId, primerKey: site.primerKey, primerQuery: true,
    name: (primer.name || t('collab:business.PRIMER_LABEL')) + ' · ' + (site.candidateIndex + 1), bases: primer.sequence,
    location: site.templateLocation, type: 'primer_bind', message: t('collab:business.CLICK_TO_LOCATE'),
    onQueryLocate: () => onLocate?.(site.templateLocation) } };
}
function buildQueryPaint(basis: string, projected: ReturnType<typeof projectPrimerCandidates>, primer: QueryInput['primer'], onLocate: QueryInput['onLocate']) {
  const projections = Object.fromEntries(projected.sites.map((site): [string, ReturnType<typeof queryProjection>] => [site.paintId, queryProjection(site, primer, onLocate)]));
  return { basis, projections, summary: { name: primer.name, primerKey: primer.key, count: projected.sites.length,
    failures: projected.failures.length, reason: projected.reason, message: projected.message } };
}
type PaintProjection = InitialProjection | ReturnType<typeof pendingProjection> | ReturnType<typeof requestFailure>;
type VisibleProjection = PaintProjection | ReturnType<typeof queryProjection>;
type ProjectionMap = Record<string, PaintProjection>;
function requestFailure(projection: ReturnType<typeof pendingProjection>, error: unknown) {
  const failure = projectionFailure(error, 'PROJECTION_REQUEST_FAILED');
  const status: 'error' = 'error';
  return { ...projection, status, reason: failure.reason, message: failure.message || t('collab:business.PROJECTION_REQUEST_FAILED') };
}
import { endGeometry } from '@molbench/core/endState';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';
import { physicalPrimerSequence } from '@molbench/utils/manualPrimer';

// Re-localize paint metadata without changing geometry or scheduling an NN request.
function localizeProjection<Projection extends object>(projection: Projection, locale?: string): Projection {
  const reason = 'reason' in projection && typeof projection.reason === 'string' ? projection.reason : undefined;
  const message = 'message' in projection && typeof projection.message === 'string' ? projection.message : undefined;
  const params = 'params' in projection && projection.params && typeof projection.params === 'object' ? projection.params : undefined;
  const details = 'details' in projection ? projection.details : undefined;
  const causes: readonly unknown[] | undefined = details && typeof details === 'object' && 'causes' in details && Array.isArray(details.causes) ? details.causes : undefined;
  const sourceComparison = 'sourceComparison' in projection && projection.sourceComparison && typeof projection.sourceComparison === 'object' ? projection.sourceComparison : undefined;
  const key = 'collab:business.' + reason;
  const localized = causes?.length
    ? causes.map(code => t('collab:business.' + String(code), { lng: locale })).join('; ')
    : reason && i18n.exists(key, { lng: locale }) ? t(key, { ...params, lng: locale }) : message;
  return { ...projection, ...(localized ? { message: localized } : {}),
    ...(sourceComparison ? { sourceComparison: localizeProjection(sourceComparison, locale) } : {}) };
}

const thermalDefaults = { primer_dna_conc: 50, primer_salt_monovalent: 50, primer_salt_divalent: 1.5, primer_dntp_conc: 0.6 };
function reusableCalculation(projection: InitialProjection | undefined, physical: string | undefined, settings: PrimerDisplayInput['settings'], data: Parameters<typeof projectPrimerDuplex>[0]['sequenceData']) {
  const thermo = projection && 'thermodynamics' in projection ? projection.thermodynamics : undefined, ends = data && endGeometry(data);
  return projection?.status === 'ready' && projection.provenance === 'saved-computed'
    && ends?.overhang_crick_3prime === 0 && ends.overhang_watson_3prime === 0
    && thermo?.input_scope === 'complete-physical-inputs'
    && thermo.input_lengths?.[0] === physical?.length
    && 'columns' in projection && thermo.input_lengths?.[1] === projection.columns.filter(column => column.template_position !== null).length
    && Object.entries(thermalDefaults).every(([key, value]) => thermo.effective_settings?.[key] === Number(settings?.[key] ?? value));
}

// One page-local paint result shared by Main, opened files, drafts and PNG.
// Nothing from this hook is dispatched to the editor or project controller.
export default function usePrimerDisplayProjection({ record, settings, templateVersion, oligos, onSearchBatch, editing = false }: PrimerDisplayInput) {
  const { i18n: language } = useTranslation('collab');
  const [minimumDisplayedTm, setMinimumDisplayedTm] = useBrowserPreference('minimumDisplayedTm');
  const data = record?.data;
  const inputs = primerDisplayInputs(data);
  const basis = analysisInputKey(data ? { recordKey: record.key, documentKey: record.documentKey, sequenceId: record.sequenceId,
    sequence: data.sequence, circular: !!data.circular,
    ends: endGeometry(data), primers: inputs, settings, templateVersion: templateVersion ?? 0, oligos } : null);
  // The latest reader intentionally ignores this memo invalidation token.
  const readInitial = useLatestCallback((_basis: string): Record<string, InitialProjection> => {
    if (!data) return {};
    return Object.fromEntries(inputs.map((input): [string, InitialProjection] => [String(input.annotation.id), projectPrimerDuplex({ sequenceData: data, ...input, primers: oligos })]));
  });
  const initial = React.useMemo(() => readInitial(basis), [basis, readInitial]);
  const [resolved, setResolved] = React.useState<{ request: ReturnType<typeof readRequest>; projections: ProjectionMap } | null>(null);
  // Keep the lowest requested floor for these inputs. Raising a display cutoff
  // needs no new NN calculation; lowering beyond coverage uses the same search.
  const [coverage, setCoverage] = React.useState({ basis, minTm: minimumDisplayedTm });
  const searchMinTm = coverage.basis === basis ? Math.min(coverage.minTm, minimumDisplayedTm) : minimumDisplayedTm;
  const completed = React.useRef(new Map<string, ProjectionMap>());
  const calculationKey = JSON.stringify([basis, searchMinTm]);
  const readRequest = useLatestCallback((key: string, search: PrimerDisplayInput['onSearchBatch']) => {
    const cached = completed.current.get(key);
    if (cached) {
      completed.current.delete(key); completed.current.set(key, cached);
      return { projections: cached, annotations: new Array<{ annotation: Readonly<Annotation>; physical: string; pending: ReturnType<typeof pendingProjection> }>() };
    }
    const pending: ProjectionMap = { ...initial }, annotations: { annotation: Readonly<Annotation>; physical: string; pending: ReturnType<typeof pendingProjection> }[] = [];
    for (const { annotation } of inputs) {
      const projection = initial[String(annotation.id)], physical = physicalPrimerSequence(annotation, oligos).sequence?.toUpperCase();
      if (!physical || !search || reusableCalculation(projection, physical, settings, data)) continue;
      const queued = pendingProjection(annotation, projection);
      annotations.push({ annotation, physical, pending: queued });
      pending[String(annotation.id)] = queued;
    }
    return { projections: pending, annotations };
  });
  const request = React.useMemo(() => readRequest(calculationKey, onSearchBatch), [calculationKey, onSearchBatch, readRequest]);
  const calculateRequest = useLatestCallback((request: ReturnType<typeof readRequest>) => {
    let active = true;
    setCoverage({ basis, minTm: searchMinTm });
    const { projections: pending, annotations } = request;
    const calculate = async () => {
      if (!active || !annotations.length || !onSearchBatch || !record || !data) return;
      let projections: ProjectionMap;
      try {
        const results = await onSearchBatch({ sequenceId: record.sequenceId ?? data.id,
          primers: [...new Set(annotations.map(({ physical }) => physical))], minTm: searchMinTm, ...(settings ? { settings } : {}) });
        const byPhysical = new Map(results.map(result => [result.primer.toUpperCase(), result]));
        projections = Object.fromEntries(annotations.map(({ annotation, physical }): [string, InitialProjection] => [String(annotation.id),
          projectPrimerDuplex({ sequenceData: data, annotation, primers: oligos, searchResult: byPhysical.get(physical) })]));
        // A completed calculation remains reusable even after this document leaves the canvas.
        completed.current.delete(calculationKey);
        completed.current.set(calculationKey, { ...pending, ...projections });
        if (completed.current.size > 16) for (const oldest of completed.current.keys()) { completed.current.delete(oldest); break; }
      } catch (error) {
        projections = Object.fromEntries(annotations.map(({ annotation, pending: queued }): [string, ReturnType<typeof requestFailure>] => [String(annotation.id), requestFailure(queued, error)]));
      }
      // One paint for one version. Late responses never replace newer DNA's paint.
      if (active) React.startTransition(() => setResolved({ request, projections: { ...pending, ...projections } }));
    };
    // Draft steps are synchronous local edits. Only the latest idle template gets
    // a display calculation; this timer does not debounce shared history.
    const timer = setTimeout(calculate, editing ? 600 : 0);
    return () => { active = false; clearTimeout(timer); };
  });
  React.useEffect(() => calculateRequest(request), [request, calculateRequest]);
  const [queryPaint, setQueryPaint] = React.useState<ReturnType<typeof buildQueryPaint> | null>(null);
  const clearQuery = React.useCallback(() => setQueryPaint(null), []);
  React.useEffect(() => { clearQuery(); }, [basis, clearQuery]);
  const showQuery = React.useCallback(({ primer, result, onLocate }: QueryInput) => {
    const projected = projectPrimerCandidates({ sequenceData: data, primer, searchResult: result });
    setQueryPaint(buildQueryPaint(basis, projected, primer, onLocate));
  }, [basis, data]);
  const query = queryPaint?.basis === basis ? queryPaint : null;
  // A new request paints pending in its first commit, not in a second effect pass.
  const baseProjections = resolved?.request === request ? resolved.projections : request.projections;
  const projections = React.useMemo(() => filterPrimerDisplayProjections(Object.fromEntries(Object.entries({ ...baseProjections, ...query?.projections })
      .map(([id, projection]): [string, VisibleProjection] => {
        const localized = localizeProjection(projection, language.resolvedLanguage);
        if (query && 'candidateIndex' in localized && localized.queryAnnotation.primerQuery) return [id, { ...localized,
          queryAnnotation: { ...localized.queryAnnotation, message: t('collab:business.CLICK_TO_LOCATE'),
            name: (query.summary.name || t('collab:business.PRIMER_LABEL')) + ' · ' + (localized.candidateIndex + 1) } }];
        return [id, localized];
      })), minimumDisplayedTm),
    [baseProjections, query, minimumDisplayedTm, language.resolvedLanguage]);
  const count = query ? Object.keys(query.projections).filter(id => !('hidden' in projections[id] && projections[id].hidden)).length : undefined;
  return React.useMemo(() => ({ template: data, projections, minimumDisplayedTm, setMinimumDisplayedTm,
    query: query && count !== undefined ? { ...localizeProjection(query.summary, language.resolvedLanguage), count, totalCount: query.summary.count, hiddenCount: query.summary.count - count } : undefined,
    showQuery, clearQuery }), [data, projections, minimumDisplayedTm, setMinimumDisplayedTm, query, count, showQuery, clearQuery, language.resolvedLanguage]);
}
