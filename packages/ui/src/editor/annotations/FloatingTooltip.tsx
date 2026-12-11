import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeFloating } from './floatingPlacement';

// A tooltip that never covers what it explains. The hovered cut site (its bases and its
// cut line) is a hard constraint; the view container is not. The nearest side of the
// label wins, the tooltip may overflow its container, and only the browser window keeps
// it on screen. Positioning reads DOM rects only when it opens or the window changes.
const VIEWPORT_MARGIN = 8;

export type TooltipRect = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
export type FloatingTooltipAnchor = {
  getBoundingClientRect(): TooltipRect;
  readonly contextElement?: Element;
};
export type FloatingTooltipProps = {
  open: boolean;
  targetRef: React.RefObject<FloatingTooltipAnchor | null>;
  keepClear?: (target: Element) => readonly (TooltipRect | null | undefined)[];
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
};

export default function FloatingTooltip({ open, targetRef, keepClear, className, style, children }: FloatingTooltipProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);

  const place = useCallback(() => {
    const target = targetRef.current;
    const content = contentRef.current;
    if (!target || !content) return;
    const targetRect = target.getBoundingClientRect();
    const width = content.offsetWidth;
    const height = content.offsetHeight;
    if (!width || !height) return;
    const contextElement = target instanceof Element ? target : target.contextElement;
    const avoid = [targetRect, ...(keepClear && contextElement ? keepClear(contextElement) : [])].filter((area): area is TooltipRect => Boolean(area));
    setPosition(placeFloating({ target: targetRect, width, height, avoid,
      boundary: { left: VIEWPORT_MARGIN, top: VIEWPORT_MARGIN, right: Math.max(VIEWPORT_MARGIN + width, window.innerWidth - VIEWPORT_MARGIN), bottom: Math.max(VIEWPORT_MARGIN + height, window.innerHeight - VIEWPORT_MARGIN) } }));
  }, [keepClear, targetRef]);

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return;
    }
    place();
  }, [open, place, children]);

  useEffect(() => {
    if (!open) return undefined;
    const reposition = () => place();
    window.addEventListener("resize", reposition);
    document.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      document.removeEventListener("scroll", reposition, true);
    };
  }, [open, place]);

  if (!open) return null;
  return createPortal(
    <div ref={contentRef} role="tooltip" className={className}
      style={{
        ...style,
        position: "fixed",
        left: position ? position.left : -10000,
        top: position ? position.top : -10000,
        zIndex: 4000,
        visibility: position ? "visible" : "hidden"
      }}>
      {children}
    </div>,
    document.body
  );
}
