import { useRef } from 'react';
import type { PointerEvent } from 'react';
import useDragCursor from './useDragCursor';
import useLatestCallback from './useLatestCallback';

interface ResizeDragOptions<Start> {
  /** Receives the horizontal displacement from the press point on every move. */
  move: (dx: number, start: Start) => void;
  /** Runs once when the drag stops; `cancelled` is true when Escape asked to restore `start`. */
  end: (dx: number, start: Start, cancelled: boolean) => void;
}

/** One horizontal resize gesture: capture, displacement, page-wide cursor, and cleanup on every ending. */
export default function useResizeDrag<Start>(options: ResizeDragOptions<Start>) {
  const cursor = useDragCursor();
  const move = useLatestCallback(options.move), end = useLatestCallback(options.end);
  const drag = useRef<{ pointerId: number; element: HTMLElement; x: number; dx: number; start: Start } | null>(null);
  const finish = (cancelled: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null; cursor.release();
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
    end(current.dx, current.start, cancelled);
  };
  const stop = (event: PointerEvent<HTMLElement>) => { if (drag.current?.pointerId === event.pointerId) finish(false); };
  return {
    /** Returns whether a drag began, so the caller can add its own press-time effects. */
    start(event: PointerEvent<HTMLElement>, start: Start) {
      if (event.button !== 0 || drag.current) return false;
      event.preventDefault(); event.stopPropagation();
      const element = event.currentTarget;
      drag.current = { pointerId: event.pointerId, element, x: event.clientX, dx: 0, start };
      element.setPointerCapture(event.pointerId);
      cursor.lock(element, 'col-resize', finish);
      return true;
    },
    handlers: {
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const current = drag.current;
        if (current?.pointerId !== event.pointerId) return;
        current.dx = event.clientX - current.x;
        move(current.dx, current.start);
      },
      onPointerUp: stop, onPointerCancel: stop, onLostPointerCapture: stop,
    },
  };
}
