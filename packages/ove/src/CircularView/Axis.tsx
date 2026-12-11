import React from "react";
import { mapBackbone, mapTickNumberOffset, mapTickSpacing, mapTicks } from "@molbench/core/editor/mapAxis";
import type { SourceColorRun } from "@molbench/core/editor/types";
import calculateTickMarkPositionsForGivenRange from "../utils/calculateTickMarkPositionsForGivenRange";
import { divideBy3 } from "../utils/proteinUtils.ts";
import shouldFlipText from "./shouldFlipText.ts";

type AxisProps = {
  /** Radius of the inner backbone ring. */
  radius: number;
  rotationRadians: number;
  sequenceLength: number;
  rangeToShow: { start: number; end: number };
  isProtein?: boolean;
  showNumbers: boolean;
  /** Screen pixels per drawing unit, so the axis keeps the linear map's pixel geometry. */
  screenScale: number;
  /** Space kept free just inside the inner ring for inner primer lanes. */
  innerClearance: number;
  sourceColors?: readonly SourceColorRun[];
};

/** Drawing-unit depth the ticks and numbers need inside the ring. */
export function axisInnerDepth({ showNumbers, screenScale }: Pick<AxisProps, 'showNumbers' | 'screenScale'>) {
  return (showNumbers ? mapTickNumberOffset + mapTicks.numberFontSize / 2 : mapTicks.length) / screenScale;
}

// Position 0 is at twelve o'clock and positions advance clockwise.
function ringArc(r: number, start: number, end: number, length: number) {
  if (end - start >= length) return `M0 ${-r} A${r} ${r} 0 1 1 0 ${r} A${r} ${r} 0 1 1 0 ${-r}`;
  const point = (position: number) => {
    const angle = (2 * Math.PI * position) / length;
    return `${r * Math.sin(angle)} ${-r * Math.cos(angle)}`;
  };
  return `M${point(start)} A${r} ${r} 0 ${end - start > length / 2 ? 1 : 0} 1 ${point(end)}`;
}

function Axis({ radius, rotationRadians, sequenceLength, rangeToShow, isProtein, showNumbers, screenScale, innerClearance, sourceColors }: AxisProps) {
  const unit = 1 / screenScale, outer = radius + mapBackbone.gap * unit, rings = [outer, radius];
  const tickBase = radius - innerClearance, tickEnd = tickBase - mapTicks.length * unit;
  const numberRadius = tickBase - mapTickNumberOffset * unit;
  const tickSpacing = mapTickSpacing(2 * Math.PI * tickBase * screenScale / sequenceLength, showNumbers);
  // The circle closes on itself: a tick just before the origin would sit on top of tick 1.
  const ticks = calculateTickMarkPositionsForGivenRange({ increaseOffset: true, range: rangeToShow, sequenceLength, isProtein, tickSpacing })
    .filter(position => position === 0 || sequenceLength - position > tickSpacing / 2);
  const component = (
    <g key="veAxis" className="veAxis">
      <g data-map-backbone="" fill="none" strokeWidth={mapBackbone.strokeWidth} vectorEffect="non-scaling-stroke">
        {sourceColors
          ? sourceColors.map(run => <path key={run.start} data-source-color-ring="" vectorEffect="non-scaling-stroke"
            d={rings.map(r => ringArc(r, run.start, run.end, sequenceLength)).join(" ")} stroke={run.color} />)
          : rings.map((r, i) => <circle key={i} className={"veAxisLine " + (i === 0 ? "veAxisOuter" : "veAxisInner")}
            vectorEffect="non-scaling-stroke" r={r} stroke={mapBackbone.color} />)}
      </g>
      <g data-map-ticks="" stroke={mapTicks.color} strokeWidth={mapTicks.strokeWidth}>
        {ticks.map(position => {
          const angle = (2 * Math.PI * (position + 0.5)) / sequenceLength, flip = shouldFlipText(angle + rotationRadians);
          return <g key={position} transform={`rotate(${angle * 180 / Math.PI})`}>
            <line vectorEffect="non-scaling-stroke" y1={-tickBase} y2={-tickEnd} />
            {showNumbers && <text stroke="none" textAnchor="middle" dominantBaseline="central" fontSize={mapTicks.numberFontSize * unit}
              transform={`translate(0, ${-numberRadius})` + (flip ? " rotate(180)" : "")}>
              {divideBy3(position + 1, isProtein) + ""}
            </text>}
          </g>;
        })}
      </g>
    </g>
  );
  return {
    component,
    innerRadius: radius,
    outerRadius: outer,
    // The axis is painted at this radius without consuming another radial lane.
    height: 0
  };
}

export default Axis;

