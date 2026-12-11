import Color from "color";
import React from "react";
import { drawDirectedTextPath } from "./drawDirectedPiePiece";

type InternalLabelProps = Omit<Parameters<typeof drawDirectedTextPath>[0], "tailThickness"> & {
  ellipsizedName?: string;
  id?: string | number;
  annotationType: string;
  revTransform?: string;
  angleAdjust?: number;
  isPart: boolean;
  colorToUse: string;
  locationNumber?: number;
};

export function getInternalLabel({
  ellipsizedName,
  id,
  annotationType,
  revTransform,
  angleAdjust,
  isPart,
  colorToUse,
  locationNumber,
  radius,
  annotationHeight,
  totalAngle,
  arrowheadType,
  labelNeedsFlip
}: InternalLabelProps) {
  if (!ellipsizedName) return null;
  const textPath = drawDirectedTextPath({ radius, annotationHeight, totalAngle, arrowheadType, labelNeedsFlip, tailThickness: 1 });
  const pathId = `${annotationType}${id}${locationNumber ?? ""}`;
  return (
    <>
      <path id={pathId} fill="none" d={textPath.print()}></path>
      <text
        className="veLabelText veCircularViewInternalLabelText ve-monospace-font"
        transform={
          (revTransform || "") + (angleAdjust ? ` rotate(${angleAdjust})` : "")
        }
        fill={
          isPart ? Color(colorToUse).contrast(Color("white")) >= 4.5 ? colorToUse : "black" : Color(colorToUse).isDark() ? "white" : "black"
        }
        dy={-3}
      >
        <textPath
          textAnchor="middle"
          startOffset="50%"
          xlinkHref={`#${pathId}`}
        >
          {ellipsizedName}
        </textPath>
      </text>
    </>
  );
}
