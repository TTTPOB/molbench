import React from 'react';
import useDragCursor from '../hooks/useDragCursor';
import { useTranslation } from '@molbench/i18n';
import { useSelector, shallowEqual } from 'react-redux';
import { visibleProjectSources } from '@molbench/utils/projectMaterials';
import { Button, IconButton, Tooltip } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import FitIcon from '@mui/icons-material/CenterFocusStrong';
import ZoomInIcon from '@mui/icons-material/ZoomIn';
import ZoomOutIcon from '@mui/icons-material/ZoomOut';
import {
  buildCloningGraph, clampZoom, fitScale, LINEAR_SCHEMATIC_HEIGHT, MAX_ZOOM, MIN_ZOOM,
  RING_SCHEMATIC_HEIGHT,
} from './cloningGraphLayout';
import NetworkNode, { GraphStepDetails } from './NetworkNode';
import NewSourceBox from './sources/NewSourceBox';
import SchemeStatusPanel from './SchemeStatusPanel';
import { cloningSchematicModel } from './cloningSchematic/cloningSchematicModel';
import { highlightColors, inputProductRanges, schematicCardHighlights } from './cloningSchematic/schematicHighlight';
import './CloningGraph.css';
import LoadingState from './LoadingState';
import { disposeCloningGraphEngine } from './cloningGraphEngine';
import GraphConnectionOverlay, { useGraphHover } from './GraphConnectionOverlay';
import { useWorkbenchView } from './WorkbenchViewContext';
import type { WorkbenchView } from './WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { ViewIntent } from '@molbench/core/editor/viewTypes';

type Graph = Awaited<ReturnType<typeof buildCloningGraph>>;
type Node = Graph['nodes'][number];
type Edge = Graph['edges'][number];
type Highlight = NonNullable<ReturnType<typeof inputProductRanges>>;
type CardOverlay = Pick<React.ComponentProps<typeof NetworkNode>, 'highlightColor' | 'outlineColor'> & { ranges?: React.ComponentProps<typeof NetworkNode>['highlightRanges'] };
type GraphState = { cloning: ProjectSnapshotData & Pick<ValidatedProject, 'target' | 'replayRecipes'> & { mainSequenceId: NonNullable<ReturnType<WorkbenchView['getEditorSelection']>>['sequenceId'] | null } };

const EMPTY_GRAPH: Graph = { nodes: [], edges: [], width: 0, height: 0, layerCount: 0 };
const NO_SEQUENCES: ProjectSnapshotData['sequences'] = [];
const ZOOM_STEP = 0.1;
// Trackpad and wheel deltas both feed the same exponential factor, so speed does
// not depend on how far a single notch reports.
const WHEEL_ZOOM_SENSITIVITY = 0.002;
const PAN_THRESHOLD = 3;
const roundScale = (value: number) => Math.round(value * 100) / 100;

/**
 * Ids of the active card plus everything it is built from and everything built
 * from it, transitively. Edges come from the layout, so the highlight follows
 * the drawing even when a step shares an input.
 */
function relatedNodeIds(edges: readonly Edge[], activeId: Node['id']) {
  const upstream = new Map<Node['id'], Node['id'][]>();
  const downstream = new Map<Node['id'], Node['id'][]>();
  for (const edge of edges) {
    const children = downstream.get(edge.from) || [];
    children.push(edge.to); downstream.set(edge.from, children);
    const parents = upstream.get(edge.to) || [];
    parents.push(edge.from); upstream.set(edge.to, parents);
  }
  const related = new Set([activeId]);
  for (const adjacency of [upstream, downstream]) {
    const queue = [activeId];
    for (let index = 0; index < queue.length; index++) {
      for (const next of adjacency.get(queue[index]) || []) {
        if (related.has(next)) continue;
        related.add(next);
        queue.push(next);
      }
    }
  }
  return related;
}

type GraphLocation = { locateSourceId?: number; onLocated?: () => void };

interface CloningGraphCanvasProps extends GraphLocation {
  sources: ProjectSnapshotData['sources'];
  sequences: ProjectSnapshotData['sequences'];
  readMolecule: WorkbenchView['getConfirmedSequenceData'];
  mainSequenceId?: number | null;
  documentViewState?: ReturnType<WorkbenchView['getDocumentViewState']>;
  renderNode: (props: React.ComponentProps<typeof NetworkNode>) => React.ReactNode;
  onOpenDetails: (id: number) => void;
  toolbar?: React.ReactNode;
  statusPanel?: (locate: (id: number) => void) => React.ReactNode;
  emptyContent?: React.ReactNode;
  startingMaterial?: React.ReactNode;
  isolateInteractions?: boolean;
  sizeToContent?: boolean;
  showConnectionDocks?: boolean;
}

/** Shared graph presentation; callers own the recorded or preview projection. */
export function CloningGraphCanvas({ sources, sequences, readMolecule: getConfirmedSequenceData,
  mainSequenceId = null, documentViewState, renderNode, onOpenDetails, toolbar, statusPanel,
  emptyContent, startingMaterial, isolateInteractions = false, sizeToContent = false, showConnectionDocks = true, locateSourceId, onLocated }: CloningGraphCanvasProps) {
  const { t } = useTranslation('ui');
  // ELK lays out asynchronously; the previous layout stays on screen until the
  // next one resolves so resizing the graph never flashes an empty canvas.
  const [{ graph, layoutSources }, setLayout] = React.useState({ graph: EMPTY_GRAPH, layoutSources: sources });
  const [layoutError, setLayoutError] = React.useState<unknown>(null);
  const [layoutAttempt, setLayoutAttempt] = React.useState(0);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const sizerRef = React.useRef<HTMLDivElement>(null);
  const cursor = useDragCursor();
  // Readable by default: show cards at 100% and scroll. Fit is an explicit
  // action, so a large project is never silently reduced to tiny text on entry.
  const [locatedId, setLocatedId] = React.useState<number | null>(null);
  // The selected material's lineage stays highlighted until the user dismisses it
  // (empty-canvas click or Escape); selecting another material shows its lineage again.
  const [selectionDismissed, setSelectionDismissed] = React.useState(false);
  React.useEffect(() => { setSelectionDismissed(false); }, [mainSequenceId]);
  const dismissHighlight = () => { setLocatedId(null); setSelectionDismissed(true); };
  const panned = React.useRef(false);
  const viewportIntent = React.useRef<ViewIntent>('projection');
  const savedViewport = React.useRef(documentViewState?.read('graphViewport'));
  const [zoom, setZoom] = React.useState(() => {
    const value = savedViewport.current;
    const saved = value && typeof value === 'object' && 'zoom' in value ? value.zoom : undefined;
    return typeof saved === 'number' && Number.isFinite(saved) && saved >= MIN_ZOOM && saved <= MAX_ZOOM ? saved : 1;
  });
  const viewportRestored = React.useRef(false);
  const rememberViewport = React.useCallback(() => {
    const viewport = viewportRef.current;
    if (viewportRestored.current && viewport) documentViewState?.write('graphViewport', { zoom, left: viewport.scrollLeft, top: viewport.scrollTop }, viewportIntent.current);
  }, [documentViewState, zoom]);
  React.useLayoutEffect(() => {
    viewportIntent.current = 'projection';
    if (viewportRestored.current || !graph.nodes.length) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    const saved = savedViewport.current;
    const left = saved && typeof saved === 'object' && 'left' in saved ? saved.left : undefined;
    const top = saved && typeof saved === 'object' && 'top' in saved ? saved.top : undefined;
    viewport.scrollLeft = typeof left === 'number' && Number.isFinite(left) && left >= 0 ? left : 0;
    viewport.scrollTop = typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : 0;
    viewportRestored.current = true;
  }, [graph.nodes]);
  React.useEffect(() => { rememberViewport(); }, [rememberViewport]);
  const locateNode = React.useCallback((id: Node['id']) => {
    const node = graph.nodes.find(item => item.id === id);
    const viewport = viewportRef.current;
    const sizer = sizerRef.current;
    if (!node || !viewport || !sizer) return false;
    setLocatedId(id);
    viewportIntent.current = 'user';
    viewport.scrollTo({ left: sizer.offsetLeft + (node.x + node.width / 2) * zoom - viewport.clientWidth / 2,
      top: sizer.offsetTop + (node.y + node.height / 2) * zoom - viewport.clientHeight / 2, behavior: 'instant' });
    return true;
  }, [graph.nodes, zoom]);
  React.useLayoutEffect(() => {
    // A backward jump can find the target in the previous graph. Wait for
    // the current projection so we center it at its new coordinates instead.
    if (layoutSources === sources && locateSourceId !== undefined && locateNode(locateSourceId)) onLocated?.();
  }, [layoutSources, sources, locateSourceId, locateNode, onLocated]);
  // Overlay-only state: highlighting never re-runs layout or analysis.
  const activeId = useGraphHover(viewportRef, graph.nodes, zoom);
  const pendingAnchor = React.useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const detachPan = React.useRef<(() => void) | null>(null);
  const markerId = `cloning-graph-arrow-${React.useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  // A card carries a map only for a material with a recorded product: unfinished
  // steps get no band at all, so no card reserves space it does not use. Only the
  // band assignment matters for layout, so the signature (not the whole project)
  // decides whether the graph has to be laid out again.
  const schematicSignature = React.useMemo(() => {
    const parts = [];
    for (const sequence of sequences) {
      if (sequence.type !== 'TextFileSequence') continue;
      const data = getConfirmedSequenceData(sequence.id);
      // Only a complete projection can be drawn; a stub must not become a card
      // band (or reach the map viewer, which needs the sequence and features).
      if (!data || typeof data.sequence !== 'string'
        || !Array.isArray(data.features)) continue;
      parts.push(sequence.id + ':' + (data.circular ? RING_SCHEMATIC_HEIGHT : LINEAR_SCHEMATIC_HEIGHT));
    }
    return parts.sort().join(',');
  }, [sequences, getConfirmedSequenceData]);

  const schematicHeight = React.useMemo(() => {
    const bands = new Map<number, number>();
    for (const part of schematicSignature ? schematicSignature.split(',') : []) {
      const [id, band] = part.split(':');
      bands.set(Number(id), Number(band));
    }
    return (id: number) => bands.get(id) || 0;
  }, [schematicSignature]);

  const hasStartingMaterial = Boolean(startingMaterial);
  React.useEffect(() => {
    let active = true;
    setLayoutError(null);
    buildCloningGraph(sources, { schematicHeight, startingMaterial: hasStartingMaterial }).then(result => {
      if (!active) return;
      setLayout({ graph: result, layoutSources: sources });
      setLayoutError(null);
    }).catch(error => {
      if (active) setLayoutError(error);
    });
    return () => { active = false; };
  }, [sources, schematicHeight, layoutAttempt, hasStartingMaterial]);

  const percent = Math.round(zoom * 100);
  const zoomBy = (delta: number) => { viewportIntent.current = 'user'; setZoom(roundScale(clampZoom(zoom + delta))); };
  const fitToView = () => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewportIntent.current = 'user';
    const rect = viewport.getBoundingClientRect();
    const fittedZoom = roundScale(fitScale(rect.width, rect.height, graph.width, graph.height));
    viewport.scrollLeft = sizerRef.current?.offsetLeft ?? 0;
    viewport.scrollTop = sizerRef.current?.offsetTop ?? 0;
    setZoom(fittedZoom);
    if (fittedZoom === zoom) rememberViewport();
  };

  // Ctrl+wheel zooms around the pointer instead of the top-left corner, so the
  // card under the cursor stays under it. A plain wheel keeps native scrolling.
  React.useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const onWheel = (event: WheelEvent) => {
      viewportIntent.current = 'user';
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const offsetX = event.clientX - rect.left;
      const offsetY = event.clientY - rect.top;
      const factor = Math.exp(-event.deltaY * WHEEL_ZOOM_SENSITIVITY);
      setZoom(previous => {
        const next = roundScale(clampZoom(previous * factor));
        if (next === previous) return previous;
        pendingAnchor.current = {
          x: (viewport.scrollLeft + offsetX - (sizerRef.current?.offsetLeft ?? 0)) / previous,
          y: (viewport.scrollTop + offsetY - (sizerRef.current?.offsetTop ?? 0)) / previous,
          offsetX,
          offsetY,
        };
        return next;
      });
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', onWheel);
  }, []);

  React.useLayoutEffect(() => {
    const anchor = pendingAnchor.current;
    const viewport = viewportRef.current;
    if (!anchor || !viewport) return;
    pendingAnchor.current = null;
    viewport.scrollLeft = (sizerRef.current?.offsetLeft ?? 0) + anchor.x * zoom - anchor.offsetX;
    viewport.scrollTop = (sizerRef.current?.offsetTop ?? 0) + anchor.y * zoom - anchor.offsetY;
  }, [zoom]);

  // Dragging empty canvas pans the viewport. Cards keep their own click and
  // context-menu behaviour, so a press that starts on a card never pans. Move
  // and release listen on the window so a drag continues past the viewport edge.
  React.useEffect(() => () => detachPan.current?.(), []);

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const viewport = viewportRef.current;
    if (!viewport || event.button !== 0 || (event.target instanceof Element && event.target.closest('.cloning-graph-slot, button'))) return;
    viewportIntent.current = 'user';
    panned.current = false;
    const pan = {
      x: event.clientX,
      y: event.clientY,
      scrollLeft: viewport.scrollLeft,
      scrollTop: viewport.scrollTop,
      panning: false,
    };
    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - pan.x;
      const dy = moveEvent.clientY - pan.y;
      if (!pan.panning && Math.abs(dx) < PAN_THRESHOLD && Math.abs(dy) < PAN_THRESHOLD) return;
      if (!pan.panning) cursor.lock(viewport, 'grabbing', () => detachPan.current?.());
      pan.panning = true;
      panned.current = true;
      viewport.dataset.panning = 'true';
      viewport.scrollLeft = Math.max(0, pan.scrollLeft - dx);
      viewport.scrollTop = Math.max(0, pan.scrollTop - dy);
    };
    const detach = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', detach);
      window.removeEventListener('pointercancel', detach);
      cursor.release(); delete viewport.dataset.panning;
      detachPan.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', detach);
    window.addEventListener('pointercancel', detach);
    detachPan.current = detach;
  };

  // Hover, keyboard focus and the selected material all drive the same overlay,
  // so the graph answers "what feeds this step" without a click. A selected
  // material this graph does not draw (another document's DNA) must not fade
  // every card here.
  const focusId = React.useMemo(() => {
    const candidate = activeId ?? locatedId ?? (selectionDismissed ? null : mainSequenceId) ?? null;
    if (candidate == null) return null;
    return graph.nodes.some(node => node.id === candidate) ? candidate : null;
  }, [activeId, locatedId, mainSequenceId, selectionDismissed, graph.nodes]);
  const highlight = React.useMemo(
    () => (focusId == null ? null : relatedNodeIds(graph.edges, focusId)),
    [focusId, graph.edges],
  );
  // The focused card may be the product of a recorded step. Its schematic model
  // says which bases each direct input contributed, and only that one step is
  // modelled: the derivation reads the recorded projection, never the layout.
  const focusSource = React.useMemo(
    () => (focusId == null ? null : sources.find(source => source.id === focusId) || null),
    [focusId, sources],
  );
  const focusModel = React.useMemo(
    () => (focusSource ? cloningSchematicModel({ source: focusSource, readMolecule: getConfirmedSequenceData }) : null),
    [focusSource, getConfirmedSequenceData],
  );
  const cardHighlights = React.useMemo(() => schematicCardHighlights(focusModel), [focusModel]);
  // The focused material may also feed later steps. Each consumer names it with that
  // step's own colour and input index, exactly like that step's schematic, and only
  // the consumers of this one material are modelled.
  const downstreamSteps = React.useMemo(() => {
    if (focusId == null) return [];
    const steps: (Highlight & { productId: Node['id'] })[] = [];
    graph.edges.forEach(edge => {
      if (edge.from !== focusId) return;
      const source = sources.find(item => item.id === edge.to);
      if (!source) return;
      const model = cloningSchematicModel({ source, readMolecule: getConfirmedSequenceData });
      const highlight = inputProductRanges(model, focusId);
      if (!highlight) return;
      steps.push({ productId: edge.to, ...highlight });
    });
    return steps;
  }, [focusId, graph.edges, sources, getConfirmedSequenceData]);
  // Per-card overlay. A background tint marks an input of the focused step and an
  // outline marks a product of a step that uses the focused material, so a card that
  // carries both roles keeps both marks apart. References stay stable while a card's
  // roles do not change, so unrelated cards keep their current render.
  const cardOverlay = React.useMemo(() => {
    const overlay = new Map<Node['id'], CardOverlay>();
    if (cardHighlights) {
      cardHighlights.inputs.forEach((input, sequenceId) => {
        overlay.set(sequenceId, {
          highlightColor: input.color,
          ranges: input.ranges.length ? input.ranges : undefined,
        });
      });
      if (focusId != null && cardHighlights.productRanges.length) {
        overlay.set(focusId, { ranges: cardHighlights.productRanges });
      }
    }
    downstreamSteps.forEach(step => {
      const current = overlay.get(step.productId) || {};
      overlay.set(step.productId, {
        ...current,
        outlineColor: step.color,
        ranges: step.ranges.length ? (current.ranges || []).concat(step.ranges) : current.ranges,
      });
    });
    return overlay;
  }, [cardHighlights, downstreamSteps, focusId]);
  // Every wire between the focused card and a step takes the colour that card has
  // inside that step, so wires and bands name the same material in both directions.
  const edgeColors = React.useMemo(() => {
    const colors = new Map<string, Highlight>();
    if (cardHighlights && focusId != null) {
      cardHighlights.inputs.forEach((input, sequenceId) => {
        colors.set(sequenceId + '-' + focusId, input);
      });
    }
    downstreamSteps.forEach(step => colors.set(focusId + '-' + step.productId, step));
    return colors;
  }, [cardHighlights, downstreamSteps, focusId]);
  const nodeHighlight = (node: Node) => {
    if (!highlight) return undefined;
    if (node.id === focusId) return 'focus';
    return highlight.has(node.id) ? 'related' : 'dim';
  };
  const edgeHighlight = (edge: Edge) => {
    if (!highlight) return undefined;
    return highlight.has(edge.from) && highlight.has(edge.to) ? 'related' : 'dim';
  };

  return <div className="cloning-graph-root" data-testid="cloning-graph" onKeyDown={event => { if (event.key === 'Escape') dismissHighlight(); }}>
    <div className="cloning-graph-toolbar" onClick={isolateInteractions ? event => {
      if (event.target instanceof Element && event.target.closest('button, .cloning-graph-zoom-controls')) event.stopPropagation();
    } : undefined} role="toolbar" aria-label={t('ui:process_graph')}>
      {toolbar}
      <span className="cloning-graph-zoom-controls">
        <Tooltip title={t('ui:processGraph.fitView')} arrow>
          <span><IconButton size="small" aria-label={t('ui:processGraph.fitView')} onClick={fitToView}><FitIcon fontSize="small" /></IconButton></span>
        </Tooltip>
        <Tooltip title={t('ui:processGraph.zoomOut')} arrow>
          <span><IconButton size="small" aria-label={t('ui:processGraph.zoomOut')} disabled={zoom <= MIN_ZOOM + 0.001} onClick={() => zoomBy(-ZOOM_STEP)}><ZoomOutIcon fontSize="small" /></IconButton></span>
        </Tooltip>
        <span data-testid="process-graph-zoom" className="cloning-graph-zoom-level" aria-label={t('ui:processGraph.zoomLevel', { percent })}>{percent}%</span>
        <Tooltip title={t('ui:processGraph.zoomIn')} arrow>
          <span><IconButton size="small" aria-label={t('ui:processGraph.zoomIn')} disabled={zoom >= MAX_ZOOM - 0.001} onClick={() => zoomBy(ZOOM_STEP)}><ZoomInIcon fontSize="small" /></IconButton></span>
        </Tooltip>
      </span>
    </div>
    <div className="cloning-graph-body" style={sizeToContent && graph.nodes.length ? { flexBasis: graph.height * zoom, flexGrow: 0 } : undefined}>
    <div className="cloning-graph-stage" onClick={isolateInteractions ? event => {
      if (event.target instanceof Element && event.target.closest('.cloning-graph-docked-node')) event.stopPropagation();
    } : undefined}>
    <div
      className="cloning-graph-viewport" data-testid="process-graph-viewport"
      ref={viewportRef}
      data-graph-empty={graph.nodes.length === 0 || undefined}
      onPointerDown={onPointerDown}
      onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) viewportIntent.current = 'user'; }}
      onClick={event => {
        // Releasing a pan drag is not a click on empty canvas.
        if (panned.current) { panned.current = false; event.stopPropagation(); return; }
        if (!(event.target instanceof Element && event.target.closest('.cloning-graph-slot, button'))) dismissHighlight();
      }}
      onScroll={rememberViewport}
    >
      {layoutError
        ? <div className="cloning-graph-empty" role="alert"><p>{t('ui:processGraph.layoutFailed')}</p><Button onClick={() => { disposeCloningGraphEngine(); setLayoutAttempt(value => value + 1); }}>{t('common:loadingState.retry')}</Button></div>
        : graph.nodes.length === 0
          ? (sources.length === 0 ? <div className="cloning-graph-empty"><p>{t('ui:processGraph.emptyGraph')}</p>{emptyContent}</div> : <LoadingState />)
          : <div className="cloning-graph-scroll-space"><div ref={sizerRef} className="cloning-graph-sizer" style={{ width: graph.width * zoom, height: graph.height * zoom }}>
          <div
            className="cloning-graph-canvas"
            data-highlight={highlight ? 'active' : undefined}
            style={{ width: graph.width, height: graph.height, transform: `scale(${zoom})` }}
          >
            <svg className="cloning-graph-edges" width={graph.width} height={graph.height} viewBox={`0 0 ${graph.width} ${graph.height}`} aria-hidden="true" focusable="false">
              <defs>
                <marker id={markerId} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path className="cloning-graph-arrow" d="M 0 0 L 10 5 L 0 10 z" />
                </marker>
                {/* An arrowhead per input colour: the head belongs to a wire that
                    already takes the colour of the input it comes from. */}
                {highlightColors.map((color, slot) => <marker
                  key={slot}
                  id={`${markerId}-${slot}`}
                  viewBox="0 0 10 10"
                  refX="10"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path className="cloning-graph-arrow" style={{ fill: color }} d="M 0 0 L 10 5 L 0 10 z" />
                </marker>)}
              </defs>
              {graph.edges.map(edge => {
                const related = edgeColors.get(edge.from + '-' + edge.to);
                const style: (React.CSSProperties & { '--cloning-edge-color': string }) | undefined = related ? { '--cloning-edge-color': related.color } : undefined;
                return <path
                  key={`${edge.from}-${edge.to}`}
                  className="cloning-graph-edge" data-testid="process-graph-edge"
                  data-edge-from={edge.from}
                  data-edge-to={edge.to}
                  data-highlight={edgeHighlight(edge)}
                  style={style}
                  d={edge.path}
                  markerEnd={`url(#${related ? markerId + '-' + (related.index % highlightColors.length) : markerId})`}
                />;
              })}
            </svg>
            {startingMaterial && graph.startingMaterialSlot && <div className="cloning-graph-starting-material" style={{ left: graph.startingMaterialSlot.x, top: graph.startingMaterialSlot.y, width: graph.startingMaterialSlot.width, height: graph.startingMaterialSlot.height }}>
              {startingMaterial}
            </div>}
            {graph.nodes.map(node => {
              // Every card whose overlay props are unchanged keeps identical values,
              // so it does not re-render while the overlay moves.
              const overlay = cardOverlay.get(node.id);
              return <div
                className="cloning-graph-slot" data-testid={'process-node-slot-' + node.id}
                key={node.id}
                data-highlight={nodeHighlight(node)}
                style={{ left: node.x, top: node.y, width: node.width, height: node.height }}
                data-graph-node-id={node.id}
                onClick={isolateInteractions ? event => event.stopPropagation() : undefined}
              >
                {renderNode({ sourceId: node.id, onOpenDetails, schematicHeight: node.schematicHeight,
                  highlightColor: overlay?.highlightColor, outlineColor: overlay?.outlineColor,
                  highlightRanges: overlay?.ranges })}
              </div>;
            })}
          </div>
        </div></div>}
    </div>
    {showConnectionDocks && <GraphConnectionOverlay graph={graph} activeId={activeId ?? locatedId} relatedIds={highlight} edgeColors={edgeColors} zoom={zoom} viewportRef={viewportRef} />}
    </div>
    {statusPanel?.(locateNode)}
    </div>

  </div>;
}

function CloningGraph({ onInspectSequence, ...location }: GraphLocation & { onInspectSequence?: (id: number) => void }) {
  const { t } = useTranslation('ui');
  const confirmed = useSelector((state: GraphState) => state.cloning);
  const sources = useSelector(({ cloning }: GraphState) => visibleProjectSources(cloning), shallowEqual);
  const { getDocumentViewState, getScheme, getConfirmedSequenceData } = useWorkbenchView();
  const scheme = getScheme(), documentViewState = getDocumentViewState();
  const [panelOpen, setPanelOpen] = React.useState(() => documentViewState?.read('graphSchemeStatusOpen') !== false);
  const [detailsId, setDetailsId] = React.useState<number | null>(null);
  const closeDetails = React.useCallback(() => setDetailsId(null), []);
  const togglePanel = (open: boolean) => { setPanelOpen(open); documentViewState?.write('graphSchemeStatusOpen', open, 'user'); };
  // The guided demo reserves the viewport for the actual cards, not docked copies.
  return <>
    <CloningGraphCanvas {...location} sources={sources} sequences={confirmed.sequences || NO_SEQUENCES}
      showConnectionDocks={!onInspectSequence}
      readMolecule={getConfirmedSequenceData} mainSequenceId={confirmed.mainSequenceId} documentViewState={documentViewState}
      renderNode={props => <NetworkNode {...props} readOnly={!!onInspectSequence} />} onOpenDetails={onInspectSequence ?? setDetailsId}
      emptyContent={onInspectSequence ? undefined : <NewSourceBox presentation="button" />} startingMaterial={onInspectSequence ? undefined : <NewSourceBox presentation="ghost" />}
      toolbar={scheme && <Button variant="text" size="small" aria-pressed={panelOpen} onClick={() => togglePanel(!panelOpen)}>
        {t('collab:scheme.status')}
        {scheme.pending.length > 0 ? <span className="cloning-graph-pending-count" data-testid="scheme-pending-count" aria-label={t('collab:scheme.pending', { count: scheme.pending.length })}>{scheme.pending.length}</span>
          : scheme.complete ? <CheckIcon className="cloning-graph-complete" fontSize="small" /> : null}
      </Button>}
      statusPanel={locate => panelOpen && <SchemeStatusPanel onClose={() => togglePanel(false)} onLocate={locate} />} />
    {detailsId !== null && <GraphStepDetails sourceId={detailsId} onClose={closeDetails} />}
  </>;
}

export default React.memo(CloningGraph);
