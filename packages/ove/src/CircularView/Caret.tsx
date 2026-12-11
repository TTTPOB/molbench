import isNumber from "lodash/isNumber";
import { getRangeAngles } from '@molbench/utils/coordinates';
import PositionAnnotationOnCircle from "./PositionAnnotationOnCircle.ts";
import React from "react";
import draggableClassnames from "../constants/draggableClassnames.ts";
import { getSelectionMessage } from "../utils/editorUtils.ts";

type CaretProps = {
  caretPosition: number;
  sequenceLength: number;
  className?: string;
  style?: React.CSSProperties;
  onClick?: React.MouseEventHandler<SVGGElement>;
  isSelection?: boolean;
  handle?: "start" | "end";
  innerRadius: number;
  outerRadius: number;
  isProtein?: boolean;
  selectionMessage?: string;
  showAminoAcidUnitAsCodon?: boolean;
};

function Caret({
  caretPosition,
  sequenceLength,
  className,
  style,
  onClick,
  isSelection,
  handle,
  innerRadius,
  outerRadius,
  isProtein,
  selectionMessage,
  showAminoAcidUnitAsCodon
}: CaretProps) {
  const { startAngle, endAngle } = getRangeAngles(
    { start: caretPosition, end: caretPosition },
    sequenceLength || 1
  );
  if (!isNumber(startAngle)) {
    console.error("we've got a problem!");
  }
  const { transform } = PositionAnnotationOnCircle({
    sAngle: startAngle,
    eAngle: endAngle,
    height: 0
  });
  return (
    <g
      data-drawing-handle={handle}
      onClick={onClick}
      style={{...style,...(isSelection?{cursor:'ew-resize'}:{})}}
      transform={transform}
      className={className + " veCaret " + draggableClassnames.caret}
    >
      <title>
        {selectionMessage ||
          getSelectionMessage({
            caretPosition,
            isProtein,
            sequenceLength,
            showAminoAcidUnitAsCodon
          })}
      </title>
      <line
        strokeWidth="1.5px"
        x1={0}
        y1={-innerRadius}
        x2={0}
        y2={-outerRadius}
      />
      {isSelection && <rect x={-6} y={-Math.max(innerRadius,outerRadius)} width={12} height={Math.abs(outerRadius-innerRadius)}
        fill="transparent" stroke="none" style={{pointerEvents:'all',cursor:'ew-resize'}}/>}
    </g>
  );
}

export default React.memo(Caret);
