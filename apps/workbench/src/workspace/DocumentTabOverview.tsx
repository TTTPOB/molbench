import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Paper, Popper, Typography, type PopperProps } from '@mui/material';
import EntityTypeIcon from '@molbench/ui/components/EntityTypeIcon';
import LoadingState from '@molbench/ui/components/LoadingState';
import { MiniSequenceMapView, annotationMapMolecule } from '@molbench/ui/components/cloningSchematic/MiniSequenceMap';
import { t, useTranslation } from '@molbench/i18n';
import { bridgePath, type DocumentOverview } from '@molbench/protocol';
import { sessionRequest } from '../session/bridge.ts';
import { getSessionId } from './sessionContext.ts';
import type { TabEntry } from './DocumentTabs.tsx';

type Load = { version: string; request: Promise<DocumentOverview> };
const overviewSequenceId = (tab: TabEntry | undefined) => tab?.kind === 'project-node' ? tab.sequenceId : undefined;
const overviewKey = (tab: TabEntry | undefined) => JSON.stringify([tab?.sessionKey, overviewSequenceId(tab)]);
const overviewVersion = (revision: number, historyEntryId: string) => JSON.stringify([revision, historyEntryId]);

export function useDocumentOverviewData(document: TabEntry | undefined, documents: readonly TabEntry[]) {
  const cache = useRef(new Map<string, Load>());
  const [results, setResults] = useState<Record<string, { version: string; value: DocumentOverview | 'loading' | 'failed' }>>({});
  const { sessionKey: documentKey, contentRevision, historyEntryId } = document ?? {};
  const sequenceId = overviewSequenceId(document);
  const key = overviewKey(document);
  const version = contentRevision === undefined || historyEntryId === undefined ? undefined : overviewVersion(contentRevision, historyEntryId);

  useEffect(() => {
    const open = new Set(documents.map(overviewKey));
    for (const key of cache.current.keys()) if (!open.has(key)) cache.current.delete(key);
    setResults(previous => {
      const entries = Object.entries(previous);
      const kept = entries.filter(([key]) => open.has(key));
      return kept.length === entries.length ? previous : Object.fromEntries(kept);
    });
  }, [documents]);

  useEffect(() => {
    if (!documentKey || version === undefined) return;
    let load = cache.current.get(key);
    if (!load || load.version !== version) {
      const path = bridgePath('documentOverview', { sessionId: getSessionId(), documentKey });
      const params = sequenceId == null ? '' : '?' + new URLSearchParams({ sequenceId: String(sequenceId) });
      const request = sessionRequest<DocumentOverview>(path + params);
      load = { version, request };
      cache.current.set(key, load);
      setResults(previous => previous[key]?.value === 'failed'
        ? { ...previous, [key]: { version, value: 'loading' } }
        : previous);
    }
    const current = load;
    let watching = true;
    const publish = (value: DocumentOverview | 'failed', resultVersion: string) => {
      if (watching) setResults(previous => ({ ...previous, [key]: { version: resultVersion, value } }));
    };
    void current.request.then(value => {
      // The snapshot may lag a bridge edit; keep the version actually read.
      current.version = overviewVersion(value.contentRevision, value.historyEntryId);
      publish(value, current.version);
    }, () => {
      if (cache.current.get(key) === current) cache.current.delete(key);
      publish('failed', version);
    });
    return () => { watching = false; };
  }, [key, documentKey, version, sequenceId]);

  if (!documentKey || version === undefined) return undefined;
  const result = results[key];
  return result?.version === version ? result.value : 'loading';
}

const cardGap = 4;
const placementModifiers: PopperProps['modifiers'] = [
  { name: 'flip', enabled: false },
  { name: 'offset', options: { offset: [0, cardGap] } },
  { name: 'preventOverflow', options: { padding: 8, tether: false, altAxis: false } },
  { name: 'availableHeight', enabled: true, phase: 'beforeWrite', fn: ({ state }) => {
    const bottom = state.elements.reference.getBoundingClientRect().bottom;
    state.elements.popper.style.setProperty('--overview-height', Math.max(0, window.innerHeight - bottom - cardGap - 8) + 'px');
  } },
];
const popperOptions = { strategy: 'fixed' as const };

export default function DocumentTabOverview({ document, anchor, overview }: {
  document: TabEntry; anchor: HTMLElement; overview: ReturnType<typeof useDocumentOverviewData>;
}) {
  const { i18n } = useTranslation('collab');
  // Include the strip's scrollbar in the anchor, not just the tab button.
  const placementAnchor = useMemo(() => ({ contextElement: anchor, getBoundingClientRect() {
    const rect = anchor.getBoundingClientRect();
    const bottom = anchor.closest('nav')?.getBoundingClientRect().bottom ?? rect.bottom;
    return new DOMRect(rect.left, rect.top, rect.width, bottom - rect.top);
  } }), [anchor]);
  const molecule = useMemo(() => overview && typeof overview !== 'string' && overview.kind !== 'project'
    ? annotationMapMolecule({ length: overview.length, circular: overview.circular, name: document.name, features: overview.map.features })
    : null, [overview, document.name]);
  const last = document.lastChange;
  const lastActor = last?.actor === 'human' || last?.actor === 'agent' ? last.actor : null;
  return <Popper open anchorEl={placementAnchor} placement="bottom-start" modifiers={placementModifiers} popperOptions={popperOptions}
    aria-label={t('collab:documentTabs.overview.label')}
    sx={{ pointerEvents: 'none', '& *': { pointerEvents: 'none !important' }, zIndex: theme => theme.zIndex.tooltip }}>
    <Paper elevation={4} sx={{
      boxSizing: 'border-box', width: 'min(320px, calc(100vw - 16px))', p: 1.5,
      border: 1, borderColor: 'divider', overflowWrap: 'anywhere', maxHeight: 'var(--overview-height)', overflow: 'hidden',
    }}>
      <Box sx={{ display: 'flex', alignItems: 'start', gap: .75 }}>
        <span className="workbench-entry-icon"><EntityTypeIcon type={document.kind === 'project' ? 'project' : 'dna'} circular={document.circular} /></span>
        <Typography variant="body2" fontWeight={600}>{document.name}</Typography>
      </Box>
      <Typography variant="body2" color="text.secondary">{document.shortPath || document.fileStatus?.binding?.displayName || t('collab:documentTabs.overview.noFile')}</Typography>
      {(document.dirty || document.hasDraft || document.agentModified) && <Box sx={{ mt: .75, color: 'warning.dark' }}>
        {document.dirty && <Typography variant="body2">{t('collab:projectFiles.unsaved')}</Typography>}
        {document.hasDraft && <Typography variant="body2">{t('collab:documentTabs.overview.draft')}</Typography>}
        {document.agentModified && <Typography variant="body2">{t('collab:documentTabs.overview.agentModified')}</Typography>}
      </Box>}
      {lastActor && last?.timestamp && <Typography variant="body2" color="text.secondary" sx={{ mt: .75 }}>
        {t('collab:documentTabs.overview.lastChange', {
          actor: t('collab:documentTabs.overview.' + lastActor), time: new Date(last.timestamp).toLocaleString(i18n.language),
        })}
      </Typography>}
      {overview && <Box sx={{ borderTop: 1, borderColor: 'divider', mt: .75, pt: .75 }}>
        {typeof overview === 'string' ? <LoadingState align="start" slowLabel={t('collab:documentTabs.overview.slow')}
          error={overview === 'failed' ? t('collab:documentTabs.overview.failed') : undefined} /> : overview.kind === 'project' ? <>
            <Typography variant="body2">{t('collab:documentTabs.overview.projectCounts', overview)}</Typography>
            {overview.pendingSteps > 0 && <Typography variant="body2" color="warning.dark">{t('collab:documentTabs.overview.pendingSteps', { count: overview.pendingSteps })}</Typography>}
          </>
            : molecule && <>
              <Typography variant="body2">{t('collab:documentTabs.overview.dnaSize', {
                length: overview.length.toLocaleString(i18n.language), topology: t(overview.circular ? 'collab:shared.circular' : 'collab:shared.linear'),
              })}</Typography>
              {overview.length > 0 && <Box aria-hidden="true"><MiniSequenceMapView molecule={molecule} compact height={overview.circular ? 112 : undefined} /></Box>}
            </>}
      </Box>}
    </Paper>
  </Popper>;
}
