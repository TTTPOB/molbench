import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "@molbench/i18n";
import "./AnnotationLabelGroup.css";

// All collapsed annotation labels share this disclosure, including SVG map badges.
export const ANNOTATION_GROUP_CLOSE_DELAY = 200;
const activeMenus = new WeakMap<Document, () => void>();
export type AnnotationGroupLabel = {
  id?: React.Key;
  name: React.ReactNode;
  title?: string;
  color?: React.CSSProperties["color"];
  onSelect?: React.MouseEventHandler<HTMLButtonElement>;
  onHover?: (hovered: boolean) => void;
  onDoubleClick?: React.MouseEventHandler<HTMLButtonElement>;
  onContextMenu?: React.MouseEventHandler<HTMLButtonElement>;
};

export function AnnotationLabelMenu({ labels, trigger, pinned, onClose, heading, avoid, within }: {
  labels: readonly AnnotationGroupLabel[];
  heading?: string;
  avoid?: () => Pick<DOMRect, "left" | "right"> | undefined;
  within?: Element;
  trigger: Element;
  pinned: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation("ove");
  const menu = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [position, setPosition] = useState({ left: -10000, top: -10000 });
  const hoverCleanup = useRef<(() => void) | undefined>(undefined);
  const clearHover = useCallback(() => { hoverCleanup.current?.(); hoverCleanup.current = undefined; }, []);
  const hover = (label: AnnotationGroupLabel) => { clearHover(); label.onHover?.(true); hoverCleanup.current = () => label.onHover?.(false); };
  const cancelClose = useCallback(() => clearTimeout(closeTimer.current), []);
  const close = useCallback(() => { cancelClose(); clearHover(); onClose(); }, [cancelClose, clearHover, onClose]);
  const latestClose = useRef(close); latestClose.current = close;
  useLayoutEffect(() => {
    const document = trigger.ownerDocument;
    const dismiss = () => latestClose.current();
    activeMenus.get(document)?.();
    activeMenus.set(document, dismiss);
    return () => { if (activeMenus.get(document) === dismiss) activeMenus.delete(document); };
  }, [trigger]);
  const leave = useCallback(() => {
    clearHover(); cancelClose();
    if (!pinned) closeTimer.current = setTimeout(close, ANNOTATION_GROUP_CLOSE_DELAY);
  }, [clearHover, cancelClose, pinned, close]);
  const focusTrigger = useCallback(() => { if (trigger.isConnected && (trigger instanceof HTMLElement || trigger instanceof SVGElement)) trigger.focus({ preventScroll: true }); }, [trigger]);
  useEffect(() => { cancelClose(); return () => { cancelClose(); clearHover(); }; }, [trigger, cancelClose, clearHover]);
  useLayoutEffect(() => {
    const place = () => {
      const box = trigger.getBoundingClientRect(), surface = menu.current;
      if (!surface) return;
      const width = surface.offsetWidth, height = surface.offsetHeight;
      // Measure the actual surface, not a maximum-size placeholder that pushes short menus away.
      const below = box.bottom + 4;
      const region = avoid?.(), pane = within?.getBoundingClientRect();
      const overflow = (left: number) => pane
        ? Math.max(0, pane.left - left) + Math.max(0, left + width - pane.right) : 0;
      const distance = (left: number) => Math.max(0, left - box.right, box.left - left - width);
      const side = region && [region.left - width - 4, region.right + 4]
        .filter(left => left >= 8 && left + width <= window.innerWidth - 8)
        .sort((a, b) => overflow(a) - overflow(b) || distance(a) - distance(b))[0];
      const top = side !== undefined ? box.top - height / 2 : below + height <= window.innerHeight - 8 ? below : box.top - height - 4;
      setPosition({ left: side ?? Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(top, window.innerHeight - height - 8)) });
    };
    place();
    window.addEventListener("resize", place);
    document.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); document.removeEventListener("scroll", place, true); };
  }, [trigger, labels, avoid, within]);
  useEffect(() => {
    trigger.setAttribute("aria-expanded", "true");
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); focusTrigger(); } };
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !trigger.contains(event.target) && !menu.current?.contains(event.target)) close(); };
    trigger.addEventListener("pointerenter", cancelClose); trigger.addEventListener("pointerleave", leave);
    document.addEventListener("keydown", key, true); document.addEventListener("pointerdown", outside);
    return () => {
      trigger.setAttribute("aria-expanded", "false");
      trigger.removeEventListener("pointerenter", cancelClose); trigger.removeEventListener("pointerleave", leave);
      document.removeEventListener("keydown", key, true); document.removeEventListener("pointerdown", outside);
    };
  }, [trigger, close, cancelClose, leave, focusTrigger]);
  useEffect(() => { if (pinned) { cancelClose(); menu.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus(); } }, [pinned, cancelClose]);
  const menuHeading = heading ?? t("annotationGroup.list");
  return createPortal(<div ref={menu} role="menu" aria-label={menuHeading}
    className="ve-annotation-group-menu" style={position}
    onKeyDown={event => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); close(); focusTrigger(); }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
        if (event.key === "Home") return items[0]?.focus();
        if (event.key === "End") return items.at(-1)?.focus();
        const index = items.findIndex(item => item === document.activeElement);
        items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
      }
    }}
    onPointerEnter={cancelClose} onPointerLeave={leave} onPointerDown={event => event.stopPropagation()}
    onBlur={event => { if (!menu.current?.contains(event.relatedTarget) && event.relatedTarget !== trigger) leave(); }}>
    <div className="ve-annotation-group-heading"><span>{t("annotationGroup.heading", { heading: menuHeading, count: labels.length })}</span>
      <button type="button" aria-label={t("annotationGroup.close")} onClick={event => { event.stopPropagation(); close(); focusTrigger(); }}>×</button></div>
    <div className="ve-annotation-group-items">
      {labels.map((label, index) => <button key={label.id ?? index} role="menuitem" type="button" title={label.title} style={{ color: label.color }}
        onMouseEnter={() => hover(label)} onMouseLeave={clearHover} onFocus={() => hover(label)} onBlur={clearHover}
        onDoubleClick={label.onDoubleClick}
        onContextMenu={event => { if (event.shiftKey) close(); else if (label.onContextMenu) { label.onContextMenu(event); close(); } }}
        onClick={event => { event.stopPropagation(); label.onSelect?.(event); close(); }}>{label.name}</button>)}
    </div>
  </div>, document.body);
}

export default function AnnotationLabelGroup<Item>({ items, renderLabel, primaryText, hiddenCount = items.length - (primaryText ? 1 : 0), heading, style }: {
  items: readonly Item[];
  renderLabel: (item: Item) => AnnotationGroupLabel;
  primaryText?: React.ReactNode;
  hiddenCount?: number;
  heading?: string;
  style?: React.CSSProperties;
}) {
  const { t } = useTranslation("ove");
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false), [pinned, setPinned] = useState(false);
  const close = useCallback(() => { setOpen(false); setPinned(false); }, []);
  const primaryHoverCleanup = useRef<(() => void) | undefined>(undefined);
  const clearPrimaryHover = () => { primaryHoverCleanup.current?.(); primaryHoverCleanup.current = undefined; };
  const primary = primaryText ? renderLabel(items[0]) : undefined;
  const hoverPrimary = () => { clearPrimaryHover(); primary?.onHover?.(true); primaryHoverCleanup.current = () => primary?.onHover?.(false); };
  useEffect(() => () => primaryHoverCleanup.current?.(), []);
  const expand = t("annotationGroup.expand", { count: items.length });
  return <span className="ve-annotation-label-group veLabelText" style={style}>
    {hiddenCount > 0 && <button ref={trigger} type="button" className="ve-annotation-group-toggle"
      aria-label={expand} title={open ? undefined : expand} aria-haspopup="menu" aria-expanded={open}
      // A portal disappearing can expose another chip beneath a stationary pointer.
      onPointerMove={() => setOpen(true)}
      onContextMenu={event => {
        if (event.shiftKey) { close(); return; }
        if (!renderLabel(items[0]).onContextMenu) return;
        event.preventDefault(); event.stopPropagation(); setOpen(true); setPinned(true);
      }}
      onPointerDown={event => event.stopPropagation()}
      onKeyDownCapture={event => {
        if (event.key === "Escape" && !open) return;
        event.stopPropagation();
        if (["ArrowDown", "Enter", " "].includes(event.key)) { event.preventDefault(); setOpen(true); setPinned(true); }
        if (event.key === "Escape") { event.preventDefault(); close(); }
      }}
      onClick={event => { event.preventDefault(); event.stopPropagation(); if (pinned) close(); else { setOpen(true); setPinned(true); } }}>
      +{hiddenCount} <span aria-hidden="true">{open ? "⌄" : "▸"}</span>
    </button>}
    {primary && <button type="button" className="ve-annotation-group-name" title={primary.title} onPointerDown={event => event.stopPropagation()}
      onMouseEnter={hoverPrimary} onMouseLeave={clearPrimaryHover} onFocus={hoverPrimary} onBlur={clearPrimaryHover}
      onDoubleClick={primary.onDoubleClick} onContextMenu={primary.onContextMenu}
      onClick={event => { event.stopPropagation(); primary.onSelect?.(event); }}>{primaryText}</button>}
    {open && trigger.current && <AnnotationLabelMenu labels={items.map(renderLabel)} trigger={trigger.current} pinned={pinned} onClose={close} heading={heading}/>}
  </span>;
}
