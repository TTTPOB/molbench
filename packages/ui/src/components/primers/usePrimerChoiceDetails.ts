import React from 'react';
import { useSelector } from 'react-redux';
import { searchPrimerBindings } from '@molbench/core/primerBindingSearch';
import { createApi } from '@molbench/core/runtime/api';
import { endGeometry } from '@molbench/core/endState';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { PrimerBindingsResponse } from '@molbench/protocol/schema';
import useBackendRoute from '../../hooks/useBackendRoute';
import useHttpClient from '../../hooks/useHttpClient';
import { usePrimerDetailsEndpoints } from './primer_details/usePrimerDetailsEndpoints';

type ProjectState = { cloning: ProjectSnapshotData };
type PrimerChoice = Pick<ProjectSnapshotData['primers'][number], 'id' | 'name' | 'sequence'>;
type IdealDetails = Pick<Awaited<ReturnType<ReturnType<typeof usePrimerDetailsEndpoints>['getPrimerDetails']>>, 'gc_content' | 'melting_temperature'>;
type SiteDetails = Pick<PrimerBindingsResponse, 'status'> & { temperatures: number[]; count: number };
type Result<Value> = { value: Value } | { failed: true };
type Entry<Value> = { result?: Result<Value>; pending: Promise<void> };
type Cache<Value> = Map<string, Map<string, Entry<Value>>>;
const idealCache: Cache<IdealDetails> = new Map();
const siteCache: Cache<SiteDetails> = new Map();

function useCalculations<Value>(cache: Cache<Value>, basis: string | null, sequences: readonly string[], calculate: ((sequence: string) => Promise<Value>) | null | undefined, enabled: boolean, opening = enabled) {
  const [, refresh] = React.useReducer(version => version + 1, 0);
  React.useEffect(() => {
    if (!enabled || !calculate || basis === null || !sequences.length) return;
    const entries = cache.get(basis) ?? new Map<string, Entry<Value>>();
    cache.delete(basis);
    cache.set(basis, entries);
    while (cache.size > 16) {
      for (const oldest of cache.keys()) { cache.delete(oldest); break; }
    }
    if (opening) for (const sequence of sequences) {
      const result = entries.get(sequence)?.result;
      if (result && 'failed' in result) entries.delete(sequence);
    }
    refresh();
    let active = true;
    const queue = sequences.values();
    const run = async () => {
      for (const sequence of queue) {
        if (!active) break;
        let entry = entries.get(sequence);
        if (entry?.result) continue;
        if (!entry) {
          const next: Entry<Value> = { pending: calculate(sequence).then(
            value => { next.result = { value }; },
            () => { next.result = { failed: true }; },
          ) };
          entries.set(sequence, next);
          entry = next;
        }
        await entry.pending;
        if (active) refresh();
      }
    };
    // Bound the work submitted by a selector and don't queue further work after it closes/unmounts.
    for (let worker = 0; worker < 4; worker += 1) void run();
    return () => { active = false; };
  }, [cache, basis, sequences, calculate, enabled, opening]);
  return basis === null ? undefined : cache.get(basis);
}

export default function usePrimerChoiceDetails(primers: readonly PrimerChoice[], templateId: number | null | undefined, open: boolean) {
  const template = useSelector(({ cloning }: ProjectState) => templateId == null ? undefined : cloning.moleculesById[templateId]);
  const { getPrimerDetails, globalPrimerSettings } = usePrimerDetailsEndpoints();
  const baseUrl = useBackendRoute()('');
  const httpClient = useHttpClient();
  const api = React.useMemo(() => createApi({ request: async (path, options) => {
    const { data, status, headers } = await httpClient.request<string>({
      url: new URL(path.slice('/api/'.length), baseUrl).href,
      method: options?.method,
      data: options?.body,
      headers: Object.fromEntries(new Headers(options?.headers)),
      // The shared algorithm reader owns JSON decoding and HTTP failure mapping.
      responseType: 'text',
      validateStatus: () => true,
    });
    const contentType = headers['content-type'];
    return new Response(data, { status, ...(typeof contentType === 'string' ? { headers: { 'content-type': contentType } } : {}) });
  } }), [baseUrl, httpClient]);
  const sequences = React.useMemo(() => [...new Set(primers.map(primer => primer.sequence.toUpperCase()))], [primers]);
  const idealBasis = JSON.stringify([baseUrl, globalPrimerSettings]);
  const siteBasis = React.useMemo(() => template ? JSON.stringify([idealBasis, template.sequence, !!template.circular, endGeometry(template), template.strandedness, template.isProtein, template.isRna, template.noSequence]) : null, [idealBasis, template]);
  const calculateIdeal = React.useCallback(async (sequence: string): Promise<IdealDetails> => {
    const { gc_content, melting_temperature } = await getPrimerDetails(sequence);
    return { gc_content, melting_temperature };
  }, [getPrimerDetails]);
  const calculateSites = React.useMemo(() => template && (async (primer: string): Promise<SiteDetails> => {
    const { candidates, status } = await searchPrimerBindings({ sequenceData: template, primer, settings: globalPrimerSettings, api });
    const temperatures = candidates.flatMap(({ thermodynamics, duplex }) =>
      duplex?.structure_source !== 'seeded-semiglobal' && thermodynamics?.status === 'calculated' && thermodynamics.tm_c != null ? [thermodynamics.tm_c] : []);
    return { status, temperatures, count: candidates.length };
  }), [api, globalPrimerSettings, template]);

  // Warm template-independent details as soon as the form appears; site Tm is demand-driven.
  const ideal = useCalculations(idealCache, idealBasis, sequences, calculateIdeal, true, open);
  const sites = useCalculations(siteCache, siteBasis, sequences, calculateSites, open);
  return { ideal, sites, hasTemplate: siteBasis !== null };
}
