import type { DuplexColumn, Span } from '@molbench/protocol/schema';
import { splitSpan } from '@molbench/protocol/coordinates';
import type { PrimerPaint } from './types.ts';

export type Column = DuplexColumn & { primer_index: number | null; template_position: number | null };
export type PhysicalColumn = Column & { primer_index: number };
export type Insert = { columns: PhysicalColumn[]; boundary: number; terminal: boolean; terminalEnd: 'five' | 'three' | null; gap: { left: number; right: number; center: number; span: number; ownerRow: number } | null };
/** Project recorded columns only. No alignment, inferred oligo bases or native coordinates. */
export function projectDuplex(paint: Pick<PrimerPaint, "columns" | "templateLocation" | "strand">, row: Span, length: number, circular: boolean, columnsPerRow: number) {
  const columns: Column[] = (paint.columns ?? []).map(c => ({ ...c, primer_index:c.primer_index ?? null,template_position:c.template_position ?? null }));
  const inRow = (position: number) => position >= row.start && position < row.end;
  const binding = paint.templateLocation?.parts.flatMap(part => part.span ? splitSpan(part.span,{length,circular}) : []) ?? [];
  const inBinding = (position:number) => binding.some(span => span.start <= position && position < span.end);
  const paired = columns.filter((c): c is PhysicalColumn => !!c.paired && c.primer_index !== null).map(c => c.primer_index);
  const first = Math.min(...paired), last = Math.max(...paired);
  const isInsert = (c:Column) => c.template_position === null || (c.state !== 'mismatch' && !c.paired && !inBinding(c.template_position) && (c.primer_index === null || c.primer_index < first || c.primer_index > last));
  const bases: Column[] = [], inserts: Insert[] = [];
  let previous: number | null = null;
  for (let index=0;index<columns.length;index++) {
    const column=columns[index];
    if (!isInsert(column)) { previous=column.template_position; if(previous !== null && inRow(previous)) bases.push(column); continue; }
    const start=index,run:PhysicalColumn[]=[];
    while(index<columns.length && isInsert(columns[index])) { const c=columns[index]; if(c.primer_index !== null) run.push({...c,primer_index:c.primer_index}); index++; }
    const next=columns[index]?.template_position ?? null; index--;
    const forward=paint.strand===1;
    const terminalEnd=run.every(c=>c.primer_index<first)?'five':run.every(c=>c.primer_index>last)?'three':null;
    const mapped=(c:Column)=>c.primer_index!==null && c.template_position!==null;
    const before=columns.slice(0,start).reverse().find(mapped),after=columns.slice(index+1).find(mapped);
    let gap:Insert['gap']=null;
    if(run.length && !terminalEnd && before?.template_position!==null && before?.template_position!==undefined && after?.template_position!==null && after?.template_position!==undefined && run.every(c=>c.template_position===null)) {
      let left=forward?before.template_position+1:after.template_position+1;
      let right=forward?after.template_position:before.template_position;
      if(left>right){if(forward)right+=length;else left-=length;}
      const midpoint=(left+right)/2,center=(midpoint%length+length)%length,shift=center-midpoint;
      gap={left:Math.max(row.start,left+shift),right:Math.min(row.end,right+shift),center,span:right-left,ownerRow:Math.floor(center/columnsPerRow)};
    }
    const fragment=gap?(inRow(Math.floor(gap.center))?run:[]):run.filter((c,i)=>{
      const owner=c.template_position ?? run.slice(0,i).reverse().find(c=>c.template_position!==null)?.template_position ?? run.slice(i+1).find(c=>c.template_position!==null)?.template_position ?? next ?? previous;
      return owner!==null && inRow(owner);
    });
    if(!fragment.length)continue;
    let boundary=next!==null?next+(forward?0:1):(previous??row.start)+(forward?1:0);
    if(boundary<row.start && row.end===length)boundary=length;
    else if(boundary>row.end && row.start===0)boundary=0;
    boundary=Math.max(row.start,Math.min(boundary,row.end));
    inserts.push({columns:fragment,boundary,terminal:!!terminalEnd,terminalEnd,gap});
  }
  const inline=new Set(bases.filter(c=>c.primer_index!==null).map(c=>c.template_position));
  const physical=columns.slice(columns.findIndex(c=>c.primer_index!==null),columns.findLastIndex(c=>c.primer_index!==null)+1);
  const bodyGaps=physical.filter(c=>c.template_position!==null && inRow(c.template_position) && !inline.has(c.template_position));
  const bodyRanges=binding.map(span=>({start:Math.max(row.start,span.start),end:Math.min(row.end,span.end)})).filter(span=>span.start<span.end);
  return {bases,inserts,bodyGaps,bodyRanges};
}
