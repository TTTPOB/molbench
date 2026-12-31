import React, { useEffect, useMemo, useState } from 'react';
import { Box, Button, Popover, Stack, Typography } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { toDisplay, type CoordinateContext } from '@molbench/protocol/coordinates';
import type { Boundary } from '@molbench/protocol/schema';
import { cutsiteCounts, type CanonicalCutsite } from '@molbench/core/editor/cutsites';
import { selectEnzymeNames, type EnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import { annotationTarget } from '../annotationHit';
import EnzymeFilter from '../controls/EnzymeFilter';
import EnzymeCatalogManager, { type RequestEnzymeGroupDecision } from '../EnzymeCatalogManager';
import EnzymeSiteInfo from './EnzymeSiteInfo';
import { ReadonlyAnnotationMenuItems } from '../AnnotationMenuItems';
import PropertyTable, { type PropertyTableColumn } from './PropertyTable';
import LoadingState from '../../components/LoadingState';

export interface CutsitePropertiesProps {
  active?: boolean;
  preferredEnzymes?: readonly string[]; onPreferredEnzymesChange?: (names: readonly string[]) => void;
  filter: EnzymeDisplayFilter;
  onFilterChange: (filter: EnzymeDisplayFilter) => void;
  requestDecision: RequestEnzymeGroupDecision;
  onSelectSite: (site: CanonicalCutsite, boundary: Boundary | null) => void;
  onOpenDigest: () => void;
  selectedSiteId?: string | null;
}
const noSites: readonly CanonicalCutsite[] = [];
// Cut facts that most enzyme sets never produce; their columns only appear once a visible site has a value.
const optionalColumns = new Set(['upstreamTop', 'upstreamBottom', 'groups']);
const hasValue = (value: ReturnType<PropertyTableColumn<CanonicalCutsite>['value']>) => value !== null && value !== '';
const siteId = (site: CanonicalCutsite) => String(site.annotation.id);
const siteLabel = (site: CanonicalCutsite) => site.enzyme.name ?? String(site.annotation.id);

/** The frame is the sole analysis owner; this tab only projects its requested facts. */
export default function CutsiteProperties({ active = true, preferredEnzymes, onPreferredEnzymesChange, filter, onFilterChange, requestDecision, onSelectSite, onOpenDigest, selectedSiteId }: CutsitePropertiesProps) {
  const { t } = useTranslation();
  const frame = useSequenceAnalysis();
  const groups = useEnzymeGroups();
  const [managing, setManaging] = useState(false);
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const request = frame.phase === 'ready' ? frame.requestAnalysis : null;
  useEffect(() => { if (active) request?.('cutsites'); }, [active, request]);
  const facts = frame.phase === 'ready' ? frame.cutsites : null;
  const sites = facts?.phase === 'ready' ? facts.value : noSites;
  const counts = useMemo(() => cutsiteCounts(sites), [sites]);
  const catalog = frame.phase === 'ready' ? frame.catalog : null;
  const names = useMemo(() => catalog ? selectEnzymeNames(catalog.byName, counts, filter, groups) : [], [catalog, counts, filter, groups]);
  const records = useMemo(() => { const allowed = new Set(names.map(name => name.toLowerCase())); return sites.filter(site => allowed.has(site.enzyme.name?.toLowerCase() ?? '')); }, [sites, names]);
  const groupNames = useMemo(() => {
    const result = new Map<string, string[]>();
    for (const [group, members] of Object.entries(groups)) for (const name of members) { const existing = result.get(name.toLowerCase()); if (existing) existing.push(group); else result.set(name.toLowerCase(), [group]); }
    return result;
  }, [groups]);
  const molecule = frame.phase === 'ready' ? frame.source.molecule : null;
  const context = useMemo<CoordinateContext | null>(() => typeof molecule?.sequence === 'string' ? { length: molecule.sequence.length, circular: !!molecule.circular } : null, [molecule]);
  const columns = useMemo(() => {
    const all: PropertyTableColumn<CanonicalCutsite>[] = [
      { id: 'name', label: t('ove:name'), copyHeader: 'Name', value: site => site.enzyme.name ?? null, width: 170,
        render: site => <Button size="small" onClick={event => { event.stopPropagation(); setInfo(siteLabel(site)); }}>{site.enzyme.name}</Button> },
      { id: 'numberOfSites', label: t('ove:recognitionSites'), copyHeader: 'Recognition Sites', numeric: true, value: site => site.numberOfSites, width: 120 },
      { id: 'recognition', label: t('ui:propertyTable.recognition'), copyHeader: 'Recognition Location', width: 200,
        value: site => context ? site.recognition.parts.map(part => { const display = toDisplay(part.span ?? part.boundary, context); return display.position === undefined ? display.start + '–' + display.end : String(display.position); }).join(', ') : null },
      { id: 'strand', label: t('ove:strand'), copyHeader: 'Strand', numeric: true, value: site => site.recognition.parts[0]?.strand ?? null, width: 80 },
      { id: 'top', label: t('ove:topSnip'), copyHeader: 'Top Cut', numeric: true, value: site => site.top?.position ?? null, width: 120 },
      { id: 'bottom', label: t('ui:propertyTable.bottomCut'), copyHeader: 'Bottom Cut', numeric: true, value: site => site.bottom?.position ?? null, width: 120 },
      { id: 'upstreamTop', label: t('ui:propertyTable.upstreamTop'), copyHeader: 'Upstream Top Cut', numeric: true, value: site => site.upstreamTop?.position ?? null, width: 140 },
      { id: 'upstreamBottom', label: t('ui:propertyTable.upstreamBottom'), copyHeader: 'Upstream Bottom Cut', numeric: true, value: site => site.upstreamBottom?.position ?? null, width: 140 },
      { id: 'groups', label: t('ove:groups'), copyHeader: 'Groups', value: site => groupNames.get(site.enzyme.name?.toLowerCase() ?? '')?.join(', ') ?? '', width: 160 },
    ];
    return all.filter(column => !optionalColumns.has(column.id) || records.some(site => hasValue(column.value(site))));
  }, [context, groupNames, t, records]);
  if (frame.phase !== 'ready' || !context) return null;
  const phase = facts?.phase === 'ready' ? 'ready' : facts?.phase === 'error' ? 'error' : 'loading';
  const error = facts?.phase === 'error' ? errorDisplayMessage(facts.error) : undefined;
  const retry = facts?.phase === 'error' ? facts.retry : () => request?.('cutsites');
  const copyRecognition = (sequence: string) => navigator.clipboard.writeText(sequence);
  return <Stack sx={{ height: '100%', minHeight: 0 }}>
    <Stack direction="row" alignItems="center" spacing={1} sx={{ p: 1, flexShrink: 0 }}>
      <Button aria-haspopup="dialog" disabled={phase !== 'ready'} onClick={event => setFilterAnchor(event.currentTarget)}>{t('ove:filterCutSitesLabel')}</Button>
      {phase === 'ready' && <Typography data-testid="cutsite-count-summary" component="output" variant="body2">{t('ove:enzymeDisplay.summary', { enzymes: names.length, sites: records.length })}</Typography>}
      <Button onClick={onOpenDigest}>{t('ove:virtualDigest')}</Button>
    </Stack>
    {phase !== 'ready' && <LoadingState label={t('ove:loadingEnzymes')} error={error} onRetry={phase === 'error' ? retry : undefined} />}
    <Popover open={!!filterAnchor} anchorEl={filterAnchor} onClose={() => setFilterAnchor(null)}>
      <Box role="dialog" aria-label={t('ove:filterCutSitesLabel')} sx={{ p: 2, width: 440, maxWidth: 'calc(100vw - 32px)', maxHeight: '70vh', overflowY: 'auto' }}>
        <EnzymeFilter catalog={frame.catalog} phase={phase} error={error} retry={retry} filter={filter} groups={groups} countsByName={counts} visibleNames={names}
          preferredEnzymes={preferredEnzymes} onPreferredEnzymesChange={onPreferredEnzymesChange} onFilterChange={onFilterChange} onManage={() => { setFilterAnchor(null); setManaging(true); }} onInfo={name => { setFilterAnchor(null); setInfo(name); }} />
      </Box>
    </Popover>
    {phase === 'ready' && <PropertyTable label={t('ove:cutSites')} records={records} columns={columns} getRowId={siteId} rowLabel={siteLabel} activeId={selectedSiteId}
      recordMenu={(site, close, reportError) => <ReadonlyAnnotationMenuItems target={annotationTarget(frame.source, 'cutsites', site.annotation, site.recognition)}
        onSelect={() => onSelectSite(site, null)} close={close} reportError={reportError} />}
      onActivate={site => onSelectSite(site, site.top)} />}
    <EnzymeCatalogManager open={managing} onClose={() => setManaging(false)} catalog={frame.catalog} phase={phase} error={error} retry={retry} countsByName={counts} currentNames={names}
      onInfo={setInfo} onCopyRecognition={copyRecognition} requestDecision={requestDecision} />
    {info != null && <EnzymeSiteInfo open onClose={() => setInfo(null)} name={info} catalog={frame.catalog} phase={phase} error={error} retry={retry} sites={sites} coordinateContext={context}
      groups={groups} selectedSiteId={selectedSiteId ?? undefined} onSelectSite={onSelectSite} onCopyRecognition={copyRecognition} />}
  </Stack>;
}
