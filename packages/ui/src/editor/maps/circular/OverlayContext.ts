import { cloneElement, createContext, createElement, useContext, type ReactElement } from 'react';

export interface DrawingOverlay {
  readonly hoveredId?: string | number | null;
  readonly selectedIds?: Readonly<Record<string, unknown>>;
}

export const DrawingOverlayContext = createContext<DrawingOverlay>({});
export const useDrawingOverlay = () => useContext(DrawingOverlayContext);

export function useEmphasis() {
  const { hoveredId, selectedIds } = useDrawingOverlay();
  const ids = new Set(Object.keys(selectedIds ?? {}).filter(id => selectedIds?.[id]));
  if (hoveredId != null) ids.add(String(hoveredId));
  return { ids, hoveredId, selectedIds };
}

/** Static glyphs never subscribe to hover; only the sparse emphasis layer does. */
export function DrawingOverlayNodes({ nodes }: { nodes: ReadonlyMap<string, ReactElement<{ hovered?: boolean; selected?: boolean }>> }) {
  const { ids, hoveredId, selectedIds } = useEmphasis();
  return createElement('g', { pointerEvents: 'none', 'aria-hidden': true }, [...ids].map(id => {
    const node = nodes.get(id);
    return node ? cloneElement(node, { key: id, hovered: String(hoveredId) === id, selected: !!selectedIds?.[id] }) : null;
  }));
}
