import React from 'react';
import { Box, Chip, Typography } from '@mui/material';
import { t } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { searchRecords } from '@molbench/core/materialSearch/search';
import { SearchHitRow, SearchResultGroup } from './SearchResultRows.tsx';

type Hit = ReturnType<typeof searchRecords>['hits'][number];

function hitDescription(hit: Hit) {
  if (hit.kind !== 'motif') return t('collab:materialSearch.textHit', {
    field: t('collab:materialSearch.textField.' + hit.field),
    line: hit.line ? t('collab:materialSearch.line', { v1: hit.line }) : '', excerpt: hit.excerpt,
  });
  const position = hit.location.parts.map(part => {
    const display = toDisplay(part.span, hit.coordinateContext);
    return display.start + '–' + display.end;
  }).join(' + ');
  return t('collab:materialSearch.motifHit', {
    v1: position, v2: t(hit.location.parts[0]?.strand === 1 ? 'collab:materialSearch.forwardStrand' : 'collab:materialSearch.reverseStrand'),
    v3: hit.mismatches, v4: hit.location.parts.some(part => part.span.end > hit.coordinateContext.length) ? t('collab:materialSearch.acrossOrigin') : '',
  });
}

export default function LocalSearchResults({ hits, scope, onLocate }: { hits: readonly Hit[]; scope: string; onLocate?: (hit: Hit) => void }) {
  const categories = new Map<string, Map<string, Map<string, Hit[]>>>();
  for (const hit of hits) {
    const category = scope === 'project' || hit.origin === 'project' ? 'project' : 'opened';
    const files = categories.get(category) ?? new Map<string, Map<string, Hit[]>>();
    categories.set(category, files);
    const fileKey = hit.path || (category === 'project' ? category : hit.key || hit.recordName);
    const records = files.get(fileKey) ?? new Map<string, Hit[]>();
    files.set(fileKey, records);
    const recordKey = (hit.key || fileKey) + ':' + hit.recordIndex;
    const record = records.get(recordKey) ?? [];
    records.set(recordKey, record);
    record.push(hit);
  }
  return <Box>
    {[...categories].map(([category, files]) => <SearchResultGroup key={category} groupId={'category:' + category} level={3}
      title={t('collab:materialSearch.scope.' + category)} count={t('collab:library.search.summary', {
        files: files.size, hits: [...files.values()].reduce((sum, records) => sum + [...records.values()].reduce((total, record) => total + record.length, 0), 0),
      })}>
      <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {[...files].map(([fileKey, records]) => {
          const fileHits = [...records.values()].flat(), first = fileHits[0];
          return <Box component="li" key={fileKey}>
            <SearchResultGroup groupId={'file:' + fileKey} title={first.path || (category === 'project' ? t('collab:materialSearch.scope.project') : first.recordName)} count={t('collab:library.search.hitCount', { count: fileHits.length })}>
              <Box component="ul" sx={{ listStyle: 'none', pl: 1, m: 0 }}>
                {[...records].map(([recordKey, record]) => <Box component="li" key={recordKey}>
                  <SearchResultGroup groupId={'record:' + recordKey} level={5} title={t('collab:materialSearch.record', { v1: record[0].path || record[0].recordName, v2: record[0].recordIndex + 1, v3: record[0].recordName ? '「' + record[0].recordName + '」' : '' })} count={t('collab:library.search.hitCount', { count: record.length })}>
                    <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
                      {record.map((hit, index) => <Box component="li" key={index} sx={{ '& + li': { borderTop: 1, borderColor: 'divider' } }}>
                        <SearchHitRow rowId={recordKey + ':' + index} source={hit.source} onOpen={onLocate ? () => onLocate(hit) : undefined}>
                          <Chip component="span" size="small" label={t('collab:library.search.source.' + hit.source)} />{' '}
                          <Typography component="span" variant="body2">{hitDescription(hit)}</Typography>
                          {hit.kind === 'motif' && <Typography component="span" variant="body2" sx={{ display: 'block', fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{hit.matchedSequence}</Typography>}
                        </SearchHitRow>
                      </Box>)}
                    </Box>
                  </SearchResultGroup>
                </Box>)}
              </Box>
            </SearchResultGroup>
          </Box>;
        })}
      </Box>
    </SearchResultGroup>)}
  </Box>;
}
