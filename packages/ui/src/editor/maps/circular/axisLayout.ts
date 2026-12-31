import { mapBackbone, mapTickNumberOffset, mapTickSpacing, mapTicks } from "@molbench/core/editor/mapAxis";
import type { SourceColorRun } from "@molbench/core/editor/types";
import calculateTickMarkPositionsForGivenRange from "./calculateTickMarkPositionsForGivenRange.ts";
import type { Span } from '@molbench/protocol/schema';
import shouldFlipText from "./shouldFlipText.ts";

type AxisProps = {
  /** Radius of the inner backbone ring. */
  radius: number;
  rotationRadians: number;
  sequenceLength: number;
  rangeToShow: Span;
  isProtein?: boolean;
  showNumbers: boolean;
  /** Screen pixels per drawing unit, so the axis keeps the linear map's pixel geometry. */
  screenScale: number;
  /** Drawing units per nominal symbol pixel, reduced only for very small maps. */
  unit: number;
  /** Space kept free just inside the inner ring for inner primer lanes. */
  innerClearance: number;
  sourceColors?: readonly SourceColorRun[];
};

export function layoutAxis({ radius, rotationRadians, sequenceLength, rangeToShow, isProtein, showNumbers, screenScale, unit, innerClearance, sourceColors }: AxisProps) {
  const outerRadius = radius + mapBackbone.gap * unit;
  const tickBase = radius - innerClearance, tickEnd = tickBase - mapTicks.length * unit;
  const numberRadius = tickBase - mapTickNumberOffset * unit;
  const tickSpacing = mapTickSpacing(2 * Math.PI * tickBase * screenScale / sequenceLength, showNumbers);
  // The circle closes on itself: a tick just before the origin would sit on top of tick 1.
  const ticks = calculateTickMarkPositionsForGivenRange({ range: rangeToShow, sequenceLength, isProtein, tickSpacing })
    .filter(position => position === 0 || sequenceLength - position > tickSpacing / 2)
    .map(position => {
      const angle = (2 * Math.PI * (position + 0.5)) / sequenceLength;
      return { position, angle, flip: shouldFlipText(angle + rotationRadians),
        number: showNumbers ? (isProtein ? Math.floor((position + 1) / 3) : position + 1) : undefined };
    });
  return { outerRadius, innerRadius: radius, tickBase, tickEnd, numberRadius, unit, ticks, sourceColors, sequenceLength };
}

export type AxisLayout = ReturnType<typeof layoutAxis>;
