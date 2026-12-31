import React from 'react';
import { cutLineColor } from '@molbench/core/editor/cutsitePaint';

type CutsiteProps = {
  id: string | number;
  labelColor?: string;
  outerRadius: number;
  annotationHeight: number;
};

// The static paths already carry every site. Only active ticks need a wider, white-edged mark.
export default function Cutsite({ annotationHeight, outerRadius, labelColor, id }: CutsiteProps) {
  const color = cutLineColor(labelColor);
  return <rect className="veCutsite veCutsiteEmphasized" data-map-cutsite={id} data-map-cutsite-color={color}
    data-map-cutsite-emphasized="true" width={3} x={-1} y={-outerRadius} height={annotationHeight}
    fill={color} stroke="#ffffff" strokeWidth={1} />;
}
