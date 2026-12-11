import { normalizeAngle } from "./normalizeAngle.ts";
import type { DrawingRange } from "../drawing/index.tsx";

export function normalizeAngleRange<Range extends Pick<DrawingRange, "start" | "end">>(r: Range) {
  return {
    ...r,
    start: normalizeAngle(r.start),
    end: normalizeAngle(r.end)
  };
}
