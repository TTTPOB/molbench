import { t, useTranslation } from '@molbench/i18n';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';
import { createMaterialSearchClient } from '../searchClient.ts';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, InputLabel, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { type searchRecords, searchSummary, searchesSequence } from '@molbench/core/materialSearch/search';
import LibrarySearchResults, { LibraryCoverage } from './search/LibrarySearchResults.tsx';
import LocalSearchResults from './search/LocalSearchResults.tsx';
import type { LibraryLocatedHit, LibraryProgress, LibraryFileIdentity } from './search/LibrarySearchResults.tsx';
import type { LibraryRoot, RootCoverage, LibrarySearchParams, LibrarySearchResult } from '@molbench/protocol';
import { prepareExternalBlast } from './search/external.ts';
import { locateLibraryFile } from '../library/browserRoots.ts';
import { useLibraryCoverage, type LibraryProgressSource } from '../library/useLibraryProgress.ts';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import LoadingState from '@molbench/ui/components/LoadingState';
import Cancel from '@mui/icons-material/Cancel';
import ContentCopy from '@mui/icons-material/ContentCopy';
import HelpOutline from '@mui/icons-material/HelpOutline';

import type { Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';

type SearchRecord = Parameters<typeof searchRecords>[0][number];
type SearchResult = ReturnType<typeof searchRecords>;
export type SearchHit = SearchResult['hits'][number] | LibraryLocatedHit;
export type LocalSearchDraft = {
  focusQuery?: boolean; scope: 'opened' | 'project'; query: string; mode: string; mismatches: number | string; strands: string; ambiguous: boolean;
};
type PanelProps = { localSearch?: { draft?: LocalSearchDraft }; titleProvidedBy?: string; hasDocuments?: boolean; currentRecord?: SearchRecord | null; openedRecords?: readonly SearchRecord[]; projectRecords?: readonly SearchRecord[]; roots?: readonly LibraryRoot[]; libraryCoverage?: readonly RootCoverage[]; libraryProgress?: LibraryProgress; libraryProgressSource?: LibraryProgressSource; openedHandles?: readonly FileSystemFileHandle[]; onSearchLibrary?: (options: LibrarySearchParams, signal: AbortSignal) => Promise<LibrarySearchResult>; onResolveLibraryFile?: (rootId: string, relPath: string) => Promise<FileSystemFileHandle>; initialScope?: keyof ReturnType<typeof scopes>; scopeRequest?: { scope?: keyof ReturnType<typeof scopes>; roots?: string[]; folder?: string } | null; onLocateHit?: (hit: SearchHit) => unknown; onOpenAccession?: () => unknown; onFindCurrent?: () => unknown; externalRequestsEnabled?: boolean; externalLocation?: Location | null; onResult?: (result: SearchResult | LibrarySearchResult) => unknown; onClose?: React.ComponentProps<typeof ToolPanel>['onClose'] };

const emptyList: readonly never[] = [];
const scopes = () => ({ current: t('collab:shared.currentDna'), opened: t('collab:materialSearch.scope.opened'), project: t('collab:materialSearch.scope.project'), library: t('collab:library.search.scope'), external: t('collab:materialSearch.scope.external') });
const isScope = (value: string): value is keyof ReturnType<typeof scopes> => Object.hasOwn(scopes(), value);
const rangeLabel = (location: Location, context: CoordinateContext) => location.parts.map(part => { const display = toDisplay(part.span ?? part.boundary, context); return 'position' in display ? String(display.position) : `${display.start}–${display.end}`; }).join(' + ');

// Lives in the existing context slot; handles and results are session-local, never project state.
export default function MaterialSearchPanel({ localSearch, titleProvidedBy, hasDocuments = true, currentRecord, openedRecords = emptyList, projectRecords = emptyList, roots = emptyList, libraryCoverage = [], libraryProgress = {}, libraryProgressSource, openedHandles = emptyList, onSearchLibrary, onResolveLibraryFile, initialScope = projectRecords.length ? 'project' : 'opened', scopeRequest, onLocateHit, onOpenAccession, onFindCurrent, externalRequestsEnabled = true, externalLocation, onResult, onClose }: PanelProps) {
  useTranslation('collab');
  const currentCoverage = useLibraryCoverage(libraryProgressSource, libraryCoverage);
  const saved = hasDocuments && !scopeRequest?.scope ? localSearch?.draft : undefined;
  const [scope, setScope] = useState(hasDocuments ? saved?.scope ?? initialScope : 'library');
  const [selectedRoots, setSelectedRoots] = useState<string[]>(scopeRequest?.roots ?? []);
  const [folder, setFolder] = useState(scopeRequest?.folder);
  const [libraryResult, setLibraryResult] = useState<LibrarySearchResult | null>(null);
  const displayedLibraryResult = libraryResult && { ...libraryResult, coverage: libraryResult.coverage.map(coverage => ({ ...coverage,
    label: roots.find(root => root.rootId === coverage.rootId)?.label ?? coverage.label })) };
  const container = useRef<HTMLDivElement>(null);
  const scopeLabelId = useId();
  const [wide, setWide] = useState(false);
  const [openedLibraryFiles, setOpenedLibraryFiles] = useState<LibraryFileIdentity[]>([]);
  useEffect(() => {
    let active = true;
    if (!openedHandles.length) { setOpenedLibraryFiles(previous => previous.length ? [] : previous); return; }
    void Promise.all(openedHandles.map(handle => locateLibraryFile(handle))).then(files => { if (active) setOpenedLibraryFiles(files.filter((file): file is LibraryFileIdentity => !!file)); }).catch(cause => { if (active) setError(businessErrorData(cause)); });
    return () => { active = false; };
  }, [openedHandles, roots]);
  useEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => setWide(entries[0].contentRect.width >= 520));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [query, setQuery] = useState(saved?.query ?? '');
  const queryInput = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState(saved?.mode ?? 'auto');
  const sequenceSearch = searchesSequence(mode, query);
  const [mismatches, setMismatches] = useState<number | string>(saved?.mismatches ?? 0);
  const [strands, setStrands] = useState(saved?.strands ?? 'both');
  const [ambiguous, setAmbiguous] = useState(saved?.ambiguous ?? false);
  // Retain inputs only. A fresh panel searches the current records, never cached hits.
  useLayoutEffect(() => {
    if (localSearch) localSearch.draft = scope === 'opened' || scope === 'project'
      ? { scope, query, mode, mismatches, strands, ambiguous } : undefined;
  }, [localSearch, scope, query, mode, mismatches, strands, ambiguous]);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState<string | ReturnType<typeof businessErrorData> | { key: string; detail: string }>('');
  const [busy, setBusy] = useState(false);
  const [externalStrand, setExternalStrand] = useState(1);
  const [useSelection, setUseSelection] = useState(true);
  const [copied, setCopied] = useState(false);
  const client = useMemo(createMaterialSearchClient, []);
  // Shell publications can recreate wrappers. Key only the fields sent to the worker, not the full document.
  const visibleRecords = useMemo(() => {
    if (scope !== 'opened' && scope !== 'project') return emptyList;
    const records = scope === 'project' ? projectRecords
      : currentRecord && !openedRecords.some(record => record.key === currentRecord.key)
        ? [currentRecord, ...openedRecords] : openedRecords;
    return records.map(({ data, sequenceData, ...record }) => {
      const source = data ?? sequenceData;
      if (!source) return record;
      const { name, sequence, circular, isProtein, type, features, primers } = source;
      return { ...record, data: { name, sequence, circular, isProtein, type, features, primers } };
    });
  }, [scope, currentRecord, openedRecords, projectRecords]);
  const recordBasis = useMemo(() => analysisInputKey(visibleRecords), [visibleRecords]);
  const abortRef = useRef<AbortController | null>(null);

  const autoSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { abortRef.current?.abort(); client.dispose(); }, [client]);
  const externalQuery = useMemo(() => {
    if (scope !== 'external' || !currentRecord) return {};
    try {
      const blast = prepareExternalBlast({ record: currentRecord, location: useSelection ? externalLocation : undefined, strand: externalStrand, externalRequestsEnabled });
      const selectionLabel = useSelection && externalLocation ? rangeLabel(externalLocation, blast.coordinateContext) : null;
      return { selectionLabel, blast };
    } catch (cause) { return { error: businessErrorData(cause) }; }
  }, [scope, currentRecord, externalLocation, externalStrand, useSelection, externalRequestsEnabled]);
  const { blast } = externalQuery;
  useEffect(() => { setCopied(false); setError(''); }, [externalQuery]);
  const revealAfterSearch = useRef<boolean | 'restore'>(saved?.query.trim() && !saved.focusQuery ? 'restore' : false);
  const invalidate = (action?: () => void) => {
    if (abortRef.current) revealAfterSearch.current = false;
    abortRef.current?.abort(); abortRef.current = null; setBusy(false);
    setResult(null); setLibraryResult(null); setCopied(false); setError(''); action?.();
  };
  useLayoutEffect(() => { invalidate(); }, [recordBasis]);
  // Repeated explicit entry requests select roots without discarding query settings.
  useEffect(() => { if (scopeRequest?.scope) invalidate(() => { setScope(hasDocuments ? scopeRequest.scope || 'current' : 'library'); setSelectedRoots(scopeRequest.roots ?? []); setFolder(scopeRequest.folder); }); }, [scopeRequest, hasDocuments]);
  const rootBasis = roots.map(root => root.rootId).join(':');
  const hasDetachedRoots = selectedRoots.some(id => !rootBasis.split(':').includes(id));
  useEffect(() => { invalidate(); if (hasDetachedRoots) setFolder(undefined); setSelectedRoots(previous => previous.filter(id => rootBasis.split(':').includes(id))); }, [rootBasis, hasDetachedRoots]);
  const resultsRegion = useRef<HTMLDivElement>(null);
  const searchError = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!revealAfterSearch.current || (!libraryResult && !result && !error)) return;
    const restoring = revealAfterSearch.current === 'restore';
    revealAfterSearch.current = false;
    if (restoring && result && !result.hits.length) {
      if (document.activeElement === document.body) queryInput.current?.focus({ preventScroll: true });
      return;
    }
    const target = error ? searchError.current : resultsRegion.current;
    if (document.activeElement === queryInput.current || document.activeElement === document.body) {
      target?.focus({ preventScroll: true });
    }
    target?.scrollIntoView?.({ block: 'start', inline: 'nearest' });
  }, [libraryResult, result, error]);
  const run = async (reveal = false) => {
    if (reveal) revealAfterSearch.current = true;
    if (autoSearchTimer.current) clearTimeout(autoSearchTimer.current);
    abortRef.current?.abort();
    setError(''); setResult(null); setLibraryResult(null); setBusy(true);
    const controller = new AbortController(); abortRef.current = controller;
    try {
      const options = { query, mode, ...(sequenceSearch ? { mismatches: Number(mismatches) } : {}), strands, ambiguous };
      if (scope === 'library') {
        if (!onSearchLibrary) throw new Error(t('collab:library.search.unavailable'));
        const value = await onSearchLibrary({ ...options, mode: mode as 'auto' | 'text' | 'motif', strands: strands as 'both' | 'forward' | 'reverse', roots: selectedRoots.length ? selectedRoots : undefined, folder, includeMap: true }, controller.signal);
        if (!controller.signal.aborted) { setLibraryResult(value); onResult?.(value); }
      } else {
        const value = await client.run([visibleRecords, options, { scopeLabel: scopes()[scope] }], controller.signal);
        if (!controller.signal.aborted) { setResult(value); onResult?.(value); }
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(businessErrorData(cause, 'MATERIAL_SEARCH_FAILED'));
    }
    finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const runLatest = useRef(run);
  runLatest.current = run;
  const selectedRootBasis = selectedRoots.join(':');
  useEffect(() => {
    if (scope === 'external' || scope === 'current' || !query.trim() || scope === 'library' && !rootBasis) return;
    const timer = setTimeout(() => { autoSearchTimer.current = null; void runLatest.current(); }, 300);
    autoSearchTimer.current = timer;
    return () => { clearTimeout(timer); };
  }, [query, mode, mismatches, strands, ambiguous, scope, selectedRootBasis, folder, recordBasis, rootBasis]);
  const locate = async (hit: SearchHit) => {
    try { setError(''); await onLocateHit?.(hit); return true; }
    catch (cause) { setError(businessErrorData(cause)); return false; }
  };
  const searchDisabled = !query.trim() || scope === 'library' && (!roots.length || !onSearchLibrary);
  const local = scope === 'opened' || scope === 'project';
  const queryField = <TextField fullWidth autoFocus={local} inputRef={queryInput} onKeyDown={event => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || searchDisabled) return;
    event.preventDefault();
    if (busy) revealAfterSearch.current = true;
    else void run(true);
  }} label={t(mode === 'motif' ? 'collab:materialSearch.motifQuery' : mode === 'text' ? 'collab:materialSearch.textQuery' : 'collab:library.search.query')} value={query} size="small" onChange={event => {
    revealAfterSearch.current = false;
    invalidate(() => setQuery(event.target.value));
  }} />;
  const action = scope === 'current' ? <Button variant="contained" disabled={!currentRecord || !onFindCurrent} onClick={onFindCurrent}>{t('collab:materialSearch.nativeFind')}</Button> : scope !== 'external' ? <>
    {busy && <Button variant="text" onClick={() => invalidate()}>{t('collab:materialSearch.stop')}</Button>}
    <Button variant="contained" disabled={busy || searchDisabled} onClick={() => run(true)}>{t('collab:materialSearch.search')}</Button>
  </> : blast && blast.networkAllowed && blast.url ? <Button component="a" href={blast.url} target="_blank" rel="noopener noreferrer" variant="contained">{t(blast.prefilled ? 'collab:materialSearch.submitQuery' : 'collab:materialSearch.openQuery')}</Button> : null;
  // The actions follow the form instead of the panel footer, which an empty tall panel would push hundreds of pixels away.
  const actions = action && <Stack direction="row" spacing={1} justifyContent="flex-end">{action}</Stack>;
  const autoTextMiss = mode === 'auto' && !sequenceSearch && dnaNonEmpty.test(query.replace(/\s/g, '')) && (result ? !result.hits.length : libraryResult && !libraryResult.files.length);
  return <ToolPanel compact="vertical" titleProvidedBy={titleProvidedBy} title={t('collab:shared.materialSearch')} onClose={onClose} aria-label={t('collab:materialSearch.label')}>
    <Stack spacing={1} ref={container}>
      {!hasDocuments && <Typography variant="body2" color="text.secondary">{t('collab:library.search.openDocumentHint')}</Typography>}
      <Box sx={{ display: 'grid', gap: 1, alignItems: 'end', gridTemplateColumns: wide && local ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
        {/* The help icon shares the label line, so the select keeps the full column width of the fields below it. */}
        <Stack spacing={0.5}>
          <Stack direction="row" gap={0.5} alignItems="center">
            <InputLabel variant="outlined" sx={{ mb: 0 }} id={scopeLabelId}>{t('collab:materialSearch.scopeLabel')}</InputLabel>
            {!['current', 'external'].includes(scope) && <Tooltip disableInteractive={false} title={t(scope === 'library' ? 'collab:library.search.limits' : 'collab:materialSearch.limits')}><IconButton size="small" sx={{ width: 24, height: 24, my: -0.5 }} aria-label={t('collab:materialSearch.limitsHelp')}><HelpOutline fontSize="inherit" /></IconButton></Tooltip>}
          </Stack>
          <TextField select fullWidth size="small" SelectProps={{ labelId: scopeLabelId }} value={scope} onChange={event => { const next = event.target.value; if (isScope(next)) invalidate(() => setScope(next)); }}>
            {Object.entries(scopes()).map(([value, label]) => <MenuItem key={value} value={value} disabled={!hasDocuments && ['current', 'opened', 'project'].includes(value)}>{label}</MenuItem>)}
          </TextField>
        </Stack>
        {local && queryField}
      </Box>
      {scope === 'current' ? <>
        <Typography variant="body2" color="text.secondary">{t(currentRecord ? 'collab:materialSearch.currentFindHint' : 'collab:materialSearch.noDna')}</Typography>
        <Button variant="text" onClick={() => invalidate(() => setScope('opened'))}>{t('collab:materialSearch.searchTextOrList')}</Button>
        {actions}
      </> : scope !== 'external' ? <>
        {scope === 'library' && <>
          {!roots.length ? <Alert severity="info">{t(hasDocuments ? 'collab:library.search.noRootsWithDocuments' : 'collab:library.search.noRoots')}</Alert> : <>
            <TextField select SelectProps={{ multiple: true }} size="small" label={t('collab:library.search.roots')} value={selectedRoots.length ? selectedRoots : ['all']} onChange={event => { const values = typeof event.target.value === 'string' ? event.target.value.split(',') : event.target.value as string[]; invalidate(() => { setSelectedRoots(values.at(-1) === 'all' ? [] : values.filter(value => value !== 'all')); setFolder(undefined); }); }}>
              <MenuItem value="all">{t('collab:library.search.allRoots')}</MenuItem>
              {roots.map(root => <MenuItem key={root.rootId} value={root.rootId}>{root.label}</MenuItem>)}
            </TextField>
            {folder && <Chip label={t('collab:library.search.folder', { path: folder })} onDelete={() => invalidate(() => setFolder(undefined))} deleteIcon={<Cancel aria-label={t('collab:library.search.clearFolder')} />} sx={{ alignSelf: 'flex-start', maxWidth: '100%' }} />}
            <details>
              <summary>{t('collab:library.search.coverage')}</summary>
              <LibraryCoverage coverage={(displayedLibraryResult?.coverage ?? (folder ? [] : currentCoverage)).filter(root => !selectedRoots.length || selectedRoots.includes(root.rootId))} progress={libraryProgress} progressSource={libraryProgressSource} />
            </details>
          </>}
        </>}
        {scope === 'library' && queryField}
        <details><summary>{t('collab:library.search.advanced')}</summary><Stack spacing={1.5} sx={{ mt: 1 }}>
        <TextField select size="small" label={t('collab:materialSearch.content')} value={mode} onChange={event => invalidate(() => setMode(event.target.value))}>
          <MenuItem value="auto">{t('collab:library.search.auto')}</MenuItem><MenuItem value="motif">{t('collab:materialSearch.motifMode')}</MenuItem><MenuItem value="text">{t('collab:materialSearch.textMode')}</MenuItem>
        </TextField>
        {sequenceSearch && <>
          <Stack direction="row" spacing={1}>
            <TextField size="small" type="number" label={t('collab:materialSearch.mismatches')} value={mismatches} disabled={ambiguous} helperText={ambiguous ? t('collab:materialSearch.iupacMismatchReason') : undefined} inputProps={{ min: 0, max: scope === 'library' ? 3 : 10 }} onChange={event => invalidate(() => setMismatches(event.target.value))} />
            <TextField select size="small" label={t('collab:materialSearch.direction')} value={strands} onChange={event => invalidate(() => setStrands(event.target.value))} sx={{ minWidth: 110 }}><MenuItem value="both">{t('collab:materialSearch.bothStrands')}</MenuItem><MenuItem value="forward">{t('collab:materialSearch.forwardStrand')}</MenuItem><MenuItem value="reverse">{t('collab:materialSearch.reverseStrand')}</MenuItem></TextField>
          </Stack>
          <FormControlLabel control={<Checkbox checked={ambiguous} onChange={event => invalidate(() => { setAmbiguous(event.target.checked); if (event.target.checked) setMismatches(0); })} />} label={t('collab:materialSearch.iupac')} />
          <Typography variant="caption">{t('collab:materialSearch.mismatchHint')}</Typography>
        </>}
        </Stack></details>
        {actions}
        {busy && <LoadingState label={t('collab:materialSearch.searching')} />}
        {(displayedLibraryResult || result) && <Box ref={resultsRegion} tabIndex={-1}>
        {displayedLibraryResult && <LibrarySearchResults result={displayedLibraryResult} wide={wide} openedFiles={openedLibraryFiles} onLocate={onLocateHit && onResolveLibraryFile ? async (file, record, hit) => {
          try { setError(''); const handle = await onResolveLibraryFile(file.rootId, file.relPath); await locate({ kind: 'library', handle, path: file.relPath, recordIndex: record.recordIndex, location: hit.source === 'primerSequence' ? undefined : hit.location }); }
          catch (cause) { setError(businessErrorData(cause)); }
        } : undefined} />}
        {result && <>
          <Typography role="status" variant="body2">{searchSummary({ ...result, scopeLabel: scopes()[scope] })}</Typography>
          <LocalSearchResults currentKey={currentRecord?.key} hits={result.hits} scope={scope} onLocate={onLocateHit ? locate : undefined} />
          {!!result.errors.length && <details><summary>{t('collab:materialSearch.diagnostics')}</summary>{result.errors.map((item, i) => <Typography key={i} variant="body2">{item.path}{t('collab:shared.colon')}{item.message}</Typography>)}</details>}
        </>}
        {autoTextMiss && <Box sx={{ mt: 1 }}>
          <Typography variant="body2">{t('collab:materialSearch.autoTextOnly')}</Typography>
          <Button variant="text" onClick={() => { invalidate(() => setMode('motif')); queryInput.current?.focus(); }}>{t('collab:materialSearch.retryAsMotif')}</Button>
        </Box>}
        </Box>}
      </> : <>
        {!externalRequestsEnabled && <Alert severity="warning">{t('collab:materialSearch.externalDisabled')}</Alert>}
        <Typography variant="body2">{t('collab:materialSearch.externalHint')}</Typography>
        {externalRequestsEnabled && onOpenAccession && <Button onClick={onOpenAccession}>{t('collab:materialSearch.importAccession')}</Button>}
        <Typography variant="body2">{t('collab:materialSearch.source', { v1: currentRecord?.recordName || currentRecord?.data?.name || currentRecord?.name || t('collab:materialSearch.noDna') })}</Typography>
        {externalLocation ? <FormControlLabel control={<Checkbox checked={useSelection} onChange={event => setUseSelection(event.target.checked)} />} label={t('collab:materialSearch.sendSelection', { v1: externalQuery.selectionLabel ?? '' })} /> : <Typography variant="body2">{t('collab:materialSearch.sendFullDna')}</Typography>}
        <TextField select size="small" label={t('collab:materialSearch.queryDirection')} value={externalStrand} onChange={event => setExternalStrand(Number(event.target.value))}><MenuItem value={1}>{t('collab:shared.forward5to3')}</MenuItem><MenuItem value={-1}>{t('collab:shared.reverseComplement5to3')}</MenuItem></TextField>
        {externalQuery.error && <Alert severity="error">{errorDisplayMessage(externalQuery.error)}</Alert>}
        {!currentRecord && <Typography variant="body2">{t('collab:materialSearch.noDna')}</Typography>}
        {blast && <>
          <Typography variant="body2">{blast.service} / {blast.database} · {blast.sourceName} · {rangeLabel(blast.location, blast.coordinateContext)} · {blast.strand === 1 ? t('collab:shared.forward') : t('collab:shared.reverseComplement')} · {blast.length} nt</Typography>
          <TextField label={t('collab:materialSearch.actualQuery')} multiline minRows={3} maxRows={8} value={blast.sequence} InputProps={{ readOnly: true }} />
          {blast.networkAllowed && <Typography variant="body2">{t(blast.prefilled ? 'collab:materialSearch.externalDisclosure' : 'collab:materialSearch.longQueryHint')}</Typography>}
          <Box><Tooltip title={t('collab:materialSearch.copySequence')}><IconButton aria-label={t('collab:materialSearch.copySequence')} onClick={async () => { try { await navigator.clipboard.writeText(blast.sequence); setCopied(true); } catch (cause) { setError({ key: 'collab:materialSearch.copyFailed', detail: errorDisplayMessage(cause) }); } }}><ContentCopy fontSize="small" /></IconButton></Tooltip></Box>
          {copied && <Typography role="status">{t('collab:materialSearch.copied')}</Typography>}
        </>}
        {actions}
      </>}
      {error && <Alert ref={searchError} tabIndex={-1} severity="error">{typeof error === 'object' && 'key' in error && error.key ? t(error.key) + error.detail : errorDisplayMessage(error)}</Alert>}
    </Stack>
  </ToolPanel>;
}
