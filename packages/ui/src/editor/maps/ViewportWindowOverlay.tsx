import React from 'react';
import useDragCursor from '../../hooks/useDragCursor';
import type { Span } from '@molbench/protocol/schema';

export interface ViewportWindow {
  readonly ranges: readonly Span[];
  readonly position: number;
  readonly step: number;
  readonly label: string;
  readonly onNavigate: (position: number) => void;
}

/** A transparent camera brush keeps map annotations and disclosure menus interactive. */
export default function ViewportWindowOverlay({ ranges, position, step, label, onNavigate, length, left, width, children }: ViewportWindow & { length: number; left: number; width: number; children: React.ReactNode }) {
  const slider = React.useRef<HTMLDivElement>(null);
  const drag = React.useRef<{ pointerId: number; x: number; position: number } | null>(null);
  const { lock, release } = useDragCursor();
  const [hovered, setHovered] = React.useState(false);
  const stop = React.useCallback(() => { drag.current = null; release(); }, [release]);
  const coordinate = (event: React.PointerEvent<HTMLDivElement>) => (event.clientX - event.currentTarget.getBoundingClientRect().left - left) / width * length;
  const navigate = (value: number) => onNavigate(Math.max(0, Math.min(length, value)));
  const updateHover = (event: React.PointerEvent<HTMLDivElement>) => {
    const point = coordinate(event);
    setHovered(ranges.some(range => point >= range.start && point <= range.end) && !(event.target instanceof Element && event.target.closest('button,input,select,textarea,[role="button"],[data-annotation-id],foreignObject')));
  };
  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointerId === event.pointerId) navigate(current.position + (event.clientX - current.x) / width * length);
    else updateHover(event);
  };
  return <div style={{ position: 'relative', touchAction: 'none' }} data-pan-surface={hovered ? '' : undefined}
    onPointerLeave={() => { if (!drag.current) setHovered(false); }}
    onPointerDownCapture={event => {
      // Glyphs own selection/navigation; foreignObject hosts the shared +N disclosure.
      if (event.button !== 0 || event.target instanceof Element && event.target.closest('button,input,select,textarea,[role="button"],[data-annotation-id],foreignObject')) return;
      event.preventDefault(); event.stopPropagation(); slider.current?.focus();
      const point = coordinate(event), inside = ranges.some(range => point >= range.start && point <= range.end);
      drag.current = { pointerId: event.pointerId, x: event.clientX, position: inside ? position : point };
      lock(event.currentTarget, 'grabbing', stop);
      if (!inside) navigate(point);
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMoveCapture={move} onPointerUpCapture={event => {
      if (drag.current?.pointerId !== event.pointerId) return;
      move(event); stop(); updateHover(event); event.currentTarget.releasePointerCapture(event.pointerId);
    }} onPointerCancel={stop} onLostPointerCapture={stop}>
    {children}
    <div ref={slider} role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={length} aria-valuenow={Math.round(position)} tabIndex={0}
      data-testid="viewport-window-overlay" style={{ position: 'absolute', pointerEvents: 'none', left, width, top: 0, bottom: 0, outlineOffset: -2 }}
      onKeyDown={event => {
        const destination = event.key === 'Home' ? 0 : event.key === 'End' ? length : event.key === 'ArrowLeft' ? position - step : event.key === 'ArrowRight' ? position + step : null;
        if (destination !== null) { event.preventDefault(); event.stopPropagation(); navigate(destination); }
      }}>
      {ranges.map((range, i) => <div key={i} data-testid="viewport-window" style={{ position: 'absolute', boxSizing: 'border-box',
        left: range.start / length * width, width: Math.max(2, (range.end - range.start) / length * width), top: 0, bottom: 0,
        border: '1px solid #1976d2', background: 'rgba(25,118,210,.09)' }} />)}
    </div>
  </div>;
}
