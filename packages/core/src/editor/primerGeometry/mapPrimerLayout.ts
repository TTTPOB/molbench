import { packAnnotationItems } from './packAnnotationItems.ts';
import { annotationLabelLanes, foldAnnotationLabels } from '../annotationLabelLayout.ts';

export interface MapPrimerInput<Value> {
  key:string; data:Value; symbols:readonly {x:number;width:number}[];
  label?:{left:number;width:number;height:number;extraWidth?:number;visible?:boolean;priority?:number};
}
export interface MapPrimerLabel<Value> { data:Value; key:string; left:number; width:number; arrowLane:number; priority?:number }

/** One pixel-only overview policy; annotation identities and biological facts pass through untouched. */
export function layoutMapPrimerSide<Value>(inputs:readonly MapPrimerInput<Value>[],rowWidth:number,forward:boolean,innerOffset=0,arrowOffset=0) {
  const symbols=inputs.filter(item=>item.symbols.length).map(item=>{
    const left=Math.min(...item.symbols.map(rect=>rect.x)),right=Math.max(...item.symbols.map(rect=>rect.x+rect.width));
    return {input:item,xStart:0,bounds:{x:left,y:0,width:right-left,height:6},paintRects:item.symbols.map(rect=>({...rect,y:0,height:6}))};
  });
  const packed=packAnnotationItems(symbols,4);
  const markers=packed.placed.map(item=>({key:item.input.key,data:item.input.data,lane:Math.min(1,Math.floor(item.distance/10)),visible:item.distance<20}));
  const rows=Math.max(0,...markers.filter(item=>item.visible).map(item=>item.lane+1));
  const lanes=new Map(markers.map(item=>[item.key,item.lane]));
  const labelHeight=Math.max(18,...inputs.map(item=>item.label?.height??0));
  const named=inputs.flatMap(item=>{
    if(!item.label||(item.label.visible===false&&markers.some(marker=>marker.key===item.key&&marker.visible)))return [];
    const width=Math.min(rowWidth,item.label.width+(item.label.extraWidth??0));
    return [{key:item.key,data:item.data,left:Math.max(0,Math.min(item.label.left,rowWidth-width)),width,arrowLane:lanes.get(item.key)??0,priority:item.label.priority}];
  });
  const buckets=foldAnnotationLabels(named,{width:rowWidth,limit:18});
  const labelRows=Math.max(0,...buckets.map(bucket=>bucket.lane+1));
  const height=labelRows*labelHeight+rows*10+(labelRows?6:0)+innerOffset;
  const arrowTop=Array.from({length:2},(_,lane)=>forward?height-(lane+1)*10:innerOffset+lane*10+arrowOffset);
  const labelTop=Array.from({length:annotationLabelLanes},(_,lane)=>forward?(labelRows-1-lane)*labelHeight:innerOffset+rows*10+6+lane*labelHeight);
  return {markers,buckets,height,arrowTop,labelTop,labelHeight};
}
