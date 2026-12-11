import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { columnsForWidth, rowEdgePadding, type RowColumnOptions } from '@molbench/core/editor/rowLayout';
import { useTranslation } from '@molbench/i18n';
import { LoadingStateVisibleContext } from './LoadingState';

type SequencePreview = RowColumnOptions & { length: number; charWidth: number };

/** Only the placeholder observes live geometry; the mounted scene keeps its settled layout. */
export default function LayoutSkeleton({ visible, shape, sequence }: {
  visible: boolean;
  shape: 'rows' | 'line' | 'ring' | 'block';
  sequence?: SequencePreview;
}) {
  const enabled = useContext(LoadingStateVisibleContext);
  const { t } = useTranslation('common');
  const cover = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = cover.current, region = element?.parentElement, win = element?.ownerDocument.defaultView;
    if (!visible || !enabled || !element || !region || !win) return;
    const previous = region.getAttribute('aria-busy');
    region.setAttribute('aria-busy', 'true');
    let frame: number | undefined;
    const measure = () => {
      frame = undefined;
      const width = element.clientWidth, height = element.clientHeight;
      setSize(current => current.width === width && current.height === height ? current : { width, height });
    };
    const observer = new ResizeObserver(() => {
      if (frame === undefined) frame = win.requestAnimationFrame(measure);
    });
    // A camera-owning view may mount us during ResizeObserver delivery. Observe
    // on the next frame so a new sibling target cannot violate its depth ordering.
    measure();
    frame = win.requestAnimationFrame(() => { frame = undefined; observer.observe(element); measure(); });
    return () => {
      observer.disconnect();
      if (frame !== undefined) win.cancelAnimationFrame(frame);
      if (previous === null) region.removeAttribute('aria-busy');
      else region.setAttribute('aria-busy', previous);
    };
  }, [visible, enabled]);
  if (!visible || !enabled) return null;
  const spacing = sequence?.charWidth ?? 0;
  const edgePadding = sequence?.edgePadding ?? rowEdgePadding;
  const columns = sequence ? Math.max(1, columnsForWidth(size.width, spacing, { ...sequence, edgePadding })) : 1;
  // Placeholder lanes deliberately do not estimate annotation, translation or trace layout.
  const lanes = Math.max(1, Math.ceil(size.height / 48));
  const count = sequence ? Math.min(lanes, Math.max(1, Math.ceil(sequence.length / columns))) : lanes;
  return <Box ref={cover} data-testid="layout-skeleton" role="status" aria-label={t('loadingState.layout')}
    onPointerDown={event => { event.preventDefault(); event.stopPropagation(); }} onClick={event => event.stopPropagation()}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
    sx={{ position: 'absolute', inset: 0, zIndex: 5, bgcolor: 'background.paper', overflow: 'hidden', pointerEvents: 'auto' }}>
    {shape === 'rows' && Array.from({ length: count }, (_, index) => <Box key={index} data-testid="layout-skeleton-row" aria-hidden="true"
      style={{ width: sequence ? Math.max(0, Math.min(columns, sequence.length - index * columns)) * spacing : Math.max(0, size.width - 2 * edgePadding) }}
      sx={{ position: 'absolute', top: 16 + index * 48, left: edgePadding, maxWidth: 'calc(100% - ' + 2 * edgePadding + 'px)',
        height: 10, borderRadius: '999px', bgcolor: 'action.selected' }} />)}
    {shape === 'line' && <Box data-testid="layout-skeleton-line" aria-hidden="true"
      sx={{ position: 'absolute', top: '50%', left: edgePadding, right: edgePadding, height: 10,
        transform: 'translateY(-50%)', borderRadius: '999px', bgcolor: 'action.selected' }} />}
    {shape === 'ring' && <Box component="svg" aria-hidden="true" width={size.width} height={size.height} sx={{ display: 'block', color: 'action.selected' }}>
      <circle cx={size.width / 2} cy={size.height / 2} r={Math.max(0, Math.min(size.width, size.height) * .32 - 5)} fill="none" stroke="currentColor" strokeWidth={10} />
    </Box>}
    {shape === 'block' && <Box data-testid="layout-skeleton-block" aria-hidden="true"
      sx={{ position: 'absolute', inset: 16, borderRadius: 3, bgcolor: 'action.selected' }} />}
  </Box>;
}
