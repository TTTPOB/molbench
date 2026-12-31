import { useTranslation } from "@molbench/i18n";
import React from "react";
import { mapPrimerStyle } from '@molbench/core/editor/primerGeometry/mapPrimerMarker';

import type { Span } from '@molbench/protocol/schema';

type PrimerProps = {
  radius: number;
  totalAngle: number;
  span: Span;
  forward: boolean;
  ambiguous?: boolean;
  primer: { visibleAngle: number; hookRadius: number; hookAngle: number };
  standalone: boolean;
  scale: number;
};

export default function CircularPrimer({ radius, totalAngle, span, forward, ambiguous, primer, standalone, scale }: PrimerProps) {
  const { t } = useTranslation("ove");
  const point = (angle: number) => [radius * Math.sin(angle), -radius * Math.cos(angle)];
  const { visibleAngle, hookRadius, hookAngle } = primer;
  const startAngle = totalAngle - visibleAngle;
  const start = point(startAngle), end = point(totalAngle);
  const hook = [hookRadius * Math.sin(hookAngle), -hookRadius * Math.cos(hookAngle)];
  const path = 'M ' + start + ' A ' + radius + ',' + radius + ' 0 ' + (visibleAngle > Math.PI ? 1 : 0) + ',1 ' + end + ' M ' + hook + ' L ' + end;
  return <path className="vePrimer veCircularViewPrimer ve-map-primer-arrow" d={path}
    aria-label={t(forward ? "primerDrawing.bindingForward" : "primerDrawing.bindingReverse")}
    data-binding-start={span.start} data-binding-end={span.end} data-forward={forward}
    pointerEvents={standalone ? undefined : "bounding-box"} strokeWidth={mapPrimerStyle.strokeWidth / scale} stroke={mapPrimerStyle.color} fill="none"
    strokeDasharray={ambiguous ? `${3 / scale} ${2 / scale}` : undefined} />;
}
