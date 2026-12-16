import type { Chromatogram, ChromatogramTrace } from '@molbench/protocol/schema';
import type { OrdinalRange } from '@molbench/core/editor/alignmentColumns';

export const TRACE_HEIGHT = 100;
const channels = ['aTrace', 'tTrace', 'gTrace', 'cTrace'] as const;

/** Fit the complete read once; navigating or clipping a viewport does not rescale its amplitudes. */
export function fittedChromatogramScale(data?: Pick<Chromatogram, 'baseTraces'>): number {
  let maximum = 0;
  for (const trace of data?.baseTraces || []) {
    for (const channel of channels) {
      for (const amplitude of trace[channel] || []) maximum = Math.max(maximum, amplitude);
    }
  }
  return maximum > 0 ? (TRACE_HEIGHT * 0.9) / maximum : 1;
}

export interface ChromatogramPaintOptions {
  context: CanvasRenderingContext2D;
  traceData: Pick<Chromatogram, 'baseTraces' | 'qualNums'>;
  charWidth: number;
  range: OrdinalRange;
  columnAtOrdinal: (ordinal: number) => number;
  showQuality: boolean;
  scale: number;
}

/** The mature Canvas math, on real read ordinals and caller-projected display columns only. */
export function paintChromatogram({ context: ctx, traceData, charWidth, range, columnAtOrdinal, showQuality, scale }: ChromatogramPaintOptions): void {
  const { startOrdinal, endOrdinal } = range;
  const firstColumn = columnAtOrdinal(startOrdinal);
  const qualityHeight = showQuality && traceData.qualNums?.length ? 15 : 0;
  const scaledHeight = ctx.canvas.height - qualityHeight;
  ctx.canvas.width = (columnAtOrdinal(endOrdinal - 1) - firstColumn + 1) * charWidth;

  function drawQualityScoreHistogram() {
    if (!traceData.qualNums || !qualityHeight) return;
    const qualMax = Math.max(...traceData.qualNums);
    if (!qualMax) return;
    const scalePctQual = (qualityHeight - 3) / qualMax;
    for (let baseIndex = startOrdinal; baseIndex < endOrdinal; baseIndex++) {
      const startXPosition = (columnAtOrdinal(baseIndex) - firstColumn) * charWidth;
      const height = traceData.qualNums[baseIndex] * scalePctQual;
      const gap = Math.min(2, charWidth / 5);
      ctx.rect(startXPosition + gap / 2, ctx.canvas.height - height, charWidth - gap, height);
    }
    ctx.fillStyle = '#becfdf';
    ctx.fill();
  }

  function drawPeaks(traceType: keyof ChromatogramTrace, lineColor: string) {
    ctx.beginPath();
    for (let baseIndex = startOrdinal; baseIndex < endOrdinal; baseIndex++) {
      const traceForIndex = traceData.baseTraces[baseIndex][traceType];
      const column = columnAtOrdinal(baseIndex);
      const hasGaps = column - (baseIndex === 0 ? -1 : columnAtOrdinal(baseIndex - 1)) !== 1;
      const startXPosition = (column - firstColumn) * charWidth;
      const tracePointSpacing = charWidth / traceForIndex.length;
      traceForIndex.forEach((amplitude, tracePointIndex) => {
        const tracePoint = scaledHeight - scale * amplitude * scaledHeight / TRACE_HEIGHT;
        if (hasGaps && tracePointIndex === 0) ctx.moveTo(startXPosition, tracePoint);
        ctx.lineTo(startXPosition + tracePointSpacing * tracePointIndex, tracePoint);
      });
    }
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = lineColor;
    ctx.stroke();
  }

  drawQualityScoreHistogram();
  ctx.beginPath();
  ctx.rect(0, 0, ctx.canvas.width, scaledHeight);
  ctx.clip();
  drawPeaks('aTrace', '#15845d');
  drawPeaks('tTrace', '#d14b55');
  drawPeaks('gTrace', '#394554');
  drawPeaks('cTrace', '#256ed0');
}
