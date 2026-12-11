import type { DrawingRange } from '../drawing/index.tsx';

export function getAllSelectionLayers({
  additionalSelectionLayers = [],
  searchLayers = [],
  selectionLayer: incomingSelection
}: { additionalSelectionLayers?: readonly DrawingRange[]; searchLayers?: readonly DrawingRange[]; selectionLayer: DrawingRange }) {
  const doubleWrappedColor = "#edb2f1";
  const selectionLayer = incomingSelection.overlapsSelf && incomingSelection.isWrappedAddon
    ? { ...incomingSelection, color: doubleWrappedColor } : incomingSelection;
  const selectionLayers = [
    ...additionalSelectionLayers,
    ...searchLayers,
    ...(Array.isArray(selectionLayer) ? selectionLayer : [selectionLayer])
  ];

  if (selectionLayer.overlapsSelf) {
    selectionLayers.push({
      start: selectionLayer.end + 1,
      end: selectionLayer.start - 1,
      color: selectionLayer.isWrappedAddon ? undefined : doubleWrappedColor
    });
  }
  return selectionLayers;
}
