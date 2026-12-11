import { useLayoutEffect, useState, type ReactElement, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { fragmentGeometry } from '@molbench/protocol/fragmentSelection';
import type { Span } from '@molbench/protocol/schema';
import type { MapSelectionOverlay } from './oveDrawingAdapter';

const tau = 2 * Math.PI;
/** Canonical duplex overlays join the owned drawing's axis transform, including PNG exports. */
export default function CircularFragmentOverlay({ root, selection, peers, length, circular, paint }: {
  root: RefObject<HTMLDivElement | null>; selection?: ViewSelection | null; peers?: readonly MapSelectionOverlay[]; length: number; circular: boolean; paint: ReactElement;
}) {
  const [axis, setAxis] = useState<{ target: Element; radius: number } | null>(null);
  useLayoutEffect(() => {
    const node = root.current?.querySelector('[data-drawing-axis]'), radius = Number(node?.getAttribute('r'));
    const target = node?.parentElement;
    setAxis(previous => target && radius > 0 ? previous?.target === target && previous.radius === radius ? previous : { target, radius } : null);
  }, [root, paint]);
  if (!axis || !length) return null;
  const point = (position: number, radius: number) => [Math.sin(position / length * tau) * radius, -Math.cos(position / length * tau) * radius];
  const arc = (span: Span, radius: number) => {
    const middle = (span.start + span.end) / 2;
    return 'M' + point(span.start, radius).join(',') + [middle, span.end].map(end => ' A' + radius + ',' + radius + ' 0 0 1 ' + point(end, radius).join(',')).join('');
  };
  const layers = [...(selection?.fragment ? [{ selection, color: '#2684ff', human: true }] : []),
    ...(peers ?? []).filter(peer => peer.selection.fragment).map(peer => ({ ...peer, human: false }))];
  return createPortal(<g data-duplex-selection-overlay="true" pointerEvents="none">
    {layers.map(({ selection, color, human }, index) => {
    const fragment=selection.fragment;
    if(!fragment)return null;
    const geometry = fragmentGeometry(fragment, { length, circular });
    return <g key={index} data-selection-actor={human ? 'human' : 'agent'}>
      {[geometry.watson, geometry.crick].map((span, strand) => <path key={strand} data-selection-strand={strand === 0 ? 1 : -1}
        data-selected-start={span.start} data-selected-end={span.end} d={arc(span, axis.radius + (strand === 0 ? 6 : -6))} stroke={color} opacity={.4} strokeWidth={10} fill="none" />)}
      {[fragment.left, fragment.right].map((end, side) => <path key={side} data-fragment-edge={side === 0 ? 'start' : 'end'}
        d={'M' + point(end.top.position, axis.radius + 11).join(',') + ' L' + point(end.top.position, axis.radius).join(',') + ' L' + point(end.bottom.position, axis.radius).join(',') + ' L' + point(end.bottom.position, axis.radius - 11).join(',')}
        stroke={color} strokeWidth={1.5} fill="none" />)}
      {human && [fragment.left, fragment.right].map((end,side)=><path key={side} data-drawing-handle={side===0?'start':'end'}
        d={'M'+point(end.top.position,axis.radius+11).join(',')+' L'+point(end.top.position,axis.radius).join(',')+' L'+point(end.bottom.position,axis.radius).join(',')+' L'+point(end.bottom.position,axis.radius-11).join(',')}
        fill="none" stroke="transparent" strokeWidth={12} style={{pointerEvents:'stroke',cursor:'ew-resize'}}/>)}

    </g>;
  })}</g>, axis.target);
}
