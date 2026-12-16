import { useRef } from 'react';
import type { PointerEvent } from 'react';
import useDragCursor from './useDragCursor';
import useLatestCallback from './useLatestCallback';

interface ResizeDragOptions<Start> {
  axis?: 'x' | 'y';
  /** Receives the signed displacement from the press point on every move. */
  move: (delta: number, start: Start) => void;
  /** Runs once when the drag stops; `cancelled` is true when Escape asked to restore `start`. */
  end: (delta: number, start: Start, cancelled: boolean) => void;
}

/** One resize gesture: capture, displacement, page-wide cursor, and cleanup on every ending. */
export default function useResizeDrag<Start>(options: ResizeDragOptions<Start>) {
  const vertical = options.axis === 'y';
  const cursor = useDragCursor();
  const move = useLatestCallback(options.move), end = useLatestCallback(options.end);
  const drag = useRef<{ pointerId: number; element: HTMLElement; origin: number; delta: number; start: Start } | null>(null);
  const finish = (cancelled: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null; cursor.release();
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
    end(current.delta, current.start, cancelled);
  };
  const stop = (event: PointerEvent<HTMLElement>) => { if (drag.current?.pointerId === event.pointerId) finish(false); };
  return {
    /** Returns whether a drag began, so the caller can add its own press-time effects. */
    start(event: PointerEvent<HTMLElement>, start: Start) {
      if (event.button !== 0 || drag.current) return false;
      event.preventDefault(); event.stopPropagation();
      const element = event.currentTarget;
      // preventDefault suppresses the native focus of the keyboard-operable separator.
      element.focus({ preventScroll: true });
      drag.current = { pointerId: event.pointerId, element, origin: vertical ? event.clientY : event.clientX, delta: 0, start };
      element.setPointerCapture(event.pointerId);
      cursor.lock(element, vertical ? 'row-resize' : 'col-resize', finish);
      return true;
    },
    handlers: {
      onPointerMove(event: PointerEvent<HTMLElement>) {
        const current = drag.current;
        if (current?.pointerId !== event.pointerId) return;
        current.delta = (vertical ? event.clientY : event.clientX) - current.origin;
        move(current.delta, current.start);
      },
      onPointerUp: stop, onPointerCancel: stop, onLostPointerCapture: stop,
    },
  };
}
