import React from "react";
import { mapBackbone, mapTicks } from "@molbench/core/editor/mapAxis";
import type { AxisLayout } from './axisLayout.ts';
// Position 0 is at twelve o'clock and positions advance clockwise.
function ringArc(r: number, start: number, end: number, length: number) {
  if (end - start >= length) return `M0 ${-r} A${r} ${r} 0 1 1 0 ${r} A${r} ${r} 0 1 1 0 ${-r}`;
  const point = (position: number) => {
    const angle = (2 * Math.PI * position) / length;
    return `${r * Math.sin(angle)} ${-r * Math.cos(angle)}`;
  };
  return `M${point(start)} A${r} ${r} 0 ${end - start > length / 2 ? 1 : 0} 1 ${point(end)}`;
}

export default function Axis({ layout, scale }: { layout: AxisLayout; scale: number }) {
  const { sourceColors, sequenceLength, tickBase, tickEnd, numberRadius, unit, ticks } = layout;
  const rings = [layout.outerRadius, layout.innerRadius];
  return (
    <g key="veAxis" className="veAxis">
      <g data-map-backbone="" fill="none" strokeWidth={mapBackbone.strokeWidth / scale}>
        {rings.map((r, i) => <circle key={i} className={"veAxisLine " + (i === 0 ? "veAxisOuter" : "veAxisInner")}
          r={r} stroke={mapBackbone.color} />)}
        {sourceColors?.map(run => <path key={run.start} data-source-color-ring=""
          d={rings.map(r => ringArc(r, run.start, run.end, sequenceLength)).join(" ")} stroke={run.color} />)}
      </g>
      <g data-map-ticks="" stroke={mapTicks.color} strokeWidth={mapTicks.strokeWidth / scale}>
        {ticks.map(({ position, angle, flip, number }) => {
          return <g key={position} transform={`rotate(${angle * 180 / Math.PI})`}>
            <line y1={-tickBase} y2={-tickEnd} />
            {number !== undefined && <text stroke="none" textAnchor="middle" dominantBaseline="central" fontSize={mapTicks.numberFontSize * unit}
              transform={`translate(0, ${-numberRadius})` + (flip ? " rotate(180)" : "")}>
              {number}
            </text>}
          </g>;
        })}
      </g>
    </g>
  );
}
