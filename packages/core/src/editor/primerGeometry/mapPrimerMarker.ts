import type { Location, Span } from '@molbench/protocol/schema';

export const mapPrimerStyle = { color: '#7e22ce', strokeWidth: 1.5, minimumWidth: 16, hookWidth: 5 } as const;

/** Mature map markers show a physical footprint, with a visible symbol anchored at its true terminal. */
export function mapPrimerMarker({x=0,y=0,width,height=6,forward,terminal,minX,maxX}:{x?:number;y?:number;width:number;height?:number;forward:boolean;terminal:boolean;minX:number;maxX:number}) {
  const available=forward?x-minX:maxX-x-width;
  const extra=terminal?Math.min(Math.max(0,mapPrimerStyle.minimumWidth-width),Math.max(0,available)):0,left=x-(forward?extra:0),size=width+extra,center=y+height/2;
  const path='M '+left+','+center+' H '+(left+size)+(terminal?' M '+(left+(forward?Math.max(0,size-mapPrimerStyle.hookWidth):Math.min(size,mapPrimerStyle.hookWidth)))+','+(center+(forward?-3:3))+' L '+(left+(forward?size:0))+','+center:'');
  return {x:left,width:size,path};
}

/** The layout and painter consume the same projected fragments and true terminal. */
export function projectMapPrimerSymbols({segments,location,strand,rowStart,rowEnd,length,charWidth,xStart=0,y=0}:{
  segments:readonly {span:Span;partIndex:number}[];location:Location|null|undefined;strand:number;
  rowStart:number;rowEnd:number;length:number;charWidth:number;xStart?:number;y?:number;
}) {
  const terminalIndex=strand===1?location?.parts.findLastIndex(part=>!!part.span):location?.parts.findIndex(part=>!!part.span);
  return segments.map(segment=>{
    const part=location?.parts[segment.partIndex]?.span;
    const terminal=!!part&&segment.partIndex===terminalIndex&&(strand===1?segment.span.end===(part.end%length||length):strand===-1&&segment.span.start===part.start);
    return {...mapPrimerMarker({x:(segment.span.start-rowStart)*charWidth-xStart,y,width:(segment.span.end-segment.span.start)*charWidth,forward:strand===1,terminal,minX:-xStart,maxX:(rowEnd-rowStart)*charWidth-xStart}),terminal};
  });
}
