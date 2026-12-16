import React from "react";
import shouldFlipText from "./shouldFlipText.ts";
import { getComplementSequenceString } from '@molbench/utils/sequenceManipulation';
import { getDnaColor } from "@molbench/core/editor/dnaColors";

import type { GlyphProps } from './drawAnnotations';
type CircularDnaSequenceProps = Pick<GlyphProps, 'rotationRadians' | 'annotation' | 'showReverseSequence' | 'showDnaColors' | 'showSeqText' | 'totalAngle' | 'radius'> & { textHeightOffset?: number };

export const letterInset = 5, letterPitch = 15;

export function CircularDnaSequence({
  rotationRadians,
  textHeightOffset = -letterInset,
  annotation,
  showReverseSequence,
  showDnaColors,
  showSeqText,
  totalAngle,
  radius
}: CircularDnaSequenceProps) {
  if (!annotation || annotation.letter === undefined) throw new Error('DNA glyphs require their base annotation.');
  const sourceColor = annotation.sourceColor;
  const shouldFlip = shouldFlipText(annotation.startAngle + rotationRadians);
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
        {annotation.letter}
      </text>
    );
  }
  if (showSeqText && showReverseSequence) {
    reverse = (
      <text {...getShared({ textHeightOffset, isReverse: true })}>
        {getComplementSequenceString(annotation.letter, false)}
      </text>
    );
  }
  // Too far out for letters, each base is a small block that carries the source colour.
  // With letters shown, source-coloured letters replace the per-base colour blocks.
  if (!showSeqText || (showDnaColors && !sourceColor)) {
    const height = showReverseSequence ? 30 : 15;
    const width = Math.max(totalAngle * radius);
    dnaColors = (
      <rect
        fill={sourceColor ?? getDnaColor(annotation.letter)}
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
