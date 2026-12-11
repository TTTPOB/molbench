import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, Checkbox, IconButton, Menu, MenuItem, Slider, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ContentCopy from '@mui/icons-material/ContentCopy';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import InfoOutlined from '@mui/icons-material/InfoOutlined';
import Search from '@mui/icons-material/Search';
import Tune from '@mui/icons-material/Tune';
import Visibility from '@mui/icons-material/Visibility';
import VisibilityOff from '@mui/icons-material/VisibilityOff';
import ZoomIn from '@mui/icons-material/ZoomIn';
import ZoomOut from '@mui/icons-material/ZoomOut';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { alignmentClipboardText, alignmentSelectionRange, layoutAlignmentRows, projectAlignmentLocation,
  defaultAlignmentDisplay, defaultSequencingDisplay, type SequencingDisplaySettings,
  type AlignmentAnnotationGlyph, type AlignmentColumnSelection, type AlignmentDifference, type AlignmentTrack } from '@molbench/core/editor/alignmentLayout';
import { projectAlignmentRange, type ColumnRange } from '@molbench/core/editor/alignmentColumns';
import { searchSequence, visibleSearchResults } from '@molbench/core/editor/search';
import FindBar, { defaultFindBarState, type AnnotationSearchMatch, type FindBarState } from '../controls/FindBar.tsx';
import useLatestCallback from '../../hooks/useLatestCallback';
import useFontVersion from '../../hooks/useFontVersion';
import useDragCursor from '../../hooks/useDragCursor';
import useResizeDrag from '../../hooks/useResizeDrag';
import useSettledSize, { useSettledLayoutValue } from '../../hooks/useSettledSize';
import LayoutSkeleton from '../../components/LayoutSkeleton';
import useAnnotatedCopy from '../../hooks/useAnnotatedCopy';
import { EditorCopyMenuItem } from '../EditorContextMenu';

import { createRowMetrics, MAIN_CHAR_WIDTH, MAIN_ROW_FONT_SIZE } from '../row/mainRowMetrics.ts';
import AlignmentScene from './AlignmentScene.tsx';
import AlignmentOverview, { type AlignmentReference } from './AlignmentOverview.tsx';
import AlignmentProperties from './AlignmentProperties.tsx';
import AlignmentChromatogram from './AlignmentChromatogram.tsx';
import { fittedChromatogramScale, TRACE_HEIGHT } from './paintChromatogram.ts';

export interface AlignmentViewProps {
  tracks: readonly AlignmentTrack[];
  reference?: AlignmentReference;
  differences: readonly AlignmentDifference[];
  selectedColumn?: number | null;
  kind?: 'comparison' | 'sequencing';
  display?: SequencingDisplaySettings;
  onDisplayChange?: (patch: Partial<SequencingDisplaySettings>) => void;
  navigation?: { trackId: string; column: number; serial: number } | null;
  label: string;
  height?: number;
  onRealign?: () => Promise<unknown>;
  realigning?: boolean;
}
const MIN_NAME_WIDTH = 96, MAX_NAME_WIDTH = 420;
const noDifferences: readonly AlignmentDifference[] = [];
const noHiddenTracks: readonly string[] = [];
const comparisonDisplay = Object.freeze({ ...defaultAlignmentDisplay, showChromQualScores: true });
const differenceTypes = ['all', 'mismatch', 'ambiguous', 'insertion', 'deletion', 'gap'] as const;
const differenceLabels = { all: 'ove:all', mismatch: 'ove:mismatches', ambiguous: 'ove:ambiguous', insertion: 'ove:insertions', deletion: 'ove:deletions', gap: 'ove:gaps' } as const;
type DifferenceFilter = keyof typeof differenceLabels;
type CopyFormat = Parameters<typeof alignmentClipboardText>[2];

/** Local, read-only viewport state. The host never creates a document, draft, Redux editor or fake DNA. */
export default function AlignmentView({ tracks, reference: referenceSource, differences, selectedColumn = null, kind = 'comparison', display: suppliedDisplay, onDisplayChange, navigation = null, label, height = 290, onRealign, realigning = false }: AlignmentViewProps) {
  const { t } = useTranslation();
  const cursor = useDragCursor();
  const display = suppliedDisplay ?? (kind === 'comparison' ? comparisonDisplay : defaultSequencingDisplay);
  const showQuality = display.showChromQualScores;
  const [localPreferences, setLocalPreferences] = useState<Partial<SequencingDisplaySettings>>({});
  const preferences = suppliedDisplay ?? localPreferences;
  const hiddenTrackIds = preferences.hiddenTrackIds ?? noHiddenTracks;
  const nameWidth = Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, preferences.nameColumnWidth ?? 132));
  const updatePreferences = (patch: Partial<SequencingDisplaySettings>) => {
    if (onDisplayChange) onDisplayChange(patch);
    else setLocalPreferences(value => ({ ...value, ...patch }));
  };
  const visibleTrackIds: ReadonlySet<string> = useMemo(() => new Set(tracks.filter((track, index) => index === 0 || !hiddenTrackIds.includes(track.id)).map(track => track.id)), [tracks, hiddenTrackIds]);
  const visibleTracks = useMemo(() => tracks.filter(track => visibleTrackIds.has(track.id)), [tracks, visibleTrackIds]);
  const layoutDisplay = useMemo(() => ({ ...display, hiddenTrackIds }), [display, hiddenTrackIds]);
  const [jumpCoordinate, setJumpCoordinate] = useState('');
  const nameResize = useResizeDrag<number>({
    move: (dx, start) => updatePreferences({ nameColumnWidth: Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, start + dx)) }),
    end: (_dx, start, cancelled) => { if (cancelled) updatePreferences({ nameColumnWidth: start }); },
  });
  const [displayMenu, setDisplayMenu] = useState<HTMLElement | null>(null), [scales, setScales] = useState<Record<string, number>>({});
  const viewport = useRef<HTMLDivElement>(null);
  const dimensions = useSettledSize(viewport);
  const [scroll, setScroll] = useState({ scrollLeft: 0, scrollTop: 0 });
  const size = { ...dimensions, ...scroll };

  const [zoom, setZoom] = useState(10), fontVersion = useFontVersion();
  const settledZoom = useSettledLayoutValue(zoom, viewport);

  const [columnSelection, setColumnSelection] = useState<AlignmentColumnSelection | null>(null);
  const [activeTrackId, setActiveTrackId] = useState(tracks[0]?.id ?? '');
  const [filter, setFilter] = useState<DifferenceFilter>('all');
  const [searchOpen, setSearchOpen] = useState(false), [find, setFind] = useState<FindBarState>({ ...defaultFindBarState, isInline: true });
  const [propertyTrackId, setPropertyTrackId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; trackId: string } | null>(null), [copyError, setCopyError] = useState(''), [copied, setCopied] = useState(false);
  const drag = useRef<{ pointerId: number; anchorColumn: number; clientX: number; before: AlignmentColumnSelection | null } | null>(null);
  const dragFrame = useRef<number | null>(null);
  const count = tracks[0]?.map.aligned.length ?? 0, usableWidth = Math.max(1, size.width - nameWidth);
  const fitWidth = Math.min(MAIN_CHAR_WIDTH, usableWidth / Math.max(1, count));
  const charWidth = fitWidth * Math.pow(MAIN_CHAR_WIDTH / fitWidth, settledZoom.value / 10);
  const metrics = useMemo(() => createRowMetrics(MAIN_ROW_FONT_SIZE, charWidth, fontVersion), [charWidth, fontVersion]);
  const index = useMemo(() => layoutAlignmentRows(tracks, metrics, layoutDisplay, TRACE_HEIGHT),
    [tracks, metrics, layoutDisplay]);
  const fittedScales = useMemo(() => new Map(tracks.map(track => [track.id, fittedChromatogramScale(track.trace)])), [tracks]);
  const onScreenRows = index.rows.filter(row => row.top < size.scrollTop + size.height + TRACE_HEIGHT && row.top + row.height > size.scrollTop - TRACE_HEIGHT);
  const selection = alignmentSelectionRange(columnSelection);
  useEffect(() => { setCopied(false); }, [columnSelection, tracks]);
  const visibleDifferences = useMemo(() => {
    if (!tracks.some(track => track.differences !== undefined)) return tracks.slice(1).some(track => visibleTrackIds.has(track.id)) ? differences : noDifferences;
    const unique = new Map<string, AlignmentDifference>();
    for (const track of tracks.slice(1)) if (visibleTrackIds.has(track.id)) for (const item of track.differences ?? []) unique.set(item.type + ':' + item.startColumn + ':' + item.endColumn, item);
    return [...unique.values()].sort((a, b) => a.startColumn - b.startColumn || a.endColumn - b.endColumn);
  }, [tracks, differences, visibleTrackIds]);
  const filtered = useMemo(() => filter === 'all' ? visibleDifferences : visibleDifferences.filter(item => item.type === filter), [visibleDifferences, filter]);
  const paintedIndex = useMemo(() => ({ ...index, rows: index.rows.filter(row => !row.hidden) }), [index]);
  const currentDifference = filtered.findIndex(item => columnSelection !== null && columnSelection.focusColumn >= item.startColumn && columnSelection.focusColumn <= item.endColumn);
  const reference = tracks[0];
  const matches = useMemo(() => {
    if (!reference || !find.searchText.trim()) return [];
    return searchSequence({ sequence: reference.sequence.toUpperCase(), circular: false,
      searchText: find.searchText.replace(/\s/g, '').toUpperCase(), dnaOrAA: find.dnaOrAA, ambiguousOrLiteral: find.ambiguousOrLiteral,
      mismatchesAllowed: find.mismatchesAllowed, searchReverseStrand: find.dnaOrAA === 'DNA' }).flatMap(hit => {
      const range = projectAlignmentRange(reference.map, { startOrdinal: hit.span.start, endOrdinal: hit.span.end });
      return range ? [{ ...range, mismatchColumns: (hit.mismatchPositions ?? []).flatMap(offset => {
        const column = reference.map.columnByOrdinal[hit.span.start + offset]; return column === undefined ? [] : [column];
      }) }] : [];
    });
  }, [reference, find.searchText, find.dnaOrAA, find.ambiguousOrLiteral, find.mismatchesAllowed]);
  const annotationMatches = useMemo(() => {
    const query = find.searchText.trim().toLowerCase();
    return query && reference ? [...reference.annotations, ...(reference.translations ?? []).map(item => ({ collection: 'translations', annotation: item.annotation }))]
      .filter(item => item.annotation.name?.toLowerCase().includes(query)) : [];
  }, [reference, find.searchText]);
  const visibleMatches = visibleSearchResults(matches, { isOpen: searchOpen, highlightAll: find.highlightAll, matchNumber: find.matchNumber });
  const activeMatch = searchOpen ? matches[find.matchNumber] ?? null : null;
  const visible: ColumnRange = { startColumn: Math.max(0, Math.floor(size.scrollLeft / charWidth) - 2),
    endColumn: Math.min(count, Math.ceil((size.scrollLeft + usableWidth) / charWidth) + 2) };
  const propertyTrack = tracks.find(track => track.id === propertyTrackId) ?? null;
  const menuTrack = tracks.find(track => track.id === (menu?.trackId ?? activeTrackId)) ?? tracks[0];
  const measure = useCallback(() => {
    const element = viewport.current;
    if (element) setScroll({ scrollLeft: element.scrollLeft, scrollTop: element.scrollTop });
  }, []);
  const scrollToColumn = useLatestCallback((column: number) => {
    const element = viewport.current;
    if (!element) return;
    element.scrollLeft = Math.max(0, Math.min(count * charWidth - usableWidth, column * charWidth));
    measure();
  });
  const navigate = useLatestCallback((range: ColumnRange) => {
    setColumnSelection({ anchorColumn: range.startColumn, focusColumn: range.endColumn });
    scrollToColumn((range.startColumn + range.endColumn) / 2 - usableWidth / charWidth / 2);
  });
  const previousWidth = useRef(charWidth);
  const restoreZoomAnchor = useLatestCallback((oldWidth: number) => {
    const element = viewport.current;
    if (!element) return;
    const anchor = columnSelection?.focusColumn ?? (element.scrollLeft + usableWidth / 2) / oldWidth;
    scrollToColumn(anchor - usableWidth / charWidth / 2);
  });
  useLayoutEffect(() => {
    if (previousWidth.current === charWidth) return;
    restoreZoomAnchor(previousWidth.current); previousWidth.current = charWidth;
  }, [charWidth, restoreZoomAnchor]);
  useLayoutEffect(() => { setColumnSelection(null); setActiveTrackId(current => tracks.some(track => track.id === current) ? current : tracks[0]?.id ?? ''); scrollToColumn(0); }, [tracks, scrollToColumn]);
  useLayoutEffect(() => {
    if (selectedColumn !== null) navigate({ startColumn: selectedColumn, endColumn: selectedColumn });
  }, [selectedColumn, navigate]);
  useLayoutEffect(() => {
    if (searchOpen && matches[find.matchNumber]) navigate(matches[find.matchNumber]);
  }, [matches, find.matchNumber, searchOpen, navigate]);
  const applyNavigation = useLatestCallback((request: { trackId: string; column: number }) => {
    const row = index.rows.find(item => item.track.id === request.trackId);
    if (!row) return;
    setActiveTrackId(row.track.id);
    navigate({ startColumn: request.column, endColumn: request.column });
    if (viewport.current) { viewport.current.scrollTop = row.top; measure(); }
  });
  useLayoutEffect(() => { if (navigation) applyNavigation(navigation); }, [navigation, applyNavigation]);
  const pointColumn = useLatestCallback((clientX: number) => {
    const element = viewport.current;
    if (!element) return 0;
    return Math.max(0, Math.min(count, Math.round((clientX - element.getBoundingClientRect().left + element.scrollLeft - nameWidth) / charWidth)));
  });
  const extendDrag = useLatestCallback(() => {
    const current = drag.current, element = viewport.current;
    if (!current || !element) return false;
    const previousLeft = element.scrollLeft;
    const box = element.getBoundingClientRect();
    const speed = current.clientX > box.right - 20 ? Math.min(24, current.clientX - box.right + 20)
      : current.clientX < box.left + nameWidth + 20 ? -Math.min(24, box.left + nameWidth + 20 - current.clientX) : 0;
    if (speed) { element.scrollLeft += speed; measure(); }
    const focusColumn = pointColumn(current.clientX);
    setColumnSelection(previous => previous?.anchorColumn === current.anchorColumn && previous.focusColumn === focusColumn ? previous : { anchorColumn: current.anchorColumn, focusColumn });
    return element.scrollLeft !== previousLeft;
  });
  const scheduleDrag = useCallback(() => {
    const tick = () => {
      if (!drag.current) { dragFrame.current = null; return; }
      dragFrame.current = extendDrag() ? requestAnimationFrame(tick) : null;
    };
    if (dragFrame.current === null) dragFrame.current = requestAnimationFrame(tick);
  }, [extendDrag]);
  useEffect(() => () => { if (dragFrame.current !== null) cancelAnimationFrame(dragFrame.current); }, []);
  const pointerDown: React.PointerEventHandler<HTMLDivElement> = event => {
    if (event.button !== 0 || event.target instanceof Element && event.target.closest('button,input,[role=button]')) return;
    event.preventDefault(); viewport.current?.focus();
    const column = pointColumn(event.clientX), anchorColumn = event.shiftKey && columnSelection ? columnSelection.anchorColumn : column;
    drag.current = { pointerId: event.pointerId, anchorColumn, clientX: event.clientX, before: columnSelection }; scheduleDrag();
    const element = event.currentTarget;
    cursor.lock(element, getComputedStyle(element).cursor, cancelled => {
      const current = drag.current;
      drag.current = null;
      // Escape restores the selection held before the press and ignores later moves.
      if (cancelled && current) { setColumnSelection(current.before); element.releasePointerCapture(current.pointerId); }
    });
    setColumnSelection({ anchorColumn, focusColumn: column });
    const trackId = event.target instanceof Element ? event.target.closest('[data-alignment-track]')?.getAttribute('data-alignment-track') : null;
    if (trackId) setActiveTrackId(trackId);
    element.setPointerCapture(event.pointerId);
  };
  const pointerMove: React.PointerEventHandler<HTMLDivElement> = event => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current.clientX = event.clientX; if (extendDrag()) scheduleDrag();
  };
  const pointerUp: React.PointerEventHandler<HTMLDivElement> = event => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current.clientX = event.clientX; extendDrag(); drag.current = null; cursor.release();
    event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const copyText = useRef<string | null>(null);
  const clipboard = useAnnotatedCopy(() => ({ text: copyText.current ?? alignmentClipboardText(tracks, selection, 'track', activeTrackId).replaceAll('-', '') }), { keyboard: true });
  const copy = (format: CopyFormat | 'track-ungapped', trackId = activeTrackId) => {
    setMenu(null); setCopyError(''); setCopied(false);
    copyText.current = alignmentClipboardText(tracks, selection, format === 'track-ungapped' ? 'track' : format, trackId);
    if (format === 'track-ungapped') copyText.current = copyText.current.replaceAll('-', '');
    try {
      if (clipboard.copy(1)) setCopied(true);
      else setCopyError(t('ui:sequenceText.copyFailed'));
    } catch (error) { setCopyError(t('ove:selectionNotCopied') + ': ' + errorDisplayMessage(error)); }
    finally { copyText.current = null; }
  };
  const openSearch = () => { setSearchOpen(true); setFind(state => ({ ...state, focusInput: true })); };
  const closeSearch = () => { setSearchOpen(false); viewport.current?.focus(); };
  const onAnnotationSelect = (trackId: string, glyph: AlignmentAnnotationGlyph) => {
    setActiveTrackId(trackId); navigate({ startColumn: Math.min(...glyph.parts.map(part => part.startColumn)), endColumn: Math.max(...glyph.parts.map(part => part.endColumn)) });
    viewport.current?.focus();
  };
  const annotationSearch = (match: AnnotationSearchMatch) => {
    if (!reference || !match.annotation.location) return;
    const ranges = projectAlignmentLocation(reference, match.annotation.location);
    if (ranges.length) navigate({ startColumn: Math.min(...ranges.map(range => range.startColumn)), endColumn: Math.max(...ranges.map(range => range.endColumn)) });
  };
  const navigateDifference = (step: number) => {
    const next = currentDifference < 0 ? step > 0 ? 0 : filtered.length - 1 : currentDifference + step;
    if (filtered[next]) navigate(filtered[next]);
  };
  return <Box aria-label={label} data-testid="owned-alignment-view" sx={{ height, boxSizing: 'border-box', minWidth: 0, display: 'flex', flexDirection: 'column', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}
    onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); event.stopPropagation(); openSearch(); return; }
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[contenteditable="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); event.stopPropagation(); setColumnSelection({ anchorColumn: 0, focusColumn: count }); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSearch(); setColumnSelection(null); return; }
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault(); event.stopPropagation();
        const reads = index.rows.filter(row => !row.hidden);
        const current = reads.findIndex(row => row.track.id === activeTrackId);
        const next = current < 0 ? (event.key === 'ArrowDown' ? 0 : reads.length - 1) : Math.max(0, Math.min(reads.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
        const row = reads[next];
        if (row) { setActiveTrackId(row.track.id); if (viewport.current) { const element = viewport.current; if (row.top < element.scrollTop) element.scrollTop = row.top; else if (row.top + row.height > element.scrollTop + element.clientHeight) element.scrollTop = row.top + row.height - element.clientHeight; measure(); } }
        return;
      }
      const current = columnSelection?.focusColumn ?? 0;
      const position = event.key === 'ArrowLeft' ? current - 1 : event.key === 'ArrowRight' ? current + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? count : null;
      if (position === null) return;
      event.preventDefault(); event.stopPropagation();
      const column = Math.max(0, Math.min(count, position));
      setColumnSelection({ anchorColumn: event.shiftKey ? columnSelection?.anchorColumn ?? current : column, focusColumn: column });
      if (column < visible.startColumn || column >= visible.endColumn) scrollToColumn(column - usableWidth / charWidth / 2);
    }}>
    <Stack direction="row" alignItems="center" flexWrap="wrap" gap={.5} sx={{ p: .5, flexShrink: 0 }}>
      <Button size="small" startIcon={<Search />} onClick={openSearch}>{t('ove:search')}</Button>
      <Box component="form" onSubmit={event => {
        event.preventDefault();
        const coordinate = Number(jumpCoordinate);
        if (!reference || !Number.isInteger(coordinate) || coordinate < 1 || coordinate > reference.sequence.length) return;
        const part = projectAlignmentLocation(reference, { operator: 'join', parts: [{ span: { start: coordinate - 1, end: coordinate }, strand: 0 }] })[0];
        if (part) { setActiveTrackId(reference.id); navigate(part); viewport.current?.focus(); }
      }}>
        <TextField size="small" type="number" label={t('ui:alignmentView.jumpCoordinate')} value={jumpCoordinate} onChange={event => setJumpCoordinate(event.target.value)}
          inputProps={{ min: 1, max: reference?.sequence.length, step: 1 }} sx={{ width: 126 }} />
      </Box>
      <Tooltip title={t('ove:zoomOut')}><span><IconButton size="small" aria-label={t('ove:zoomOut')} disabled={zoom <= 0} onClick={() => setZoom(value => Math.max(0, value - 1))}><ZoomOut /></IconButton></span></Tooltip>
      <Slider aria-label={t('ove:adjustZoomLevel')} value={zoom} min={0} max={10} step={.1} sx={{ width: 80, mx: 1 }} onChange={(_, value) => setZoom(Array.isArray(value) ? value[0] : value)} />
      <Tooltip title={t('ove:zoomIn')}><span><IconButton size="small" aria-label={t('ove:zoomIn')} disabled={zoom >= 10} onClick={() => setZoom(value => Math.min(10, value + 1))}><ZoomIn /></IconButton></span></Tooltip>
      {kind === 'sequencing' && <Tooltip title={t('ove:visibilityOptions')}><IconButton size="small" aria-label={t('ove:visibilityOptions')}
        onClick={event => setDisplayMenu(event.currentTarget)}><Visibility /></IconButton></Tooltip>}
      <TextField data-testid="alignment-difference-filter" select size="small" label={t('ove:filterDifferenceType')} value={filter} sx={{ minWidth: 145 }} onChange={event => {
        const value = event.target.value;
        if (value === 'all' || value === 'mismatch' || value === 'ambiguous' || value === 'insertion' || value === 'deletion' || value === 'gap') setFilter(value);
      }}>{differenceTypes.filter(type => kind !== 'sequencing' || type !== 'ambiguous').map(type => <MenuItem key={type} value={type}>{t(differenceLabels[type])} ({type === 'all' ? visibleDifferences.length : visibleDifferences.filter(item => item.type === type).length})</MenuItem>)}</TextField>
      <Tooltip title={t('ove:previousDifference')}><span><IconButton size="small" aria-label={t('ove:previousDifference')} disabled={!filtered.length || currentDifference === 0} onClick={() => navigateDifference(-1)}><ChevronLeft /></IconButton></span></Tooltip>
      <Typography variant="caption">{currentDifference + 1}/{filtered.length}</Typography>
      <Tooltip title={t('ove:nextDifference')}><span><IconButton size="small" aria-label={t('ove:nextDifference')} disabled={!filtered.length || currentDifference === filtered.length - 1} onClick={() => navigateDifference(1)}><ChevronRight /></IconButton></span></Tooltip>
      <Tooltip title={t('ove:copySelectionOfAllAlignmentsAsFasta')}><IconButton size="small" aria-label={t('ove:copySelectionOfAllAlignmentsAsFasta')} onClick={event => {
        const box = event.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom, trackId: activeTrackId });
      }}><ContentCopy /></IconButton></Tooltip>
      {copied && <Typography role="status" variant="caption">{t('ove:selectionCopied')}</Typography>}
      <Tooltip title={t('ove:trackProperties')}><IconButton size="small" aria-label={t('ove:trackProperties')} onClick={() => setPropertyTrackId(activeTrackId)}><Tune /></IconButton></Tooltip>
    </Stack>
    {searchOpen && <Box sx={{ minHeight: 0, overflow: 'auto', flex: '0 1 auto' }}><FindBar state={{ ...find, matchesTotal: matches.length }} preserveWhitespace onChange={patch => setFind(state => ({ ...state, ...patch,
        ...(patch.searchText !== undefined || patch.dnaOrAA !== undefined || patch.ambiguousOrLiteral !== undefined || patch.mismatchesAllowed !== undefined ? { matchNumber: 0 } : {}) }))}
      onMatchNumber={matchNumber => setFind(state => ({ ...state, matchNumber }))} onClose={closeSearch}
      onFocusConsumed={() => setFind(state => ({ ...state, focusInput: false }))} annotationMatches={annotationMatches}
      context={reference ? { length: reference.sequence.length, circular: reference.circular } : undefined} onAnnotationSelect={annotationSearch} /></Box>}
    {kind === 'sequencing' && reference?.sourceStatus && reference.sourceStatus !== 'mapped' && <Alert severity="warning" action={reference.sourceStatus === 'stale' && onRealign
      ? <Button variant="text" color="primary" disabled={realigning} onClick={onRealign}>{t('ui:alignmentView.realign')}</Button> : undefined}>
      {t(reference.sourceStatus === 'ambiguous' ? 'ui:alignmentView.sourceAmbiguous' : 'ui:alignmentView.staleReference')}</Alert>}
    {copyError && <Alert severity="error" onClose={() => setCopyError('')}>{copyError}</Alert>}
    {reference && size.width > 0 && <AlignmentOverview reference={referenceSource} referenceTrack={reference} visibleTracks={visibleTracks}
      width={size.width} viewport={{ startColumn: size.scrollLeft / charWidth, endColumn: Math.min(count, (size.scrollLeft + usableWidth) / charWidth) }}
      onNavigate={column => scrollToColumn(column - usableWidth / charWidth / 2)} />}
    <Box sx={{ position: 'relative', flex: 1, minHeight: 70 }}>
    <Box ref={viewport} data-testid="alignment-viewport" tabIndex={0} onCopy={clipboard.onCopy} aria-label={t('ui:alignmentView.viewport')} onScroll={measure}
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
      onPointerCancel={() => { drag.current = null; cursor.release(); }} onLostPointerCapture={() => { drag.current = null; cursor.release(); }}
      onContextMenu={event => {
        event.preventDefault(); event.stopPropagation();
        const id = event.target instanceof Element ? event.target.closest('[data-alignment-track]')?.getAttribute('data-alignment-track') : null;
        if (id) setActiveTrackId(id);
        setMenu({ x: event.clientX, y: event.clientY, trackId: id ?? activeTrackId });
      }}
      onWheel={event => {
        const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
        if (delta) { event.currentTarget.scrollLeft += delta; measure(); }
      }}
      sx={{ position: 'relative', height: '100%', overflowX: 'hidden', overflowY: 'auto', scrollbarGutter: 'stable', outlineOffset: -2, cursor: 'var(--workbench-canvas-cursor, text)' }}>
      <Box sx={{ position: 'relative', width: Math.max(size.width, nameWidth + index.width), height: Math.max(size.height, index.height) }}>
        {index.rows.map((row, rowIndex) => <Box key={row.track.id} sx={{ position: 'sticky', left: 0, width: nameWidth, height: 0, zIndex: 2 }}>
          <Box sx={{ position: 'absolute', top: row.top, height: row.height, width: nameWidth, bgcolor: 'background.paper', borderRight: '1px solid', borderColor: 'divider' }} />
          {/* The name stays in the sequence area above the trace band, so the trace scale buttons never cover it. */}
          <Stack direction="row" alignItems="center" style={{ position: 'absolute', top: row.top, height: row.traceY ?? row.height, width: nameWidth }}>
            {rowIndex > 0 && <Tooltip title={t(row.hidden ? 'ui:alignmentView.showRead' : 'ui:alignmentView.hideRead', { name: row.track.name })}>
              <IconButton size="small" aria-label={t(row.hidden ? 'ui:alignmentView.showRead' : 'ui:alignmentView.hideRead', { name: row.track.name })} onClick={() => {
                updatePreferences({ hiddenTrackIds: row.hidden ? hiddenTrackIds.filter(id => id !== row.track.id) : [...hiddenTrackIds, row.track.id] });
                if (!row.hidden && activeTrackId === row.track.id) setActiveTrackId(reference?.id ?? '');
              }}>{row.hidden ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}</IconButton>
            </Tooltip>}
            <Button data-alignment-name={row.track.name} data-testid={'alignment-track-name-' + row.track.id} size="small" aria-current={activeTrackId === row.track.id ? 'true' : undefined}
              onClick={() => { setActiveTrackId(row.track.id); setPropertyTrackId(row.track.id); }}
              sx={{ flex: 1, minWidth: 0, justifyContent: 'flex-start', textTransform: 'none', borderRadius: 0, color: row.hidden ? 'text.secondary' : undefined }}>
              <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: row.hidden ? 'line-through' : undefined }} title={row.track.name}>{row.track.name}</Box>
              {row.track.traceUnavailable && <Tooltip title={t(row.track.traceUnavailable === 'ambiguous' ? 'ui:alignmentView.traceAmbiguous' : 'ui:alignmentView.traceUnmapped')}><InfoOutlined fontSize="small" color="warning" /></Tooltip>}
            </Button>
          </Stack>
          {row.traceY !== null && <Stack direction="row" gap={.5} style={{ position: 'absolute', top: row.top + row.traceY + 4, left: 4 }} sx={{ bgcolor: 'background.paper' }}>
            <Tooltip title={t('ove:scaleChromatogramDown')}><IconButton size="small" aria-label={t('ove:scaleChromatogramDown')}
              onClick={() => setScales(value => ({ ...value, [row.track.id]: (value[row.track.id] ?? 1) / 1.2 }))}><ExpandMore /></IconButton></Tooltip>
            <Tooltip title={t('ove:scaleChromatogramUp')}><IconButton size="small" aria-label={t('ove:scaleChromatogramUp')}
              onClick={() => setScales(value => ({ ...value, [row.track.id]: (value[row.track.id] ?? 1) * 1.2 }))}><ExpandLess /></IconButton></Tooltip>
          </Stack>}
        </Box>)}
        <Box role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('ui:alignmentView.resizeNames')} aria-valuemin={MIN_NAME_WIDTH} aria-valuemax={MAX_NAME_WIDTH} aria-valuenow={Math.round(nameWidth)}
          onPointerDown={event => { nameResize.start(event, nameWidth); }} {...nameResize.handlers}
          onDoubleClick={() => {
            const names = viewport.current?.querySelectorAll<HTMLButtonElement>('[data-alignment-name]');
            const widths = [...names ?? []].map(button => {
              const font = getComputedStyle(button);
              return metrics.textWidth(button.dataset.alignmentName ?? '', font.fontFamily, parseFloat(font.fontSize)) + 64;
            });
            updatePreferences({ nameColumnWidth: Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, Math.max(...widths))) });
          }}
          onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); updatePreferences({ nameColumnWidth: event.key === 'Home' ? MIN_NAME_WIDTH : event.key === 'End' ? MAX_NAME_WIDTH : Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, nameWidth + (event.key === 'ArrowRight' ? 10 : -10))) }); } }}
          sx={{ position: 'sticky', left: nameWidth - 3, top: 0, width: 6, height: Math.max(size.height, index.height), zIndex: 3, cursor: 'col-resize', touchAction: 'none', '&:hover, &:focus-visible': { bgcolor: 'primary.light' } }} />
        <Box sx={{ position: 'absolute', left: nameWidth + visible.startColumn * charWidth, top: 0 }}>
          <AlignmentScene index={paintedIndex} visible={visible} viewportColumns={{ startColumn: size.scrollLeft / charWidth, endColumn: Math.min(count, (size.scrollLeft + usableWidth) / charWidth) }} selection={selection} activeTrackId={activeTrackId} caretColumn={columnSelection?.focusColumn ?? null}
            differences={filtered} differenceFilter={filter} matches={visibleMatches} activeMatch={activeMatch} searchMismatchColumns={visibleMatches.flatMap(match => match.mismatchColumns)} onAnnotationSelect={onAnnotationSelect}
            display={display} vertical={{ top: size.scrollTop - TRACE_HEIGHT, bottom: size.scrollTop + size.height + TRACE_HEIGHT }}
            onTranslationSelect={(trackId, _annotation, parts) => { setActiveTrackId(trackId); navigate({ startColumn: Math.min(...parts.map(part => part.startColumn)),
              endColumn: Math.max(...parts.map(part => part.endColumn)) }); viewport.current?.focus(); }} />
        </Box>
        {onScreenRows.map(row => row.traceY !== null && row.track.trace ? <AlignmentChromatogram key={row.track.id} id={row.track.id} map={row.track.map}
          trace={row.track.trace} charWidth={charWidth} {...visible} leftOffset={nameWidth} top={row.top + row.traceY}
          showQuality={showQuality} scale={(fittedScales.get(row.track.id) ?? 1) * (scales[row.track.id] ?? 1)} /> : null)}
      </Box>
    </Box>
    <LayoutSkeleton shape="rows" visible={dimensions.pending || settledZoom.pending} />
    </Box>
    <Menu anchorEl={displayMenu} open={displayMenu !== null} onClose={() => setDisplayMenu(null)}>
      {(['features', 'parts', 'sequence', 'reverseSequence', 'axis', 'translations', 'cdsFeatureTranslations', 'chromatogram', 'dnaColors', 'labels'] as const).map(field =>
        <MenuItem key={field} role="menuitemcheckbox" aria-checked={display[field]} onClick={() => onDisplayChange?.({ [field]: !display[field] })}>
          <Checkbox checked={display[field]} tabIndex={-1} disableRipple />{t(field === 'labels' ? 'ui:alignmentView.labels' : 'ove:alignmentVisibility.' + field)}
        </MenuItem>)}
      <MenuItem role="menuitemcheckbox" aria-checked={showQuality} onClick={() => onDisplayChange?.({ showChromQualScores: !showQuality })}>
        <Checkbox checked={showQuality} tabIndex={-1} disableRipple />{t('ove:showQualityScores')}
      </MenuItem>
    </Menu>

    <Menu open={menu !== null} onClose={() => setMenu(null)} anchorReference="anchorPosition" anchorPosition={menu ? { left: menu.x, top: menu.y } : undefined}>
      <EditorCopyMenuItem onClick={() => copy('track-ungapped', menuTrack?.id)} />
      <EditorCopyMenuItem copyVariant="gapped" onClick={() => copy('track', menuTrack?.id)} />
      <MenuItem onClick={() => { void copy('all-fasta'); }}>{t('ove:copySelectionOfAllAlignmentsAsFasta')}</MenuItem>
      <MenuItem onClick={() => { void copy('track-fasta', menuTrack?.id); }}>{t('ove:copyTrackFasta', { name: menuTrack?.name })}</MenuItem>
      <MenuItem onClick={() => { setPropertyTrackId(menuTrack?.id ?? null); setMenu(null); }}>{t('ove:trackProperties')}</MenuItem>
    </Menu>
    <AlignmentProperties track={propertyTrack} selection={propertyTrack?.id === activeTrackId ? selection : null} selectionTrackName={selection ? tracks.find(track => track.id === activeTrackId)?.name : undefined} differences={propertyTrack?.differences ?? (propertyTrack?.id === tracks[0]?.id ? noDifferences : differences)}
      onClose={() => setPropertyTrackId(null)} onNavigate={navigate} />
  </Box>;
}
