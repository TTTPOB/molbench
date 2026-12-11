import { useTranslation } from "@molbench/i18n";
import React, { useLayoutEffect, useRef, useState } from "react";

import type { GlyphProps } from './drawAnnotations';

export default function CircularPrimer({ radius, totalAngle, annotation, viewportKey }: Pick<GlyphProps, 'radius' | 'totalAngle' | 'annotation' | 'viewportKey'>) {
  const { t } = useTranslation("ove");
  const element = useRef<SVGPathElement>(null);
  const [screenScale, setScreenScale] = useState(1);
  // The map viewBox scales with annotation density. Keep the symbol visible in
  // screen pixels without changing the true 3' coordinate or any selection data.
  useLayoutEffect(() => {
    // Environments without SVG layout (print clones, jsdom) keep the 1:1 scale.
    const matrix = element.current?.getScreenCTM?.();
    if (!matrix) return;
    const scale = Math.hypot(matrix.a, matrix.b);
    if (scale > 0 && Math.abs(scale - screenScale) > .0001) setScreenScale(scale);
  }, [radius, totalAngle, screenScale, viewportKey]);
  if (!annotation) throw new Error('A circular primer glyph requires its annotation.');
  const point = (angle: number) => [radius * Math.sin(angle), -radius * Math.cos(angle)];
  const visibleAngle = Math.max(totalAngle, 16 / screenScale / radius);
  const startAngle = totalAngle - visibleAngle;
  const start = point(startAngle), end = point(totalAngle);
  const hookRadius = radius + (annotation.forward ? 4 : -4) / screenScale;
  const hookAngle = totalAngle - Math.min(visibleAngle, 5 / screenScale / radius);
  const hook = [hookRadius * Math.sin(hookAngle), -hookRadius * Math.cos(hookAngle)];
  const path = 'M ' + start + ' A ' + radius + ',' + radius + ' 0 ' + (visibleAngle > Math.PI ? 1 : 0) + ',1 ' + end + ' M ' + hook + ' L ' + end;
  return <path ref={element} className="vePrimer veCircularViewPrimer ve-map-primer-arrow" id={annotation.id === undefined ? undefined : String(annotation.id)} d={path}
    aria-label={t(annotation.forward ? "primerDrawing.bindingForward" : "primerDrawing.bindingReverse")}
    data-binding-start={annotation.start} data-binding-end={annotation.end} data-forward={!!annotation.forward}
    pointerEvents="bounding-box" strokeWidth={1.5} stroke="#7e22ce" fill="none" vectorEffect="non-scaling-stroke"
    strokeDasharray={annotation.mapPrimerAmbiguous ? "3 2" : undefined} />;
}
