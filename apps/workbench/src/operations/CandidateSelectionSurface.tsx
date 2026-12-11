import React, { useRef } from 'react';
import { Box } from '@mui/material';

/** Keep route selection separate from graph navigation and inspecting its nodes. */
export default function CandidateSelectionSurface({ children, selected, label, onSelect }: {
  children: React.ReactNode;
  selected: boolean;
  label?: string;
  onSelect?: () => void;
}) {
  const gesture = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const blocked = useRef(false);
  if (!onSelect) return <Box component="section" aria-label={label}>{children}</Box>;
  return <Box component="section" aria-label={label} data-selected={selected}
    sx={{ cursor: 'pointer', minWidth: 0, border: 1, borderLeft: '3px solid', borderColor: selected ? 'primary.main' : 'divider', borderRadius: 1,
      '&:hover .candidate-select-hint, &:focus-within .candidate-select-hint': { visibility: 'visible' } }}
    onPointerDownCapture={event => {
      blocked.current = event.button !== 0;
      gesture.current = { x: event.clientX, y: event.clientY, moved: false };
    }}
    onPointerMoveCapture={event => {
      if (gesture.current && Math.hypot(event.clientX - gesture.current.x, event.clientY - gesture.current.y) > 5) {
        gesture.current.moved = true;
      }
    }}
    onPointerCancelCapture={() => { blocked.current = true; }}
    onKeyDownCapture={event => {
      if (event.key === 'Enter' || event.key === ' ') { blocked.current = false; gesture.current = null; }
    }}
    onWheelCapture={() => { blocked.current = true; }}
    onClick={event => {
      const target = event.target;
      if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
      const moved = gesture.current?.moved;
      gesture.current = null;
      if (blocked.current || moved || event.currentTarget.ownerDocument.getSelection()?.isCollapsed === false) return;
      if (!target.closest('[data-candidate-select]')
        && target.closest('button, a, input, select, textarea, summary, [role="button"], [role="checkbox"], [data-candidate-node]')) return;
      onSelect();
    }}>
    {children}
  </Box>;
}
