import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { MenuList, Paper } from '@mui/material';
import { floatingPaper } from '../theme/workbenchTheme';

// MenuList inspects its direct children and rejects fragments. Focus the rendered
// items instead, including those returned by components that render several items.
function MenuContents({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

export function ContextMenuSurface({ position: { left, top }, onClose, children }: {
  position: { left: number; top: number };
  onClose: () => void;
  children: React.ReactNode;
}) {
  const paper = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const surface = paper.current, menu = list.current;
    if (!surface || !menu) return;
    const previous = document.activeElement;
    const place = () => {
      // Pointer and client rects are viewport pixels; fixed offsets inherit CSS zoom.
      const scale = surface.currentCSSZoom || 1;
      surface.style.maxWidth = (window.innerWidth - 16) / scale + 'px';
      surface.style.maxHeight = (window.innerHeight - 16) / scale + 'px';
      const { width, height } = surface.getBoundingClientRect();
      surface.style.left = Math.max(8, Math.min(left, window.innerWidth - width - 8)) / scale + 'px';
      surface.style.top = Math.max(8, Math.min(top, window.innerHeight - height - 8)) / scale + 'px';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(surface);
    window.addEventListener('resize', place);
    (menu.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"]):not(:disabled)') ?? menu).focus({ preventScroll: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      if (previous instanceof HTMLElement && surface.contains(document.activeElement)) previous.focus({ preventScroll: true });
    };
  }, [left, top]);

  useLayoutEffect(() => {
    // Observe, but never consume, the next host's opening gesture.
    const outside = (event: Event) => {
      if (event.target instanceof Node && !paper.current?.contains(event.target)) onClose();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('contextmenu', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('contextmenu', outside, true);
    };
  }, [onClose]);

  return createPortal(<Paper ref={paper} sx={theme => ({
    ...floatingPaper({ theme }), position: 'fixed', zIndex: theme.zIndex.modal,
    boxSizing: 'border-box', width: 'max-content', overflow: 'auto',
    '& [role="menuitem"]': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
  })} onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
    onContextMenu={event => { event.stopPropagation(); if (!event.shiftKey) event.preventDefault(); else onClose(); }}>
    <MenuList ref={list} variant="menu" onKeyDown={event => {
      event.stopPropagation();
      if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); onClose(); }
    }}>
      <MenuContents>{children}</MenuContents>
    </MenuList>
  </Paper>, document.body);
}
