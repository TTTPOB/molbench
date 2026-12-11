import type { Metrics } from '@molbench/core/editor/types';
import { createCanvasTextMeasurer } from '@molbench/ove/utils/canvasTextWidth';

/** Shared main-canvas typography; frozen views and every pane use the same physical character cell. */
export const MAIN_CHAR_WIDTH = 14.5;
export const MAIN_ROW_FONT_SIZE = 16;

/** Measure one font for DNA, annotations and their overlay geometry. */
export function createRowMetrics(fontSize:number,charWidth:number,version:number):Metrics {
  const context=document.createElement('canvas').getContext('2d');
  // Many rows size the same names and chips; a font-version change creates a new metrics cache.
  // Width and glyph height read through one context so the font never disagrees between them.
  const monospace=createCanvasTextMeasurer(context);
  const glyphWidth=monospace('A',fontSize+'px monospace');
  if (context) context.font=fontSize+'px monospace';
  const font=context?.measureText('A');
  return {charWidth,glyphWidth,glyphHeight:font?font.fontBoundingBoxAscent+font.fontBoundingBoxDescent:fontSize,fontFamily:'monospace',fontSize,textWidth:(text,family,size)=>monospace(text,size+'px '+family),version};
}
