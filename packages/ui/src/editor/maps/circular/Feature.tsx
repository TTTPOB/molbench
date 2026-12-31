import React from "react";

import drawDirectedPiePiece from "./drawDirectedPiePiece";
import { getInternalLabel } from "./getInternalLabel";

type FeatureProps = {
  radius: number;
  annotationHeight: number;
  totalAngle: number;
  arrowheadType?: string;
  ellipsizedName?: string;
  revTransform?: string;
  isPart: boolean;
  color?: string;
  containsLocations?: boolean;
  overlapsSelf?: boolean;
  flipText: boolean;
};

export default function Feature(props: FeatureProps) {
  const {
    color = "orange",
    radius,
    containsLocations,
    annotationHeight,
    isPart,
    arrowheadType,
    overlapsSelf,
    flipText,
    totalAngle
  } = props;
  const pathId = React.useId();
  const colorToUse = color;
  if (containsLocations) {
    const path = drawDirectedPiePiece({
      radius: radius,
      annotationHeight: annotationHeight / 8,
      totalAngle,
      tailThickness: 1 //feature specific
    });
    return (
      <path
        strokeWidth=".5"
        stroke="black"
        fill={colorToUse}
        d={path.print()}
      />
    );
  }
  const path = drawDirectedPiePiece({
    overlapsSelf,
    arrowheadType,
    radius,
    annotationHeight,
    totalAngle,
    tailThickness: 1 //feature specific
  });

  return (
    <>
      <path
        strokeWidth=".5"
        stroke={isPart ? colorToUse : "black"}
        fill={isPart ? undefined : colorToUse}
        d={path.print()}
      />
      {getInternalLabel({
        radius, annotationHeight, totalAngle, arrowheadType,
        ellipsizedName: props.ellipsizedName, revTransform: props.revTransform,
        colorToUse,
        labelNeedsFlip: flipText,
        isPart,
        pathId
      })}
    </>
  );
}
