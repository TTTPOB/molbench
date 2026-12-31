import React from 'react';
import { Box, Typography } from '@mui/material';
import { t } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { LocalSearchHit as Hit } from './searchHit.ts';
import { SearchHitRow, SearchResultGroup, ShowMoreSearchResults, useSearchResultBatch } from './SearchResultRows.tsx';

function hitDescription(hit: Hit) {
  if (hit.kind === 'text') return hit.noteSyntaxMatch ? t('collab:materialSearch.noteSyntax', { query: hit.noteSyntaxMatch }) : hit.excerpt;
  const position = hit.location.parts.map(part => {
    const display = toDisplay(part.span, hit.coordinateContext);
    return display.start + '–' + display.end;
  }).join(' + ');
  return t('collab:materialSearch.motifHit', {
    v1: position, v2: t(hit.location.parts[0]?.strand === 1 ? 'collab:materialSearch.forwardStrand' : 'collab:materialSearch.reverseStrand'),
    v3: hit.mismatches, v4: hit.location.parts.some(part => part.span.end > hit.coordinateContext.length) ? t('collab:materialSearch.acrossOrigin') : '',
  });
}

export default function LocalSearchResults({ hits, scope, currentKey, onLocate, onCompare }: {
  onCompare?: (key: string, trigger: HTMLButtonElement, title: string) => void;
  hits: readonly Hit[]; scope: string; currentKey?: string; onLocate?: (hit: Hit) => Promise<boolean>;
}) {
  const [opened, setOpened] = React.useState<Hit>();
  const batch = useSearchResultBatch(hits, 30);
  const groups = React.useMemo(() => {
    const grouped = new Map<string, Hit[]>();
    for (const hit of hits) {
      const key = JSON.stringify([hit.origin, hit.documentKey, hit.key || hit.path || hit.recordName, hit.sequenceId, hit.recordIndex]);
      const group = grouped.get(key) ?? [];
      group.push(hit);
      grouped.set(key, group);
    }
    return grouped;
  }, [hits]);
  const visible = [];
  let offset = 0;
  for (const [key, record] of groups) {
    if (offset >= batch.limit) break;
    const start = offset;
    const rows = record.slice(0, batch.limit - start);
    offset += rows.length;
    const first = record[0];
    const project = scope === 'project' || first.origin === 'project';
    const title = project ? t('collab:materialSearch.projectMaterial', { name: first.recordName, id: first.sequenceId }) : first.path || first.recordName;
    const current = currentKey !== undefined && first.key === currentKey;
    const sourceKey = first.key;
    const compare = onCompare && sourceKey ? (trigger: HTMLButtonElement) => onCompare(sourceKey, trigger, first.recordName || title) : undefined;
    visible.push(<Box component="li" key={key} sx={{ position: 'relative' }}>
      <SearchResultGroup onCompare={compare} groupId={'record:' + key} level={3} title={title} count={t('collab:library.search.hitCount', { count: record.length })}
        badge={<>
          {!project && <Typography component="span" variant="caption" sx={{ display: 'block' }}>
            {t('collab:materialSearch.localRecord', { index: first.recordIndex + 1, name: first.recordName === title ? '' : first.recordName })}
          </Typography>}
          {current && <Typography component="span" variant="caption">{t('collab:shared.currentDna')}</Typography>}
        </>}>
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {rows.map((hit, index) => <Box component="li" key={index}
            tabIndex={start + index === batch.firstNew ? -1 : undefined} ref={start + index === batch.firstNew ? batch.firstNewRef : undefined}
            sx={{ '& + li': { borderTop: 1, borderColor: 'divider' } }}>
            <SearchHitRow rowId={key + ':' + index} source={hit.source} onOpen={onLocate ? async () => {
              setOpened(undefined);
              if (await onLocate(hit) && hit.kind === 'text') setOpened(hit);
            } : undefined}>
              <Box component="span" sx={{ display: 'flex', alignItems: 'baseline', gap: 1 }}>
                <Typography component="span" variant="caption" color="text.secondary" sx={{ flex: 1 }}>
                  {t('collab:library.search.source.' + hit.source)}
                  {hit.kind === 'text' && hit.line && t('collab:materialSearch.line', { v1: hit.line })}
                  {hit.kind === 'text' && hit.annotationIndex !== undefined && t('collab:materialSearch.annotationSource', { index: hit.annotationIndex + 1, name: hit.annotationName || '' })}
                </Typography>
                {onLocate && <Typography component="span" variant="caption" color="primary.main" sx={current && hit.kind === 'text' ? {
                  opacity: 0, 'button:hover &, button:focus-visible &': { opacity: 1 },
                } : undefined}>
                  {t(hit.kind === 'motif' ? 'collab:materialSearch.locateMatch' : 'collab:materialSearch.openMaterial')}
                </Typography>}
              </Box>
              {!(project && hit.source === 'materialName') && <Typography component="span" variant="body2">{hitDescription(hit)}</Typography>}
              {hit.kind === 'motif' && <Typography component="span" variant="body2" sx={{ display: 'block', fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{hit.matchedSequence}</Typography>}
              {opened === hit && current && hit.kind === 'text' && <Typography component="span" variant="caption" aria-live="polite" sx={{ display: 'block' }}>{t('collab:materialSearch.textOpened')}</Typography>}
            </SearchHitRow>
          </Box>)}
        </Box>
      </SearchResultGroup>
    </Box>);
  }
  return <>
    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>{visible}</Box>
    {hits.length > batch.limit && <ShowMoreSearchResults onClick={batch.showMore} />}
  </>;
}
