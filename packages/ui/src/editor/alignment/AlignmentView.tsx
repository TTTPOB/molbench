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
import ViewStreamOutlined from '@mui/icons-material/ViewStreamOutlined';
import ZoomIn from '@mui/icons-material/ZoomIn';
import ZoomOut from '@mui/icons-material/ZoomOut';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { alignmentClipboardText, alignmentSelectionRange, layoutAlignmentRows, projectAlignmentLocation, type AlignmentAnnotationGlyph, type AlignmentColumnSelection, type AlignmentRow } from '@molbench/core/editor/alignmentLayout';
import { defaultAlignmentDisplay, defaultSequencingDisplay, type SequencingDisplaySettings } from '@molbench/core/editor/types';
import type { AlignmentTrack } from '@molbench/core/editor/alignmentTrack';
import type { AlignmentDifference } from '@molbench/core/editor/alignmentDifferences';
import type { ColumnRange } from '@molbench/core/alignmentColumns';
import { visibleSearchResults } from '@molbench/core/editor/search';
import { defaultFindState, type FindState } from '@molbench/core/editor/viewTypes';
import { defineTask, useBackgroundTask } from '../../background/index.ts';
import FindBar, { type AnnotationSearchMatch } from '../controls/FindBar.tsx';
import { useFindNavigation } from '../useFindNavigation';
import useLatestCallback from '../../hooks/useLatestCallback';
import useFontVersion from '../../hooks/useFontVersion';
import useDragCursor from '../../hooks/useDragCursor';
import { selectionPress } from '../SelectionMarks';
import { axisFocusForKey } from '@molbench/core/editor/interactions';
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
import { createAlignmentSearch, type AlignmentSearchInput, type AlignmentSearchReference } from './alignmentSearch';

export interface AlignmentViewProps {
  tracks: readonly AlignmentTrack[];
  reference?: AlignmentReference;
  differences: readonly AlignmentDifference[];
  selectedColumn?: number | null;
  kind?: 'comparison' | 'sequencing';
  display?: SequencingDisplaySettings;
  onDisplayChange?: (patch: Partial<SequencingDisplaySettings>) => void;
  renderFiles?: (renderVisibility: (name: string) => React.ReactNode, onSelectRead: (name: string) => void) => React.ReactNode;
  label: string;
  height?: number;
  onRealign?: () => Promise<unknown>;
  realigning?: boolean;
  readingMemory?: { current: AlignmentReadingState | null };
}
const createAlignmentSearchClient = defineTask(
  () => new Worker(new URL('./alignmentSearch.worker.ts', import.meta.url), { type: 'module' }),
  createAlignmentSearch,
);
const MIN_TRACE_HEIGHT = 56, MAX_TRACE_HEIGHT = 480;
const MIN_NAME_WIDTH = 96, MAX_NAME_WIDTH = 420;
const TRACK_NAME_MIN_HEIGHT = 24;
const noDifferences: readonly AlignmentDifference[] = [];
const noHiddenTracks: readonly string[] = [];
const comparisonDisplay = Object.freeze({ ...defaultAlignmentDisplay, showChromQualScores: true });
const differenceTypes = ['all', 'mismatch', 'ambiguous', 'insertion', 'deletion', 'gap'] as const;
const differenceLabels = { all: 'ove:all', mismatch: 'ove:mismatches', ambiguous: 'ove:ambiguous', insertion: 'ove:insertions', deletion: 'ove:deletions', gap: 'ove:gaps' } as const;
type DifferenceFilter = keyof typeof differenceLabels;
type CopyFormat = Parameters<typeof alignmentClipboardText>[2];
type ViewSelection = AlignmentColumnSelection & { differenceKey?: string };
export interface AlignmentReadingState {
  overviewOpen: boolean;
  dots: boolean;
  collapsed: ReadonlySet<string>;
  traceHeights: ReadonlyMap<string, number>;
  zoom: number;
  leftColumn: number;
  scrollTop: number;
  columnSelection: ViewSelection | null;
  activeTrackId: string;
  filter: DifferenceFilter;
  find: FindState;
}
const differenceKey = (item: AlignmentDifference) => item.type + ':' + item.startColumn + ':' + item.endColumn;

const differenceRowVisible = (frame: { top: number; pinned: number; height: number }, scrollTop: number) =>
  frame.top >= scrollTop + frame.pinned && frame.top + 24 <= scrollTop + frame.height;
const differenceVisible = (frame: Parameters<typeof differenceRowVisible>[0] & { left: number; right: number; width: number },
  { scrollTop, scrollLeft }: { scrollTop: number; scrollLeft: number }) =>
  differenceRowVisible(frame, scrollTop) && frame.right > scrollLeft && frame.left < scrollLeft + frame.width;

/** Local, read-only viewport state. The host never creates a document, draft, Redux editor or fake DNA. */
export default function AlignmentView({ tracks, reference: referenceSource, differences, selectedColumn = null, kind = 'comparison', display: suppliedDisplay, onDisplayChange, renderFiles, label, height = 290, onRealign, realigning = false, readingMemory }: AlignmentViewProps) {
  const { t } = useTranslation();
  const cursor = useDragCursor();
  const sequencing = kind === 'sequencing';
  const [initialReading] = useState(() => readingMemory?.current ?? null);
  const pendingReading = useRef(initialReading);
  const [overviewOpen, setOverviewOpen] = useState(initialReading?.overviewOpen ?? true), [dots, setDots] = useState(initialReading?.dots ?? false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => initialReading?.collapsed ?? new Set());
  const [traceHeights, setTraceHeights] = useState<ReadonlyMap<string, number>>(() => initialReading?.traceHeights ?? new Map());
  const resizeTrace = (id: string, height: number) => {
    const next = Math.max(MIN_TRACE_HEIGHT, Math.min(MAX_TRACE_HEIGHT, Math.round(height)));
    setTraceHeights(previous => previous.get(id) === next ? previous : new Map(previous).set(id, next));
  };
  const traceResize = useResizeDrag<{ id: string; height: number }>({
    axis: 'y',
    move: (dy, start) => resizeTrace(start.id, start.height + dy),
    end: (_dy, start, cancelled) => { if (cancelled) resizeTrace(start.id, start.height); },
  });
  const [localDisplay, setLocalDisplay] = useState(sequencing ? defaultSequencingDisplay : comparisonDisplay);
  const display = suppliedDisplay ?? localDisplay;
  const showQuality = display.showChromQualScores;
  const hiddenTrackIds = display.hiddenTrackIds ?? noHiddenTracks;
  const nameWidth = Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, display.nameColumnWidth ?? (sequencing ? 184 : 132)));
  const updatePreferences = (patch: Partial<SequencingDisplaySettings>) => {
    if (onDisplayChange) onDisplayChange(patch);
    else setLocalDisplay(value => ({ ...value, ...patch }));
  };
  const visibleTrackIds: ReadonlySet<string> = useMemo(() => new Set(tracks.filter((track, index) => index === 0 || !hiddenTrackIds.includes(track.id)).map(track => track.id)), [tracks, hiddenTrackIds]);
  const visibleTracks = useMemo(() => tracks.filter(track => visibleTrackIds.has(track.id)), [tracks, visibleTrackIds]);
  const [jumpCoordinate, setJumpCoordinate] = useState('');
  const nameResize = useResizeDrag<number>({
    move: (dx, start) => updatePreferences({ nameColumnWidth: Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, start + dx)) }),
    end: (_dx, start, cancelled) => { if (cancelled) updatePreferences({ nameColumnWidth: start }); },
  });
  const [displayMenu, setDisplayMenu] = useState<HTMLElement | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const dimensions = useSettledSize(viewport);
  const [scroll, setScroll] = useState({ scrollLeft: 0, scrollTop: 0 });
  const size = { ...dimensions, ...scroll };

  const [zoom, setZoom] = useState(initialReading?.zoom ?? 10), fontVersion = useFontVersion();
  const settledZoom = useSettledLayoutValue(zoom, viewport);

  const [columnSelection, setColumnSelection] = useState<ViewSelection | null>(initialReading?.columnSelection ?? null);
  const [activeTrackId, setActiveTrackId] = useState(initialReading?.activeTrackId ?? tracks[0]?.id ?? '');
  const [filter, setFilter] = useState<DifferenceFilter>(initialReading?.filter ?? 'all');
  const [find, setFind] = useState(initialReading?.find ?? defaultFindState);
  const writeFind = useCallback((patch: Partial<FindState>) => setFind(state => ({ ...state, ...patch })), []);
  const [propertyTrackId, setPropertyTrackId] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; trackId: string } | null>(null), [copyError, setCopyError] = useState(''), [copied, setCopied] = useState(false);
  const drag = useRef<{ pointerId: number; anchorColumn: number; offset: number; clientX: number; before: ViewSelection | null } | null>(null);
  const dragFrame = useRef<number | null>(null);
  const count = tracks[0]?.map.aligned.length ?? 0, usableWidth = Math.max(1, size.width - nameWidth);
  const fitWidth = Math.min(MAIN_CHAR_WIDTH, usableWidth / Math.max(1, count));
  const charWidth = fitWidth * Math.pow(MAIN_CHAR_WIDTH / fitWidth, settledZoom.value / 10);
  const metrics = useMemo(() => createRowMetrics(MAIN_ROW_FONT_SIZE, charWidth, fontVersion), [charWidth, fontVersion]);
  const index = useMemo(() => layoutAlignmentRows(tracks, metrics, display, TRACE_HEIGHT, collapsed, traceHeights),
    [tracks, metrics, display, collapsed, traceHeights]);
  const fittedScales = useMemo(() => new Map(tracks.map(track => [track.id, fittedChromatogramScale(track.trace)])), [tracks]);
  const onScreenRows = index.rows.filter(row => row.top < size.scrollTop + size.height + TRACE_HEIGHT && row.top + row.height > size.scrollTop - TRACE_HEIGHT);
  const selection = alignmentSelectionRange(columnSelection);
  const selectedColumnIndex = selection?.startColumn ?? columnSelection?.focusColumn;
  const columnLabel = selection && selection.endColumn - selection.startColumn > 1
    ? t('ui:alignmentView.selectedColumns', { start: selection.startColumn + 1, end: selection.endColumn, length: selection.endColumn - selection.startColumn })
    : selectedColumnIndex === count ? t('ui:alignmentView.afterColumn', { column: count })
    : selectedColumnIndex != null && selectedColumnIndex < count ? t('ui:alignmentView.column', { column: selectedColumnIndex + 1 }) : '';
  useEffect(() => { setCopied(false); }, [columnSelection, tracks]);
  const differenceTargets = useMemo(() => {
    const perRead = tracks.some(track => track.differences !== undefined);
    const targets = new Map<string, { item: AlignmentDifference; trackId: string }>();
    for (const track of tracks.slice(1)) if (visibleTrackIds.has(track.id)) {
      for (const item of (perRead ? track.differences ?? noDifferences : differences)) {
        const key = differenceKey(item);
        if (!targets.has(key)) targets.set(key, { item, trackId: track.id });
      }
    }
    return [...targets.values()].sort((a, b) => a.item.startColumn - b.item.startColumn || a.item.endColumn - b.item.endColumn);
  }, [tracks, differences, visibleTrackIds]);
  const visibleDifferences = useMemo(() => differenceTargets.map(({ item }) => item), [differenceTargets]);
  const filteredTargets = useMemo(() => filter === 'all' ? differenceTargets : differenceTargets.filter(({ item }) => item.type === filter), [differenceTargets, filter]);
  const filtered = useMemo(() => filteredTargets.map(({ item }) => item), [filteredTargets]);
  const paintedIndex = useMemo(() => ({ ...index, rows: index.rows.filter(row => !row.hidden) }), [index]);
  const referenceRow = index.rows[0];
  // Leave enough room to compare the reference with a read's character band even in a short pane.
  const pinnedHeight = sequencing && referenceRow && referenceRow.traceHeight === null && index.height > size.height && referenceRow.height + 48 <= size.height ? referenceRow.height : 0;
  const referenceIndex = useMemo(() => referenceRow ? { ...index, rows: [referenceRow], height: referenceRow.height } : null, [index, referenceRow]);
  const selectedDifferenceKey = columnSelection?.differenceKey;
  const currentDifference = selectedDifferenceKey
    ? filtered.findIndex(item => differenceKey(item) === selectedDifferenceKey)
    : filtered.findIndex(item => selectedColumnIndex != null && selectedColumnIndex >= item.startColumn && selectedColumnIndex < item.endColumn);
  const reference = tracks[0];
  const { sequence, annotations, translations } = reference ?? {};
  const aligned = reference?.map.aligned;
  const searchReference = useMemo<AlignmentSearchReference | undefined>(() => sequence !== undefined && aligned !== undefined && annotations
    ? { sequence, aligned, annotations, translationAnnotations: translations?.map(item => item.annotation) } : undefined,
  [sequence, aligned, annotations, translations]);
  const { isOpen, searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed, highlightAll, matchNumber } = find;
  const searchInput = useMemo<AlignmentSearchInput | null>(() => isOpen && searchReference && searchText.trim()
    ? { reference: searchReference, query: { searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed } } : null,
  [isOpen, searchReference, searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed]);
  const search = useBackgroundTask(createAlignmentSearchClient, searchInput);
  const matches = search.phase === 'ready' ? search.value.hits : undefined;
  const visibleMatches = useMemo(() => visibleSearchResults(matches ?? [], { isOpen, highlightAll, matchNumber }),
    [matches, isOpen, highlightAll, matchNumber]);
  const searchMismatchColumns = useMemo(() => visibleMatches.flatMap(match => match.mismatchColumns), [visibleMatches]);
  const activeMatch = isOpen ? matches?.[matchNumber] ?? null : null;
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
  const revealRow = useLatestCallback((row: AlignmentRow | undefined) => {
    const element = viewport.current;
    if (!element || !row || row.hidden || (pinnedHeight && row === referenceRow)) return;
    const available = element.clientHeight - pinnedHeight;
    const wholeRowFits = row.height <= available;
    const top = row.top + (wholeRowFits ? 0 : row.sequenceY - 12);
    const bottom = wholeRowFits ? row.top + row.height : top + 24;
    if (top < element.scrollTop + pinnedHeight) element.scrollTop = top - pinnedHeight;
    else if (bottom > element.scrollTop + element.clientHeight) element.scrollTop = bottom - element.clientHeight;
    measure();
  });
  const navigate = useLatestCallback((range: ColumnRange, trackId: string = activeTrackId, difference?: AlignmentDifference) => {
    setColumnSelection({ anchorColumn: range.startColumn, focusColumn: range.endColumn, differenceKey: difference && differenceKey(difference) });
    if (!difference || sequencing) setActiveTrackId(trackId);
    scrollToColumn(Math.min(range.startColumn, (range.startColumn + range.endColumn) / 2 - usableWidth / charWidth / 2));
    revealRow(index.rows.find(row => row.track.id === trackId));
  });
  const target = selectedDifferenceKey ? filteredTargets[currentDifference] : undefined;
  const targetRow = target?.trackId === activeTrackId ? index.rows.find(row => row.track.id === activeTrackId) : undefined;
  const differenceViewport = selectedDifferenceKey && target && targetRow && !targetRow.hidden && size.height ? {
    key: selectedDifferenceKey, trackId: activeTrackId, height: size.height, pinned: pinnedHeight,
    top: targetRow.top + targetRow.sequenceY - 12, left: target.item.startColumn * charWidth,
    right: target.item.endColumn * charWidth, width: usableWidth,
  } : null;
  const previousDifferenceViewport = useRef<typeof differenceViewport>(null);
  const returnToDifference = sequencing && target && differenceViewport && !differenceVisible(differenceViewport, size) ? target : undefined;
  useLayoutEffect(() => {
    const element = viewport.current;
    const previous = previousDifferenceViewport.current;
    const current = element && !pendingReading.current ? differenceViewport : null;
    previousDifferenceViewport.current = current;
    // A layout contraction can cut off the active read, but free scrolling must not pull it back.
    if (!element || !current || !previous || previous.key !== current.key || previous.trackId !== current.trackId ||
        (current.height >= previous.height && current.pinned <= previous.pinned)) return;
    if (differenceVisible(previous, element) && !differenceRowVisible(current, element.scrollTop)) revealRow(targetRow);
  });
  const previousScale = useRef({ charWidth, usableWidth, zoom: settledZoom.value });
  const restoreZoomAnchor = useLatestCallback((previous: typeof previousScale.current) => {
    const element = viewport.current;
    if (!element) return;
    const focus = columnSelection?.focusColumn;
    const focusX = focus === undefined ? null : focus * previous.charWidth;
    const focusOnScreen = focusX !== null && focusX >= element.scrollLeft && focusX <= element.scrollLeft + previous.usableWidth;
    const anchor = focus !== undefined && (previous.zoom !== settledZoom.value || focusOnScreen)
      ? focus : (element.scrollLeft + previous.usableWidth / 2) / previous.charWidth;
    scrollToColumn(anchor - usableWidth / charWidth / 2);
  });
  useLayoutEffect(() => {
    if (pendingReading.current) return;
    const previous = previousScale.current;
    previousScale.current = { charWidth, usableWidth, zoom: settledZoom.value };
    if (previous.charWidth !== charWidth) restoreZoomAnchor(previous);
  }, [charWidth, usableWidth, settledZoom.value, restoreZoomAnchor]);
  const previousTracks = useRef(tracks);
  useLayoutEffect(() => {
    // Reference remapping preserves the saved sequencing columns and their reading position.
    if (previousTracks.current === tracks) return;
    previousTracks.current = tracks;
    if (sequencing) return;
    setColumnSelection(null);
    setActiveTrackId(current => tracks.some(track => track.id === current) ? current : tracks[0]?.id ?? '');
    scrollToColumn(0);
  }, [sequencing, tracks, scrollToColumn]);
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!readingMemory || !element || !size.width || !size.height) return;
    const pending = pendingReading.current;
    if (pending) {
      element.scrollLeft = pending.leftColumn * charWidth;
      element.scrollTop = pending.scrollTop;
      previousScale.current = { charWidth, usableWidth, zoom: settledZoom.value };
      pendingReading.current = null;
      measure();
    }
    readingMemory.current = {
      overviewOpen, dots, collapsed, traceHeights, zoom, leftColumn: element.scrollLeft / charWidth,
      scrollTop: element.scrollTop, columnSelection, activeTrackId, filter, find: { ...find, focusInput: false },
    };
  });
  useLayoutEffect(() => {
    if (selectedColumn !== null) navigate({ startColumn: selectedColumn, endColumn: selectedColumn }, reference?.id);
  }, [selectedColumn, navigate, reference?.id]);
  // Restoring an open search must not replace the user's later selection or camera.
  const restoredSearchInput = useRef(initialReading ? searchInput : null);
  const reading = useMemo(() => ({ columnSelection, activeTrackId, left: scroll.scrollLeft, top: scroll.scrollTop }),
    [columnSelection, activeTrackId, scroll.scrollLeft, scroll.scrollTop]);
  const selectSearchMatch = useCallback((hit: ColumnRange) => navigate(hit, reference?.id), [navigate, reference?.id]);
  const { matchesTotal, ...searchNavigation } = useFindNavigation({ find, search, scope: sequencing ? readingMemory : searchReference, write: writeFind,
    select: selectSearchMatch, selectOnRefresh: !sequencing && searchInput !== restoredSearchInput.current, reading });
  const toggleTrack = (track: AlignmentTrack, checked: boolean) => {
    updatePreferences({ hiddenTrackIds: checked ? hiddenTrackIds.filter(id => id !== track.id) : [...hiddenTrackIds, track.id] });
    if (!checked && activeTrackId === track.id) setActiveTrackId(reference?.id ?? '');
  };
  const visibility = (track: AlignmentTrack) => {
    const checked = visibleTrackIds.has(track.id);
    const title = t(checked ? 'ui:alignmentView.hideRead' : 'ui:alignmentView.showRead', { name: track.name });
    return <Tooltip title={title}><Checkbox size="small" checked={checked} inputProps={{ 'aria-label': title }}
      sx={{ p: .5 }} onChange={(_, value) => toggleTrack(track, value)} /></Tooltip>;
  };
  const readsByName = useMemo(() => new Map(tracks.slice(1).map(track => [track.name, track])), [tracks]);
  const [readToReveal, setReadToReveal] = useState<string | null>(null);
  useLayoutEffect(() => {
    if (!readToReveal) return;
    const row = index.rows.find(item => item.track.id === readToReveal);
    if (!row || row.hidden) return;
    setReadToReveal(null);
    revealRow(row);
  }, [readToReveal, index, revealRow]);
  const viewRead = (track: AlignmentTrack) => {
    if (!visibleTrackIds.has(track.id)) {
      setReadToReveal(track.id);
      toggleTrack(track, true);
    }
    const column = track.map.coverage?.startColumn ?? 0;
    navigate({ startColumn: column, endColumn: column }, track.id);
  };
  const pointColumn = useLatestCallback((clientX: number, offset: number = 0) => {
    const element = viewport.current;
    if (!element) return 0;
    const raw = (clientX - element.getBoundingClientRect().left + element.scrollLeft - nameWidth) / charWidth;
    return Math.max(0, Math.min(count, Math.round(raw) + offset));
  });
  const extendDrag = useLatestCallback((scroll = true) => {
    const current = drag.current, element = viewport.current;
    if (!current || !element) return false;
    const previousLeft = element.scrollLeft;
    const box = element.getBoundingClientRect();
    const speed = current.clientX > box.right - 20 ? Math.min(24, current.clientX - box.right + 20)
      : current.clientX < box.left + nameWidth + 20 ? -Math.min(24, box.left + nameWidth + 20 - current.clientX) : 0;
    if (scroll && speed) { element.scrollLeft += speed; measure(); }
    const focusColumn = pointColumn(current.clientX, current.offset);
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
    event.preventDefault(); viewport.current?.focus(); clearHover();
    const column = pointColumn(event.clientX);
    const { handle, anchor: anchorColumn, offset } = selectionPress(event, column,
      selection ? { start: selection.startColumn, end: selection.endColumn } : undefined,
      () => columnSelection?.anchorColumn ?? column);
    drag.current = { pointerId: event.pointerId, anchorColumn, offset, clientX: event.clientX, before: columnSelection };
    const element = event.currentTarget;
    cursor.lock(element, getComputedStyle(handle ? event.target as Element : element).cursor, cancelled => {
      const current = drag.current;
      drag.current = null;
      // Escape restores the selection held before the press and ignores later moves.
      if (cancelled && current) { setColumnSelection(current.before); setActiveTrackId(activeTrackId); element.releasePointerCapture(current.pointerId); }
    });
    setColumnSelection({ anchorColumn, focusColumn: column + offset });
    const trackId = event.target instanceof Element ? event.target.closest('[data-alignment-track]')?.getAttribute('data-alignment-track') : null;
    if (trackId) setActiveTrackId(trackId);
    element.setPointerCapture(event.pointerId);
  };
  const hoverLine = useRef<HTMLDivElement>(null);
  const clearHover = () => { if (hoverLine.current) hoverLine.current.hidden = true; };
  const pointerMove: React.PointerEventHandler<HTMLDivElement> = event => {
    const line = hoverLine.current;
    if (line && !drag.current && event.pointerType === 'mouse') {
      const element = event.currentTarget;
      const x = event.clientX - element.getBoundingClientRect().left - nameWidth;
      const column = Math.floor((x + element.scrollLeft) / charWidth);
      line.hidden = x < 0 || column >= count;
      line.style.left = (nameWidth + (column + .5) * charWidth) + 'px';
    }
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current.clientX = event.clientX; if (extendDrag()) scheduleDrag();
  };
  const pointerUp: React.PointerEventHandler<HTMLDivElement> = event => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current.clientX = event.clientX; extendDrag(false); drag.current = null; cursor.release();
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
  const openSearch = () => writeFind({ isOpen: true, focusInput: true });
  const closeSearch = () => { writeFind({ isOpen: false }); viewport.current?.focus(); };
  const onAnnotationSelect = (trackId: string, glyph: AlignmentAnnotationGlyph) => {
    navigate({ startColumn: Math.min(...glyph.parts.map(part => part.startColumn)), endColumn: Math.max(...glyph.parts.map(part => part.endColumn)) }, trackId);
    viewport.current?.focus();
  };
  const annotationSearch = (match: AnnotationSearchMatch) => {
    if (!reference || !match.annotation.location) return;
    const ranges = projectAlignmentLocation(reference, match.annotation.location);
    if (ranges.length) navigate({ startColumn: Math.min(...ranges.map(range => range.startColumn)), endColumn: Math.max(...ranges.map(range => range.endColumn)) }, reference.id);
  };
  const navigateDifference = (step: number) => {
    const next = currentDifference < 0 ? step > 0 ? 0 : filtered.length - 1 : currentDifference + step;
    const target = filteredTargets[next];
    if (target) navigate(target.item, target.trackId, target.item);
  };
  const renderTrackRail = (row: AlignmentRow, rowIndex: number) => {
    const { track, hidden, traceHeight } = row, active = track.id === activeTrackId, read = sequencing && rowIndex > 0;
    const foldable = read && !hidden && track.trace && display.chromatogram;
    const folded = collapsed.has(track.id);
    const traceTop = row.top + row.headerHeight;
    const readingTop = size.scrollTop + pinnedHeight;
    const fragmentLabelHeight = 20;
    // The name text is centered in the header, above the start of the trace.
    const nameBottom = row.top + (row.headerHeight + TRACK_NAME_MIN_HEIGHT) / 2;
    const fragmentTop = Math.max(readingTop, traceTop);
    const showFragmentName = read && pinnedHeight > 0 && traceHeight !== null &&
      readingTop >= nameBottom && fragmentTop + fragmentLabelHeight <= traceTop + traceHeight;
    const foldTitle = t(folded ? 'ui:alignmentView.expand' : 'ui:alignmentView.collapse', { name: track.name });
    return <Box key={track.id} sx={{ position: 'sticky', left: 0, width: size.width, height: 0, zIndex: 2, cursor: 'default' }}
      onPointerDown={event => event.stopPropagation()}>
      <Box sx={{ position: 'absolute', top: row.top, height: row.height, width: nameWidth, bgcolor: active ? '#f5faff' : 'background.paper',
        borderRight: 1, borderBottom: 1, borderColor: 'divider', boxShadow: active ? 'inset 3px 0 #1769aa' : undefined, boxSizing: 'border-box' }} />
      <Stack direction="row" alignItems="center" sx={{ position: 'absolute', top: row.top, height: row.headerHeight,
        px: .75, width: nameWidth, boxSizing: 'border-box' }}>
        {rowIndex > 0 && visibility(track)}
        <Button data-alignment-name={track.name} data-testid={'alignment-track-name-' + track.id} size="small" aria-current={active ? 'true' : undefined}
          aria-label={read ? t('ui:view_sequencing_read', { file: track.name }) : track.name}
          onClick={() => { if (read) viewRead(track); else { setActiveTrackId(track.id); setPropertyTrackId(track.id); } }}
          sx={{ flex: 1, minWidth: 0, minHeight: TRACK_NAME_MIN_HEIGHT, p: .5, justifyContent: 'flex-start', fontWeight: 600,
            color: hidden ? 'text.secondary' : active ? 'primary.main' : 'text.primary' }}>
          <Box component="span" data-name-label sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }} title={track.name}>{track.name}</Box>
          {track.traceUnavailable && <Tooltip title={t(track.traceUnavailable === 'ambiguous' ? 'ui:alignmentView.traceAmbiguous' : 'ui:alignmentView.traceUnmapped')}><InfoOutlined fontSize="small" color="warning" /></Tooltip>}
        </Button>
        {foldable && <Tooltip title={foldTitle}><IconButton size="small" color="primary" aria-label={foldTitle} aria-expanded={!folded}
          onClick={() => setCollapsed(previous => {
            const next = new Set(previous);
            if (next.has(track.id)) next.delete(track.id); else next.add(track.id);
            return next;
          })}>{folded ? <ExpandMore /> : <ExpandLess />}</IconButton></Tooltip>}
      </Stack>
      {traceHeight !== null && <>
        {showFragmentName ? <Typography variant="caption" noWrap title={track.name} style={{ top: fragmentTop }}
          sx={{ position: 'absolute', left: 14, width: nameWidth - 28, lineHeight: `${fragmentLabelHeight}px`,
            fontWeight: 600, color: active ? 'primary.main' : 'text.primary', pointerEvents: 'none' }}>
          {track.name}
        </Typography> : <Typography variant="caption" color="text.secondary" sx={{ position: 'absolute', top: traceTop, left: 14 }}>
          {t('ui:alignmentView.length', { length: track.sequence.length })}
        </Typography>}
        <Box role="separator" tabIndex={0} aria-orientation="horizontal" aria-label={t('ui:alignmentView.resizeTrace', { name: track.name })}
          title={t('ui:alignmentView.resizeTrace', { name: track.name })} aria-valuemin={MIN_TRACE_HEIGHT} aria-valuemax={MAX_TRACE_HEIGHT} aria-valuenow={traceHeight}
          onPointerDown={event => traceResize.start(event, { id: track.id, height: traceHeight })} {...traceResize.handlers}
          onKeyDown={event => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault(); event.stopPropagation();
            resizeTrace(track.id, event.key === 'Home' ? MIN_TRACE_HEIGHT : event.key === 'End' ? MAX_TRACE_HEIGHT : traceHeight + (event.key === 'ArrowDown' ? 10 : -10));
          }}
          sx={{ position: 'absolute', top: row.top + row.headerHeight + traceHeight, left: nameWidth, right: 0, height: 12,
            display: 'grid', placeItems: 'center', cursor: 'row-resize', touchAction: 'none', color: 'text.secondary',
            borderBottom: 1, borderColor: 'divider', boxSizing: 'border-box',
            '&::after': { content: '""', width: 36, height: 3, borderRadius: 2, bgcolor: 'currentColor' },
            '&:hover, &:focus-visible, &:active': { bgcolor: 'action.hover', color: 'primary.main', borderColor: 'primary.main' } }} />
      </>}
    </Box>;
  };
  const renderScene = (sceneIndex: typeof index, vertical: { top: number; bottom: number }, pinned = false) =>
    <Box sx={{ position: 'absolute', left: nameWidth + visible.startColumn * charWidth, top: 0 }}>
      <AlignmentScene dots={dots} index={sceneIndex} pinned={pinned} differenceSelected={sequencing && Boolean(selectedDifferenceKey)} visible={visible} viewportColumns={{ startColumn: size.scrollLeft / charWidth, endColumn: Math.min(count, (size.scrollLeft + usableWidth) / charWidth) }} selection={selection} activeTrackId={activeTrackId} caretColumn={columnSelection?.focusColumn ?? null}
        differences={filtered} differenceFilter={filter} matches={visibleMatches} activeMatch={activeMatch} searchMismatchColumns={searchMismatchColumns} onAnnotationSelect={onAnnotationSelect}
        display={display} vertical={vertical}
        onTranslationSelect={(trackId, _annotation, parts) => { navigate({ startColumn: Math.min(...parts.map(part => part.startColumn)),
          endColumn: Math.max(...parts.map(part => part.endColumn)) }, trackId); viewport.current?.focus(); }} />
    </Box>;
  return <Box aria-label={label} data-testid="owned-alignment-view" sx={{ height, boxSizing: 'border-box', minWidth: 0, display: 'flex', flexDirection: 'column', border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}
    onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); event.stopPropagation(); openSearch(); return; }
      if (event.target instanceof Element && event.target.closest('input,textarea,select,[role="combobox"],[contenteditable="true"]')) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { event.preventDefault(); event.stopPropagation(); setColumnSelection({ anchorColumn: 0, focusColumn: count }); return; }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeSearch(); setColumnSelection(null); return; }
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault(); event.stopPropagation();
        const reads = index.rows.filter(row => !row.hidden);
        const current = reads.findIndex(row => row.track.id === activeTrackId);
        const next = current < 0 ? (event.key === 'ArrowDown' ? 0 : reads.length - 1) : Math.max(0, Math.min(reads.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1)));
        const row = reads[next];
        if (!row) return;
        setActiveTrackId(row.track.id);
        revealRow(row);
        return;
      }
      const current = columnSelection?.focusColumn ?? 0;
      const column = axisFocusForKey(event.key, event.shiftKey, {
        start: selection?.startColumn ?? current, end: selection?.endColumn ?? current,
        activeEnd: current === selection?.startColumn ? 'start' : 'end',
      }, { length: count, circular: false });
      if (column === null) return;
      event.preventDefault(); event.stopPropagation();
      setColumnSelection({ anchorColumn: event.shiftKey ? columnSelection?.anchorColumn ?? current : column, focusColumn: column });
      if (column * charWidth < size.scrollLeft || column * charWidth >= size.scrollLeft + usableWidth) scrollToColumn(column - usableWidth / charWidth / 2);
    }}>
    <Stack direction="row" alignItems="center" flexWrap="wrap" gap={.5} sx={{ px: 1, py: .5, flexShrink: 0, borderBottom: 1, borderColor: 'divider',
      '& .MuiIconButton-root': { p: .625, color: 'primary.main', '&.Mui-disabled': { color: 'action.disabled' } },
      '& .MuiOutlinedInput-root': { height: 30, minHeight: 30, fontSize: 13 }, '& .MuiButton-root': { whiteSpace: 'nowrap', px: 1 } }}>
      <Stack direction="row" alignItems="center">
        <TextField data-testid="alignment-difference-filter" select size="small" value={filter}
          SelectProps={{ inputProps: { 'aria-label': t('ove:filterDifferenceType') }, renderValue: () => filter === 'all' ? t('ui:alignmentView.allDifferences') : t(differenceLabels[filter]) }}
          sx={{ '& fieldset': { border: 0 }, '& .MuiSelect-select': { pl: .5 } }} onChange={event => {
            const value = event.target.value;
            if (value === 'all' || value === 'mismatch' || value === 'ambiguous' || value === 'insertion' || value === 'deletion' || value === 'gap') setFilter(value);
          }}>{differenceTypes.filter(type => !sequencing || type !== 'ambiguous').map(type => <MenuItem key={type} value={type}>{t(differenceLabels[type])} ({type === 'all' ? visibleDifferences.length : visibleDifferences.filter(item => item.type === type).length})</MenuItem>)}</TextField>
        <Tooltip title={t('ove:previousDifference')}><span><IconButton size="small" aria-label={t('ove:previousDifference')} disabled={!filtered.length || currentDifference === 0} onClick={() => navigateDifference(-1)}><ChevronLeft /></IconButton></span></Tooltip>
        <Typography variant="caption" sx={{ minWidth: 40, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{currentDifference < 0 ? '–' : currentDifference + 1} / {filtered.length}</Typography>
        <Tooltip title={t('ove:nextDifference')}><span><IconButton size="small" aria-label={t('ove:nextDifference')} disabled={!filtered.length || currentDifference === filtered.length - 1} onClick={() => navigateDifference(1)}><ChevronRight /></IconButton></span></Tooltip>
      </Stack>
      <Box component="form" sx={{ display: 'flex', alignItems: 'center' }} onSubmit={event => {
        event.preventDefault();
        const coordinate = Number(jumpCoordinate);
        if (!reference || !Number.isInteger(coordinate) || coordinate < 1 || coordinate > reference.sequence.length) return;
        const part = projectAlignmentLocation(reference, { operator: 'join', parts: [{ span: { start: coordinate - 1, end: coordinate }, strand: 0 }] })[0];
        if (part) { navigate(part, reference.id); viewport.current?.focus(); }
      }}>
        <TextField size="small" type="number" placeholder={t('ui:alignmentView.position')} value={jumpCoordinate} onChange={event => setJumpCoordinate(event.target.value)}
          inputProps={{ 'aria-label': t('ui:alignmentView.jumpCoordinate'), min: 1, max: reference?.sequence.length, step: 1 }} sx={{ width: 99 }} />
        <Button type="submit">{t('ui:alignmentView.go')}</Button>
      </Box>
      <Tooltip title={t('ove:search')}><IconButton aria-label={t('ove:search')} onClick={openSearch}><Search /></IconButton></Tooltip>
      <Tooltip title={t('ove:copySelectionOfAllAlignmentsAsFasta')}><IconButton size="small" aria-label={t('ove:copySelectionOfAllAlignmentsAsFasta')} onClick={event => {
        const box = event.currentTarget.getBoundingClientRect(); setMenu({ x: box.left, y: box.bottom, trackId: activeTrackId });
      }}><ContentCopy /></IconButton></Tooltip>
      {copied && <Typography role="status" variant="caption">{t('ove:selectionCopied')}</Typography>}
      <Tooltip title={t('ove:trackProperties')}><IconButton size="small" aria-label={t('ove:trackProperties')} onClick={() => setPropertyTrackId(activeTrackId)}><Tune /></IconButton></Tooltip>
      <Box sx={{ flex: 1 }} />
      <Stack direction="row" alignItems="center">
        <Tooltip title={t('ove:zoomOut')}><span><IconButton size="small" aria-label={t('ove:zoomOut')} disabled={zoom <= 0} onClick={() => setZoom(value => Math.max(0, value - 1))}><ZoomOut /></IconButton></span></Tooltip>
        <Slider aria-label={t('ove:adjustZoomLevel')} value={zoom} min={0} max={10} step={.1} sx={{ width: 66, mx: 1 }} onChange={(_, value) => setZoom(Array.isArray(value) ? value[0] : value)} />
        <Tooltip title={t('ove:zoomIn')}><span><IconButton size="small" aria-label={t('ove:zoomIn')} disabled={zoom >= 10} onClick={() => setZoom(value => Math.min(10, value + 1))}><ZoomIn /></IconButton></span></Tooltip>
        <Button aria-label={t('ui:alignmentView.resetZoom')} onClick={() => setZoom(10)} sx={{ minWidth: 48 }}>{Math.round(charWidth / MAIN_CHAR_WIDTH * 100)}%</Button>
      </Stack>
      {sequencing && <>
        <Button startIcon={<ViewStreamOutlined />} aria-pressed={overviewOpen} onClick={() => setOverviewOpen(value => !value)}
          sx={{ bgcolor: overviewOpen ? 'action.selected' : undefined }}>{t('ui:alignmentView.map')}</Button>
        <Button startIcon={<Visibility />} aria-label={t('ove:visibilityOptions')} onClick={event => setDisplayMenu(event.currentTarget)}>{t('ui:alignmentView.display')}</Button>
        {renderFiles?.(name => { const track = readsByName.get(name); return track && visibility(track); }, name => { const track = readsByName.get(name); if (track) viewRead(track); })}
      </>}
    </Stack>
    {isOpen && <Box sx={{ minHeight: 0, overflow: 'auto', flex: '0 1 auto' }}><FindBar {...searchNavigation} state={{ ...find, matchesTotal }}
      preserveWhitespace sequenceSearch={search} onClose={closeSearch} onFocusConsumed={() => writeFind({ focusInput: false })}
      annotationMatches={search.phase === 'ready' ? search.value.annotationMatches : undefined}
      context={reference ? { length: reference.sequence.length, circular: reference.circular } : undefined} onAnnotationSelect={annotationSearch} /></Box>}
    {kind === 'sequencing' && reference?.sourceStatus && reference.sourceStatus !== 'mapped' && <Alert severity="warning" action={reference.sourceStatus === 'stale' && onRealign
      ? <Button variant="text" color="primary" disabled={realigning} onClick={onRealign}>{t('ui:alignmentView.realign')}</Button> : undefined}>
      {t(reference.sourceStatus === 'ambiguous' ? 'ui:alignmentView.sourceAmbiguous' : 'ui:alignmentView.staleReference')}</Alert>}
    {copyError && <Alert severity="error" onClose={() => setCopyError('')}>{copyError}</Alert>}
    {overviewOpen && reference && size.width > 0 && <Stack direction="row" sx={{ flex: 'none', maxHeight: sequencing ? '32%' : undefined,
      overflowY: 'auto', bgcolor: 'background.default', borderBottom: 1, borderColor: 'divider' }}>
      {sequencing && <Stack justifyContent="center" sx={{ width: nameWidth, flex: 'none', px: 1.5, py: .5, boxSizing: 'border-box', borderRight: 1, borderColor: 'divider' }}>
        <Typography variant="body2" fontWeight={600}>{t('ui:alignmentView.overview')}</Typography>
        <Typography variant="caption" color="text.secondary">{t('ui:alignmentView.length', { length: reference.sequence.length })}</Typography>
      </Stack>}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <AlignmentOverview showHeading={!sequencing} reference={referenceSource} referenceTrack={reference} visibleTracks={visibleTracks}
          width={sequencing ? usableWidth : size.width} viewport={{ startColumn: size.scrollLeft / charWidth, endColumn: Math.min(count, (size.scrollLeft + usableWidth) / charWidth) }}
          onNavigate={column => scrollToColumn(column - usableWidth / charWidth / 2)} />
      </Box>
    </Stack>}
    <Box sx={{ position: 'relative', flex: 1, minHeight: 70 }}>
    <Box ref={viewport} data-testid="alignment-viewport" tabIndex={0} onCopy={clipboard.onCopy} aria-label={t('ui:alignmentView.viewport')}
      onPointerLeave={clearHover} onScroll={() => { clearHover(); measure(); }}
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
        {pinnedHeight > 0 && referenceIndex && <Box sx={{ position: 'sticky', top: 0, height: pinnedHeight, mb: -pinnedHeight + 'px', zIndex: 3, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', boxSizing: 'border-box' }}>
          {renderTrackRail(referenceRow, 0)}
          {renderScene(referenceIndex, { top: 0, bottom: pinnedHeight }, true)}
        </Box>}
        {sequencing && <Box ref={hoverLine} hidden sx={{ position: 'absolute', zIndex: 4, top: 0, height: index.height,
          borderLeft: '1px dashed', borderColor: 'text.secondary', opacity: .6, pointerEvents: 'none' }} />}
        {index.rows.map((row, rowIndex) => !pinnedHeight || rowIndex > 0 ? renderTrackRail(row, rowIndex) : null)}
        <Box role="separator" tabIndex={0} aria-orientation="vertical" aria-label={t('ui:alignmentView.resizeNames')} aria-valuemin={MIN_NAME_WIDTH} aria-valuemax={MAX_NAME_WIDTH} aria-valuenow={Math.round(nameWidth)}
          onPointerDown={event => { nameResize.start(event, nameWidth); }} {...nameResize.handlers}
          onDoubleClick={() => {
            const names = viewport.current?.querySelectorAll<HTMLElement>('[data-name-label]');
            const range = document.createRange();
            const widths = [...names ?? []].map(label => {
              // Measure the unclipped text plus this row's actual controls and padding.
              range.selectNodeContents(label);
              return Math.ceil(nameWidth - label.getBoundingClientRect().width + range.getBoundingClientRect().width);
            });
            updatePreferences({ nameColumnWidth: Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, Math.max(...widths))) });
          }}
          onKeyDown={event => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) { event.preventDefault(); event.stopPropagation(); updatePreferences({ nameColumnWidth: event.key === 'Home' ? MIN_NAME_WIDTH : event.key === 'End' ? MAX_NAME_WIDTH : Math.max(MIN_NAME_WIDTH, Math.min(MAX_NAME_WIDTH, nameWidth + (event.key === 'ArrowRight' ? 10 : -10))) }); } }}
          sx={{ position: 'sticky', left: nameWidth - 6, top: 0, width: 6, height: Math.max(size.height, index.height), zIndex: 5, cursor: 'col-resize', touchAction: 'none', '&:hover, &:focus-visible': { bgcolor: 'primary.light' } }} />
        {renderScene(paintedIndex, { top: Math.max(pinnedHeight, size.scrollTop - TRACE_HEIGHT), bottom: size.scrollTop + size.height + TRACE_HEIGHT })}
        {onScreenRows.map(row => row.traceHeight !== null && row.track.trace ? <AlignmentChromatogram key={row.track.id} id={row.track.id} map={row.track.map}
          trace={row.track.trace} charWidth={charWidth} {...visible} leftOffset={nameWidth} top={row.top + row.headerHeight}
          height={row.traceHeight} showQuality={showQuality} scale={fittedScales.get(row.track.id) ?? 1} /> : null)}
      </Box>
    </Box>
    <LayoutSkeleton shape="rows" visible={dimensions.pending || settledZoom.pending} />
    </Box>
    {sequencing && <Stack direction="row" alignItems="center" gap={1.5} sx={{ flex: 'none', bgcolor: 'background.default', borderTop: 1,
      borderColor: 'divider', px: 1.5, py: .375, color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
      <Box component="span" sx={{ width: 10, height: 12, bgcolor: '#fff0c9', borderBottom: '2px solid #ca8423', mr: -1 }} />
      <Typography variant="caption">{t('ove:differences')}</Typography>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex' }}>
        {returnToDifference ? <Typography component="button" type="button" variant="caption" noWrap
          onClick={() => {
            navigate(returnToDifference.item, returnToDifference.trackId, returnToDifference.item);
            viewport.current?.focus({ preventScroll: true });
          }}
          sx={{ border: 0, p: 0, bgcolor: 'transparent', color: 'primary.main', textAlign: 'left', cursor: 'pointer',
            '&:hover': { textDecoration: 'underline' } }}>
          {t('ui:alignmentView.returnToDifference', { location: columnLabel })}
        </Typography> : <Typography variant="caption" noWrap>{columnLabel}</Typography>}
      </Box>
      <Typography variant="caption" role="status" aria-label={t('ui:alignmentView.visibleReads', { visible: visibleTracks.length - 1, total: tracks.length - 1 })}>
        {visibleTracks.length - 1}/{tracks.length - 1}
      </Typography>
    </Stack>}
    <Menu anchorEl={displayMenu} open={displayMenu !== null} onClose={() => setDisplayMenu(null)}>
      {(['features', 'parts', 'sequence', 'reverseSequence', 'axis', 'translations', 'cdsFeatureTranslations', 'chromatogram', 'dnaColors', 'labels'] as const).map(field =>
        <MenuItem key={field} role="menuitemcheckbox" aria-checked={display[field]} onClick={() => updatePreferences({ [field]: !display[field] })}>
          <Checkbox checked={display[field]} tabIndex={-1} disableRipple />{t(field === 'labels' ? 'ui:alignmentView.labels' : 'ove:alignmentVisibility.' + field)}
        </MenuItem>)}
      <MenuItem role="menuitemcheckbox" aria-checked={showQuality} onClick={() => updatePreferences({ showChromQualScores: !showQuality })}>
        <Checkbox checked={showQuality} tabIndex={-1} disableRipple />{t('ove:showQualityScores')}
      </MenuItem>
      <MenuItem role="menuitemcheckbox" aria-checked={dots} onClick={() => setDots(value => !value)}>
        <Checkbox checked={dots} tabIndex={-1} disableRipple />{t('ui:alignmentView.dots')}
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
      onClose={() => setPropertyTrackId(null)} onNavigate={range => navigate(range, propertyTrack?.id)} />
  </Box>;
}
