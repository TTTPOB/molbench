// A single em-based line box surrounds the browser's native central SVG baseline.
// Horizontal columns, primer indices and biological ranges do not enter this contract.
export interface PrimerGlyphMetricsInput { fontSize?: number; fontFamily?: string; bodyHeight?: number; restrictionSiteHeight?: number }
export function getPrimerGlyphMetrics({ fontSize = 10, fontFamily = 'Menlo, Monaco, monospace', bodyHeight, restrictionSiteHeight = 0 }: PrimerGlyphMetricsInput = {}) {
  const padding = 3;
  const lineHeight = Math.ceil(fontSize * 1.4);
  const insertHeight = lineHeight + 2 * padding + restrictionSiteHeight;
  const insertGap = 6; // One filled channel; text clearance already lives inside each block.
  return {
    fontSize,
    fontFamily,
    padding,
    lineHeight,
    bodyHeight: bodyHeight === undefined ? insertHeight : bodyHeight + restrictionSiteHeight,
    restrictionSiteHeight,
    insertHeight,
    insertGap,
    levelStep: insertHeight + insertGap,
    textStyle: { pointerEvents: 'none' as const, fontSize, fontFamily, dominantBaseline: 'central' as const },
  };
}
