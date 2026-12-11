import { noop } from "lodash-es";
import Caret from "./Caret.tsx";
import sector from "paths-js/sector";
import getRangeAngles from "./getRangeAnglesSpecial.ts";
import PositionAnnotationOnCircle from "./PositionAnnotationOnCircle.ts";
import React from "react";
import draggableClassnames from "../constants/draggableClassnames.ts";
import {
  getSelectionMessage,
  preventDefaultStopPropagation
} from "../utils/editorUtils.ts";

import type { DrawingRange } from "../drawing/index.tsx";

type SelectionEvent = { annotation: DrawingRange; event: React.MouseEvent<SVGGElement> };
type SelectionLayerProps = {
  isDraggable?: boolean;
  selectionLayer: DrawingRange;
  sequenceLength: number;
  radius: number;
  hideTitle?: boolean;
  innerRadius: number;
  onRightClicked?: (value: SelectionEvent) => void;
  onClick?: (value: SelectionEvent) => void;
  index?: number;
  isProtein?: boolean;
  showAminoAcidUnitAsCodon?: boolean;
};

function SelectionLayer({
  isDraggable,
  selectionLayer,
  sequenceLength,
  radius,
  hideTitle,
  innerRadius,
  onRightClicked,
  onClick,
  index,
  isProtein,
  showAminoAcidUnitAsCodon
}: SelectionLayerProps) {
  const {
    color,
    start,
    end,
    hideCarets = false,
    style,
    className
  } = selectionLayer;
  if (selectionLayer.caretPosition !== undefined && selectionLayer.caretPosition >= 0) return <g style={{ pointerEvents: 'none', stroke: color }}>
    <Caret caretPosition={selectionLayer.caretPosition} sequenceLength={sequenceLength}
      innerRadius={innerRadius} outerRadius={radius} className={className}
      isProtein={isProtein} showAminoAcidUnitAsCodon={showAminoAcidUnitAsCodon}
      selectionMessage={selectionLayer.customTitle} style={{ stroke: color, pointerEvents: 'none' }} />
  </g>;
  const { startAngle, endAngle, totalAngle } = getRangeAngles(
    selectionLayer,
    sequenceLength
  );

  const section = sector({
    center: [0, 0], //the center is always 0,0 for our annotations :) we rotate later!
    r: innerRadius,
    R: radius,
    start: 0,
    end: totalAngle
  });

  const selectionMessage = getSelectionMessage({
    sequenceLength,
    selectionLayer,
    isProtein,
    showAminoAcidUnitAsCodon
  });
  const { transform } = PositionAnnotationOnCircle({
    sAngle: startAngle,
    eAngle: endAngle,
    height: 0
  });
  return (
    <g
      onContextMenu={event => {
        onRightClicked &&
          onRightClicked({
            annotation: selectionLayer,
            event
          });
      }}
      onClick={
        onClick
          ? event => {
              onClick({
                annotation: selectionLayer,
                event
              });
            }
          : undefined
      }
      key={"veSelectionLayer" + index}
      className={"veSelectionLayer " + (className || "")}
    >
      {!hideTitle && <title>{selectionMessage}</title>}
      <path
        data-testid={selectionLayer.highlightSpan ? "sequence-highlight" : undefined}
        data-highlight-start={selectionLayer.highlightSpan?.start}
        data-highlight-end={selectionLayer.highlightSpan?.end}
        transform={transform}
        className="selectionLayer"
        style={{ opacity: 0.3, ...style }}
        d={section.path.print()}
        fill={color}
      />
      {!hideCarets && (
        <Caret
          key="caret1"
          handle="start"
          className={
            className +
            " selectionLayerCaret " +
            (isDraggable ? draggableClassnames.selectionStart : "")
          }
          isSelection
          onClick={onClick ? noop : preventDefaultStopPropagation}
          selectionMessage={selectionMessage}
          caretPosition={start}
          isProtein={isProtein}
          sequenceLength={sequenceLength}
          innerRadius={innerRadius}
          outerRadius={radius}
        />
      )}
      {!hideCarets && (
        <Caret
          key="caret2"
          handle="end"
          className={
            className +
            " selectionLayerCaret " +
            (isDraggable ? draggableClassnames.selectionEnd : "")
          }
          isSelection
          onClick={onClick ? noop : preventDefaultStopPropagation}
          selectionMessage={selectionMessage}
          caretPosition={end + 1}
          isProtein={isProtein}
          sequenceLength={sequenceLength}
          innerRadius={innerRadius}
          outerRadius={radius}
        />
      )}
    </g>
  );
}

export default React.memo(SelectionLayer);
