import { internalLabelFontSize } from "./annotationLayout.ts";
import Color from "color";
import React from "react";
import { drawDirectedTextPath } from "./drawDirectedPiePiece";

type InternalLabelProps = {
  radius: number;
  annotationHeight: number;
  totalAngle: number;
  arrowheadType?: string;
  labelNeedsFlip: boolean;
  ellipsizedName?: string;
  pathId: string;
  revTransform?: string;
  isPart: boolean;
  colorToUse: string;
};

export function getInternalLabel({
  ellipsizedName,
  pathId,
  revTransform,
  isPart,
  colorToUse,
  radius,
  annotationHeight,
  totalAngle,
  arrowheadType,
  labelNeedsFlip
}: InternalLabelProps) {
  if (!ellipsizedName) return null;
  const textPath = drawDirectedTextPath({ radius, annotationHeight, totalAngle, arrowheadType, labelNeedsFlip, tailThickness: 1 });
  const ink = isPart
    ? Color(colorToUse).contrast(Color("white")) >= 4.5 ? colorToUse : "black"
    : Color(colorToUse).isDark() ? "white" : "black";
  return (
    <>
      <path id={pathId} fill="none" d={textPath.print()}></path>
      <text
        className="veLabelText veCircularViewInternalLabelText"
        transform={revTransform}
        fill={ink}
        color={ink}
        fontSize={internalLabelFontSize}
        textAnchor="middle"
        dy={-3}
      >
        <textPath
          href={`#${pathId}`}
          startOffset="50%"
          xlinkHref={`#${pathId}`}
        >
          {ellipsizedName}
        </textPath>
      </text>
    </>
  );
}
