import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';

export type ViewSize = { width: number; height: number };
const resizeEvent = 'molbench-layout-resize';

/** Resize chrome can announce a preview before its final CSS dimensions are committed. */
export function notifyLayoutResize(scope: HTMLElement) {
  scope.ownerDocument.dispatchEvent(new CustomEvent(resizeEvent, { detail: scope }));
}

// Sizes and slider parameters share one settling policy and release lifecycle.
function createLayoutSettler<Value>({ element, read, equal, valid, publish, previews = false }: {
  element: HTMLElement; read: () => Value; equal: (a: Value, b: Value) => boolean;
  valid: (value: Value) => boolean; publish: (value: Value, pending: boolean) => void; previews?: boolean;
}) {
  const doc = element.ownerDocument, win = doc.defaultView;
  if (!win) return null;
  let settled = read(), initialized = false, previewing = false, pending = false, pointerHeld = false, keyHeld = false;
  let timer: ReturnType<typeof setTimeout> | undefined, frame: number | undefined;
  let windowWidth = win.innerWidth, windowHeight = win.innerHeight;
  const commit = () => {
    clearTimeout(timer); timer = undefined; previewing = false; pending = false;
    const next = read();
    if (valid(next)) { settled = next; initialized = true; }
    publish(settled, false);
  };
  const queue = (preview = false) => {
    // A nested ResizeObserver may run before the iframe/window resize event.
    if (previews && (windowWidth !== win.innerWidth || windowHeight !== win.innerHeight)) previewing = true;
    windowWidth = win.innerWidth; windowHeight = win.innerHeight;
    const next = read();
    if (!valid(next)) return;
    // Opening, editing and restoring content must project their camera before paint.
    // Only an explicit resize or an actively manipulated slider may defer geometry.
    const slider = !previews && (pointerHeld || keyHeld)
      && doc.activeElement?.matches('input[type="range"], [role="slider"]');
    if (!initialized || (!preview && !previewing && !slider)) { commit(); return; }
    if (!preview && equal(next, settled) && timer === undefined) { previewing = false; return; }
    clearTimeout(timer); pending = true; publish(settled, true);
    timer = setTimeout(() => {
      timer = undefined;
      // A held divider or slider keeps the real scene frozen, even if the pointer pauses.
      if (!pointerHeld && !keyHeld) commit();
    }, 150);
  };
  const preview = (event: Event) => {
    const scope = (event as CustomEvent<HTMLElement>).detail;
    if (scope.contains(element)) { previewing = true; queue(true); }
  };
  // Release precedes React's final CSS/slider commit. Read it on the next frame.
  const finish = () => {
    pointerHeld = false; keyHeld = false;
    if (!pending && !previewing) return;
    previewing = false;
    if (frame !== undefined) win.cancelAnimationFrame(frame);
    frame = win.requestAnimationFrame(() => { frame = undefined; commit(); });
  };
  const pointerStart = () => { pointerHeld = true; };
  const keyStart = (event: KeyboardEvent) => { keyHeld = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key); };
  const windowResize = () => {
    // A late notification must not cover a scene already measured at this window size.
    if (windowWidth === win.innerWidth && windowHeight === win.innerHeight && !previewing) return;
    previewing = true; queue(true);
  };
  if (previews) {
    doc.addEventListener(resizeEvent, preview);
    win.addEventListener('resize', windowResize);
  }
  win.addEventListener('blur', finish);
  doc.addEventListener('pointerdown', pointerStart, true);
  doc.addEventListener('keydown', keyStart, true);
  for (const event of ['pointerup', 'pointercancel', 'keyup']) doc.addEventListener(event, finish, true);
  return {
    queue,
    dispose() {
      clearTimeout(timer);
      if (frame !== undefined) win.cancelAnimationFrame(frame);
      if (previews) {
        doc.removeEventListener(resizeEvent, preview);
        win.removeEventListener('resize', windowResize);
      }
      win.removeEventListener('blur', finish);
      doc.removeEventListener('pointerdown', pointerStart, true);
      doc.removeEventListener('keydown', keyStart, true);
      for (const event of ['pointerup', 'pointercancel', 'keyup']) doc.removeEventListener(event, finish, true);
    },
  };
}

const readClientSize = (element: HTMLElement): ViewSize => ({ width: element.clientWidth, height: element.clientHeight });
const sameSize = (a: ViewSize, b: ViewSize) => a.width === b.width && a.height === b.height;

/** Keep the mounted scene and its analysis cache while a changing container settles. */
export default function useSettledSize<T extends HTMLElement>(ref: RefObject<T | null>, axis: 'width' | 'both' = 'both', readSize: (element: T) => ViewSize = readClientSize, beforePaint = false) {
  const [state, setState] = useState({ width: 0, height: 0, pending: false });
  const published = useRef(state);
  const reader = useRef(readSize); reader.current = readSize;
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const settler = createLayoutSettler({ element, previews: true,
      read: () => {
        const size = reader.current(element);
        return { width: Math.round(size.width), height: axis === 'width' ? 0 : Math.round(size.height) };
      },
      equal: sameSize,
      valid: size => size.width > 0 && (axis === 'width' || size.height > 0),
      publish: (size, pending) => {
        // A post-commit measurement must not dispatch another no-op layout update.
        if (sameSize(published.current, size) && published.current.pending === pending) return;
        published.current = { ...size, pending }; setState(published.current);
      },
    });
    if (!settler) return;
    refresh.current = settler.queue; settler.queue();
    // Only a fixed viewport that owns a camera needs a synchronous correction.
    // Auto-height previews must not change their own observed size during delivery.
    const observer = new ResizeObserver(() => {
      if (beforePaint) flushSync(() => settler.queue());
      else settler.queue();
    });
    // Camera viewports have a fixed outer box. Reflow may remove an old scene's
    // horizontal scrollbar, but that must not resize the box being observed.
    observer.observe(element, { box: beforePaint ? 'border-box' : 'content-box' });
    return () => { observer.disconnect(); settler.dispose(); };
  }, [ref, axis, beforePaint]);
  useLayoutEffect(() => { refresh.current(); }, [readSize]);
  // The observed outer box deliberately excludes scrollbar changes. Reconcile
  // the usable client area after scene commits, still before the camera paints.
  useLayoutEffect(() => { if (beforePaint) refresh.current(); });
  return state;
}

/** The thumb follows input immediately; expensive geometry follows its settled value. */
export function useSettledLayoutValue<Value>(value: Value, ref: RefObject<HTMLElement | null>) {
  const [state, setState] = useState({ value, pending: false });
  const latest = useRef(value); latest.current = value;
  const refresh = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const settler = createLayoutSettler({ element, read: () => latest.current, equal: Object.is, valid: () => true,
      publish: (next, pending) => setState(current => Object.is(current.value, next) && current.pending === pending ? current : { value: next, pending }),
    });
    if (!settler) return;
    refresh.current = settler.queue; settler.queue();
    return () => settler.dispose();
  }, [ref]);
  useLayoutEffect(() => { refresh.current(); }, [value]);
  return state;
}
