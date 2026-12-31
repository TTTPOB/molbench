import type { Span } from '@molbench/protocol/schema';

export interface RangeAngles {
  startAngle: number;
  endAngle: number;
  totalAngle: number;
  centerAngle: number;
  locationAngles?: RangeAngles[];
}

export function boundaryAngle(position: number, length: number) {
  return 2 * Math.PI * (position / length);
}

function spanAngles({ start, end }: Span, length: number) {
  const startAngle = boundaryAngle(start, length);
  const totalAngle = boundaryAngle(end - start, length);
  // Keep the end at 2π for a span ending at the origin, not at zero.
  const endAngle = boundaryAngle(end > length ? end - length : end, length);
  return { startAngle, endAngle, totalAngle, centerAngle: startAngle + totalAngle / 2 };
}

export default function getRangeAnglesSpecial(span: Span, length: number, locations?: readonly Span[]): RangeAngles {
  const angles = spanAngles(span, length);
  // Only the envelope needs clearance for full circles and adjacent lane intervals.
  return { ...angles, endAngle: angles.endAngle - 0.00001, totalAngle: angles.totalAngle - 0.00001,
    locationAngles: locations?.map(location => spanAngles(location, length)) };
}
