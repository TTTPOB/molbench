import React from 'react';
import type { Location } from '@molbench/protocol/schema';
import { splitSpan } from '@molbench/protocol/coordinates';
import type { RowIndex, RowModel } from '@molbench/core/editor/rowLayout';

/** Underlays and foreground overlays share the immutable row geometry; neither owns layout. */
export default function RowUnderlay({index,rows,selection,hoveredRow,hoveredCutsite,activeCutsite}:{hoveredCutsite?:string|null;activeCutsite?:string|null;index:RowIndex;rows:RowModel[];selection:Location|null;hoveredRow:number|null}) {
  const spans=selection?.parts.flatMap(part=>part.span?splitSpan(part.span,{length:index.length,circular:index.circular}):[])??[];
  const boundaries=selection?.parts.flatMap(part=>part.boundary?[part.boundary.position]:[])??[];
  return <svg aria-hidden="true" width={index.width} height={index.height} style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {rows.filter(row=>row.number===hoveredRow||spans.some(span=>span.start<row.sourceSpan.end&&span.end>row.sourceSpan.start)||boundaries.some(position=>position>=row.sourceSpan.start&&(position<row.sourceSpan.end||position===index.length&&row.sourceSpan.end===index.length))).map(row=><rect key={row.number} x={0} y={row.top} width={index.width} height={row.height} fill="#f3f3f3"/>)}
    {rows.flatMap(row=>row.cutsiteOverlays.filter(item=>String(item.site.annotation.id)===hoveredCutsite||String(item.site.annotation.id)===activeCutsite).flatMap(item=>item.recognition.map((rect,i)=><rect key={String(item.site.annotation.id)+':'+row.number+':'+i} data-cutsite-recognition={String(item.site.annotation.id)} x={index.left+rect.x} y={row.top+rect.y} width={rect.width} height={rect.height} rx={6} fill="#d8e1e8" stroke="#202b33" strokeWidth={2}/>)))}
  </svg>;
}
