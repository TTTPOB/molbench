import React, { createContext, useContext, useMemo } from 'react';
import type { Identifier } from '@molbench/protocol/schema';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { MapHighlight } from '@molbench/core/editor/types';
import CircularFragmentOverlay, { type MapSelectionOverlay } from '../CircularFragmentOverlay.tsx';
import { DrawingOverlayContext, type DrawingOverlay } from './OverlayContext.ts';
import type { CircularLayout } from './circularLayout.ts';
import { CENTER_NAME_LINE_HEIGHT } from './centerNameFit.ts';
import Axis from './Axis.tsx';
import Labels from './Labels/index.tsx';
import AnnotationTrack from './drawAnnotations.tsx';
import Caret from './Caret.tsx';
import SelectionLayer from './SelectionLayer.tsx';
import { CircularZoomMinimap } from './CircularZoomMinimap.tsx';

interface SelectionPaint {
  readonly selection?: ViewSelection | null;
  readonly selectionOverlays?: readonly MapSelectionOverlay[];
  readonly highlights?: readonly MapHighlight[];
  readonly circular: boolean;
}

export interface CircularSceneProps extends SelectionPaint {
  readonly layout: CircularLayout;
  readonly overlay: DrawingOverlay;
  readonly renderCompactList?: () => React.ReactNode;
  readonly sequenceId: Identifier;
}

// Only these slots subscribe to live selection; static tracks retain their SVG nodes and z-order.
const CircularSelectionContext = createContext<SelectionPaint | null>(null);

function CircularSelectionPaint({ layout }: { layout: CircularLayout }) {
  const scene = useContext(CircularSelectionContext);
  if (!scene || !layout.sequenceLength) return null;
  const { selection, selectionOverlays, highlights, circular } = scene;
  const { selectionRadius: outerRadius, innerRadius, sequenceLength, isProtein } = layout;
  const ring = { outerRadius, innerRadius, sequenceLength, isProtein };
  const spans = selection?.fragment ? [] : selection?.location?.parts.flatMap(part => part.span ? [part.span] : []) ?? [];
  return <>
    {highlights?.map(({ span, color }, index) => <SelectionLayer key={index} {...ring} circular={circular}
      span={span} actor="highlight" color={color ?? '#93C5FD'} />)}
    {spans.slice(1).map((span, index) => <SelectionLayer key={index} {...ring} circular={circular}
      span={span} actor="human" color="#93C5FD" />)}
    {selectionOverlays?.map(({ selection: peer, color, className, title }, index) => {
      if (peer.fragment) return null;
      if (peer.boundary) return <Caret key={index} {...ring} boundary={peer.boundary} peerColor={color} className={className} title={title} />;
      return peer.location?.parts.map(({ span }, part) => span && <SelectionLayer key={part} {...ring} circular={circular}
        span={span} actor="agent" color={color} className={className} title={title} />);
    })}
    {spans[0] && <SelectionLayer {...ring} circular={circular} span={spans[0]} actor="human" />}
  </>;
}

function CircularCaretPaint({ layout }: { layout: CircularLayout }) {
  const selection = useContext(CircularSelectionContext)?.selection;
  if (!selection?.boundary || selection.fragment || !layout.sequenceLength) return null;
  return <Caret boundary={selection.boundary} sequenceLength={layout.sequenceLength} isProtein={layout.isProtein}
    innerRadius={layout.innerRadius} outerRadius={layout.selectionRadius} />;
}

function FragmentPaint({ layout }: { layout: CircularLayout }) {
  const scene = useContext(CircularSelectionContext);
  if (!scene) return null;
  return <CircularFragmentOverlay radius={layout.axisRadius} selection={scene.selection} peers={scene.selectionOverlays}
    length={layout.sequenceLength} circular={scene.circular} />;
}

function paintLayers(layout: CircularLayout, standalone: boolean) {
  const layers: { zIndex: number; node: React.ReactElement }[] = [];
  const scale = layout.frame.scale;
  if (layout.axis) layers.push({ zIndex: 0, node: <Axis key="axis" layout={layout.axis} scale={scale} /> });
  for (const track of layout.tracks) {
    layers.push({ zIndex: track.zIndex, node: <AnnotationTrack key={track.layout.annotationType} layout={track.layout}
      scale={scale} standalone={standalone} /> });
  }
  if (!standalone) layers.push({ zIndex: 10, node: <CircularSelectionPaint key="selection" layout={layout} /> },
    { zIndex: 15, node: <CircularCaretPaint key="caret" layout={layout} /> });
  if (layout.labels?.rows.length) layers.push({ zIndex: 30, node: <Labels key="labels" layout={layout.labels} standalone={standalone} /> });
  return layers.sort((a, b) => a.zIndex - b.zIndex).map(layer => layer.node);
}

function CenterName({ layout }: { layout: CircularLayout }) {
  const { center, frame } = layout;
  const subtitleHeight = 10 * CENTER_NAME_LINE_HEIGHT;
  const height = center.lines.reduce((sum, line) => sum + line.fontSize * CENTER_NAME_LINE_HEIGHT, subtitleHeight);
  // The zoomed arc is above the viewport centre; keep its caption anchored to the lower edge.
  const top = frame.zoomed ? frame.viewBox[1] + frame.drawingHeight - 80 - height : -height / 2;
  let y = top;
  return <g className={frame.zoomed ? 'veSequenceName' : 'veCircularViewMiddleOfVectorText'} textAnchor="middle"
    transform={'scale(' + center.captionScale + ')'}>
    <g className="veCircularViewTextWrapper">
      {(center.truncated || center.lines.length > 1) && <title>{center.name}</title>}
      {center.lines.map(({ text, fontSize }, index) => {
        const lineHeight = fontSize * CENTER_NAME_LINE_HEIGHT;
        y += lineHeight;
        return <text key={index} y={y - lineHeight / 2} dominantBaseline="central" fontSize={fontSize}>{text}</text>;
      })}
    </g>
    <text y={top + height - subtitleHeight / 2} dominantBaseline="central" fontSize={10}>{center.subtitle}</text>
  </g>;
}

/** A single viewport for both the interactive canvas and nested, independently styled SVGs. */
export const CircularSvg = React.memo(function CircularSvg({ layout, standalone = false }: { layout: CircularLayout; standalone?: boolean }) {
  const { frame, center } = layout;
  const { width, rotationRadians, drawingTop, drawingHeight, fontFamily } = frame;
  const layers = paintLayers(layout, standalone);
  return <svg xmlns="http://www.w3.org/2000/svg" xmlnsXlink="http://www.w3.org/1999/xlink"
    className="circularViewSvg" data-drawing-root={standalone ? undefined : ''} viewBox={frame.viewBox.join(' ')}
    width={width} height={drawingHeight} fontFamily={fontFamily}
    style={standalone ? undefined : { overflow: 'visible', display: 'block', marginTop: drawingTop }}>
    <g transform={`rotate(${rotationRadians * 180 / Math.PI})`}>
      {!standalone && <circle r={layout.axisRadius} opacity={0} pointerEvents="none" className="veHiddenAxis" data-drawing-axis="" />}
      {layers}
      {!standalone && <FragmentPaint layout={layout} />}
    </g>
    {!center.hidden && <CenterName layout={layout} />}
  </svg>;
});

export function CircularScene({ layout, overlay, selection, selectionOverlays, highlights, sequenceId, circular, renderCompactList }: CircularSceneProps) {
  const paint = useMemo(() => ({
    selection: selection?.sequenceId === sequenceId ? selection : null,
    selectionOverlays: selectionOverlays?.filter(peer => peer.selection.sequenceId === sequenceId),
    highlights, circular,
  }), [selection, selectionOverlays, highlights, sequenceId, circular]);
  const { width, height, zoomed, rotationRadians, fontFamily } = layout.frame;
  return <div className="veCircularView" style={{ width, height, position: 'relative', overflow: 'hidden', userSelect: 'none', fontFamily }}>
    <div>
      <DrawingOverlayContext.Provider value={overlay}>
        <CircularSelectionContext.Provider value={paint}><CircularSvg layout={layout} /></CircularSelectionContext.Provider>
      </DrawingOverlayContext.Provider>
      {layout.labels?.compactLabelIds && renderCompactList?.()}
      <div className="veTopRightContainer">
        {zoomed && <CircularZoomMinimap rotationRadians={rotationRadians} percentOfCircle={layout.frame.percentOfCircle} />}
      </div>
    </div>
  </div>;
}
