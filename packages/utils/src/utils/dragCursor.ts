// One opted-in workbench gesture owns the transient cursor policy.
type Pointer = { readonly clientX: number; readonly clientY: number };
type CursorEvent = { readonly target: EventTarget | null; readonly clientX?: number; readonly clientY?: number; readonly touches?: ArrayLike<Pointer> };
type CursorSession = { root: HTMLElement; circular: SVGSVGElement | null; angle: string; cursor: string;
  onEnd: (cancelled: boolean) => void; active?: boolean; dispose?: () => void };
let session: CursorSession | undefined;

export function updateCircularCursor(event: CursorEvent, circle: SVGGraphicsElement | null | undefined) {
  const canvas = circle?.ownerSVGElement;
  if (!canvas?.closest('.cloning-workbench') || !circle) return;
  if (session?.active && session.circular !== canvas) return;
  const matrix = circle.getScreenCTM();
  if (!matrix) return;
  const pointer = event.touches?.[0] ?? event;
  if (pointer.clientX === undefined || pointer.clientY === undefined) return;
  const dx = pointer.clientX - matrix.e, dy = pointer.clientY - matrix.f;
  // The centre has no radial direction; retain the last bearing there.
  if (dx === 0 && dy === 0) return;
  const degrees = Math.round(Math.atan2(dx, -dy) * 180 / Math.PI / 15) * 15;
  const angle = String((degrees % 180 + 180) % 180);
  const node = session?.active ? session.root : canvas;
  const attribute = session?.active ? 'data-workbench-radial-drag-angle' : 'data-ve-radial-cursor-angle';
  if (node.getAttribute(attribute) !== angle) node.setAttribute(attribute, angle);
  // The document marker reports drag state without participating in inherited styles.
  if (session?.active && canvas.ownerDocument.documentElement.getAttribute(attribute) !== angle) canvas.ownerDocument.documentElement.setAttribute(attribute, angle);
  if (session?.circular === canvas) session.angle = angle;
}

export function prepareDragCursor({ event, selectionStartGrabbed, selectionEndGrabbed, cursor, root: interactionRoot }: {
  event?: CursorEvent; selectionStartGrabbed?: boolean; selectionEndGrabbed?: boolean; cursor?: string; root?: HTMLElement;
}, onEnd: (cancelled: boolean) => void) {
  releaseDragCursor();
  const target = event?.target;
  if (!(target instanceof Element)) return;
  const root = interactionRoot ?? target.closest<HTMLElement>('[data-editor-interaction-root], .veVectorInteractionWrapper');
  if (!root?.closest('.cloning-workbench')) return;
  const handle = selectionStartGrabbed || selectionEndGrabbed || target.closest('.veCaret');
  const circular = handle ? null : target.closest('.veCircularView')?.querySelector<SVGSVGElement>('.circularViewSvg') ?? null;
  session = { root, circular, angle: circular?.getAttribute('data-ve-radial-cursor-angle') ?? '0',
    cursor: cursor ?? getComputedStyle(handle ? target : circular ?? root).cursor, onEnd };
}
export function lockDragCursor() {
  if (!session || session.active) return;
  const current = session, html = current.root.ownerDocument.documentElement;
  const doc = current.root.ownerDocument, win = doc.defaultView;
  if (!win) return;
  current.active = true;
  current.root.setAttribute('data-ve-drag-cursor', '');
  html.style.setProperty('--workbench-locked-cursor', current.cursor);
  html.setAttribute('data-workbench-drag-cursor', '');
  if (current.circular) {
    current.root.setAttribute('data-workbench-radial-drag-angle', current.angle);
    html.setAttribute('data-workbench-radial-drag-angle', current.angle);
  }
  // Only Escape cancels; every other ending keeps what the gesture produced.
  const finish = () => current.onEnd(false);
  const keyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); current.onEnd(true); } };
  const focusOut = (event: FocusEvent) => { if (!(event.relatedTarget instanceof Node) || !current.root.contains(event.relatedTarget)) finish(); };
  doc.addEventListener('mouseup', finish, true);
  doc.addEventListener('pointercancel', finish, true);
  doc.addEventListener('keydown', keyDown, true);
  win.addEventListener('blur', finish);
  current.root.addEventListener('focusout', focusOut);
  current.dispose = () => {
    doc.removeEventListener('mouseup', finish, true);
    doc.removeEventListener('pointercancel', finish, true);
    doc.removeEventListener('keydown', keyDown, true);
    win.removeEventListener('blur', finish);
    current.root.removeEventListener('focusout', focusOut);
    current.root.removeAttribute('data-ve-drag-cursor');
    current.root.removeAttribute('data-workbench-radial-drag-angle');
    if (current.circular && current.circular.getAttribute('data-ve-radial-cursor-angle') !== current.angle) current.circular.setAttribute('data-ve-radial-cursor-angle', current.angle);
    html.removeAttribute('data-workbench-radial-drag-angle');
    html.removeAttribute('data-workbench-drag-cursor');
    html.style.removeProperty('--workbench-locked-cursor');
  };
}
export function releaseDragCursor(root = session?.root) {
  if (!session || session.root !== root) return false;
  session.dispose?.(); session = undefined;
  return true;
}
