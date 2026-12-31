import React from "react";
import { getComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getDnaColor } from "@molbench/core/editor/dnaColors";

import { letterInset, letterPitch } from './ringGeometry.ts';
type CircularDnaSequenceProps = {
  letter: string;
  sourceColor?: string;
  flipText: boolean;
  showReverseSequence?: boolean;
  showDnaColors?: boolean;
  showSeqText?: boolean;
  totalAngle: number;
  radius: number;
};

export function CircularDnaSequence({
  flipText: shouldFlip,
  letter,
  sourceColor,
  showReverseSequence,
  showDnaColors,
  showSeqText,
  totalAngle,
  radius
}: CircularDnaSequenceProps) {
  const textHeightOffset = -letterInset;
  const getShared = ({ textHeightOffset, isReverse }: { textHeightOffset: number; isReverse?: boolean }): React.SVGProps<SVGTextElement> => ({
    className: `ve-monospace-font ${isReverse ? "ve-sequence-reverse" : ""}`,
    transform:
      (shouldFlip ? "rotate(180)" : "") +
      ` translate(0, ${shouldFlip ? -textHeightOffset : textHeightOffset})`,

    style: {
      fill: sourceColor,
      fontSize: 12,
      textAnchor: "middle",
      dominantBaseline: "central"
    }
  });
  let forward = null;
  let reverse = null;
  let dnaColors = null;
  if (showSeqText) {
    forward = (
      <text
        {...getShared({
          textHeightOffset: showReverseSequence
            ? textHeightOffset - letterPitch
            : textHeightOffset
        })}
      >
        {letter}
      </text>
    );
  }
  if (showSeqText && showReverseSequence) {
    reverse = (
      <text {...getShared({ textHeightOffset, isReverse: true })}>
        {getComplementSequenceString(letter, false)}
      </text>
    );
  }
  // Too far out for letters, each base is a small block that carries the source colour.
  // With letters shown, source-coloured letters replace the per-base colour blocks.
  if (!showSeqText || (showDnaColors && !sourceColor)) {
    const height = showReverseSequence ? 30 : 15;
    const width = totalAngle * radius;
    dnaColors = (
      <rect
        fill={sourceColor ?? getDnaColor(letter)}
        height={height}
        width={width}
        transform={`translate(-${width / 2}, -${height - 3})`}
        className="veDnaColor"
      ></rect>
    );
  }

  return (
    <g>
      {dnaColors}
      {forward}
      {reverse}
    </g>
  );
}
