/** Shared canvas text measurement for the whole workspace; OVE owns the low-level helper. */
export interface CanvasTextMeasurer {
  /** Width of one rendered string in CSS pixels for a full CSS font shorthand. */
  (text: string, font: string): number;
  /** Drop every cached width, e.g. after a web font actually loads. */
  clear(): void;
}

function fontSizeOf(font: string): number {
  return Number(font.match(/(?:\d+(?:\.\d+)?)px/)?.[0].slice(0, -2) ?? 14);
}

/**
 * One cached measurement canvas. The caller builds the font shorthand so the same helper
 * serves any family, weight or style; when the caller already owns a context (for matching
 * font-metric reads) it passes that context so width and height share one font state.
 */
export function createCanvasTextMeasurer(context?: CanvasRenderingContext2D | null): CanvasTextMeasurer {
  // Acquire a canvas only on first actual measurement when no caller context was supplied.
  let target = context;
  const widths = new Map<string, number>();
  const measure = ((text: string, font: string) => {
    const key = font + '\n' + text;
    const measured = widths.get(key);
    if (measured !== undefined) return measured;
    if (target === undefined) target = document.createElement('canvas').getContext('2d');
    if (!target) return text.length * fontSizeOf(font) * .6;
    target.font = font;
    const width = target.measureText(text).width;
    widths.set(key, width);
    return width;
  }) as CanvasTextMeasurer;
  measure.clear = () => widths.clear();
  return measure;
}
