import { t, useTranslation } from '@molbench/i18n';
import { analysisInputKey } from '@molbench/utils/annotatedSequence';
import type { useMaterialSearchSession } from './search/useMaterialSearchSession.ts';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';
import { toDisplay } from '@molbench/protocol/coordinates';
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, InputLabel, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { type searchRecords, searchSummary, searchesSequence } from '@molbench/core/materialSearch/search';
import LibrarySearchResults, { LibraryCoverage } from './search/LibrarySearchResults.tsx';
import LocalSearchResults from './search/LocalSearchResults.tsx';
import MaterialComparisonPanel from './MaterialComparisonPanel.tsx';
import type { SearchHit, LibraryFileIdentity } from './search/searchHit.ts';
import type { SearchScope, SearchScopeRequest } from './search/searchScope.ts';
import type { BrowserRootsState } from '../library/browserRoots.ts';
import type { LibraryRoot, RootCoverage, LibrarySearchParams, LibrarySearchResult } from '@molbench/protocol';
import { prepareExternalBlast } from './search/external.ts';
import { locateLibraryFile } from '../library/browserRoots.ts';
import { useLibraryCoverage, type LibraryProgressSource } from '../library/useLibraryProgress.ts';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import { DirectionField, SequenceDirectionField } from '@molbench/ui/components/form/DirectionField';
import LoadingState from '@molbench/ui/components/LoadingState';
import Cancel from '@mui/icons-material/Cancel';
import ContentCopy from '@mui/icons-material/ContentCopy';
import HelpOutline from '@mui/icons-material/HelpOutline';

import type { Location } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';

type SearchRecord = Parameters<typeof searchRecords>[0][number];
type SearchResult = ReturnType<typeof searchRecords>;
type SearchSession = ReturnType<typeof useMaterialSearchSession>;
type ComparisonProps = Pick<React.ComponentProps<typeof MaterialComparisonPanel>, 'comparison' | 'sourcePrefixes' | 'onLocate'>;
type ComparisonTarget = { title: string; trigger: HTMLButtonElement; center: number; right: number; width: number; height: number };
type PanelProps = {
  comparisonProps?: ComparisonProps;
  libraryComparisonKey?: (handle: FileSystemFileHandle, recordIndex: number) => string | undefined;
  session: SearchSession; titleProvidedBy?: string; hasDocuments?: boolean; currentRecord?: SearchRecord | null; openedRecords?: readonly SearchRecord[]; projectRecords?: readonly SearchRecord[]; roots?: readonly LibraryRoot[]; libraryCoverage?: readonly RootCoverage[]; libraryProgress?: BrowserRootsState['progress']; libraryProgressSource?: LibraryProgressSource; openedHandles?: readonly FileSystemFileHandle[]; onSearchLibrary?: (options: LibrarySearchParams, signal: AbortSignal) => Promise<LibrarySearchResult>; onResolveLibraryFile?: (rootId: string, relPath: string) => Promise<FileSystemFileHandle>; initialScope?: SearchScope; scopeRequest?: SearchScopeRequest | null; onLocateHit?: (hit: SearchHit) => unknown; onOpenAccession?: () => unknown; onFindCurrent?: () => unknown; externalRequestsEnabled?: boolean; externalLocation?: Location | null; onResult?: (result: SearchResult | LibrarySearchResult) => unknown; onClose?: React.ComponentProps<typeof ToolPanel>['onClose'] };

const emptyList: readonly never[] = [];
const scopes = (): Record<SearchScope, string> => ({ current: t('collab:shared.currentDna'), opened: t('collab:materialSearch.scope.opened'), project: t('collab:materialSearch.scope.project'), library: t('collab:library.search.scope'), external: t('collab:materialSearch.scope.external') });
const isScope = (value: string): value is SearchScope => Object.hasOwn(scopes(), value);
const rangeLabel = (location: Location, context: CoordinateContext) => location.parts.map(part => { const display = toDisplay(part.span ?? part.boundary, context); return 'position' in display ? String(display.position) : `${display.start}–${display.end}`; }).join(' + ');

export default function MaterialSearchPanel({ session, comparisonProps, libraryComparisonKey, titleProvidedBy, hasDocuments = true, currentRecord, openedRecords = emptyList, projectRecords = emptyList, roots = emptyList, libraryCoverage = [], libraryProgress = {}, libraryProgressSource, openedHandles = emptyList, onSearchLibrary, onResolveLibraryFile, initialScope = projectRecords.length ? 'project' : 'opened', scopeRequest, onLocateHit, onOpenAccession, onFindCurrent, externalRequestsEnabled = true, externalLocation, onResult, onClose }: PanelProps) {
  useTranslation('collab');
  const currentCoverage = useLibraryCoverage(libraryProgressSource, libraryCoverage);
  const [selectedScope, setScope] = useState(() => {
    const requested = scopeRequest && session.pending(scopeRequest) ? scopeRequest.scope : undefined;
    return hasDocuments ? requested ?? session.last ?? initialScope : 'library';
  });
  const scope = selectedScope === 'project' && !session.project ? 'opened' : selectedScope;
  const local = scope === 'opened' || scope === 'project';
  const slot = scope === 'project' ? session.project ?? session.opened : scope === 'library' ? session.library : session.opened;
  const snapshot = useSyncExternalStore(slot.subscribe, slot.getSnapshot);
  const { selectedRoots, folder, query, mode, mismatches, strands, ambiguous } = snapshot;
  const sequenceSearch = searchesSequence(mode, query);
  const [actionError, setError] = useState<string | ReturnType<typeof businessErrorData> | { key: string; detail: string }>('');
  const libraryResult = scope === 'library' ? snapshot.libraryResult : undefined;
  const displayedLibraryResult = libraryResult && { ...libraryResult, coverage: libraryResult.coverage.map(coverage => ({ ...coverage,
    label: roots.find(root => root.rootId === coverage.rootId)?.label ?? coverage.label })) };
  const container = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<ComparisonTarget>();
  const openComparison = (key: string, trigger: HTMLButtonElement, title: string) => {
    if (!panel.current || !comparisonProps) return;
    const bounds = panel.current.getBoundingClientRect();
    const rect = trigger.getBoundingClientRect();
    comparisonProps.comparison.selectPair(key, key === currentRecord?.key ? undefined : currentRecord?.key);
    const center = bounds.height ? (rect.top + rect.height / 2 - bounds.top) / bounds.height : 0;
    setTarget({ title, trigger, center, right: bounds.right - rect.right, width: rect.width, height: rect.height });
  };
  useLayoutEffect(() => {
    const form = container.current;
    if (!target || !form) return;
    form.inert = true;
    return () => {
      form.inert = false;
      target.trigger.focus({ preventScroll: true });
    };
  }, [target]);
  const scopeLabelId = useId();
  const [contentWidth, setContentWidth] = useState(0);
  const wide = contentWidth >= 520;
  const [openedLibraryFiles, setOpenedLibraryFiles] = useState<(LibraryFileIdentity & { handle: FileSystemFileHandle })[]>([]);
  useEffect(() => {
    let active = true;
    if (!openedHandles.length) { setOpenedLibraryFiles(previous => previous.length ? [] : previous); return; }
    void Promise.all(openedHandles.map(handle => locateLibraryFile(handle))).then(files => {
      if (active) setOpenedLibraryFiles(files.flatMap((file, i) => file ? [{ ...file, handle: openedHandles[i] }] : []));
    }).catch(cause => { if (active) setError(businessErrorData(cause)); });
    return () => { active = false; };
  }, [openedHandles, roots]);
  useEffect(() => {
    const element = container.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(entries => setContentWidth(entries[0].contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const queryInput = useRef<HTMLInputElement>(null);
  const [externalStrand, setExternalStrand] = useState(1);
  const [useSelection, setUseSelection] = useState(true);
  const [copied, setCopied] = useState(false);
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
  const rootBasis = JSON.stringify(roots.filter(root => !selectedRoots.length || selectedRoots.includes(root.rootId)).map(({ rootId }) => {
    const coverage = currentCoverage.find(item => item.rootId === rootId);
    return [rootId, coverage?.status, coverage?.indexed, coverage?.lastCompleteWalkAt];
  }));
  const basis = scope === 'library' ? rootBasis : recordBasis;
  const result = local ? snapshot.result : undefined;
  const error = actionError || ((local || scope === 'library') && snapshot.error);
  const busy = !!snapshot.request;
  const autoSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const revealAfterSearch = useRef<boolean | 'restore'>(local && snapshot.query.trim() && !session.focusInput ? 'restore' : false);
  useLayoutEffect(() => {
    session.remember(local || scope === 'library' ? scope : undefined);
    return () => { revealAfterSearch.current = false; };
  }, [session, scope, local]);
  useLayoutEffect(() => {
    if (!scopeRequest?.scope || !session.accept(scopeRequest)) return;
    setTarget(undefined);
    setScope(hasDocuments ? scopeRequest.scope : 'library');
    if (scopeRequest.scope === 'library') {
      const saved = session.library.getSnapshot();
      const next = scopeRequest.roots ?? [];
      if (JSON.stringify(saved.selectedRoots) !== JSON.stringify(next) || saved.folder !== scopeRequest.folder) {
        session.library.reset({ selectedRoots: next, folder: scopeRequest.folder });
      }
    }
  }, [scopeRequest, hasDocuments, session]);
  useLayoutEffect(() => {
    if ((local || scope === 'library') && snapshot.basis !== undefined && snapshot.basis !== basis) {
      revealAfterSearch.current = false;
      slot.reset();
    }
  }, [slot, snapshot.basis, basis, local, scope]);
  const update = (changes: Parameters<typeof slot.reset>[0]) => {
    revealAfterSearch.current = false;
    setError('');
    slot.reset(changes);
  };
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
    setError('');
    await slot.run(basis, async signal => {
      const options = { query, mode, ...(sequenceSearch ? { mismatches: Number(mismatches) } : {}), strands, ambiguous };
      if (scope === 'library') {
        if (!onSearchLibrary) throw new Error(t('collab:library.search.unavailable'));
        const value = await onSearchLibrary({ ...options, mode: mode as 'auto' | 'text' | 'motif', strands: strands as 'both' | 'forward' | 'reverse', roots: selectedRoots.length ? selectedRoots : roots.map(root => root.rootId), folder, includeMap: true }, signal);
        if (!signal.aborted) onResult?.(value);
        return { libraryResult: value };
      }
      const value = await slot.localClient.run([visibleRecords, options, { scopeLabel: scopes()[scope] }], signal);
      if (!signal.aborted) onResult?.(value);
      return { result: value };
    });
  };
  const runLatest = useRef(run);
  runLatest.current = run;
  const searchDisabled = !query.trim() || scope === 'library' && (!roots.length || !onSearchLibrary);
  useEffect(() => {
    if (scope === 'external' || scope === 'current' || searchDisabled) return;
    if (snapshot.basis !== undefined || snapshot.stopped) return;
    const timer = setTimeout(() => { autoSearchTimer.current = null; void runLatest.current(); }, 300);
    autoSearchTimer.current = timer;
    return () => { clearTimeout(timer); };
  }, [snapshot, scope, searchDisabled]);
  const locate = async (hit: SearchHit) => {
    try { setError(''); await onLocateHit?.(hit); return true; }
    catch (cause) { setError(businessErrorData(cause)); return false; }
  };
  const queryField = <TextField fullWidth autoFocus={local || session.focusInput} inputRef={queryInput} onKeyDown={event => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || searchDisabled) return;
    event.preventDefault();
    if (busy) revealAfterSearch.current = true;
    else void run(true);
  }} label={t(mode === 'motif' ? 'collab:materialSearch.motifQuery' : mode === 'text' ? 'collab:materialSearch.textQuery' : 'collab:library.search.query')} value={query} size="small" onChange={event => {
    revealAfterSearch.current = false;
    update({ query: event.target.value });
  }} />;
  const action = scope === 'current' ? <Button variant="contained" disabled={!currentRecord || !onFindCurrent} onClick={onFindCurrent}>{t('collab:materialSearch.nativeFind')}</Button> : scope !== 'external' ? <>
    {busy && <Button variant="text" onClick={() => { revealAfterSearch.current = false; slot.reset({}, true); }}>{t('collab:materialSearch.stop')}</Button>}
    <Button variant="contained" disabled={busy || searchDisabled} onClick={() => run(true)}>{t('collab:materialSearch.search')}</Button>
  </> : blast && blast.networkAllowed && blast.url ? <Button component="a" href={blast.url} target="_blank" rel="noopener noreferrer" variant="contained">{t(blast.prefilled ? 'collab:materialSearch.submitQuery' : 'collab:materialSearch.openQuery')}</Button> : null;
  // The actions follow the form instead of the panel footer, which an empty tall panel would push hundreds of pixels away.
  const actions = action && <Stack direction="row" spacing={1} justifyContent="flex-end">{action}</Stack>;
  const autoTextMiss = mode === 'auto' && !sequenceSearch && dnaNonEmpty.test(query.replace(/\s/g, '')) && (result ? !result.hits.length : libraryResult && !libraryResult.files.length);
  const narrow = contentWidth < 360;
  const searchPanel = <ToolPanel aria-hidden={!!target} sx={target ? { pointerEvents: 'none', opacity: narrow ? 0.65 : 0 } : {}} compact="vertical" titleProvidedBy={titleProvidedBy} title={t('collab:shared.materialSearch')} onClose={onClose} aria-label={t('collab:materialSearch.label')}>
    <Stack spacing={1} ref={container}>
      {!hasDocuments && <Typography variant="body2" color="text.secondary">{t('collab:library.search.openDocumentHint')}</Typography>}
      <Box sx={{ display: 'grid', gap: 1, alignItems: 'end', gridTemplateColumns: wide && local ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
        {/* The help icon shares the label line, so the select keeps the full column width of the fields below it. */}
        <Stack spacing={0.5}>
          <Stack direction="row" gap={0.5} alignItems="center">
            <InputLabel variant="outlined" sx={{ mb: 0 }} id={scopeLabelId}>{t('collab:materialSearch.scopeLabel')}</InputLabel>
            {!['current', 'external'].includes(scope) && <Tooltip disableInteractive={false} title={t(scope === 'library' ? 'collab:library.search.limits' : 'collab:materialSearch.limits')}><IconButton size="small" sx={{ width: 24, height: 24, my: -0.5 }} aria-label={t('collab:materialSearch.limitsHelp')}><HelpOutline fontSize="inherit" /></IconButton></Tooltip>}
          </Stack>
          <TextField select fullWidth size="small" SelectProps={{ labelId: scopeLabelId }} value={scope} onChange={event => { const next = event.target.value; if (isScope(next)) setScope(next); }}>
            {Object.entries(scopes()).map(([value, label]) => <MenuItem key={value} value={value} disabled={value === 'project' && !session.project || !hasDocuments && ['current', 'opened', 'project'].includes(value)}>{label}</MenuItem>)}
          </TextField>
        </Stack>
        {local && queryField}
      </Box>
      {scope === 'current' ? <>
        <Typography variant="body2" color="text.secondary">{t(currentRecord ? 'collab:materialSearch.currentFindHint' : 'collab:materialSearch.noDna')}</Typography>
        <Button variant="text" onClick={() => setScope('opened')}>{t('collab:materialSearch.searchTextOrList')}</Button>
        {actions}
      </> : scope !== 'external' ? <>
        {scope === 'library' && <>
          {!roots.length ? <Alert severity="info">{t(hasDocuments ? 'collab:library.search.noRootsWithDocuments' : 'collab:library.search.noRoots')}</Alert> : <>
            <TextField select SelectProps={{ multiple: true }} size="small" label={t('collab:library.search.roots')} value={selectedRoots.length ? selectedRoots : ['all']} onChange={event => { const values = typeof event.target.value === 'string' ? event.target.value.split(',') : event.target.value as string[]; update({ selectedRoots: values.at(-1) === 'all' ? [] : values.filter(value => value !== 'all'), folder: undefined }); }}>
              <MenuItem value="all">{t('collab:library.search.allRoots')}</MenuItem>
              {roots.map(root => <MenuItem key={root.rootId} value={root.rootId}>{root.label}</MenuItem>)}
            </TextField>
            {folder && <Chip label={t('collab:library.search.folder', { path: folder })} onDelete={() => update({ folder: undefined })} deleteIcon={<Cancel aria-label={t('collab:library.search.clearFolder')} />} sx={{ alignSelf: 'flex-start', maxWidth: '100%' }} />}
            <details>
              <summary>{t('collab:library.search.coverage')}</summary>
              <LibraryCoverage coverage={(displayedLibraryResult?.coverage ?? (folder ? [] : currentCoverage)).filter(root => !selectedRoots.length || selectedRoots.includes(root.rootId))} progress={libraryProgress} progressSource={libraryProgressSource} />
            </details>
          </>}
        </>}
        {scope === 'library' && queryField}
        <details><summary>{t('collab:library.search.advanced')}</summary><Stack spacing={1.5} sx={{ mt: 1 }}>
        <TextField select size="small" label={t('collab:materialSearch.content')} value={mode} onChange={event => update({ mode: event.target.value })}>
          <MenuItem value="auto">{t('collab:library.search.auto')}</MenuItem><MenuItem value="motif">{t('collab:materialSearch.motifMode')}</MenuItem><MenuItem value="text">{t('collab:materialSearch.textMode')}</MenuItem>
        </TextField>
        {sequenceSearch && <>
          <Stack spacing={1}>
            <TextField size="small" type="number" label={t('collab:materialSearch.mismatches')} value={mismatches} disabled={ambiguous} helperText={ambiguous ? t('collab:materialSearch.iupacMismatchReason') : undefined} inputProps={{ min: 0, max: scope === 'library' ? 3 : 10 }} onChange={event => update({ mismatches: event.target.value })} />
            <DirectionField label={t('collab:materialSearch.direction')} value={strands} onChange={next => update({ strands: next })} options={[
              { value: 'both', label: t('collab:materialSearch.bothStrands'), icon: 'both' },
              { value: 'forward', label: t('collab:materialSearch.forwardStrand'), icon: 'forward' },
              { value: 'reverse', label: t('collab:materialSearch.reverseStrand'), icon: 'reverse' },
            ]} />
          </Stack>
          <FormControlLabel control={<Checkbox checked={ambiguous} onChange={event => update({ ambiguous: event.target.checked, mismatches: event.target.checked ? 0 : mismatches })} />} label={t('collab:materialSearch.iupac')} />
          <Typography variant="caption">{t('collab:materialSearch.mismatchHint')}</Typography>
        </>}
        </Stack></details>
        {actions}
        {busy && <LoadingState label={t('collab:materialSearch.searching')} />}
        {(displayedLibraryResult || result) && <Box ref={resultsRegion} tabIndex={-1}>
        {displayedLibraryResult && <LibrarySearchResults comparisonKey={libraryComparisonKey} onCompare={comparisonProps ? openComparison : undefined} result={displayedLibraryResult} wide={wide} openedFiles={openedLibraryFiles} onLocate={onLocateHit && onResolveLibraryFile ? async (file, record, hit) => {
          try { setError(''); const handle = await onResolveLibraryFile(file.rootId, file.relPath); await locate({ kind: 'library', handle, path: file.relPath, recordIndex: record.recordIndex, location: hit.source === 'primerSequence' ? undefined : hit.location }); }
          catch (cause) { setError(businessErrorData(cause)); }
        } : undefined} />}
        {result && <>
          <Typography role="status" variant="body2">{searchSummary({ ...result, scopeLabel: scopes()[scope] })}</Typography>
          <LocalSearchResults onCompare={comparisonProps ? openComparison : undefined} currentKey={currentRecord?.key} hits={result.hits} scope={scope} onLocate={onLocateHit ? locate : undefined} />
          {!!result.errors.length && <details><summary>{t('collab:materialSearch.diagnostics')}</summary>{result.errors.map((item, i) => <Typography key={i} variant="body2">{item.path}{t('collab:shared.colon')}{item.message}</Typography>)}</details>}
        </>}
        {autoTextMiss && <Box sx={{ mt: 1 }}>
          <Typography variant="body2">{t('collab:materialSearch.autoTextOnly')}</Typography>
          <Button variant="text" onClick={() => { update({ mode: 'motif' }); queryInput.current?.focus(); }}>{t('collab:materialSearch.retryAsMotif')}</Button>
        </Box>}
        </Box>}
      </> : <>
        {!externalRequestsEnabled && <Alert severity="warning">{t('collab:materialSearch.externalDisabled')}</Alert>}
        <Typography variant="body2">{t('collab:materialSearch.externalHint')}</Typography>
        {externalRequestsEnabled && onOpenAccession && <Button onClick={onOpenAccession}>{t('collab:materialSearch.importAccession')}</Button>}
        <Typography variant="body2">{t('collab:materialSearch.source', { v1: currentRecord?.recordName || currentRecord?.data?.name || currentRecord?.name || t('collab:materialSearch.noDna') })}</Typography>
        {externalLocation ? <FormControlLabel control={<Checkbox checked={useSelection} onChange={event => setUseSelection(event.target.checked)} />} label={t('collab:materialSearch.sendSelection', { v1: externalQuery.selectionLabel ?? '' })} /> : <Typography variant="body2">{t('collab:materialSearch.sendFullDna')}</Typography>}
        <SequenceDirectionField showEnds label={t('collab:materialSearch.queryDirection')} value={externalStrand} onChange={setExternalStrand} />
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
  return <Box ref={panel} sx={{ position: 'relative', flex: 1, display: 'flex', minHeight: 0, minWidth: 0 }}>
    {searchPanel}
    {target && comparisonProps && <SearchComparison narrow={narrow} target={target} comparisonProps={comparisonProps} onBack={() => setTarget(undefined)} />}
  </Box>;
}

function SearchComparison({ narrow, target, comparisonProps, onBack }: {
  narrow: boolean; target: ComparisonTarget; comparisonProps: ComparisonProps; onBack: () => void;
}) {
  // A short drawer needs the full height. In a narrow sidebar use the larger side of the trigger instead.
  const heading = useId();
  const { center, right, width, height } = target;
  const top = `clamp(0px, ${center * 100}% - ${height / 2}px, 100% - ${height}px)`;
  return <>
    <Box sx={{ position: 'absolute', top, left: narrow ? 0 : 'auto', right: 0, height, display: 'flex', alignItems: 'center',
      bgcolor: 'background.paper', pl: narrow ? 2 : 0, pr: `${right}px` }}>
      {narrow && <Typography id={heading} component="h2" variant="subtitle2" noWrap title={target.title} sx={{ flex: 1 }}>
        {t('collab:shared.materialComparison')}{t('collab:shared.colon')}{target.title}
      </Typography>}
      <Button autoFocus size="small" variant="text" onClick={onBack} sx={{ width, height, flexShrink: 0 }}>
        {t('collab:materialSearch.collapseComparison')}
      </Button>
    </Box>
    <Box sx={{ position: 'absolute', display: 'flex', inset: 0,
      ...(!narrow ? { right: right + width } : center > 0.5 ? { bottom: `calc(100% - ${top})` } : { top: `calc(${top} + ${height}px)` }),
    }}>
      <MaterialComparisonPanel {...comparisonProps} titleProvidedBy={narrow ? heading : undefined} />
    </Box>
  </>;
}
