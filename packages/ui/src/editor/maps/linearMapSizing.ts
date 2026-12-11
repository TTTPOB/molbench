import { rowEdgePadding } from '@molbench/core/editor/rowLayout';

/** Letters are painted only when one base slot fits a whole glyph with a pixel to spare; narrower slots would overlap. */
export const fitsBaseGlyph=(baseSpacing:number,glyphWidth:number)=>baseSpacing>=glyphWidth+1;

/** Fit the real DNA columns using the same pixel spacing as hit testing. */
export const linearMapBaseSpacing=(width:number,length:number,edgePadding=rowEdgePadding)=>Math.min(20,Math.max(1,width-2*edgePadding)/Math.max(1,length));
