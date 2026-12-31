import React from 'react';
import { useLibraryProgress, type LibraryProgressSource } from '../../library/useLibraryProgress.ts';
import { Alert, Box, Chip, Stack, Typography } from '@mui/material';
import { i18n, t } from '@molbench/i18n';
import { searchesSequence } from '@molbench/core/materialSearch/search';
import { toDisplay } from '@molbench/protocol/coordinates';
import type { LibraryFileResult, LibraryHit, LibraryRecordResult, LibrarySearchResult, RootCoverage } from '@molbench/protocol';
import type { LibraryFileIdentity } from './searchHit.ts';
import type { BrowserRootsState } from '../../library/browserRoots.ts';
import { MiniSequenceMapView, annotationMapMolecule } from '@molbench/ui/components/cloningSchematic/MiniSequenceMap';
import { useTheme } from '@mui/material/styles';
import { SearchHitRow, SearchResultGroup, ShowMoreSearchResults, useSearchResultBatch } from './SearchResultRows.tsx';

export function LibraryCoverage({ coverage, progress: fallback, progressSource }: { coverage: readonly RootCoverage[]; progress?: BrowserRootsState['progress']; progressSource?: LibraryProgressSource }) {
  const progress = useLibraryProgress(progressSource, fallback);
  return <Stack spacing={0.75} aria-label={t('collab:library.search.coverage')}>
    {coverage.map(root => {
      const local = progress[root.rootId];
      const indexing = root.status === 'indexing' || local?.phase === 'walking' || local?.phase === 'uploading';
      return <Box key={root.rootId} sx={{ borderLeft: 3, borderColor: indexing || root.status === 'absent' || root.failed.length ? 'warning.main' : 'divider', pl: 1 }}>
        <Typography variant="body2">{root.label}{t('collab:shared.colon')}{t(indexing ? 'collab:library.search.indexing' : `collab:library.search.${root.status}`, { indexed: local && local.phase !== 'idle' ? local.completed : root.indexed, total: local && local.phase !== 'idle' ? local.total : root.total })}</Typography>
        <Typography variant="caption" color="text.secondary">{root.lastCompleteWalkAt ? <time dateTime={root.lastCompleteWalkAt}>{t('collab:library.search.lastWalk', { time: new Date(root.lastCompleteWalkAt).toLocaleString(i18n.resolvedLanguage) })}</time> : t('collab:library.search.noWalk')}</Typography>
        {!!root.skippedLong.length && <details><summary>{t('collab:library.search.skippedLong', { count: root.skippedLong.length })}</summary>{root.skippedLong.map(record => <Typography variant="body2" key={`${record.relPath}:${record.recordIndex}`}>{t('collab:library.search.skippedRecord', record)}</Typography>)}</details>}
        {!!root.failed.length && <details><summary>{t('collab:library.search.failedFiles', { count: root.failed.length })}</summary>{root.failed.map(file => <Typography variant="body2" key={file.relPath}>{file.relPath}{t('collab:shared.colon')}{file.code}</Typography>)}</details>}
        {local?.phase === 'failed' && <Alert severity="error">{local.error}</Alert>}
      </Box>;
    })}
  </Stack>;
}

export function LibraryRecordMap({ record, wide }: { record: LibraryRecordResult; wide: boolean }) {
  const theme = useTheme();
  const molecule = React.useMemo(() => annotationMapMolecule({ length: record.length, circular: record.circular, name: record.name, features: record.map?.features ?? [] }), [record]);
  const highlights = React.useMemo(() => record.hits.flatMap(hit => hit.location?.parts.flatMap(part => part.span ? [{ span: part.span, color: theme.palette.primary.main }] : []) ?? []), [record, theme.palette.primary.main]);
  if (!record.length) return null;
  return <Box role="img" aria-label={t(record.circular ? 'collab:library.search.circularMap' : 'collab:library.search.linearMap', { name: record.name })} sx={{ width: wide ? 200 : '66.67%', maxWidth: '100%', flexShrink: 0, minWidth: 0 }}>
    <MiniSequenceMapView molecule={molecule} compact highlights={highlights} />
  </Box>;
}

function hitLabel(hit: LibraryHit, record: LibraryRecordResult) {
  // File-level oligos have their own linear coordinates, not a molecule record's length.
  const length = record.recordIndex === null ? Math.max(0, ...hit.location?.parts.map(part => part.span?.end ?? part.boundary?.position ?? 0) ?? []) : record.length;
  const positions = hit.location?.parts.map(part => {
    const value = toDisplay(part.span ?? part.boundary, { length, circular: record.circular });
    return 'position' in value ? String(value.position) : `${value.start}–${value.end}`;
  }).join(' + ');
  return [hit.text || hit.name || '', positions, hit.strand ? t(hit.strand === 1 ? 'collab:materialSearch.forwardStrand' : 'collab:materialSearch.reverseStrand') : null].filter(Boolean).join(' · ');
}

function librarySummary(files: readonly LibraryFileResult[]) {
  return t('collab:library.search.summary', {
    files: t('collab:library.search.fileCount', { count: files.length }),
    hits: t('collab:library.search.hitCount', { count: files.reduce((sum, file) => sum + file.hitCount, 0) }),
  });
}

export default function LibrarySearchResults({ result, wide, openedFiles = [], onLocate, comparisonKey, onCompare }: {
  result: LibrarySearchResult; wide: boolean; openedFiles?: readonly (LibraryFileIdentity & { handle: FileSystemFileHandle })[];
  comparisonKey?: (handle: FileSystemFileHandle, recordIndex: number) => string | undefined;
  onCompare?: (key: string, trigger: HTMLButtonElement, title: string) => void; onLocate?: (file: LibraryFileResult, record: LibraryRecordResult, hit: LibraryHit) => void }) {
  const incomplete = result.coverage.some(root => root.status !== 'ready' || root.failed.length || searchesSequence(result.mode, result.query) && root.skippedLong.length);
  const rootLabels = new Map(result.coverage.map(root => [root.rootId, root.label]));
  const fileTitle = (file: LibraryFileIdentity) => rootLabels.size > 1
    ? [rootLabels.get(file.rootId), file.relPath].filter(Boolean).join('/') : file.relPath;
  const hasMultipleCategories = result.files.some(file => file.kind === 'project') && result.files.some(file => file.kind === 'molecule');
  // The library returns at most 20 rows per record; batch records even within a single file.
  const projectBatch = useSearchResultBatch(result.files, 4);
  const moleculeBatch = useSearchResultBatch(result.files, 4);
  return <Stack spacing={0.75}>
    <Typography role="status" variant="subtitle2">{result.files.length ? librarySummary(result.files) : t(incomplete ? 'collab:library.search.noHitsPartial' : 'collab:library.search.noHits')}</Typography>
    {incomplete && <Alert severity="warning">{t('collab:library.search.incomplete')}</Alert>}
    {result.truncated && <Alert severity="info">{t('collab:library.search.truncated')}</Alert>}
    {(['project', 'molecule'] as const).map(kind => {
      const files = result.files.filter(file => file.kind === kind);
      if (!files.length) return null;
      const batch = kind === 'project' ? projectBatch : moleculeBatch;
      const totalRecords = files.reduce((sum, file) => sum + file.records.length, 0);
      let offset = 0;
      return <SearchResultGroup key={kind} groupId={'category:' + kind} level={3} title={t('collab:library.search.category.' + kind)}
        count={hasMultipleCategories ? librarySummary(files) : undefined}>
        <Box component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {files.map(file => {
            if (offset >= batch.limit) return null;
            const opened = openedFiles.find(open => open.rootId === file.rootId && open.relPath === file.relPath);
            const start = offset;
            const records = file.records.slice(0, batch.limit - start);
            offset += records.length;
            return <Box component="li" key={file.rootId + ':' + file.relPath}>
              <SearchResultGroup groupId={'file:' + file.rootId + ':' + file.relPath} title={fileTitle(file)} count={file.records.length > 1 ? t('collab:library.search.hitCount', { count: file.hitCount }) : undefined}
                badge={opened ? <Chip component="span" size="small" label={t('collab:library.search.opened')} /> : undefined}>
                {rootLabels.size === 1 && <Typography variant="caption" color="text.secondary">{rootLabels.get(file.rootId)}</Typography>}
                <Box component="ul" sx={{ listStyle: 'none', pl: 1, m: 0 }}>
                  {records.map((record, index) => {
                    const key = opened && record.recordIndex !== null ? comparisonKey?.(opened.handle, record.recordIndex) : undefined;
                    const compare = key && onCompare ? (trigger: HTMLButtonElement) => onCompare(key, trigger, record.name || fileTitle(file)) : undefined;
                    const hits = <Stack direction={wide ? 'row' : 'column'} spacing={1.5} alignItems="stretch">
                      {wide && <LibraryRecordMap record={record} wide />}
                      <Box component="ul" sx={{ minWidth: 0, flex: 1, listStyle: 'none', p: 0, m: 0 }}>
                        {record.hits.map((hit, i) => <Box component="li" key={i} sx={{ '& + li': { borderTop: 1, borderColor: 'divider' } }}>
                          <SearchHitRow rowId={file.rootId + ':' + file.relPath + ':' + record.recordIndex + ':' + i} source={hit.source} onOpen={onLocate ? () => onLocate(file, record, hit) : undefined}>
                            <Typography component="span" variant="body2">{hitLabel(hit, record)}</Typography>{' '}
                            <Chip component="span" size="small" label={t('collab:library.search.source.' + hit.source)} />
                          </SearchHitRow>
                        </Box>)}
                      </Box>
                      {!wide && <LibraryRecordMap record={record} wide={false} />}
                    </Stack>;
                    return <Box component="li" sx={{ position: 'relative' }} key={record.recordIndex ?? 'file'}
                      tabIndex={start + index === batch.firstNew ? -1 : undefined} ref={start + index === batch.firstNew ? batch.firstNewRef : undefined}>
                      {record.recordIndex === null ? hits : <SearchResultGroup onCompare={compare} groupId={'record:' + file.rootId + ':' + file.relPath + ':' + record.recordIndex} level={5}
                        title={record.name || t('collab:library.search.fileDetails')} count={t('collab:library.search.hitCount', { count: record.hitCount })}>{hits}</SearchResultGroup>}
                    </Box>;
                  })}
                </Box>
              </SearchResultGroup>
            </Box>;
          })}
        </Box>
        {totalRecords > batch.limit && <ShowMoreSearchResults onClick={batch.showMore} />}
      </SearchResultGroup>;
    })}
  </Stack>;
}
