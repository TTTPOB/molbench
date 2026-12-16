import React, { useLayoutEffect, useMemo, useRef } from 'react';
import { sortedIndex } from 'lodash-es';
import { t, useTranslation } from '@molbench/i18n';
import type { AlignmentTrace } from '@molbench/core/editor/alignmentLayout';
import type { AlignmentColumnMap, ColumnRange } from '@molbench/core/editor/alignmentColumns';
import { paintChromatogram, TRACE_HEIGHT } from './paintChromatogram.ts';

interface Props extends ColumnRange {
  id: string; map: AlignmentColumnMap; trace: AlignmentTrace; charWidth: number;
  leftOffset: number; top: number; height?: number; showQuality: boolean; scale: number;
}

/** A clipped view of the original read samples. The complete read still determines fit and quality scales. */
export default React.memo(function AlignmentChromatogram({ id, map, trace, charWidth, startColumn, endColumn,
  leftOffset, top, height = TRACE_HEIGHT, showQuality, scale }: Props) {
  useTranslation();
  const canvas = useRef<HTMLCanvasElement>(null);
  const range = useMemo(() => ({ startOrdinal: sortedIndex(map.columnByOrdinal, startColumn),
    endOrdinal: sortedIndex(map.columnByOrdinal, endColumn) }), [map, startColumn, endColumn]);
  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || range.startOrdinal === range.endOrdinal) return;
    const context = element.getContext('2d');
    if (!context) throw new Error(t('ui:alignmentView.canvasUnavailable'));
    paintChromatogram({ context, traceData: trace, range, columnAtOrdinal: ordinal => map.columnByOrdinal[ordinal],
      charWidth, scale, showQuality });
  }, [map, trace, range, charWidth, scale, showQuality, height]);
  if (range.startOrdinal === range.endOrdinal) return null;
  return <canvas ref={canvas} data-testid={'alignment-trace-' + id} data-alignment-track={id}
    data-start-column={map.columnByOrdinal[range.startOrdinal]} data-end-column={map.columnByOrdinal[range.endOrdinal - 1] + 1}
    data-start-ordinal={range.startOrdinal} height={height} aria-label={t('ove:alignmentVisibility.chromatogram')}
    style={{ position: 'absolute', left: leftOffset + map.columnByOrdinal[range.startOrdinal] * charWidth, top }} />;
});
