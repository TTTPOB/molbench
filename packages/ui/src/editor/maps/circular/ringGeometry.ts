import { mapBackbone, mapTickNumberOffset, mapTicks } from '@molbench/core/editor/mapAxis';

export const letterInset = 5, letterPitch = 15;

type RingViewport = {
  width: number;
  height: number;
  zoomed: boolean;
  fitToContent: boolean;
  overviewLabels?: boolean;
  compactLabelList?: { height: number; cameraArea: { height: number } };
};

type Tracks = {
  radius: number;
  axisRadius: number;
  axis: boolean;
  numbers: boolean;
  innerPrimers: boolean;
  outerPrimers: boolean;
};

/** Solve drawing units and fixed pixel lanes together, before placing the axis and its symbols. */
export function fitRing(view: RingViewport, tracks: Tracks, labels: 'inline' | 'compact' | 'none') {
  const strip = labels === 'compact' ? view.compactLabelList : undefined;
  const top = strip?.cameraArea.height ?? 0;
  const available = Math.max(1, view.height - top - (strip?.height ?? 0));
  const height = strip ? Math.min(view.width, available) : available;
  const half = Math.min(view.width, height) / 2;
  const overview = labels === 'inline' && view.overviewLabels;
  // In a dense print the drawing-unit padding can shrink to a few pixels.
  // Reserve room for a count badge and a shortened name even at small scales.
  const paper = labels === 'inline' && view.fitToContent && !overview && !view.zoomed;
  const margin = overview ? Math.max(half * .28, Math.min(84, half * .54) - Math.max(0, view.width - height) / 2)
    : paper ? Math.min(60, half * .54) : 0;
  const padding = labels === 'compact' ? 36 : labels === 'inline' ? 120 : view.fitToContent ? 0 : 15;
  const tickDepth = tracks.numbers ? mapTickNumberOffset + mapTicks.numberFontSize / 2 : mapTicks.length;
  // Two primer lanes, including the inward/outward hooks and their strokes.
  const clearance = tracks.innerPrimers ? 14 : 0;
  const inset = tracks.axis ? clearance + tickDepth + 3 : 0;
  const outside = tracks.axis ? mapBackbone.gap + (tracks.outerPrimers ? 14 : mapBackbone.strokeWidth / 2) : 0;
  // On small thumbnails the fixed lanes alone can consume the entire radius.
  // Keep at least half of the remaining disk for the tracks, scaling symbols together.
  const budget = half - margin;
  const factor = view.zoomed ? 1 : Math.min(1, budget / (2 * Math.max(1, inset + outside)));
  const base = tracks.radius + (overview || paper ? 0 : padding);
  const scale = view.zoomed ? 1 : Math.min(
    (budget - inset * factor) / base,
    paper ? (half - inset * factor) / (tracks.radius + padding) : Infinity,
    (budget - (inset + outside) * factor) / tracks.axisRadius,
    view.fitToContent ? Infinity : half / 150,
  );
  const unit = factor / scale;
  return {
    scale, unit, inset: inset * unit, clearance: clearance * unit,
    radius: half / scale, labelPadding: overview || paper ? (half - inset * factor) / scale - tracks.radius : padding,
    drawingHeight: height, drawingTop: top + (available - height) / 2,
  };
}
