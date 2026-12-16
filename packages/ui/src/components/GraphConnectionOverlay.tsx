import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { dockGraphConnections } from './graphConnectionDock';
import { NetworkNodeReferenceTitle } from './NetworkNode';
import './GraphConnectionOverlay.css';

type DockArgs = Parameters<typeof dockGraphConnections>;
type Graph = DockArgs[0];
type GraphNode = Graph['nodes'][number];
type ViewportRef = React.RefObject<HTMLDivElement>;
interface OverlayProps {
  onLocate: (id: number) => void;
  graph: Graph; activeId: DockArgs[1]; relatedIds?: DockArgs[4]; zoom: number; viewportRef: ViewportRef;
  edgeColors: ReadonlyMap<string, { color: string }>;
}

// Pointer ownership follows DOM containment, not React ownership: a Tooltip portal
// belongs to a card in React but is not part of that card's hover surface.
export function useGraphHover(viewportRef: ViewportRef, nodes: Graph['nodes'], zoom: number) {
  const [hoverId, setHoverId] = React.useState<number | null>(null);
  const [focusId, setFocusId] = React.useState<number | null>(null);
  const [inputSource, setInputSource] = React.useState('pointer');
  const activeId = inputSource === 'focus' ? focusId : hoverId ?? focusId;
  const active = React.useRef<number | null>(null);
  React.useLayoutEffect(() => { active.current = activeId; }, [activeId]);
  const owner = React.useRef<HTMLElement | null>(null);
  const point = React.useRef<{ x: number; y: number } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Only a press inside the graph produces pointer-owned focus. Keyboard navigation
  // and script focus stay keyboard-owned, so pressing a card cannot lock its
  // relationship once the pointer has left.
  const keyboard = React.useRef(true);
  const retain = React.useCallback(() => { if (timer.current !== null) clearTimeout(timer.current); timer.current = null; }, []);
  // A docked copy keeps showing the current relationship while it is hovered or pressed.
  const retainActive = React.useCallback(() => {
    retain();
    owner.current = viewportRef.current?.querySelector<HTMLElement>('[data-graph-node-id="' + active.current + '"]') ?? null;
    setHoverId(active.current);
  }, [viewportRef, retain]);
  const release = React.useCallback(() => {
    if (timer.current != null || !owner.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      owner.current = null;
      setHoverId(null);
    }, 280);
  }, []);
  const syncPointer = React.useCallback((target: EventTarget | null) => {
    const viewport = viewportRef.current;
    const slot = target instanceof Element ? target.closest<HTMLElement>('[data-graph-node-id]') : null;
    if (slot && viewport?.contains(slot)) {
      retain(); owner.current = slot;
      setHoverId(Number(slot.dataset.graphNodeId));
    } else if (target instanceof Element && target.closest('.cloning-graph-docked-node') && viewport?.parentElement?.contains(target)) {
      // A copy retains the current relationship, including keyboard-owned docks.
      retainActive();
    } else release();
  }, [viewportRef, retain, retainActive, release]);
  React.useEffect(() => {
    const viewport = viewportRef.current;
    const stage = viewport?.parentElement;
    if (!viewport || !stage) return undefined;
    const move = (event: MouseEvent) => {
      point.current = { x: event.clientX, y: event.clientY };
      setInputSource('pointer');
      syncPointer(event.target);
    };
    const out = (event: MouseEvent) => {
      if (!point.current) return;
      if (!event.relatedTarget) point.current = null;
      syncPointer(event.relatedTarget);
    };
    let tabbing = false;
    const focus = (event: FocusEvent) => {
      const reveal = tabbing && event.type === 'focusin';
      if (event.type === 'focusin') tabbing = false;
      // During focusout activeElement is temporarily body; relatedTarget names the
      // destination and keeps a focused dock mounted until its click is delivered.
      const target = event.type === 'focusout' ? event.relatedTarget : event.target;
      const slot = target instanceof Element ? target.closest<HTMLElement>('[data-graph-node-id]') : null;
      if (slot && viewport.contains(slot)) {
        if (keyboard.current) {
          setInputSource('focus');
          // Tab can leave a partially visible card clipped. Reveal it once, never on scroll.
          if (reveal && target instanceof Element && target.matches('.cloning-node')) {
            slot.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          }
          setFocusId(Number(slot.dataset.graphNodeId));
        } else {
          // A pressed card keeps only the pointer's own hover.
          setInputSource('pointer');
          setFocusId(null);
        }
      } else if (target instanceof Element && target.closest('.cloning-graph-docked-node') && stage.contains(target)) {
        if (keyboard.current) {
          setInputSource('focus');
          setFocusId(active.current);
        } else {
          // A pressed copy keeps its relationship through the click, then follows the pointer.
          setInputSource('pointer');
          setFocusId(null);
          retainActive();
        }
      } else setFocusId(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.metaKey || event.altKey || event.ctrlKey) return;
      keyboard.current = true;
      tabbing = event.key === 'Tab';
    };
    const press = (event: PointerEvent) => {
      keyboard.current = false;
      setInputSource('pointer');
      setFocusId(null);
      if (event.target instanceof Element && event.target.closest('.cloning-graph-docked-node') && stage.contains(event.target)) {
        retainActive();
      }
    };
    const blur = () => { point.current = null; release(); };
    const scroll = () => {
      if (point.current) syncPointer(document.elementFromPoint(point.current.x, point.current.y));
    };
    // Document-level physical events also see movement after a hovered child was
    // removed. React cannot deliver a leave event through an unmounted ancestor.
    // Layout can synthesize mouseover under a stationary cursor, not new input.
    document.addEventListener('mousemove', move, true);
    document.addEventListener('mouseout', out, true);
    document.addEventListener('focusin', focus, true);
    document.addEventListener('focusout', focus, true);
    document.addEventListener('keydown', key, true);
    stage.addEventListener('pointerdown', press, true);
    window.addEventListener('blur', blur);
    stage.addEventListener('scroll', scroll, true);
    return () => {
      retain();
      document.removeEventListener('mousemove', move, true);
      document.removeEventListener('mouseout', out, true);
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('focusout', focus, true);
      document.removeEventListener('keydown', key, true);
      stage.removeEventListener('pointerdown', press, true);
      window.removeEventListener('blur', blur);
      stage.removeEventListener('scroll', scroll, true);
    };
  }, [viewportRef, syncPointer, release, retain, retainActive]);
  React.useLayoutEffect(() => {
    // Layout/data changes can move or remove a card without any pointer event.
    if (owner.current && !nodes.some(node => node.id === Number(owner.current?.dataset.graphNodeId))) {
      retain(); owner.current = null; setHoverId(null);
    }
    if (point.current && document.elementFromPoint) {
      syncPointer(document.elementFromPoint(point.current.x, point.current.y));
    }
  }, [nodes, zoom, syncPointer, retain]);
  return activeId;
}

// Only the already rendered drawing is reused. Navigation owns its own text and focus.
function MapSnapshot({ original }: { original: HTMLElement }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const prefix = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  React.useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return undefined;
    const update = () => {
      const clone = original.cloneNode(true);
      if (!(clone instanceof HTMLElement)) return;
      clone.inert = true;
      // SVG definitions must stay local to the copied map, not duplicate document ids.
      const ids = new Map([...clone.querySelectorAll('[id]')].map(element => [element.id, prefix + '-' + element.id]));
      for (const element of [clone, ...clone.querySelectorAll('*')]) for (const attribute of [...element.attributes]) {
        let value = attribute.value;
        for (const [id, replacement] of ids) value = value.replaceAll('url(#' + id + ')', 'url(#' + replacement + ')');
        const replacement = ids.get(value);
        if (attribute.name === 'id' && replacement !== undefined) value = replacement;
        if ((attribute.name === 'href' || attribute.name === 'xlink:href') && ids.has(value.slice(1))) value = '#' + ids.get(value.slice(1));
        if (value !== attribute.value) element.setAttribute(attribute.name, value);
      }
      container.replaceChildren(clone);
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(original, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style'] });
    return () => observer.disconnect();
  }, [original, prefix]);
  return <div className="cloning-graph-map-snapshot" ref={ref} aria-hidden="true" />;
}

function dockContent(original: HTMLElement) {
  const map = original.querySelector<HTMLElement>('.cloning-node-schematic:not(:empty)');
  const status = original.querySelector<HTMLElement>('.cloning-node-status');
  const meta = original.querySelector<HTMLElement>('.cloning-node-meta');
  const canvas = map?.querySelector<HTMLElement>('.cs-map-canvas');
  const referenceTitle = original.querySelector<HTMLElement>('.cloning-node-reference-title');
  const title = referenceTitle ?? original.querySelector<HTMLElement>('.cloning-node-name');
  return { map, canvas, status, meta, referenceTitle, title };
}

function connector({ x, y, width, height, entry }: ReturnType<typeof dockGraphConnections>[number]) {
  // Offset copies keep a short lead along the viewport edge to the exact wire
  // crossing; aligned copies cover this zero-length lead with their own border.
  const endX = Math.max(x, Math.min(entry.x, x + width));
  const endY = Math.max(y, Math.min(entry.y, y + height));
  return 'M ' + entry.x + ' ' + entry.y + ' L ' + endX + ' ' + entry.y + ' L ' + endX + ' ' + endY;
}

function GraphConnectionOverlay({ onLocate, graph, activeId, relatedIds, edgeColors, zoom, viewportRef }: OverlayProps) {
  const { t } = useTranslation('ui');
  const [view, setView] = React.useState<DockArgs[3] | null>(null);
  const maskId = 'dock-mask-' + React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  React.useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || activeId == null) return undefined;
    const update = () => setView({ left: viewport.scrollLeft, top: viewport.scrollTop, width: viewport.clientWidth, height: viewport.clientHeight });
    update();
    viewport.addEventListener('scroll', update, { passive: true });
    // Maps mount lazily. Only direct neighbours can change the size of a dock.
    const content = new MutationObserver(update);
    for (const { from, to } of graph.edges) {
      if (from !== activeId && to !== activeId) continue;
      const card = viewport.querySelector('[data-graph-node-id="' + (from === activeId ? to : from) + '"] .cloning-node');
      if (card) content.observe(card, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['title'] });
    }
    const observer = new ResizeObserver(update); observer.observe(viewport);
    return () => { content.disconnect(); observer.disconnect(); viewport.removeEventListener('scroll', update); };
  }, [viewportRef, activeId, zoom, graph]);
  if (activeId == null || !view?.width || !view.height) return null;
  const cardFor = (id: number) => viewportRef.current?.querySelector<HTMLElement>('[data-graph-node-id="' + id + '"] .cloning-node');
  const items = dockGraphConnections(graph, activeId, zoom, view, relatedIds, node => {
    const card = cardFor(node.id);
    if (!card) return node.height;
    const { canvas, status, meta, title } = dockContent(card);
    // Size the dock to the native drawing, not the original card's reserved map band.
    // 36px is the dock's 14px vertical padding/border and 22px navigation row.
    return 36 + (meta?.offsetHeight ?? 0) + (title?.offsetHeight ?? 18)
      + (status?.offsetHeight ?? 0) + (canvas?.offsetHeight ?? 0);
  });
  if (!items.length) return null;
  const reveal = (node: GraphNode) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    onLocate(node.id);
    viewport.querySelector<HTMLElement>('[data-graph-node-id="' + node.id + '"] .cloning-node')?.focus({ preventScroll: true });
  };
  return <nav className="cloning-graph-connections" aria-label={t('ui:processGraph.offscreenConnections')}>
    <svg className="cloning-graph-dock-connectors" width={view.width} height={view.height} aria-hidden="true">
      <defs>
        <mask id={maskId} maskUnits="userSpaceOnUse" x={0} y={0} width={view.width} height={view.height}>
          <rect width={view.width} height={view.height} fill="white" />
          {/* Only the leads pass behind real cards. Copies keep their own placement rules. */}
          {graph.nodes.map(node => {
            const x = node.x * zoom - view.left, y = node.y * zoom - view.top;
            const width = node.width * zoom, height = node.height * zoom;
            if (x >= view.width || y >= view.height || x + width <= 0 || y + height <= 0) return null;
            return <rect key={node.id} x={x - 1} y={y - 1} width={width + 2} height={height + 2} fill="black" />;
          })}
        </mask>
      </defs>
      <g mask={'url(#' + maskId + ')'}>{items.map(item => <path key={item.node.id} d={connector(item)} stroke={edgeColors.get(item.edge.from + '-' + item.edge.to)?.color || '#1769AA'} />)}</g>
    </svg>
    {items.map(item => {
      const { node, side, x, y, width, height } = item;
      const original = cardFor(node.id);
      if (!original) return null;
      const { map, status, meta, referenceTitle } = dockContent(original);
      const descriptionId = referenceTitle ? `${maskId}-reference-${node.id}` : undefined;
      const name = original.title;
      const action = t('ui:processGraph.locateConnection', { id: node.id });
      const label = `${action} · ${name}`;
      const color = edgeColors.get(item.edge.from + '-' + item.edge.to)?.color || '#1769AA';
      const style: React.CSSProperties & { '--connection-color': string } = { left: x, top: y, width, height, '--connection-color': color };
      return <button key={node.id} type="button" className="cloning-graph-docked-node"
        data-testid={'graph-docked-node-' + node.id} data-side={side} data-entry-x={item.entry.x} data-entry-y={item.entry.y}
        aria-label={label} aria-describedby={descriptionId} title={[label, meta?.title, status?.textContent].filter(Boolean).join('\n')}
        style={style} onClick={() => reveal(node)}
      >
        <span className="cloning-graph-dock-content" style={{ width: node.width, height: height / zoom, transform: `scale(${zoom})` }}>
          {referenceTitle ? <NetworkNodeReferenceTitle name={name} sourceId={node.id} descriptionId={descriptionId} />
            : <span className="cloning-node-name">{name}</span>}
          {meta && <span className="cloning-node-meta" data-enzymes={meta.dataset.enzymes}>
            {meta.childElementCount ? Array.from(meta.children, child =>
              <span key={child.className} className={child.className}>{child.textContent}</span>) : meta.textContent}
          </span>}
          {status?.childElementCount ? <span className="cloning-node-status">{Array.from(status.children, child =>
            <span key={child.textContent} data-tone={child.getAttribute('data-tone')}>{child.textContent}</span>)}</span> : null}
          {map && <MapSnapshot original={map} />}
          <span className="cloning-graph-dock-action">
            <span className="cloning-graph-connection-direction" aria-hidden="true">{{ top: '↑', bottom: '↓', left: '←', right: '→' }[side]}</span>
            {action}
          </span>
        </span>
      </button>;
    })}
  </nav>;
}

export default React.memo(GraphConnectionOverlay);
