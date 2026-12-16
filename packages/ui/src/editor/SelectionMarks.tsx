import React from 'react';

export const handleWidth = 12;
export const selectionFill = '#2684ff';
export const selectionOpacity = .32;
export const selectionInk = '#202b33';
export const caretColor = '#1769aa';
export const plainVertical = (x: number, y0: number, y1: number) => 'M' + x + ' ' + y0 + ' V' + y1;

/** Keep the opposite endpoint fixed and preserve the pointer's offset inside a wide grab target. */
export function selectionPress(event: React.PointerEvent, focus: number, span: { start: number; end: number } | undefined,
  shiftAnchor: () => number, shiftFocus?: (anchor: number) => number) {
  const handle = event.target instanceof Element ? event.target.closest('[data-selection-handle]')?.getAttribute('data-selection-handle') : null;
  if (!event.shiftKey && span && (handle === 'start' || handle === 'end')) {
    return { handle, anchor: handle === 'start' ? span.end : span.start, offset: span[handle] - focus };
  }
  const anchor = event.shiftKey ? shiftAnchor() : focus;
  return { handle: null, anchor, offset: event.shiftKey && shiftFocus ? shiftFocus(anchor) - focus : 0 };
}

export function SelectionCaret({ x, y, extraHeight = 0, color = caretColor, agent, ...props }:
  { x: number; y: number; extraHeight?: number; color?: string; agent?: boolean } & React.SVGProps<SVGPathElement>) {
  return <path {...props} d={'M' + x + ' ' + (y - 12) + ' v' + (extraHeight + 24)}
    stroke={color} strokeWidth={2} strokeDasharray={agent ? '3 3' : undefined} />;
}

export function SelectionEdge({ path, grab, side, color, agent = false, pairedWidth = handleWidth }: {
  path: string; grab?: string; side: 'start' | 'end'; color: string; agent?: boolean; pairedWidth?: number;
}) {
  // Split overlapping targets at the midpoint without reducing the six outer pixels on either side.
  const trim = Math.max(0, handleWidth - pairedWidth) / 2;
  const shift = (side === 'start' ? -trim : trim) / 2;
  return <g>
    <path data-selection-edge={side} d={path} fill="none" stroke={color} strokeWidth={1.5} strokeDasharray={agent ? '4 3' : undefined} pointerEvents="none" />
    {grab && <path data-selection-handle={side} d={grab} fill="none" stroke="transparent" strokeWidth={handleWidth - trim}
      transform={shift ? `translate(${shift} 0)` : undefined} style={{ pointerEvents: 'stroke', cursor: 'ew-resize' }} />}
  </g>;
}
