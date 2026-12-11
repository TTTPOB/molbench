import { useCallback, useEffect, useRef } from 'react';
import { prepareDragCursor, lockDragCursor, releaseDragCursor } from '@molbench/utils/dragCursor';

/** Reuse the document cursor lock for pointer or mouse gestures outside the DNA canvas. `onEnd` receives true when Escape cancelled the gesture. */
export default function useDragCursor() {
  const owner = useRef<HTMLElement | null>(null);
  const release = useCallback(() => {
    if (owner.current) releaseDragCursor(owner.current);
    owner.current = null;
  }, []);
  useEffect(() => release, [release]);
  const lock = useCallback((root: HTMLElement, cursor: string, onEnd?: (cancelled: boolean) => void) => {
    owner.current = root;
    prepareDragCursor({ event: { target: root }, root, cursor }, cancelled => { release(); onEnd?.(cancelled); });
    lockDragCursor();
  }, [release]);
  return { lock, release };
}
