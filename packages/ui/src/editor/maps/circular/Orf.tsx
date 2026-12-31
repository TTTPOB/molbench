import React from "react";
import drawDirectedPiePiece from "./drawDirectedPiePiece.ts";

type OrfProps = {
  radius: number;
  annotationHeight: number;
  totalAngle: number;
  color?: string;
};

export default function Orf({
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
