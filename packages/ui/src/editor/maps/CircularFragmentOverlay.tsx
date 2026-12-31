import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { fragmentGeometry } from '@molbench/protocol/fragmentSelection';
import type { Span } from '@molbench/protocol/schema';

export interface MapSelectionOverlay {
  readonly selection: ViewSelection;
  readonly color: string;
  readonly className?: string;
  readonly title?: string;
}

const tau = 2 * Math.PI;
/** Canonical duplex overlays join the owned drawing's axis transform, including PNG exports. */
export default function CircularFragmentOverlay({ radius, selection, peers, length, circular }: {
  radius: number; selection?: ViewSelection | null; peers?: readonly MapSelectionOverlay[]; length: number; circular: boolean;
}) {
  if (!length) return null;
  const point = (position: number, radius: number) => [Math.sin(position / length * tau) * radius, -Math.cos(position / length * tau) * radius];
  const arc = (span: Span, radius: number) => {
    const middle = (span.start + span.end) / 2;
    return 'M' + point(span.start, radius).join(',') + [middle, span.end].map(end => ' A' + radius + ',' + radius + ' 0 0 1 ' + point(end, radius).join(',')).join('');
  };
  const layers = [...(selection?.fragment ? [{ selection, color: '#2684ff', human: true }] : []),
    ...(peers ?? []).filter(peer => peer.selection.fragment).map(peer => ({ ...peer, human: false }))];
  return <g data-duplex-selection-overlay="true" pointerEvents="none">
    {layers.map(({ selection, color, human }, index) => {
      const fragment = selection.fragment;
      if (!fragment) return null;
      const geometry = fragmentGeometry(fragment, { length, circular });
      return <g key={index} data-selection-actor={human ? 'human' : 'agent'}>
        {[geometry.watson, geometry.crick].map((span, strand) => <path key={strand} data-selection-strand={strand === 0 ? 1 : -1}
          data-selected-start={span.start} data-selected-end={span.end} d={arc(span, radius + (strand === 0 ? 6 : -6))} stroke={color} opacity={.4} strokeWidth={10} fill="none" />)}
        {[fragment.left, fragment.right].map(({ top, bottom }, side) => {
          const edge = side === 0 ? 'start' : 'end';
          const d = `M${point(top.position, radius + 11)} L${point(top.position, radius)} L${point(bottom.position, radius)} L${point(bottom.position, radius - 11)}`;
          return <g key={edge} fill="none">
            <path data-fragment-edge={edge} d={d} stroke={color} strokeWidth={1.5} />
            {human && <path data-drawing-handle={edge} d={d} stroke="transparent" strokeWidth={12} style={{ pointerEvents: 'stroke', cursor: 'ew-resize' }} />}
          </g>;
        })}
      </g>;
    })}
  </g>;
}
