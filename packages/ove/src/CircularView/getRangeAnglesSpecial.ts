import { getRangeAngles } from '@molbench/utils/coordinates';
import type { DrawingRange } from "../drawing/index.tsx";

export type AngularRange = Pick<DrawingRange, "start" | "end"> & {
  readonly locations?: readonly AngularRange[];
};
export interface RangeAngles {
  startAngle: number;
  endAngle: number;
  totalAngle: number;
  centerAngle: number;
  locationAngles?: RangeAngles[];
}

export default function getRangeAnglesSpecial(range: AngularRange, rangeMax: number): RangeAngles {
  // The library recursively returns the same angle record for each actual location.
  const { endAngle, totalAngle, ...rest }: RangeAngles = getRangeAngles(range, rangeMax);
  return {
    endAngle: endAngle - 0.00001, // Subtract a tiny amount so a full-circle arc remains visible.
    totalAngle: totalAngle - 0.00001, // Keep equal endpoints from comparing as overlapping.
    ...rest
  };
}
