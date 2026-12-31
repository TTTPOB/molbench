import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t, useTranslation } from '@molbench/i18n';
import { useProjectView, useEditorChanges, useDocumentViewport, useEditorSourceView, type EditorAccess, type EditorSourceView, type DocumentViewport } from '@molbench/ui/components/WorkbenchViewContext';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { availableCommandIds } from '@molbench/ui/hooks/useCommandShortcuts';
import { overlapArea, placeFloating } from '@molbench/ui/editor/annotations/floatingPlacement';
import { hasUncommittedSequenceInput } from '../editor/editorComposition.ts';
import { selectedSequenceSpan } from '@molbench/ui/editor/sequenceSelectionCommands';
import { acceptsSequenceShortcut, fileShortcuts, historyShortcuts, libraryShortcuts, helpShortcuts, sequenceShortcuts } from './workbenchShortcuts.ts';
import { nativeShortcuts } from './nativeShortcuts.ts';
import { shortcutLabel } from './shortcutLabel.ts';
import './shortcutOverlay.css';

const commands = [...fileShortcuts, ...historyShortcuts, ...libraryShortcuts, ...helpShortcuts, ...sequenceShortcuts, ...nativeShortcuts];
const isQuestion = (event: KeyboardEvent) => event.key === '?' || event.key === '\uFF1F';
const popupOpen = () => [...document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"], [aria-modal="true"], dialog[open]')]
  .some(element => element.checkVisibility({ visibilityProperty: true }));

function currentCommands(event: KeyboardEvent, source: ReturnType<EditorSourceView['getCurrentEditorSource']>, access: EditorAccess,
  owner: ReturnType<DocumentViewport['getDocumentViewState']>, busy: boolean) {
  const ids = availableCommandIds(event);
  const writable = !access.contentBlock;
  const target = event.target;
  const input = target instanceof HTMLTextAreaElement && target.matches('[data-collab-sequence-input]') ? target : null;
  const circle = target instanceof HTMLElement && target.matches('[data-editor-interaction-root][role="group"]');
  if (input || (circle && target.closest('.main-sequence-editor'))) {
    const selection = owner?.read('selection');
    if (input && access.annotationBlock) { ids.delete('undo'); ids.delete('redo'); }
    if (source?.molecule.sequence.length) {
      if (input) ids.add('selectAll');
      if (selection?.sequenceId === source.sequenceId) {
        const span = !selection.fragment && selectedSequenceSpan(selection, source).span;
        if (span || selection.fragment) ids.add('copy');
        if (!access.annotationBlock && !selection.fragment && !busy) {
          if (writable && input && span) ids.add('cut');
          if (writable && input && (span || selection.boundary)) ids.add('paste');
          const focus = owner?.read('focus');
          const stored = focus?.items.length && focus.items.every(item => item.stored);
          if (focus ? stored : writable && input && span) ids.add('deleteFocused');
          if (writable && stored && span) ids.add('deleteFocusedSequence');
        }
      }
    }
  }
  return commands.filter(command => ids.has(command.id));
}

function anchorFor(id: string) {
  const tab = sequenceShortcuts.find(item => item.id === id && !item.toggleMapLayout)?.panel;
  const selector = tab ? '#editor-tab-' + tab : id === 'open' ? 'button[aria-keyshortcuts~="Control+O"]' : `[data-shortcut="${id}"]`;
  for (const element of document.querySelectorAll<HTMLElement>(selector)) {
    if (element.closest(':disabled, [aria-disabled="true"], [inert], [aria-hidden="true"]') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const rect = element.getBoundingClientRect();
    if (element.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) return rect;
  }
  return null;
}

function positionHints(layer: HTMLElement) {
  const boundary = { left: 6, top: 6, right: innerWidth - 6, bottom: innerHeight - 6 };
  const controls = [...document.querySelectorAll('button, h2, [role="tab"], [role="alert"], [role="tooltip"], [role="combobox"]')]
    .filter(node => node.checkVisibility({ visibilityProperty: true }))
    .map(node => node.getBoundingClientRect()).filter(rect => overlapArea(rect, boundary));
  const placed: DOMRect[] = [];
  for (const badge of layer.querySelectorAll<HTMLElement>('[data-anchor]')) {
    const id = badge.dataset.anchor;
    if (!id) continue;
    const target = anchorFor(id);
    if (!target) continue;
    const { width, height } = badge.getBoundingClientRect();
    // Let a badge clear the next row of controls without losing its anchor.
    const tab = id.startsWith('view');
    const canSlide = tab || id === 'save';
    const centre = target.left + target.width / 2;
    const reach = width / 2 + Math.min(width, target.width) / 3;
    const bounds = canSlide ? { ...boundary, left: Math.max(boundary.left, centre - reach), right: Math.min(boundary.right, centre + reach) } : boundary;
    const avoid = [...controls, ...placed].filter(rect => overlapArea(rect, bounds));
    const place = (gap: number) => placeFloating({ target, width, height, boundary: bounds, gap, avoid, slide: canSlide,
      placements: tab ? ['bottom', 'top'] : id === 'open' ? ['right', 'bottom', 'top'] : ['bottom', 'top', 'right', 'left'], zeroOverlap: true });
    const point = place(6) ?? place(1);
    if (!point) continue;
    // Keep the connector on both surfaces, even when placement clamps to the viewport.
    const vertical = point.top >= target.bottom || point.top + height <= target.top;
    if (vertical ? centre < point.left + 4 || centre > point.left + width - 4 : Math.abs(point.top + height - target.bottom) > 1) continue;
    const frame = badge.previousElementSibling as HTMLElement;
    Object.assign(frame.style, { left: target.left + 'px', top: target.top + 'px', width: target.width + 'px', height: target.height + 'px', visibility: 'visible' });
    const side = point.top >= target.bottom ? 'bottom' : point.top + height <= target.top ? 'top' : point.left >= target.right ? 'right' : 'left';
    frame.dataset.side = side;
    Object.assign(badge.style, { left: point.left + 'px', top: point.top + 'px', visibility: 'visible' });
    placed.push(target, new DOMRect(point.left - 3, point.top - 3, width + 6, height + 6));
    const row = layer.querySelector<HTMLElement>(`[data-entry="${id}"]`);
    if (row) row.hidden = true;
  }
  const list = layer.querySelector('dl');
  if (!list?.querySelector('div:not([hidden])')) return;
  const sidebar = document.querySelector('.workbench-folder-sidebar')?.getBoundingClientRect();
  if (sidebar && sidebar.width >= 200 && !controls.some(rect => rect.left < sidebar.right && rect.bottom > innerHeight / 2)) {
    list.style.maxWidth = sidebar.width - 20 + 'px';
    if (list.offsetHeight > innerHeight / 2) list.style.removeProperty('max-width');
  }
  const size = list.getBoundingClientRect();
  const scale = Math.min(1, (innerHeight - 20) / size.height);
  list.style.transform = 'scale(' + scale + ')';
  const width = size.width * scale, height = size.height * scale;
  // Prefer an empty side rail over the active canvas. Never cover another hint.
  const content = [...document.querySelectorAll('.veEditor, [role="tree"], canvas, .cloning-graph-viewport, p, [role="status"]')].map(node => node.getBoundingClientRect());
  let best = Infinity;
  for (const x of [0, 1, .5, .25, .75]) for (const y of [.5, .75, 1, .25, 0]) {
    const rect = new DOMRect(10 + x * (innerWidth - width - 20), 10 + y * (innerHeight - height - 20), width, height);
    const score = placed.reduce((sum, item) => sum + Number(overlapArea(item, rect) > 0) * 1e9, 0)
      + controls.reduce((sum, item) => sum + overlapArea(item, rect) * 5, 0)
      + content.reduce((sum, item) => sum + overlapArea(item, rect), 0);
    if (score >= best) continue;
    best = score;
    Object.assign(list.style, { left: rect.x + 'px', top: rect.y + 'px', visibility: 'visible' });
  }
}

function Hints({ items }: { items: typeof commands }) {
  useTranslation('collab');
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (layer.current) positionHints(layer.current); }, []);
  return createPortal(<div ref={layer} aria-hidden="true" className="shortcut-overlay" data-testid="shortcut-overlay">
    {items.map(({ id, label }) => <React.Fragment key={id}><span /><kbd data-anchor={id}>{shortcutLabel(label)}</kbd></React.Fragment>)}
    <dl data-title={t('collab:shortcuts.title')}>{items.map(({ id, label }) => <div data-entry={id} key={id}>
      <dt>{t('collab:shortcuts.' + id)}</dt><dd><kbd>{shortcutLabel(label)}</kbd></dd>
    </div>)}</dl>
  </div>, document.body);
}

export default function ShortcutOverlay() {
  const { getCurrentEditorSource } = useEditorSourceView();
  const { getEditorAccess } = useEditorChanges();
  const { getDocumentViewState } = useDocumentViewport();
  const { getBusy } = useProjectView();
  const readCommands = useLatestCallback((event: KeyboardEvent) => currentCommands(event, getCurrentEditorSource(), getEditorAccess(), getDocumentViewState(), getBusy()));
  const [items, setItems] = useState<typeof commands | null>(null);
  useEffect(() => {
    const controller = new AbortController(), { signal } = controller;
    let held: string | null = null;
    const dismiss = () => { if (held !== null) setItems(null); };
    const release = () => { dismiss(); held = null; };
    document.addEventListener('keydown', event => {
      // Releasing Shift first changes repeated '?' to '/' on a US keyboard.
      const repeatedTrigger = event.repeat && held !== null && event.code === held;
      if (!isQuestion(event) && !repeatedTrigger) { dismiss(); return; }
      if (event.repeat && !repeatedTrigger) return;
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || !acceptsSequenceShortcut(event)
        || hasUncommittedSequenceInput() || popupOpen()) return;
      if (event.target instanceof Element && event.target.closest('.clipboard')) return;
      // An empty canvas proxy would otherwise start a pending insertion.
      if (event.target instanceof HTMLTextAreaElement && event.target.matches('[data-collab-sequence-input]')) event.preventDefault();
      if (event.repeat) return;
      held = event.code;
      setItems(readCommands(event));
    }, { signal });
    document.addEventListener('keyup', event => {
      if ((held && event.code === held) || isQuestion(event)) release();
      else if (event.key === 'Shift') dismiss();
    }, { capture: true, signal });
    for (const type of ['visibilitychange', 'focusin', 'focusout', 'compositionstart', 'pointerdown', 'scroll']) document.addEventListener(type, dismiss, { capture: true, signal });
    window.addEventListener('blur', release, { signal });
    window.addEventListener('resize', dismiss, { signal });
    return () => controller.abort();
  }, [readCommands]);
  return items && <Hints items={items} />;
}
