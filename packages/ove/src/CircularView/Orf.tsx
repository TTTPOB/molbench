import React from "react";
import drawDirectedPiePiece from "./drawDirectedPiePiece.ts";

type OrfProps = Pick<Parameters<typeof drawDirectedPiePiece>[0], "radius" | "annotationHeight" | "totalAngle"> & {
  color?: string;
};

export default function CircularPrimer({
  color = "orange",
  radius,
  annotationHeight,
  totalAngle
}: OrfProps) {
  return (
    <path
      className="veOrf"
      strokeWidth=".5"
      stroke={color}
      fill={color}
      d={drawDirectedPiePiece({
        radius,
        annotationHeight,
        totalAngle,
        tailThickness: 0.4
      }).print()}
    />
  );
}
