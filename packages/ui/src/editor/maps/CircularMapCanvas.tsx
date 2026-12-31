import type { ViewNavigation, ViewSelection } from '@molbench/core/editor/viewTypes';
import { extendHitSelection } from '../annotationHit';
import { cleavageEndpoint } from '@molbench/core/editor/fragmentSelection';
import { extendsAnnotationSelection, selectionForKey, resolveNavigationBoundary, selectionAnchor, selectionFromAnchor } from '@molbench/core/editor/interactions';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from 'react';
import type { Identifier } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { MapHighlight, PrimerPaints, SourceColorRun } from '@molbench/core/editor/types';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import type { EnzymeRegistry, RecordedMapCut } from '@molbench/core/editor/cutsites';
import { Box, Button, IconButton, Paper, Slider, Stack, Tooltip, Typography } from '@mui/material';
import Add from '@mui/icons-material/Add';
import Remove from '@mui/icons-material/Remove';
import RotateLeft from '@mui/icons-material/RotateLeft';
import RotateRight from '@mui/icons-material/RotateRight';
import { useTranslation } from '@molbench/i18n';
import EnzymeViewer from "../../components/form/EnzymeViewer";
import FloatingTooltip from '../annotations/FloatingTooltip';
import { AnnotationLabelMenu } from '../annotations/AnnotationLabelGroup';
import { prepareDragCursor, lockDragCursor, updateCircularCursor, releaseDragCursor } from '@molbench/utils/dragCursor';
import useFontVersion from '../../hooks/useFontVersion';
import { createCanvasTextMeasurer } from '../canvasTextWidth.ts';
import { createCircularScene, type DrawScene, type MapCamera } from './circularScene.ts';
import { circularGroupLabel, type MapHit } from './circularProjection.ts';
import { projectMapAnalysis, type CircularMapAnalysis, type MapDisplay } from './mapAnalysis.ts';
import type { MapSelectionOverlay } from './CircularFragmentOverlay.tsx';
import { normalizeAngle } from './circular/normalizeAngle.ts';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { projectRowDisplay } from '@molbench/core/editor/display';
import { useBackgroundRowAnalysis } from '../backgroundRows/index.ts';
import AnalysisLayerStatus from '../backgroundRows/AnalysisLayerStatus.tsx';
import type { RequestedFacts } from '../../background/index.ts';

export type MapViewIntent = 'user' | 'projection' | 'correction';
export interface MapContextMenu { readonly hit: MapHit | null; readonly boundary: number; readonly clientX: number; readonly clientY: number }
export interface CircularMapCanvasProps {
  readonly molecule: SequencedMolecule;
  readonly sequenceId: Identifier;
  readonly paneId?: string;
  readonly getNavigation?: () => ViewNavigation | null;
  readonly onNavigationApplied?: (requestId: number) => void;
  readonly width: number;
  readonly height: number;
  readonly display?: MapDisplay;
  readonly analyze?: boolean;
  readonly analysis?: CircularMapAnalysis;
  readonly analysisLayers?: readonly (RequestedFacts<unknown> | undefined)[];
  readonly highlights?: readonly MapHighlight[];
  readonly sourceColors?: readonly SourceColorRun[];
  readonly recordedCutsites?: readonly RecordedMapCut[];
  readonly catalog?: EnzymeRegistry;
  readonly enzymeGroups?: Readonly<Record<string, readonly string[]>>;
  readonly primerProjections?: PrimerPaints;
  readonly camera?: MapCamera;
  readonly selection?: ViewSelection | null;
  readonly selectionOverlays?: readonly MapSelectionOverlay[];
  readonly selectedIds?: Readonly<Record<string, unknown>>;
  readonly showControls?: boolean;
  readonly fitToContent?: boolean;
  readonly hideName?: boolean;
  readonly onSelectionChange?: (selection: ViewSelection | null, intent: MapViewIntent) => void;
  readonly onFragmentUnavailable?: () => void;
  readonly onSelectionFinished?: (selection: ViewSelection) => void;
  readonly onHeldNavigate?: (selection: ViewSelection) => void;
  readonly onSelectionPendingChange?: (pending: boolean) => void;
  readonly onInteractionStart?: () => void;
  readonly onCopySelection?: (strand: number) => void;
  readonly onCameraChange?: (camera: MapCamera, intent: MapViewIntent) => void;
  readonly onAnnotationActivate?: (hit: MapHit | null, additive?: boolean) => void;
  readonly onDeleteFocused?: (deleteSequence: boolean) => void;
  readonly onUndo?: () => unknown;
  readonly onRedo?: () => unknown;
  readonly onAnnotationEdit?: (hit: MapHit) => void;
  readonly onContextMenu?: (menu: MapContextMenu) => void;
  readonly renderTooltip?: (hit: MapHit) => ReactNode;
  /** Read-only projection fact for hosts such as the print legend; the scene cache refreshes only when its key changes. */
  readonly onScene?: (scene: Pick<DrawScene, 'hitIndex' | 'layout'> & { font: ReturnType<typeof createCircularFont> }) => void;
}
type Point = { x: number; y: number };
type RangeGesture = { kind: 'range'; pointerId: number; before: ViewSelection | null; anchor: number; previousAngle: number; distance: number;
  start: Point; hit: MapHit | null; moved: boolean; selection: ViewSelection; activate?: () => void };
type PinchGesture = { kind: 'pinch'; distance: number; angle: number; camera: MapCamera };
const empty = {};
const compactStrip = { height: 36, cameraArea: { width: 286, height: 36 } };
const tau = Math.PI * 2;
const signedAngle = (angle: number) => normalizeAngle(angle + Math.PI) - Math.PI;
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

/** Canonical gestures and UI; the vendor receives only a read-only draw snapshot. */
export function MapAnnotationTooltip({ hit, children }: { readonly hit: Pick<MapHit, 'label' | 'cutsite' | 'recordedCut'>; readonly children?: ReactNode }) {
  const { t } = useTranslation('ove');
  return <Stack spacing={0.5}><Typography variant="subtitle2">{hit.label}</Typography>
    {hit.cutsite && <EnzymeViewer enzyme={hit.cutsite.enzyme} />}
    {hit.recordedCut && <Typography variant="body2">{t('recognitionNotRecorded')}</Typography>}
    {children}
  </Stack>;
}

/** Camera controls observe camera facts only; selection and peer scrolling cannot rerender them. */
const MapCameraControls = memo(function MapCameraControls({ camera, rotation, zoom, length, maxZoom, changeCamera }: {
  readonly camera: { readonly current: MapCamera }; readonly rotation: number; readonly zoom: number; readonly length: number; readonly maxZoom: number;
  readonly changeCamera: (next: MapCamera, intent: MapViewIntent) => void;
}) {
  const { t } = useTranslation('ove');
  return <Stack data-map-controls direction="row" spacing={1.5}
      sx={{ position: 'absolute', top: 2, left: 4, right: 4, alignItems: 'center', pointerEvents: 'none',
        '& .MuiIconButton-root': { zIndex: 1 }, '& .MuiSlider-root': { mx: 1 } }}>
      {length >= 10 && <Stack direction="row" alignItems="center" sx={{ width: 135, pointerEvents: 'auto' }}>
        <Tooltip title={t('rotateCounterclockwise')}><IconButton size="small" aria-label={t('rotateCounterclockwise')}
          onClick={() => changeCamera({ rotation: (camera.current.rotation ?? 0) - Math.PI / 18 }, 'user')}><RotateLeft fontSize="small" /></IconButton></Tooltip>
        <Slider size="small" min={0} max={360} value={normalizeAngle(rotation) / tau * 360} aria-label={t('rotate')}
          onChange={(_, value) => changeCamera({ rotation: Number(value) / 360 * tau }, 'user')} />
        <IconButton size="small" aria-label={t('rotateClockwise')}
          onClick={() => changeCamera({ rotation: (camera.current.rotation ?? 0) + Math.PI / 18 }, 'user')}><RotateRight fontSize="small" /></IconButton>
      </Stack>}
      {length >= 50 && <Stack direction="row" alignItems="center" sx={{ width: 135, pointerEvents: 'auto' }}>
        <IconButton size="small" aria-label={t('zoomOut')} onClick={() => changeCamera({ zoom: (camera.current.zoom ?? 1) / 1.2 }, 'user')}><Remove fontSize="small" /></IconButton>
        <Slider size="small" min={1} max={maxZoom} step={.01} value={zoom} aria-label={t('adjustZoomLevel')}
          onChange={(_, value) => changeCamera({ zoom: Number(value) }, 'user')} />
        <IconButton size="small" aria-label={t('zoomIn')} onClick={() => changeCamera({ zoom: (camera.current.zoom ?? 1) * 1.2 }, 'user')}><Add fontSize="small" /></IconButton>
      </Stack>}
    </Stack>;
});

export function createCircularFont() {
  const measure = createCanvasTextMeasurer();
  return { fontFamily: 'system-ui, sans-serif', textWidth: (text: string, family: string, size: number) => measure(text, `${size}px ${family}`) };
}

export default function CircularMapCanvas(props: CircularMapCanvasProps) {
  const { t, i18n } = useTranslation('ove');
  const language = i18n.resolvedLanguage;
  const length = moleculeLength(props.molecule);
  const [prepare] = useState(createCircularScene), [derive] = useState(createEffectiveContent);
  const [hoveredId, setHover] = useState<string | null>(null);
  const tooltipAnchor = useRef<{ point: { getBoundingClientRect(): DOMRect }; getBoundingClientRect(): DOMRect; contextElement: Element } | null>(null);
  const [group, setGroup] = useState<{ ids: readonly string[]; trigger: Element; pinned: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const compactTrigger = useRef<HTMLButtonElement | null>(null);
  const bindCompactTrigger = useCallback((node: HTMLButtonElement | null) => {
    const removed = compactTrigger.current;
    compactTrigger.current = node;
    if (!node && removed) setGroup(open => open?.trigger === removed ? null : open);
  }, []);
  const latest = useRef(props); latest.current = props;
  const camera = useRef<MapCamera>(props.camera ?? empty);
  useEffect(() => { camera.current = props.camera ?? empty; }, [props.camera]);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<RangeGesture | PinchGesture | null>(null);
  const suppressClick = useRef(false);
  const tooltipOpen = hoveredId !== null;
  useEffect(() => {
    if (!tooltipOpen) return;
    const doc = root.current?.ownerDocument, win = doc?.defaultView;
    if (!doc || !win) return;
    const close = () => setHover(null);
    doc.addEventListener('scroll', close, true); win.addEventListener('resize', close);
    return () => { doc.removeEventListener('scroll', close, true); win.removeEventListener('resize', close); };
  }, [tooltipOpen]);
  const { getNavigation, onNavigationApplied } = props;
  useLayoutEffect(() => {
    const request = getNavigation?.();
    if (!request || request.selection.sequenceId !== props.sequenceId) return;
    if (request.sourcePaneId && request.sourcePaneId === props.paneId || request.heldSourceViewKind === 'circular') { onNavigationApplied?.(request.request); return; }
    const boundary = resolveNavigationBoundary(request, { length, circular: !!props.molecule.circular });
    if (!boundary || (camera.current.zoom ?? 1) <= 1) { onNavigationApplied?.(request.request); return; }
    const axis = root.current?.querySelector<SVGCircleElement>('circle[data-drawing-axis]');
    const matrix = axis?.getScreenCTM?.(), box = root.current?.getBoundingClientRect();
    if (!matrix || !box || !box.width || !box.height || !axis) return;
    const angle = boundary.position / length * tau, radius = Number(axis.getAttribute('r'));
    const point = new DOMPoint(Math.sin(angle) * radius, -Math.cos(angle) * radius).matrixTransform(matrix);
    onNavigationApplied?.(request.request);
    if (point.x >= box.left + 8 && point.x <= box.right - 8 && point.y >= box.top + 8 && point.y <= box.bottom - 8) return;
    latest.current.onCameraChange?.({ rotation: ((-angle % tau) + tau) % tau }, 'projection');
  }, [getNavigation, onNavigationApplied, props.paneId, props.sequenceId, props.width, props.height, length, props.molecule.circular]);
  useEffect(() => () => {
    if (gesture.current?.kind === 'range') latest.current.onSelectionPendingChange?.(false);
    gesture.current = null; pointers.current.clear();
    releaseDragCursor(root.current ?? undefined);
  }, [props.sequenceId, props.molecule.sequence, length, props.molecule.circular]);
  const display: MapDisplay = props.display ?? empty;
  const { annotationVisibility, featureLengthsToHide, primerLengthsToHide, partLengthsToHide, minimumOrfSize, useAdditionalOrfStartCodons } = display;
  const rowDisplay = useMemo(() => projectRowDisplay({ annotationVisibility, featureLengthsToHide, primerLengthsToHide, partLengthsToHide }),
    [annotationVisibility, featureLengthsToHide, primerLengthsToHide, partLengthsToHide]);
  const catalog = props.catalog ?? empty, groups = props.enzymeGroups ?? empty;
  const enzymeFilter = display.restrictionEnzymes?.enzymeDisplayFilter;
  const standalone = !props.analysis && props.analyze !== false;
  const content = useMemo(() => standalone ? derive(props.molecule) : null, [derive, props.molecule, standalone]);
  const orfSettings = useMemo(() => ({ minimumSize: minimumOrfSize ?? 300, additionalStartCodons: !!useAdditionalOrfStartCodons }),
    [minimumOrfSize, useAdditionalOrfStartCodons]);
  const siteCatalog = useMemo(() => Object.keys(catalog).length ? catalog : undefined, [catalog]);
  const localFacts = useBackgroundRowAnalysis(content, props.primerProjections, {
    orfs: standalone ? orfSettings : undefined,
    catalog: props.molecule.isOligo || props.recordedCutsites !== undefined ? undefined : siteCatalog,
  }, false);
  const analysis = useMemo(() => props.analysis ?? (localFacts.analysis ? projectMapAnalysis(localFacts.analysis, enzymeFilter, rowDisplay, catalog, groups) : undefined),
    [props.analysis, localFacts.analysis, enzymeFilter, rowDisplay, catalog, groups]);
  const analysisLayers = props.analysisLayers ?? (standalone ? [localFacts.cutsites, localFacts.orfs] : []);
  const maxZoom = Math.max(5, Math.floor(length / 100));
  const labelListHeight = compactStrip.height;
  const compactLabelList = props.showControls && props.onCameraChange && !props.fitToContent &&
    (props.onSelectionChange || props.onAnnotationActivate) ? compactStrip : undefined;
  const renderCompactList = () => <Box sx={{ height: labelListHeight, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
        <Button ref={bindCompactTrigger} size="small" sx={{ minHeight: 28 }} data-drawing-group="compact"
          aria-haspopup="menu" aria-expanded="false">{t('annotationGroup.list')}</Button>
      </Box>;
  const fontVersion = useFontVersion();
  const font = useMemo(createCircularFont, [fontVersion]);
  const scene = prepare({ ...props, font, analysis, hoveredId, compactLabelList, renderCompactList });
  // Published from the committed layout only; hosts such as the print legend may not observe a discarded render.
  const { onScene } = props;
  const { hitIndex, layout } = scene;
  // Languages and overlays can relayout the same material without ending its interaction.
  useLayoutEffect(() => {
    setHover(null);
    setGroup(null);
    tooltipAnchor.current = null;
  }, [props.molecule, props.sequenceId, props.paneId]);
  useLayoutEffect(() => {
    if (group && !group.trigger.isConnected) setGroup(null);
  }, [layout, group]);
  const hover = hoveredId ? hitIndex.get(hoveredId) : undefined;
  const entries = useMemo(() => group?.ids.flatMap(id => {
    const hit = hitIndex.get(id);
    return hit ? [{ hit, name: circularGroupLabel(hit, props.molecule, language) }] : [];
  }), [group, hitIndex, props.molecule, language]);
  const cuts = layout.tracks.find(track => track.layout.annotationType === 'cutsite')?.layout;
  const cutTrack = cuts?.annotationType === 'cutsite' ? cuts : undefined;
  const inlineCut = hover?.ref.collection === 'cutsites' && cutTrack?.detailRows === 2 &&
    cutTrack.glyphs.some(glyph => glyph.drawingId === hoveredId && glyph.complete);
  useLayoutEffect(() => { onScene?.({ hitIndex, layout, font }); }, [onScene, hitIndex, layout, font]);
  const hitAt = (target: EventTarget | null, x: number, y: number) => {
    const element = target instanceof Element ? target : null;
    const id = element?.closest('[data-drawing-hit]')?.getAttribute('data-drawing-hit');
    if (id) return scene.hitIndex.get(id) ?? null;
    const band = cutTrack?.band;
    if (!band || !length) return null;
    const matrix = root.current?.querySelector<SVGCircleElement>('[data-drawing-axis]')?.getScreenCTM?.();
    if (!matrix) return null;
    const point = new DOMPoint(x, y).matrixTransform(matrix.inverse()), radius = Math.hypot(point.x, point.y);
    const tolerance = 4 / Math.hypot(matrix.a, matrix.b);
    if (radius < band.inner - tolerance || radius > band.outer + tolerance) return null;
    const position = normalizeAngle(Math.atan2(point.x, -point.y)) / tau * length;
    const enzyme = element?.closest('[data-drawing-cut-enzyme]')?.getAttribute('data-drawing-cut-enzyme') ?? undefined;
    const candidate = scene.cutsiteAt(position, enzyme);
    return candidate && candidate.distance / length * tau * radius <= tolerance ? candidate.hit : null;
  };
  const angleAt = (x: number, y: number) => {
    const matrix = root.current?.querySelector<SVGCircleElement>('[data-drawing-axis]')?.getScreenCTM?.();
    if (!matrix) return null;
    const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
    return normalizeAngle(Math.atan2(point.y, point.x) + Math.PI / 2);
  };
  const atBoundary = (angle: number) => length ? props.molecule.circular
    ? Math.round(angle / tau * length) % length : clamp(Math.round(angle / tau * length), 0, length) : 0;
  const changeCamera = useCallback((next: MapCamera, intent: MapViewIntent) => {
    latest.current.onInteractionStart?.();
    const patch = { ...(next.zoom !== undefined && { zoom: length >= 50 ? clamp(next.zoom, 1, maxZoom) : 1 }),
      ...(next.rotation !== undefined && { rotation: length >= 10 ? normalizeAngle(next.rotation) : 0 }) };
    camera.current = { ...camera.current, ...patch }; latest.current.onCameraChange?.(patch, intent);
  }, [length, maxZoom]);
  const selectRange = (anchor: number, distance: number): ViewSelection => ({ sequenceId: props.sequenceId,
    ...selectionFromAnchor(anchor, distance, { length, circular: !!props.molecule.circular }) });
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      if (!latest.current.onCameraChange) return;
      event.preventDefault(); event.stopPropagation();
      if (gesture.current?.kind === 'range') return;
      latest.current.onInteractionStart?.();
      setHover(null);
      const current = camera.current;
      if (event.ctrlKey || event.metaKey) {
        const limit = Math.max(5, Math.floor((latest.current.molecule.sequence ?? '').length / 100));
        const zoom = clamp((current.zoom ?? 1) * Math.exp(-event.deltaY * .005), 1, limit);
        camera.current = { ...current, zoom }; latest.current.onCameraChange({ zoom }, 'user');
      } else {
        const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
        // On a magnified arc, move one screen pixel per wheel pixel regardless of radius.
        const axis = (current.zoom ?? 1) > 1 && event.deltaMode === WheelEvent.DOM_DELTA_PIXEL
          ? element.querySelector<SVGCircleElement>('circle[data-drawing-axis]') : null;
        const matrix = axis?.getScreenCTM();
        const radius = axis && matrix ? axis.r.baseVal.value * Math.hypot(matrix.a, matrix.b) : 0;
        const rotation = normalizeAngle((current.rotation ?? 0) - delta * (radius > 0 ? 1 / radius : Math.PI / 720));
        camera.current = { ...current, rotation }; latest.current.onCameraChange({ rotation }, 'user');
      }
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, []);
  const openGroup = (trigger: Element, pinned: boolean) => {
    const index = trigger.getAttribute('data-drawing-group');
    const ids = index === 'compact' ? layout.labels?.compactLabelIds : layout.labels?.rows[Number(index)]?.hits;
    if (!ids?.length) return;
    setHover(null);
    setGroup(previous => {
      if (previous?.trigger === trigger && (previous.pinned || !pinned)) return previous;
      return { ids, trigger, pinned };
    });
  };
  const clickHit = (hit: MapHit | null, event: Pick<React.MouseEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>): MapHit | null => {
    if (!hit?.selection) return hit;
    const site = hit.cutsite;
    const cleavage = hit.selection.cleavage ?? (site ? cleavageEndpoint(site) : undefined);
    if (extendsAnnotationSelection(event)) {
      const selection = extendHitSelection(hit, hit.selection, props.selection, cleavage);
      if (!selection) props.onFragmentUnavailable?.();
      return { ...hit, selection };
    }
    if (!site || event.metaKey || event.ctrlKey || site.enzyme.cutKnown === false) return hit;
    const boundary = event.altKey ? cleavage?.bottom ?? site.bottom : cleavage?.top ?? site.top;
    return boundary ? { ...hit, selection: { sequenceId: props.sequenceId, location: null, boundary, ...(cleavage ? { cleavage } : {}) } } : hit;
  };
  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (!props.onSelectionChange && !props.onCameraChange) ||
      (event.target instanceof Element && (!event.currentTarget.contains(event.target) || event.target.closest('[data-map-controls], [data-drawing-group]')))) return;
    // Capture the actual pressed glyph before focus/owner callbacks can replace it.
    const additive = extendsAnnotationSelection(event);
    const hit = clickHit(hitAt(event.target, event.clientX, event.clientY), event);
    const directHandle = event.target instanceof Element ? event.target.closest('[data-drawing-handle]') : null;
    const handleTarget = directHandle;
    const handleName = handleTarget?.closest('[data-drawing-handle]')?.getAttribute('data-drawing-handle');
    const handle = handleName === 'start' || handleName === 'end' ? handleName : undefined;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.focus({ preventScroll: true });
    props.onInteractionStart?.();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId); setHover(null);
    if (pointers.current.size === 2 && props.onCameraChange) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { kind: 'pinch', distance: Math.hypot(a.x - b.x, a.y - b.y),
        angle: Math.atan2(b.y - a.y, b.x - a.x), camera: { ...camera.current } };
      releaseDragCursor(root.current ?? undefined); props.onSelectionPendingChange?.(false); return;
    }
    if (!props.onSelectionChange || pointers.current.size !== 1) return;
    const angle = angleAt(event.clientX, event.clientY);
    if (angle === null) return;
    const boundary = atBoundary(angle), existing = props.selection;
    const span = existing?.location?.parts[0]?.span;
    const anchor = handle || event.shiftKey ? selectionAnchor(existing, boundary, handle, {length,circular:!!props.molecule.circular}) : boundary;
    const distance = span && handle ? handle === 'start' ? span.start - span.end : span.end - span.start
      : event.shiftKey && length ? signedAngle((boundary - anchor) / length * tau) / tau * length : 0;
    const selection = selectRange(anchor, distance);
    prepareDragCursor({ event: { target: handleTarget ?? event.target, clientX: event.clientX, clientY: event.clientY },
      selectionStartGrabbed: handle === 'start', selectionEndGrabbed: handle === 'end' }, cancel);
    if (handle) lockDragCursor();
    gesture.current = { kind: 'range', pointerId: event.pointerId, before: existing ?? null, anchor, previousAngle: angle, distance,
      start: { x: event.clientX, y: event.clientY }, hit, moved: false, selection,
      activate: hit && props.onAnnotationActivate ? () => props.onAnnotationActivate?.(hit, additive) : undefined };
    props.onAnnotationActivate?.(null); props.onSelectionPendingChange?.(true);
    if (event.pointerType !== 'touch' && (!hit || hit.selection)) {
      const pressed = !handle && hit?.selection ? hit.selection : selection;
      props.onSelectionChange(pressed, 'user'); props.onHeldNavigate?.(pressed);
    }
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = gesture.current;
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (current?.kind === 'pinch') {
      if (pointers.current.size !== 2) return;
      const [a, b] = [...pointers.current.values()];
      changeCamera({ zoom: (current.camera.zoom ?? 1) * Math.hypot(a.x - b.x, a.y - b.y) / current.distance,
        rotation: (current.camera.rotation ?? 0) + signedAngle(Math.atan2(b.y - a.y, b.x - a.x) - current.angle) }, 'user');
      return;
    }
    if (current?.kind === 'range' && current.pointerId === event.pointerId) {
      const angle = angleAt(event.clientX, event.clientY);
      if (angle === null) return;
      updateCircularCursor(event, root.current?.querySelector<SVGCircleElement>('[data-drawing-axis]'));
      const previousDistance = current.distance, wasMoved = current.moved;
      // Preserve overshoot so reversing must cross the anchor before a full turn shrinks.
      current.distance += signedAngle(angle - current.previousAngle) / tau * length;
      current.previousAngle = angle; current.moved ||= Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) > 3;
      const extent = (distance: number) => clamp(Math.round(distance), -length, length);
      if (wasMoved && extent(previousDistance) === extent(current.distance)) return;
      current.selection = selectRange(current.anchor, current.distance);
      if (current.moved) {
        lockDragCursor(); props.onSelectionChange?.(current.selection, 'projection'); props.onHeldNavigate?.(current.selection);
      }
      return;
    }
    const trigger = event.target instanceof Element ? event.target.closest('[data-drawing-group]') : null;
    if (trigger) { if (trigger instanceof SVGElement) openGroup(trigger, false); return; }
    if (group) return;
    const hit = hitAt(event.target, event.clientX, event.clientY);
    if (props.onSelectionChange) updateCircularCursor(event, root.current?.querySelector<SVGCircleElement>('[data-drawing-axis]'));
    const element = event.target instanceof Element ? event.target : event.currentTarget;
    const x = event.clientX, y = event.clientY, contextElement = event.currentTarget;
    if (hit) {
      const point = hit.ref.collection === 'cutsites' ? { getBoundingClientRect: () => new DOMRect(x - 4, y - 4, 8, 8), contextElement }
        : element.closest('[data-drawing-hit]') ?? element;
      if (tooltipAnchor.current) tooltipAnchor.current.point = point;
      else tooltipAnchor.current = { point, contextElement, getBoundingClientRect() { return this.point.getBoundingClientRect(); } };
    }
    setHover(hit?.drawingId ?? null);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const current = gesture.current;
    if (current?.kind === 'pinch') {
      if (!pointers.current.size) { gesture.current = null; releaseDragCursor(root.current ?? undefined); }
      return;
    }
    if (current?.kind !== 'range' || current.pointerId !== event.pointerId) return;
    gesture.current = null; suppressClick.current = current.moved;
    releaseDragCursor(root.current ?? undefined);
    const selection = !current.moved && current.hit ? current.hit.selection : current.selection;
    props.onSelectionPendingChange?.(false);
    if (!current.moved && current.activate) current.activate();
    else if (selection) props.onSelectionChange?.(selection, 'user');
    if (selection) props.onSelectionFinished?.(selection);
  };
  const cancel = (restore = false) => {
    const current = gesture.current;
    pointers.current.clear(); gesture.current = null; suppressClick.current = false;
    releaseDragCursor(root.current ?? undefined);
    // Escape returns to the selection held before the press; a viewport overlay change, never a content edit.
    if (restore && current?.kind === 'range') {
      props.onSelectionChange?.(current.before, 'user');
      if (root.current?.hasPointerCapture(current.pointerId)) root.current.releasePointerCapture(current.pointerId);
    }
    if (current?.kind === 'range') props.onSelectionPendingChange?.(false);
  };
  const click = (event: MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); return; }
    const element = event.target instanceof Element ? event.target.closest('[data-drawing-group]') : null;
    if (!element) return;
    openGroup(element, true);
  };
  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const trigger = event.target instanceof Element ? event.target.closest('[data-drawing-group]') : null;
    if (trigger && ['ArrowDown', 'Enter', ' '].includes(event.key)) { event.preventDefault(); event.stopPropagation(); openGroup(trigger, true); return; }
    if (event.target === event.currentTarget && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      const history = event.shiftKey ? props.onRedo : props.onUndo;
      if (history) { event.preventDefault(); event.stopPropagation(); history(); return; }
    }
    if (event.target === event.currentTarget && ['Delete', 'Backspace'].includes(event.key) && props.onDeleteFocused) {
      event.preventDefault(); event.stopPropagation(); props.onDeleteFocused(event.shiftKey); return;
    }
    if (event.target === event.currentTarget && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && props.onCopySelection) {
      event.preventDefault(); event.stopPropagation(); props.onCopySelection(event.shiftKey ? -1 : 1); return;
    }
    if (event.target !== event.currentTarget || !props.onSelectionChange || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    props.onInteractionStart?.();
    const next = selectionForKey(props.selection, event.key, event.shiftKey, { length, circular: !!props.molecule.circular });
    if (!next) return;
    const selection = { sequenceId: props.sequenceId, ...next.selection };
    props.onSelectionChange(selection, 'user'); props.onSelectionFinished?.(selection);
  };
  const openContext = (event: MouseEvent, target?: MapHit) => {
    if (event.shiftKey || !props.onContextMenu) return;
    event.preventDefault(); event.stopPropagation();
    const { clientX, clientY } = event;
    const trigger = event.target instanceof Element ? event.target.closest('[data-drawing-group]') : null;
    if (trigger && !target) { openGroup(trigger, true); return; }
    setHover(null);
    const hit = target ?? hitAt(event.target, clientX, clientY);
    let boundary = hit?.selection?.boundary?.position ?? hit?.selection?.location?.parts[0]?.span?.start;
    if (boundary === undefined) {
      const angle = angleAt(clientX, clientY);
      if (angle === null) return;
      boundary = atBoundary(angle);
    }
    root.current?.focus({ preventScroll: true });
    props.onContextMenu({ hit, boundary, clientX, clientY });
  };
  return <Box ref={root} tabIndex={props.onSelectionChange ? 0 : undefined} role="group" aria-label={t('circularView')}
    data-testid="canonical-circular-map" data-editor-interaction-root onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => cancel()}
    onPointerLeave={() => { if (!gesture.current) setHover(null); }} onClick={click} onKeyDown={keyDown}
    onDoubleClick={event => { const hit = hitAt(event.target, event.clientX, event.clientY); if (hit && hit.ref.collection !== 'cutsites') props.onAnnotationEdit?.(hit); }}
    onContextMenu={event => openContext(event)}
    sx={{ position: 'relative', width: props.width, height: props.height, touchAction: 'none',
      '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
    {scene.paint}
    <div onPointerDown={event => event.stopPropagation()} onContextMenu={event => event.stopPropagation()}>
      <AnalysisLayerStatus layers={analysisLayers} bottom />
    </div>
    {props.showControls && props.onCameraChange && <MapCameraControls camera={camera} rotation={props.camera?.rotation ?? 0} zoom={props.camera?.zoom ?? 1}
      length={length} maxZoom={maxZoom} changeCamera={changeCamera} />}
    {hover && !inlineCut && !gesture.current && <FloatingTooltip open targetRef={tooltipAnchor} style={{ pointerEvents: 'none' }}>
      <Paper sx={{ p: 1, maxWidth: 360 }}>
        {props.renderTooltip?.(hover) ?? <MapAnnotationTooltip hit={hover} />}
      </Paper>
    </FloatingTooltip>}
    {group && entries?.length ? <AnnotationLabelMenu trigger={group.trigger} pinned={group.pinned} onClose={() => setGroup(null)}
      within={root.current ?? undefined}
      avoid={group.trigger === compactTrigger.current ? () => {
        const backbone = root.current?.querySelector<SVGGElement>('[data-map-backbone]');
        const matrix = backbone?.getScreenCTM();
        if (!backbone || !matrix) return root.current?.getBoundingClientRect();
        const bounds = backbone.getBBox();
        const centerX = matrix.a * (bounds.x + bounds.width / 2) + matrix.c * (bounds.y + bounds.height / 2) + matrix.e;
        // A rotated SVG box overestimates the footprint of the full circle.
        const radiusX = bounds.width / 2 * Math.hypot(matrix.a, matrix.c);
        return { left: centerX - radiusX, right: centerX + radiusX };
      } : undefined}
      labels={entries.map(({ hit, name }) => ({ id: hit.ref.collection + ':' + hit.ref.id, name,
        onContextMenu: props.onContextMenu ? event => openContext(event, hit) : undefined, onSelect: event => {
        root.current?.focus({ preventScroll: true });
        const additive = extendsAnnotationSelection(event);
        const selected = clickHit(hit, event) ?? hit;
        if (props.onAnnotationActivate) props.onAnnotationActivate(selected, additive);
        else if (selected.selection) props.onSelectionChange?.(selected.selection, 'user');
        if (selected.selection) props.onSelectionFinished?.(selected.selection);
      } }))} /> : null}
  </Box>;
}
