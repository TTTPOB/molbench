import React from 'react';
import { SelectionEdge, SelectionCaret, handleWidth, plainVertical, selectionFill, selectionOpacity, selectionInk, caretColor } from '../SelectionMarks';
import { cleavageEndpoint } from '@molbench/core/editor/fragmentSelection';
import type { CanonicalAnnotationIntent } from '@molbench/core/editor/interactions';
import { fragmentGeometry, type FragmentSelection } from '@molbench/protocol/fragmentSelection';
import type { Location } from '@molbench/protocol/schema';
import { splitSpan, toDisplay, rangeLength } from '@molbench/protocol/coordinates';
import { formatSelectionRange } from '@molbench/utils/selectionPresentation';
import { cutMarkStyle, type RowIndex, type RowModel } from '@molbench/core/editor/rowLayout';
import type { SearchHit } from '@molbench/core/sequenceSearch';
import type { MapHighlight } from '@molbench/core/editor/types';
import { cutLineColor } from '@molbench/core/editor/cutsitePaint';
import { useTranslation } from '@molbench/i18n';
import { AGENT_SELECTION_COLOR } from '../selectionPalette';

type SelectionMarksProps={handles?:boolean;fragment?:FragmentSelection;index:RowIndex;rows:RowModel[];selection:Location|null;length:number;circular:boolean;isProtein:boolean;actor:'human'|'agent'|'highlight';label?:string;color?:string};
type Vertical=(x:number,y0:number,y1:number)=>string;
/** Keep the ink clear of map names and the wider grab path clear of all interactive shapes. */
function targetAvoidingVertical(row:RowModel,index:RowIndex,ink=false):Vertical {
  if(ink&&!row.mapLabels?.length)return plainVertical;
  const half=ink?1:handleWidth/2,boxes:{x0:number;x1:number;y0:number;y1:number}[]=[];
  const add=(x:number,y:number,width:number,height:number)=>boxes.push({x0:index.left+x-half,x1:index.left+x+width+half,y0:row.top+y,y1:row.top+y+height});
  if(!ink)for(const glyph of row.glyphs)for(const rect of glyph.paintRects)add(glyph.xStart+rect.x,glyph.y+rect.y,rect.width,rect.height);
  for(const label of row.mapLabels??[])add(label.left,label.top,label.width,label.height);
  const band={y0:row.top+row.sequenceTop,y1:row.top+row.reverseBottom};
  return (x,y0,y1)=>{
    const blocked=boxes.filter(box=>x>box.x0&&x<box.x1).flatMap(box=>[{y0:box.y0,y1:Math.min(box.y1,band.y0)},{y0:Math.max(box.y0,band.y1),y1:box.y1}].filter(part=>part.y0<part.y1)).sort((a,b)=>a.y0-b.y0);
    const free:string[]=[];let cursor=y0;
    for(const part of blocked){if(part.y0>cursor)free.push(plainVertical(x,cursor,Math.min(part.y0,y1)));cursor=Math.max(cursor,part.y1);if(cursor>=y1)break;}
    if(cursor<y1)free.push(plainVertical(x,cursor,y1));
    return free.join(' ');
  };
}
/** Clip physical endpoints on the same source grid as the frozen row, including origin turns. */
function duplexEdge(row:RowModel,index:RowIndex,top:number,bottom:number,side:'start'|'end',vertical:Vertical=plainVertical) {
  const overview=index.display.sequence===false,middle=row.top+(overview?row.sequenceY:(row.sequenceY+row.reverseY)/2);
  const upper=row.top,lower=row.top+row.height;
  const x=(position:number)=>index.left+(position-row.sourceSpan.start)*index.metrics.charWidth;
  const within=(position:number)=>side==='start'?position>=row.sourceSpan.start&&position<row.sourceSpan.end:position>row.sourceSpan.start&&position<=row.sourceSpan.end;
  const parts:string[]=[];
  for(const offset of index.circular?[-index.length,0,index.length]:[0]){
    const a=top+offset,b=bottom+offset;
    if(within(a))parts.push(vertical(x(a),upper,middle));
    const start=Math.max(Math.min(a,b),row.sourceSpan.start),end=Math.min(Math.max(a,b),row.sourceSpan.end);
    if(start<end)parts.push('M'+x(start)+' '+middle+' H'+x(end));
    if((index.display.reverseSequence||overview)&&within(b))parts.push(vertical(x(b),middle,lower));
    else if(!index.display.reverseSequence&&!overview&&within(a))parts.push(vertical(x(a),middle,lower));
  }
  return parts.join(' ');
}
function SelectionMarks({index,rows,selection,length,circular,isProtein,actor,label,color:providedColor,fragment,handles=false}:SelectionMarksProps) {
  const agent=actor==='agent',highlight=actor==='highlight',color=providedColor??(agent?AGENT_SELECTION_COLOR:caretColor);
  const context={length,circular};
  const duplex=fragment?fragmentGeometry(fragment,context):null;
  const message=highlight?undefined:selection?.parts.flatMap(part=>{
    if(!part.span)return [];
    const display=toDisplay(part.span,context),size=rangeLength(part.span,context);
    return [formatSelectionRange({start:isProtein?Math.floor((display.start-1)/3)+1:display.start,end:isProtein?Math.floor(display.end/3):display.end,length:isProtein?Math.floor(size/3):size,isProtein})];
  }).join('\n');
  return <g data-selection-actor={actor} data-testid={agent?'agent-selection-overlay':undefined}>
    {label&&<title>{label}</title>}
    {duplex&&[duplex.watson,duplex.crick].flatMap((strand,strandIndex)=>rows.flatMap(row=>splitSpan(strand,context).flatMap(span=>{
      const start=Math.max(span.start,row.sourceSpan.start),end=Math.min(span.end,row.sourceSpan.end);
      const overview=index.display.sequence===false;
      const middle=row.top+(overview?row.sequenceY:(row.sequenceY+row.reverseY)/2);
      const top=row.top,bottom=row.top+row.height;
      const y=strandIndex===0?top:middle,height=strandIndex===0?middle-top:bottom-middle;
      return start<end&&(strandIndex===0||index.display.reverseSequence||overview)?[<rect key={strandIndex+':'+row.number+':'+start} data-testid={agent?'agent-selection':'sequence-selection'} data-selection-strand={strandIndex===0?1:-1} data-row-number={row.number}
        data-selected-start={start} data-selected-end={end} x={index.left+(start-row.sourceSpan.start)*index.metrics.charWidth} y={y} width={(end-start)*index.metrics.charWidth} height={height}
        fill={agent?color:selectionFill} fillOpacity={selectionOpacity} stroke={agent?color:undefined} strokeDasharray={agent?'4 3':undefined} pointerEvents="none"><title>{message}</title></rect>]:[];
    })))}
    {duplex&&rows.flatMap(row=>(['start','end'] as const).map(side=>{
      const watson=side==='start'?duplex.watsonStart:duplex.watsonEnd,crick=side==='start'?duplex.crickStart:duplex.crickEnd;
      const path=duplexEdge(row,index,watson,crick,side,targetAvoidingVertical(row,index,true));
      if(!path)return null;
      const grab=handles&&!agent?duplexEdge(row,index,watson,crick,side,targetAvoidingVertical(row,index)):undefined;
      return <SelectionEdge key={row.number+':'+side} path={path} grab={grab} side={side} color={color} agent={agent}/>;
    }))}
    {!duplex&&selection?.parts.flatMap((part,partIndex)=>rows.flatMap(row=>part.span?splitSpan(part.span,{length,circular}).flatMap(span=>{
      const start=Math.max(span.start,row.sourceSpan.start),end=Math.min(span.end,row.sourceSpan.end);
      const original=part.span;if(!original)return [];
      const x=index.left+(start-row.sourceSpan.start)*index.metrics.charWidth,width=Math.max(3,(end-start)*index.metrics.charWidth);
      return start<end?[<g key={partIndex+':'+row.number+':'+start}><rect data-row-number={row.number} data-testid={highlight?'sequence-highlight':agent?'agent-selection':'sequence-selection'}
        data-selected-start={agent||highlight?undefined:start} data-selected-end={agent||highlight?undefined:end} data-highlight-start={highlight?start:undefined} data-highlight-end={highlight?end:undefined}
        data-agent-selected-start={agent?start:undefined} data-agent-selected-end={agent?end:undefined}
        x={x} y={row.top}
        width={width} height={row.height}
        fill={agent||highlight?color:selectionFill} fillOpacity={(agent||highlight) ? .22 : selectionOpacity} stroke={agent?color:undefined} strokeDasharray={agent?'4 3':undefined} style={{pointerEvents:'none'}}>{!highlight&&<title>{message}</title>}</rect>
        {!agent&&!highlight&&(['start','end'] as const).map(side=>{
          const endpoint=original[side],position=endpoint>length?endpoint%length:endpoint;
          const actual=position===(side==='start'?start:end);
          const coincident=original.end-original.start===length;
          const top=row.top+(actual&&coincident&&side==='end'?row.height/2:0),bottom=row.top+(actual&&coincident&&side==='start'?row.height/2:row.height);
          const edgeX=side==='start'?x:x+width;
          return <SelectionEdge key={side} side={side} path={targetAvoidingVertical(row,index,true)(edgeX,top,bottom)} color={selectionInk}
            grab={handles&&actual&&selection.parts.length===1?targetAvoidingVertical(row,index)(edgeX,top,bottom):undefined}
            pairedWidth={start===original.start&&end===original.end&&!coincident?width:undefined}/>;
        })}
      </g>]:[];
    }):part.boundary&&part.boundary.position>=row.sourceSpan.start&&part.boundary.position<=row.sourceSpan.end
      ?[<SelectionCaret key={partIndex+':'+row.number} data-testid={agent?'agent-caret':'sequence-caret'}
        data-caret-position={agent?undefined:part.boundary.position} data-agent-caret-position={agent?part.boundary.position:undefined}
        x={index.left+(part.boundary.position-row.sourceSpan.start)*index.metrics.charWidth} y={row.top+row.sequenceY}
        extraHeight={index.display.reverseSequence?row.reverseY-row.sequenceY:0} color={color} agent={agent}/>]:[]))}
  </g>;
}

export const CutsiteMarks=React.memo(function CutsiteMarks({index,rows,hoveredCutsite,activeCutsite,onCutsiteHover,onAnnotationSelect,onAnnotationContextMenu,standalone}:{standalone?:boolean;onAnnotationContextMenu?:(intent:CanonicalAnnotationIntent,event:React.MouseEvent)=>void;onAnnotationSelect?:(intent:CanonicalAnnotationIntent)=>void;index:RowIndex;rows:RowModel[];hoveredCutsite?:string|null;activeCutsite?:string|null;onCutsiteHover?:(id:string|null)=>void}) {
  const emphasized=(id:string|number|undefined)=>String(id)===hoveredCutsite||String(id)===activeCutsite;
  return <>
    {rows.map(row=><g key={row.number} transform={'translate('+index.left+','+row.top+')'}>
      {row.glyphs.flatMap(glyph=>glyph.kind==='cutsite'&&emphasized(glyph.ref.annotation.id)
        ?[<rect key={glyph.key} data-cutsite-label-emphasis="true" data-annotation-id={String(glyph.ref.annotation.id)} {...glyph.cutsiteLabel.emphasis} x={glyph.xStart+glyph.cutsiteLabel.emphasis.x} y={glyph.y+glyph.cutsiteLabel.emphasis.y} rx={5} fill="none" stroke="#1e293b" strokeWidth={2}/>]:[])}
      {row.mapLabels?.flatMap((label,i)=>label.items[0].glyph.kind==='cutsite'&&(!label.disclosure||index.display.mapPrimerLegend)&&emphasized(label.items[0].glyph.ref.annotation.id)
        ?[<rect key={i} data-cutsite-label-emphasis="true" data-annotation-id={String(label.items[0].glyph.ref.annotation.id)} x={label.left-2} y={label.top-2} width={label.width+4} height={label.height+4} rx={5} fill="none" stroke="#1e293b" strokeWidth={2}/>]:[])}
    </g>)}
    {rows.flatMap(row=>row.cutsiteOverlays.map(geometry=>{
      const id=String(geometry.site.annotation.id),active=id===hoveredCutsite||id===activeCutsite,color=cutLineColor(geometry.site.color);
      return <g key={id+':'+row.number} transform={'translate('+index.left+','+row.top+')'}>
        {geometry.labelGuides.map((path,i)=><path key={'guide'+i} d={path} fill="none" stroke="#202b33" strokeWidth={active?2:1} opacity={active?1:.1}/>)}
        {!standalone&&geometry.marks.map((mark,i)=><path key={'hit'+i} data-cut-hit={mark.boundary} d={mark.hit} fill="none" stroke="transparent" strokeWidth={cutMarkStyle.width+2*cutMarkStyle.edge} style={{pointerEvents:'stroke'}} onPointerEnter={()=>onCutsiteHover?.(id)} onPointerLeave={()=>onCutsiteHover?.(null)} onContextMenu={event=>{
          if(event.shiftKey||!onAnnotationContextMenu)return;
          const site=geometry.site,location='recorded'in site?site.annotation.location:site.recognition;
          if(!location)return;
          event.preventDefault();event.stopPropagation();
          onAnnotationContextMenu({location,ref:{collection:'cutsites',annotation:site.annotation,partIndex:0},additive:false},event);
        }} onPointerDown={event=>{
          if(event.button!==0||'recorded'in geometry.site)return;
          const matrix=event.currentTarget.getScreenCTM();
          if(index.display.sequence!==false&&matrix){
            const y=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse()).y;
            if(Math.abs(y-row.sequenceY)<index.metrics.fontSize*.65||index.display.reverseSequence&&Math.abs(y-row.reverseY)<index.metrics.fontSize*.65)return;
          }
          event.preventDefault();event.stopPropagation();
          const cleavage=cleavageEndpoint(geometry.site,mark.upstream)??undefined;
          const location=event.metaKey||event.ctrlKey?geometry.site.recognition:{operator:'join' as const,parts:[{boundary:{position:mark.boundary},strand:0}]};
          onAnnotationSelect?.({location,ref:{collection:'cutsites',annotation:geometry.site.annotation,partIndex:0},cleavage,additive:event.shiftKey});
        }}/>)}
        {!active&&index.display.sequence===false&&geometry.marks.map((mark,i)=><path key={'tick'+i} data-cut-boundary={mark.boundary} data-cut-strand={mark.strand} d={mark.hit} fill="none" stroke="#607080" strokeWidth={1}/>)}
        {active&&<g>
          {geometry.connectors.map((connector,i)=><g key={'connector'+i}><path d={connector.edge} fill="none" stroke="#fff" strokeWidth={cutMarkStyle.width+2*cutMarkStyle.edge}/><path d={connector.line} fill="none" stroke={color} strokeWidth={cutMarkStyle.width}/></g>)}
          {geometry.marks.map((mark,i)=><g key={i} data-cut-boundary={mark.boundary} data-cut-strand={mark.strand}><path d={mark.line} stroke="#fff" strokeWidth={cutMarkStyle.width+2*cutMarkStyle.edge}/><path d={mark.line} stroke={color} strokeWidth={cutMarkStyle.width}/><path d={mark.arrow} fill="none" stroke={color} strokeWidth={cutMarkStyle.arrowStroke}/></g>)}
        </g>}
      </g>;
    }))}
  </>;
});

/** The overlay reads frozen layout; selecting cannot run analysis or packing. */

/** Content-driven ranges are painted beneath annotations and are not part of interactive selection. */
export const RowHighlights=React.memo(function RowHighlights({index,rows,highlights}:{index:RowIndex;rows:RowModel[];highlights:readonly MapHighlight[]}) {
  return <svg aria-hidden="true" width={index.width} height={index.height} style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {highlights.map((highlight,i)=><SelectionMarks key={i} index={index} rows={rows} selection={{operator:'join',parts:[{span:highlight.span,strand:0}]}} length={index.length} circular={index.circular} isProtein={false} actor="highlight" color={highlight.color??'#2684ff'}/>)}
  </svg>;
});

export default function RowOverlay({fragment,agentFragment,onAnnotationSelect,onAnnotationContextMenu,index,rows,selection,length,circular,isProtein=false,searchHits,hoveredCutsite,activeCutsite,handles,agentSelection,onCutsiteHover}:{onAnnotationContextMenu?:(intent:CanonicalAnnotationIntent,event:React.MouseEvent)=>void;onAnnotationSelect?:(intent:CanonicalAnnotationIntent)=>void;fragment?:FragmentSelection;agentFragment?:FragmentSelection;onCutsiteHover?:(id:string|null)=>void;agentSelection?:Location|null;handles:boolean;index:RowIndex;rows:RowModel[];selection:Location|null;length:number;circular:boolean;isProtein?:boolean;searchHits?:readonly SearchHit[];hoveredCutsite?:string|null;activeCutsite?:string|null}) {
  const {t}=useTranslation();
  return <svg aria-hidden="true" data-row-overlay="true" width={index.width} height={index.height} style={{position:'absolute',inset:0,pointerEvents:'none'}}>
    {searchHits?.flatMap((hit,i)=>rows.flatMap(row=>splitSpan(hit.span,{length,circular}).flatMap(span=>{const start=Math.max(span.start,row.sourceSpan.start),end=Math.min(span.end,row.sourceSpan.end);return start<end?[<rect key={i+':'+row.number+':'+start} data-search-match={i} data-search-strand={hit.strand} x={index.left+(start-row.sourceSpan.start)*index.metrics.charWidth} y={row.top+(hit.strand===-1&&index.display.reverseSequence?row.reverseY:row.sequenceY)-10} width={(end-start)*index.metrics.charWidth} height={20} fill="#ffc928" fillOpacity={.45}/ >]:[];})))}
    <CutsiteMarks onAnnotationContextMenu={onAnnotationContextMenu} onAnnotationSelect={onAnnotationSelect} index={index} rows={rows} hoveredCutsite={hoveredCutsite} activeCutsite={activeCutsite} onCutsiteHover={onCutsiteHover}/>
    <SelectionMarks handles={handles} fragment={fragment} index={index} rows={rows} selection={activeCutsite?null:selection} length={length} circular={circular} isProtein={isProtein} actor="human"/>
    <SelectionMarks fragment={agentFragment} index={index} rows={rows} selection={agentSelection??null} length={length} circular={circular} isProtein={isProtein} actor="agent"
      label={agentSelection?t('collab:sessionViewport.'+(agentSelection.parts[0]?.boundary?'agentCaret':'agentSelection')):undefined}/>
  </svg>;
}
