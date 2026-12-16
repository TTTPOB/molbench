import React from 'react';
import { createPortal } from 'react-dom';
import { Button, Divider, IconButton, Paper, Tooltip } from '@mui/material';
import LabelOutlined from '@mui/icons-material/LabelOutlined';
import ContentCopy from '@mui/icons-material/ContentCopy';
import AddBoxOutlined from '@mui/icons-material/AddBoxOutlined';
import SvgIcon from '@mui/material/SvgIcon';
import MoreHoriz from '@mui/icons-material/MoreHoriz';
import { useTranslation } from '@molbench/i18n';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { useEditorContextMenu, type SelectionAction, type SelectionOperationAction } from '../EditorContextMenu';
import { useWorkbenchView } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import OperationTypeIcon, { ForwardPrimerIcon, ReversePrimerIcon } from '../../components/OperationTypeIcon';
import { overlapArea, type FloatingRect } from '../annotations/floatingPlacement';
import { floatingPaper } from '../../theme/workbenchTheme';
import { isRestoredRowScroll } from './RowView';

const icons = { forwardPrimer: <ForwardPrimerIcon fontSize="small"/>, reversePrimer: <ReversePrimerIcon fontSize="small"/>, annotation: <LabelOutlined fontSize="small"/>, copy: <ContentCopy fontSize="small"/>, pinReference: <SvgIcon fontSize="small"><path fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round" d="M13 2l9 9m-8-8L8 9l-5 1 11 11 1-5 6-6M8.5 15.5 2 22" /></SvgIcon>, newMaterial: <AddBoxOutlined fontSize="small"/> };
const intersect = (a: FloatingRect, b: FloatingRect): FloatingRect => ({ left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) });
const visibleMenus = () => Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter(menu => getComputedStyle(menu).visibility === 'visible' && !menu.closest('[aria-hidden="true"]'));
const recoveryContext = React.createContext<(() => void) | null>(null);
export const useSelectionActionsRecovery = () => React.useContext(recoveryContext);
type Position = { left: number; top: number };
type Gesture = { pane: HTMLElement; label?: DOMRect };
type Reveal = Gesture & { selection: ViewSelection };

function circularLabelBox(target: EventTarget | null) {
  if (!(target instanceof SVGElement) || !target.closest('[data-testid="canonical-circular-map"]')) return;
  return target.closest('text[data-title]')?.getBoundingClientRect();
}

/** One overlay host serves the existing sequence, linear and circular panes. */
export function MainSelectionActions({ rootRef, recoverDrawingPanel, readOnly, children }: { recoverDrawingPanel: () => string; rootRef: React.RefObject<HTMLDivElement | null>; readOnly: boolean; children: React.ReactNode }) {
  const view = useWorkbenchView(), analysis = useSequenceAnalysis();
  const owner = view.getDocumentViewState();
  const read = React.useCallback(() => owner?.read('selection') ?? null, [owner]);
  const subscribe = React.useCallback((listener: () => void) => owner?.subscribe(listener) ?? (() => {}), [owner]);
  const selection = React.useSyncExternalStore(subscribe, read, read);
  const menu = useEditorContextMenu(() => {
    const source = view.getCurrentEditorSource();
    if (!source) throw new Error('Selection actions require the current editor source');
    return { ...source, selection: owner?.read('selection'), readOnly, copyOptions: owner?.read('display').copyOptions };
  });
  const [reveal, setReveal] = React.useState<Reveal | null>(null);
  const frame = React.useRef<number | null>(null), gesture = React.useRef<Gesture | null>(null);
  const latest = React.useRef({ selection, menu }); latest.current = { selection, menu };
  const dismiss = React.useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null; setReveal(null);
  }, []);
  const paneAt = React.useCallback((target: EventTarget | null) => {
    const pane = target instanceof Element ? target.closest<HTMLElement>('[role="tabpanel"]') : null;
    return pane && rootRef.current?.contains(pane) && pane.querySelector('[data-canonical-row],[data-testid="canonical-circular-map"]') ? pane : null;
  }, [rootRef]);
  const show = React.useCallback((target: HTMLElement | string | null, label?: DOMRect) => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => { frame.current = requestAnimationFrame(() => {
      frame.current = null;
      // Recovery can switch tabs. Resolve the pane after the drawing has mounted.
      const pane = typeof target === 'string' ? paneAt(rootRef.current?.querySelector<HTMLElement>('[id="editor-pane-' + target + '"]') ?? null) : target;
      const value = latest.current.selection;
      if (pane?.isConnected && value?.location?.parts[0]?.span) setReveal({ selection: value, pane, label });
    }); });
  }, [paneAt, rootRef]);
  const recover = () => show(recoverDrawingPanel());
  React.useEffect(() => {
    const root = rootRef.current; if (!root) return;
    const down = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-testid="selection-toolbar"]')) return;
      const pane = paneAt(event.target);
      if (!pane) return;
      if (event.button === 0) {
        // Collapsing a dock on pointerdown moves the next label before the click lands.
        const label = circularLabelBox(event.target);
        if (!label) dismiss();
        gesture.current = event.target instanceof Element && !event.target.closest('button,input,textarea,select,[contenteditable="true"]') ? { pane, label } : null;
      }
    };
    const up = () => { if (gesture.current) show(gesture.current.pane, gesture.current.label); gesture.current = null; };
    const context = (event: MouseEvent) => { const pane = paneAt(event.target); if (pane) show(pane, circularLabelBox(event.target)); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (visibleMenus().length > 0) return;
        dismiss(); return;
      }
      if (event.target instanceof Element && event.target.closest('[data-testid="selection-toolbar"]')) return;
      const pane = paneAt(event.target); if (!pane) return;
      if (event.shiftKey && event.key === 'F10') {
        event.preventDefault(); event.stopPropagation(); show(pane);
        const rect = (pane.querySelector('[data-canonical-row],[data-testid="canonical-circular-map"]') ?? pane).getBoundingClientRect(), value = latest.current.selection;
        latest.current.menu.open({ hit: null, boundary: value?.boundary ?? { position: value?.location?.parts[0]?.span?.start ?? 0 }, clientX: rect.left + 24, clientY: rect.top + 24 });
      } else if (event.key.startsWith('Arrow') || event.key === 'Home' || event.key === 'End' || (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') dismiss();
    };
    const keyup = (event: KeyboardEvent) => {
      if (event.shiftKey && ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key) || (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') show(paneAt(event.target));
    };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Element && (event.target.closest('[data-testid="selection-toolbar"],[role="menu"],[data-selection-recovery]') || visibleMenus().length > 0)) return;
      if (event.target instanceof Node && !root.contains(event.target)) dismiss();
    };
    const scroll = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-testid="selection-toolbar"]')) return;
      if (frame.current === null && event.target instanceof Node && root.contains(event.target) && !isRestoredRowScroll(event.target) && visibleMenus().length === 0) dismiss();
    };
    root.addEventListener('pointerdown', down, true); root.addEventListener('pointerup', up, true);
    root.addEventListener('pointercancel', dismiss); root.addEventListener('contextmenu', context, true);
    document.addEventListener('keydown', key, true); root.addEventListener('keyup', keyup, true);
    root.addEventListener('wheel', dismiss, { passive: true }); root.addEventListener('scroll', scroll, true);
    document.addEventListener('pointerdown', outside, true); window.addEventListener('resize', dismiss);
    return () => {
      root.removeEventListener('pointerdown', down, true); root.removeEventListener('pointerup', up, true);
      root.removeEventListener('pointercancel', dismiss); root.removeEventListener('contextmenu', context, true);
      document.removeEventListener('keydown', key, true); root.removeEventListener('keyup', keyup, true);
      root.removeEventListener('wheel', dismiss); root.removeEventListener('scroll', scroll, true);
      document.removeEventListener('pointerdown', outside, true); window.removeEventListener('resize', dismiss);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [rootRef, paneAt, show, dismiss]);
  const visible = reveal && reveal.selection === selection && reveal.pane.isConnected && !menu.isDialogOpen;
  return <recoveryContext.Provider value={recover}>{children}{menu.element}
    {visible && analysis.phase === 'ready' && <SelectionToolbar pane={reveal.pane} label={reveal.label} selection={selection} length={analysis.analysis.content.length}
      actions={menu.selectionActions} operationActions={menu.operationActions} moreOpen={menu.isSelectionMoreOpen} dismiss={dismiss}
      onMore={anchor => { const rect = reveal.pane.getBoundingClientRect(); menu.open({ hit: null, boundary: { position: selection?.location?.parts[0]?.span?.start ?? 0 }, clientX: rect.left + 24, clientY: rect.top + 24, toolbar: { anchor, exclude: menu.selectionActions.map(action => action.id) } }); }}
      onReturnFocus={() => (reveal.pane.querySelector<HTMLElement>('[data-testid="sequence-edit-input"],[data-editor-interaction-root]'))?.focus({ preventScroll: true })} />}
  </recoveryContext.Provider>;
}

function SelectionToolbar({ pane, label, selection, length, actions, operationActions, moreOpen, dismiss, onMore, onReturnFocus }: {
  pane: HTMLElement; label?: DOMRect; selection: ViewSelection | null; length: number;
  actions: readonly SelectionAction[]; operationActions: readonly SelectionOperationAction[]; moreOpen: boolean;
  dismiss: () => void; onMore: (anchor: HTMLElement) => void; onReturnFocus: () => void;
}) {
  const { t } = useTranslation();
  const content = React.useRef<HTMLDivElement>(null);
  const [position, setPosition] = React.useState<Position | null>(null), [compact, setCompact] = React.useState(false), [docked, setDocked] = React.useState(false);
  const [tab, setTab] = React.useState(0), [menuRevision, setMenuRevision] = React.useState(0);
  const primary = actions.filter(action => action.id !== 'pinReference');
  const pin = actions.find(action => action.id === 'pinReference');
  const allActions = [...primary, { enabled: true }, ...operationActions, ...(pin ? [pin] : [])];
  const activeTab = allActions[tab]?.enabled ? tab : Math.max(0, allActions.findIndex(action => action.enabled));
  React.useEffect(() => {
    const containsMenu = (node: Node) => node instanceof Element && (node.matches('[role="menu"]') || !!node.querySelector('[role="menu"]'));
    const observer = new MutationObserver(records => { if (records.some(record => [...record.addedNodes, ...record.removedNodes].some(containsMenu))) setMenuRevision(value => value + 1); });
    observer.observe(document.body, { childList: true, subtree: true });
    const settled = (event: TransitionEvent) => { if (event.target instanceof Node && containsMenu(event.target)) setMenuRevision(value => value + 1); };
    document.addEventListener('transitionend', settled);
    return () => { observer.disconnect(); document.removeEventListener('transitionend', settled); };
  }, []);
  React.useLayoutEffect(() => {
    const surface = content.current; if (!surface || !selection) return;
    const drawing = pane.querySelector<HTMLElement>('[data-canonical-row],[data-testid="canonical-circular-map"]');
    if (!drawing) return;
    const paneBox = drawing.getBoundingClientRect();
    const boundary = intersect(paneBox, { left: 8, top: 8, right: window.innerWidth - 8, bottom: window.innerHeight - 8 });
    boundary.left += 8; boundary.right -= 8; boundary.top += 8; boundary.bottom -= 8;
    const marks = Array.from(pane.querySelectorAll<SVGGraphicsElement>('[data-selection-actor="human"] [data-selected-start],.selectionLayer:not(.molbench-agent-selection)'));
    const boxes = marks.map(mark => mark.getBoundingClientRect()).filter(rect => overlapArea(rect, boundary) > 0);
    const span = selection.location?.parts[0]?.span;
    const endpoint = span?.[selection.activeEnd === 'start' ? 'start' : 'end'] ?? 0;
    const coordinate = endpoint > length ? endpoint % length || length : endpoint;
    const selected = marks.find(mark => coordinate >= Number(mark.dataset.selectedStart) && coordinate <= Number(mark.dataset.selectedEnd) && overlapArea(mark.getBoundingClientRect(), boundary) > 0);
    const row = selected && Array.from(pane.querySelectorAll('svg[data-row-number]')).find(scene => overlapArea(scene.getBoundingClientRect(), selected.getBoundingClientRect()) > 0);
    const fragments = row ? boxes.filter(rect => overlapArea(rect, row.getBoundingClientRect()) > 0) : boxes;
    const target = fragments.length ? intersect({ left: Math.min(...fragments.map(rect => rect.left)), right: Math.max(...fragments.map(rect => rect.right)), top: Math.min(...fragments.map(rect => rect.top)), bottom: Math.max(...fragments.map(rect => rect.bottom)) }, boundary) : boundary;
    const menus = visibleMenus().map(menu => menu.getBoundingClientRect());
    const camera = Array.from(drawing.querySelector('[data-map-controls]')?.children ?? [], group => group.getBoundingClientRect());
    // Protect the clicked label's local band, including adjacent labels and their group badges.
    const labelBand = label && {
      left: label.left >= (boundary.left + boundary.right) / 2 ? label.left - 32 : boundary.left,
      right: label.left >= (boundary.left + boundary.right) / 2 ? boundary.right : label.right + 32,
      top: label.top - 2 * label.height, bottom: label.bottom + 2 * label.height,
    };
    const ring = labelBand && drawing.querySelector('[data-map-backbone] circle')?.getBoundingClientRect();
    const obstacles = [...boxes, ...menus, ...camera, ...(labelBand ? [labelBand] : []), ...(ring ? [ring] : [])];
    const width = surface.offsetWidth, height = surface.offsetHeight;
    const left = Math.max(boundary.left, Math.min((target.left + target.right - width) / 2, boundary.right - width));
    const free = (x: number, y: number) => obstacles.every(rect => !overlapArea({ left: x, right: x + width, top: y, bottom: y + height }, rect));
    const positions = [{ left, top: target.top - height - 8 }, { left, top: target.bottom + 8 }];
    if (labelBand) {
      positions.unshift({ left, top: labelBand.top - height - 8 });
      const belowCamera = Math.max(boundary.top, ...camera.map(rect => rect.bottom));
      const edges = [boundary.left, boundary.right - width];
      positions.push(...edges.map(x => ({ left: x, top: target.bottom + 8 })));
      for (const x of edges) {
        positions.push({ left: x, top: labelBand.top - height - 8 }, { left: x, top: belowCamera });
      }
    }
    const floating = positions.find(({ left: x, top: y }) => x >= boundary.left && x + width <= boundary.right && y >= boundary.top && y + height <= boundary.bottom && free(x, y));
    if (floating && !docked) { setPosition(floating); return; }
    if (!compact) { setCompact(true); return; }
    // The pane slot opens only while docked; row metrics and analysis inputs stay unchanged.
    if (!docked) { setDocked(true); return; }
    const dock = pane.querySelector<HTMLElement>('[data-selection-dock]')?.getBoundingClientRect();
    if (!dock) return;
    const dockTop = dock.top + (dock.height - height) / 2;
    const dockLeft = Math.max(dock.left + 8, Math.min(boundary.left, dock.right - width - 8));
    const choices = [dockLeft, ...menus.flatMap(rect => [rect.left - width - 8, rect.right + 8])];
    const x = choices.find(value => value >= dock.left + 8 && value + width <= dock.right - 8 && free(value, dockTop));
    setPosition({ left: x ?? dockLeft, top: dockTop });
  }, [pane, label, selection, length, compact, docked, moreOpen, menuRevision]);
  React.useLayoutEffect(() => {
    if (position && document.activeElement?.matches('[data-selection-recovery]:focus-visible')) {
      content.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus({ preventScroll: true });
    }
  }, [position]);
  const invoke = (action: SelectionAction | SelectionOperationAction) => { if (!action.enabled) return; dismiss(); action.invoke(); };
  const renderAction = (action: SelectionAction, index: number) => compact
      ? <Tooltip key={action.id} title={action.label} placement={action === pin && !docked && operationActions.length ? 'bottom' : 'top'}><span><IconButton size="small" data-shortcut={action.id === 'annotation' ? 'newFeature' : action.id} aria-label={action.label} disabled={!action.enabled} tabIndex={activeTab === index ? 0 : -1} onClick={() => invoke(action)}>{icons[action.id]}</IconButton></span></Tooltip>
      : <Tooltip key={action.id} title={action.id === 'pinReference' ? action.label : ''} placement={action === pin && !docked && operationActions.length ? 'bottom' : 'top'}><span><Button size="small" aria-label={action.label} data-shortcut={action.id === 'annotation' ? 'newFeature' : action.id} startIcon={icons[action.id]} disabled={!action.enabled} tabIndex={activeTab === index ? 0 : -1} onClick={() => invoke(action)} sx={{ whiteSpace: 'nowrap', color: 'text.primary', fontSize: 12 }}>{action.id === 'pinReference' ? t('collab:sequenceTools.pinLabel') : action.label}</Button></span></Tooltip>;
  const divider = <Divider orientation="vertical" flexItem sx={{ mx: .5, my: .25, borderColor: 'text.secondary' }} />;
  const trailingPin = pin && <>{divider}{renderAction(pin, allActions.length - 1)}</>;
  return createPortal(<>{docked && <div aria-hidden="true" style={{ height: 44 }} />}<Paper ref={content} role="toolbar" aria-label={t('ui:selectionToolbar.title')} data-testid="selection-toolbar" elevation={3}
    onPointerDown={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Escape' && visibleMenus().length === 0) { event.preventDefault(); dismiss(); onReturnFocus(); }
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')); const index = buttons.indexOf(document.activeElement as HTMLButtonElement); const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length; const all = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button')); setTab(all.indexOf(buttons[next])); buttons[next]?.focus(); }
    }} sx={theme => ({ ...floatingPaper({ theme }), bgcolor: theme.palette.mode === 'dark' ? '#34495e' : '#dce6f0', borderColor: theme.palette.mode === 'dark' ? '#8ca7bf' : '#7d96ad', color: 'text.primary', position: 'fixed', left: position?.left ?? -10000, top: position?.top ?? -10000, visibility: position ? 'visible' : 'hidden', zIndex: 1200, display: 'flex', flexDirection: docked ? 'row' : 'column', alignItems: 'stretch', maxWidth: Math.min(pane.getBoundingClientRect().width - 16, window.innerWidth - 16), overflowX: 'auto', '& .MuiIconButton-root': { p: .5 }, p: .5, borderRadius: 1 })}>
    <div style={docked ? { display: 'flex', overflowX: 'auto' } : { display: 'contents' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 0 : 2 }}>
        {primary.map(renderAction)}
        <Tooltip title={t('ui:selectionToolbar.more')} placement="top"><IconButton size="small" aria-label={t('ui:selectionToolbar.more')} aria-haspopup="menu" aria-expanded={moreOpen} tabIndex={activeTab === primary.length ? 0 : -1} onClick={event => onMore(event.currentTarget.closest<HTMLElement>('[role="toolbar"]') ?? event.currentTarget)}><MoreHoriz fontSize="small"/></IconButton></Tooltip>
        {!docked && !operationActions.length && trailingPin}
      </div>
      {docked && operationActions.length > 0 && divider}
      {operationActions.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: compact ? 0 : 2 }}>
        {operationActions.map((action, index) => compact
        ? <Tooltip key={action.id} title={action.label} placement={docked ? 'top' : 'bottom'}><span><IconButton size="small" aria-label={action.label} disabled={!action.enabled} tabIndex={activeTab === primary.length + 1 + index ? 0 : -1} onClick={() => invoke(action)}><OperationTypeIcon type={action.icon} decorative/></IconButton></span></Tooltip>
        : <Button key={action.id} size="small" aria-label={action.label} startIcon={<OperationTypeIcon type={action.icon} decorative />} disabled={!action.enabled} tabIndex={activeTab === primary.length + 1 + index ? 0 : -1} onClick={() => invoke(action)} sx={{ whiteSpace: 'nowrap', color: 'text.primary', fontSize: 12 }}>{action.label}</Button>)}
        {!docked && trailingPin}
      </div>}
    </div>
    {docked && trailingPin}
  </Paper></>, docked ? pane.querySelector('[data-selection-dock]') ?? document.body : document.body);
}
