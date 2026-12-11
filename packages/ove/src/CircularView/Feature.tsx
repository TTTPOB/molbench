import React from "react";

import drawDirectedPiePiece from "./drawDirectedPiePiece";
import { getInternalLabel } from "./getInternalLabel";
import shouldFlipText from "./shouldFlipText";

type FeatureProps = Omit<Parameters<typeof getInternalLabel>[0], "colorToUse" | "isPart" | "labelNeedsFlip"> & {
  color?: string;
  className?: string;
  containsLocations?: boolean;
  overlapsSelf?: boolean;
  centerAngle: number;
  rotationRadians: number;
};

export default function Feature(props: FeatureProps) {
  const {
    color = "orange",
    radius,
    containsLocations,
    annotationHeight,
    className,
    annotationType,
    arrowheadType,
    overlapsSelf,
    rotationRadians,
    centerAngle,
    totalAngle,
    locationNumber
  } = props;
  const isPart = annotationType === "part";
  const colorToUse = color;
  const labelNeedsFlip = shouldFlipText(centerAngle + rotationRadians);
  if (containsLocations) {
    const path = drawDirectedPiePiece({
      radius: radius,
      annotationHeight: annotationHeight / 8,
      totalAngle,
      tailThickness: 1 //feature specific
    });
    return (
      <path
        className={className}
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
        className={className}
        strokeWidth=".5"
        stroke={isPart ? colorToUse : "black"}
        fill={isPart ? undefined : colorToUse}
        d={path.print()}
      />
      {getInternalLabel({
        ...props,
        colorToUse,
        labelNeedsFlip,
        isPart,
        locationNumber
      })}
    </>
  );
}
