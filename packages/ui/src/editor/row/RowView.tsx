import React from 'react';
import { selectionPress } from '../SelectionMarks';
import { flushSync } from 'react-dom';
import { prepareDragCursor, lockDragCursor, releaseDragCursor } from '@molbench/utils/dragCursor';
import type { Boundary, Location, Span } from '@molbench/protocol/schema';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { useBackgroundRowAnalysis } from '../backgroundRows/index.ts';
import AnalysisLayerStatus from '../backgroundRows/AnalysisLayerStatus.tsx';
import type { RequestedFacts } from '../../background/index.ts';
import { layoutRowsToWidth, rowEdgePadding, visibleRows, type RowBandSpace, type RowIndex } from '@molbench/core/editor/rowLayout';
import { hitRowBoundary } from '@molbench/core/editor/hitTest';
import { selectionForKey, selectionAnchor, selectionFocus, selectionFromAnchor, selectionIncludingLocation, selectionIncludingCleavage, type SelectionGeometry, type CanonicalAnnotationIntent } from '@molbench/core/editor/interactions';
import { defaultRowDisplay, type Analysis, type Content, type Rect, type RowCamera, type RowDisplay, type Metrics, type PrimerPaints, type MapHighlight, type SourceColorRun } from '@molbench/core/editor/types';
import type { AnalysisSettings } from '@molbench/core/editor/analysis';
import type { SearchHit } from '@molbench/core/sequenceSearch';
import { RowScene } from './RowScene.tsx';
import useSettledSize, { useSettledLayoutValue } from '../../hooks/useSettledSize';
import LayoutSkeleton from '../../components/LayoutSkeleton';

import RowOverlay, { RowHighlights } from './RowOverlay.tsx';
import type { FragmentEndpoint, FragmentSelection } from '@molbench/protocol/fragmentSelection';
import RowUnderlay from './RowUnderlay.tsx';
import { createRowMetrics } from './mainRowMetrics.ts';
import useFontVersion from '../../hooks/useFontVersion';

// Explicit jumps center even a visible hit; typing and peer gestures only reveal.
function revealScroll(scroll:number,size:number,start:number,end:number,center:boolean){
  const margin=Math.min(rowEdgePadding, Math.max(0,(size-(end-start))/2));
  return center||start-margin<scroll||end+margin>scroll+size ? Math.round((start+end-size)/2) : scroll;
}

const isNativeControl=(target:EventTarget|null)=>target instanceof Element&&!!target.closest('input,textarea,select,button,[contenteditable="true"]');

// A live pane can remount before its workers answer. Only reuse numeric space, never old paint.
type RowSpace = { grid: string; bands: RowBandSpace };
const paneSpace = new WeakMap<Readonly<Partial<RowCamera>>, RowSpace>();

// Ancestor capture listeners see the scroll before the row consumes its restoration receipt.
const restoredScrollPositions = new WeakMap<HTMLElement, { top: number; left: number }>();

export function isRestoredRowScroll(target: EventTarget) {
  if (!(target instanceof HTMLElement)) return false;
  const restored = restoredScrollPositions.get(target);
  return restored?.top === target.scrollTop && restored.left === target.scrollLeft;
}

/** Viewport-local input anchor; the native input layer owns its visible focus bounds. */
export type RowInputSlot = { readonly caret:Rect|null; readonly metrics:Metrics; readonly onNavigateKeyDown:(event:React.KeyboardEvent<HTMLTextAreaElement>)=>void };
export type RowViewProps={focusedCutsite?:string|null;molecule:SequencedMolecule;viewKind?:'sequence'|'linear';primerDisplayProjection?:PrimerPaints;windowRanges?:Span[];centerWindow?:boolean;columns?:number;minimumColumns?:number;maximumColumns?:number;full?:boolean;selectionHandles?:boolean;height?:number|'fill';renderInput?:(slot:RowInputSlot)=>React.ReactNode;onFocusRequest?:()=>void;onClearAnnotationFocus?:()=>void;onInteractionStart?:()=>void;onSelectionPendingChange?:(pending:boolean,cancelled?:boolean)=>void;onAnnotationSelect?:(intent:CanonicalAnnotationIntent)=>void;onAnnotationEdit?:(intent:CanonicalAnnotationIntent)=>void;onAnnotationContextMenu?:(intent:CanonicalAnnotationIntent,event:React.MouseEvent)=>void;onBackgroundContextMenu?:(boundary:Boundary,event:React.MouseEvent<HTMLDivElement>)=>void;
  cleavage?:FragmentEndpoint;fragment?:FragmentSelection;agentFragment?:FragmentSelection;selection?:Location|null;agentSelection?:Location|null;activeEnd?:SelectionGeometry['activeEnd'];onSelectionChange?:(selection:Location|null,activeEnd?:SelectionGeometry['activeEnd'],intent?:'user'|'projection',held?:boolean)=>void;onCopy?:(event:React.ClipboardEvent)=>void;axisLabel?:(position:number)=>number|string;ariaLabel:string;restrictionSiteHeight?:number;analysis?:Analysis;analysisLayers?:readonly (RequestedFacts<readonly unknown[]>|undefined)[];settings?:AnalysisSettings;display?:RowDisplay;fontSize?:number;baseSpacing?:number;searchHits?:readonly SearchHit[];highlights?:readonly MapHighlight[];sourceColors?:readonly SourceColorRun[];centerReveal?:boolean;getReveal?:(includeApplied:boolean)=>Boundary|null;onRevealApplied?:()=>void;camera?:Readonly<Partial<RowCamera>>;onCameraChange?:(camera:RowCamera,intent:'user'|'projection'|'correction')=>void};
export default function RowView(props:RowViewProps) {
  const {molecule,primerDisplayProjection,windowRanges,columns,minimumColumns,maximumColumns,full=false,selectionHandles=!full,height=270,renderInput,onFocusRequest,onClearAnnotationFocus,onInteractionStart,onSelectionPendingChange,onAnnotationSelect,onAnnotationEdit,onAnnotationContextMenu,onBackgroundContextMenu,selection:controlled,agentSelection,activeEnd:controlledActiveEnd,onSelectionChange,onCopy,axisLabel,ariaLabel,restrictionSiteHeight=0,analysis:resolvedAnalysis,settings,display=defaultRowDisplay,fontSize=14,baseSpacing=12,searchHits,getReveal,onRevealApplied,camera,onCameraChange}=props;
  const viewport=React.useRef<HTMLDivElement>(null),derive=React.useMemo(()=>createEffectiveContent(),[]);
  // Full read-only maps derive height from content and do not own a scrolling camera.
  const {width:measuredWidth,height:viewportHeight,pending:sizePending}=useSettledSize(viewport,'both',undefined,!full);
  // Linear-map zoom settles at its control owner; its fitted spacing follows settled width.
  const spacing=useSettledLayoutValue(props.viewKind==='linear'?null:baseSpacing,viewport),layoutPending=sizePending||spacing.pending;
  const displayedSpacing=spacing.value??baseSpacing;


  const width=measuredWidth||800,viewportReady=measuredWidth>0&&viewportHeight>0;
  const [scrollTop,setScrollTop]=React.useState(0),[scrollLeft,setScrollLeft]=React.useState(0),[local,setLocal]=React.useState<Location|null>(null);
  const fontVersion=useFontVersion();
  const [hoveredCutsite,setHoveredCutsite]=React.useState<string|null>(null),[localCutsite,setActiveCutsite]=React.useState<string|null>(null),[hoveredRow,setHoveredRow]=React.useState<number|null>(null);
  const [localActiveEnd,setLocalActiveEnd]=React.useState<SelectionGeometry['activeEnd']>('end');
  const selected=controlled===undefined?local:controlled,activeEnd=controlled===undefined?localActiveEnd:controlledActiveEnd;
  const isControlled=controlled!==undefined;
  const [pressedLayout, setPressedLayout] = React.useState<{index:RowIndex;content:Content} | null>(null);
  const gesture=React.useRef<{root:HTMLDivElement;anchor:number;pointerId:number;offset:number;clientX:number;clientY:number;before:{selection:Location|null;activeEnd:SelectionGeometry['activeEnd']}}|null>(null),dragFrame=React.useRef<number|null>(null);
  const select=React.useCallback((value:Location|null,nextActiveEnd?:SelectionGeometry['activeEnd'],intent:'user'|'projection'='user')=>{if(!isControlled){setLocal(value);setLocalActiveEnd(nextActiveEnd);}onSelectionChange?.(value,nextActiveEnd,intent,gesture.current!==null);},[isControlled,onSelectionChange]);
  const stopDrag=React.useCallback((cancelled=false)=>{const drag=gesture.current,pending=drag!==null;gesture.current=null;if(drag)releaseDragCursor(drag.root.closest<HTMLElement>('[data-editor-interaction-root]')??drag.root);if(dragFrame.current!==null)cancelAnimationFrame(dragFrame.current);dragFrame.current=null;
    // Escape returns to the selection held before the press; a viewport overlay change, never a content edit.
    // Owners holding richer state (fragments, cleavage) restore their own snapshot when told of the cancellation.
    if(drag&&cancelled){if(!isControlled)select(drag.before.selection,drag.before.activeEnd);if(drag.root.hasPointerCapture(drag.pointerId))drag.root.releasePointerCapture(drag.pointerId);}
    if(pending){setPressedLayout(null);onSelectionPendingChange?.(false,cancelled);}},[isControlled,onSelectionPendingChange,select]);
  React.useEffect(()=>stopDrag,[stopDrag]);

  const metrics=React.useMemo(()=>createRowMetrics(fontSize,displayedSpacing,fontVersion),[fontVersion,fontSize,displayedSpacing]);
  const content=React.useMemo(()=>resolvedAnalysis?.content??derive(molecule),[resolvedAnalysis,derive,molecule]);
  const localFacts=useBackgroundRowAnalysis(content,primerDisplayProjection,settings,true,resolvedAnalysis);
  const {analysis}=localFacts;
  const analysisLayers=props.analysisLayers??(resolvedAnalysis?[]:[display.translations?localFacts.translations:undefined,localFacts.cutsites,localFacts.orfs]);
  const localFocus=props.focusedCutsite===undefined;
  const selectedCutsite=localFocus?localCutsite:props.focusedCutsite;
  const selectedCut=analysis.cutsites.find(site=>String(site.annotation.id)===selectedCutsite),cutBoundary=selected?.parts.length===1?selected.parts[0].boundary?.position:undefined;
  const activeCutsite=cutBoundary!==undefined&&selectedCut&&[selectedCut.top,selectedCut.bottom,selectedCut.upstreamTop,selectedCut.upstreamBottom].some(boundary=>boundary?.position===cutBoundary)?selectedCutsite:null;
  const analysisPending=analysisLayers.some(layer=>layer?.phase==='pending');
  const hasLayerPaint=analysisLayers.some(layer=>layer?.phase==='ready'&&layer.value.length>0);
  const layoutWidth=columns===undefined?width:0;
  const layout=React.useMemo(()=>({metrics,width:layoutWidth,display,options:{columns,minimumColumns,maximumColumns,
    windows:windowRanges,centerWindow:props.centerWindow,restrictionSiteHeight,viewKind:props.viewKind}}),[metrics,layoutWidth,display,columns,minimumColumns,maximumColumns,windowRanges,props.centerWindow,restrictionSiteHeight,props.viewKind]);
  // A horizontal scrollbar changes viewport height, not the row grid.
  const grid = [layoutWidth, columns, minimumColumns, maximumColumns, displayedSpacing, fontSize, props.viewKind].join(':');
  // Keep the borrowed space through subsequent scrolls, which publish a new camera object.
  const settledBands = React.useRef(camera && paneSpace.get(camera));
  const space = settledBands.current;
  const minimumBands = analysisPending && space?.grid === grid ? space.bands : undefined;
  const latestIndex=React.useMemo(()=>layoutRowsToWidth(analysis,layout.metrics,layout.width,layout.display,{...layout.options,minimumBands}),[analysis,layout,minimumBands]);
  // Hit testing and paint must use the same rows from press through release, even if a layer arrives.
  const index = pressedLayout?.content === content && pressedLayout.index.columns === latestIndex.columns
    ? pressedLayout.index : latestIndex;
  React.useLayoutEffect(()=>{
    if(index!==latestIndex||analysisPending||layoutPending||(!full&&!viewportReady))return;
    settledBands.current=hasLayerPaint?{grid,bands:new Map(index.rows.map(row=>[row.number,{above:row.sequenceY,below:row.height-row.sequenceY}]))}:undefined;
  },[analysisPending,layoutPending,hasLayerPaint,index,latestIndex,grid,full,viewportReady]);
  React.useLayoutEffect(()=>{
    if(!camera||layoutPending||!viewportReady)return;
    if(settledBands.current) paneSpace.set(camera,settledBands.current);
    else if(!analysisPending) paneSpace.delete(camera);
  },[camera,index,layoutPending,analysisPending,viewportReady]);
  const worldOffset=full&&!props.centerWindow?0:Math.max(0,(width-index.width)/2);
  const inlineOrigin=full?0:Math.min(Math.max(0,index.width-width),Math.max(0,index.left-index.edgePadding));
  const windowHeight=height==='fill'?viewportHeight:height;
  const rows=React.useMemo(()=>full?index.rows:visibleRows(index,scrollTop,windowHeight),[full,index,scrollTop,windowHeight]);
  const captureFrame=React.useRef<number|null>(null),lastReveal=React.useRef<RowViewProps['getReveal']>(undefined);
  const startingPointer=React.useRef<PointerEvent|null>(null);
  const inputEndpoint=selected?.parts[0]?.boundary?.position??selected?.parts[0]?.span?.[activeEnd==='start'?'start':'end'];
  const inputPosition=inputEndpoint!==undefined&&index.length&&inputEndpoint>index.length?inputEndpoint%index.length:inputEndpoint;
  const inputRow=inputPosition===undefined?undefined:index.rows.find(row=>inputPosition>=row.sourceSpan.start&&(inputPosition<row.sourceSpan.end||inputPosition===index.length&&row.sourceSpan.end===index.length));
  const inputRowNow=React.useRef(inputRow);inputRowNow.current=inputRow;
  const cameraBase=camera?.base===undefined?undefined:Math.max(0,Math.min(Math.max(0,index.length-1),camera.base));
  const cameraPublication=React.useRef<{value:RowCamera;index:typeof index;box:DOMRect;width:number;height:number;scrollTop:number}|null>(null);
  const publishCamera=React.useCallback((intent:'user'|'projection'|'correction',retainedBase=intent==='projection'?cameraBase:undefined)=>{
    const element=viewport.current;if(!element||!onCameraChange||full)return;
    const height=element.clientHeight;if(!height)return;
    const top=element.scrollTop,left=element.scrollLeft,width=element.clientWidth,box=element.getBoundingClientRect();
    // A layout projection retains the logical base, not its newly partitioned row start.
    const retainedRow=retainedBase===undefined?undefined:index.rows.find(item=>retainedBase>=item.sourceSpan.start&&retainedBase<item.sourceSpan.end);
    const row=retainedRow??index.rows.find(item=>item.top+item.sequenceY-metrics.fontSize/2>=top&&item.top+item.sequenceY+metrics.fontSize/2<=top+height)??index.rows.find(item=>item.top+item.sequenceY-metrics.fontSize/2>=top)??index.rows.at(-1);if(!row)return;
    const inlinePixel=left-inlineOrigin,inlineColumn=Math.floor(inlinePixel/metrics.charWidth);
    const value={base:retainedRow&&retainedBase!==undefined?retainedBase:row.sourceSpan.start,viewportY:box.top+row.top+row.sequenceY-metrics.fontSize/2-top,inlineColumn,inlineOffset:inlinePixel-inlineColumn*metrics.charWidth};
    cameraPublication.current={value,index,box,width,height,scrollTop:top};
    onCameraChange(value,intent);
  },[cameraBase,index,metrics,onCameraChange,full,inlineOrigin]);
  const publishCameraNow=React.useRef(publishCamera);publishCameraNow.current=publishCamera;
  const scheduleCamera=React.useCallback((intent:'user'|'projection'|'correction')=>{if(captureFrame.current!==null)cancelAnimationFrame(captureFrame.current);captureFrame.current=requestAnimationFrame(()=>{captureFrame.current=null;publishCameraNow.current(intent);});},[]);
  React.useEffect(()=>()=>{if(captureFrame.current!==null)cancelAnimationFrame(captureFrame.current);},[]);
  const charWidth=metrics.charWidth;
  // Without a saved vertical anchor, keep the first duplex visible below tall annotation lanes.
  const cameraWorldY=React.useMemo(()=>{if(cameraBase===undefined){const first=index.rows[0];return first?first.top+first.reverseBottom+rowEdgePadding:undefined;}const row=index.rows.find(item=>cameraBase>=item.sourceSpan.start&&cameraBase<item.sourceSpan.end);return row?row.top+row.sequenceY-metrics.fontSize/2:undefined;},[cameraBase,index,metrics.fontSize]);
  const projectedCamera=React.useRef<{camera:RowViewProps['camera'];worldY:number|undefined;charWidth:number;inlineOrigin:number;top:number;width:number;height:number;scrollTop:number}|null>(null);
  React.useLayoutEffect(()=>{
    if(layoutPending)return;
    const element=viewport.current;if(!element||full||!viewportReady){projectedCamera.current=null;return;}
    const previous=projectedCamera.current,inputRow=inputRowNow.current,receipt=cameraPublication.current;
    cameraPublication.current=null;
    // Our own camera echo acknowledges an already-read viewport, not a new projection.
    if(receipt&&receipt.index===index&&receipt.width===width&&receipt.height===viewportHeight
      &&receipt.value.base===camera?.base&&receipt.value.viewportY===camera?.viewportY
      &&receipt.value.inlineColumn===camera?.inlineColumn&&receipt.value.inlineOffset===camera?.inlineOffset){
      projectedCamera.current={camera,worldY:cameraWorldY,charWidth,inlineOrigin,top:receipt.box.top,width:receipt.box.width,height:receipt.box.height,scrollTop:receipt.scrollTop};
      return;
    }
    // Native scrolling can reach the DOM before its scroll event and a resize receipt.
    if(previous&&previous.camera===camera&&element.scrollTop!==previous.scrollTop){setScrollTop(element.scrollTop);setScrollLeft(element.scrollLeft);scheduleCamera('user');return;}
    const box=element.getBoundingClientRect();
    if(previous&&previous.camera===camera&&previous.worldY===cameraWorldY&&previous.charWidth===charWidth&&previous.inlineOrigin===inlineOrigin&&previous.top===box.top&&previous.width===box.width&&previous.height===box.height)return;
    if(cameraBase!==undefined&&camera&&cameraWorldY!==undefined){
      let viewportY=camera.viewportY??box.top+cameraWorldY;
      // A context menu takes focus outside the editor while its selection toolbar docks.
      if(previous&&inputRow&&(previous.top!==box.top||previous.height!==box.height)&&(
        element.closest('[data-editor-interaction-root]')?.contains(document.activeElement)||
        element.closest('[role="tabpanel"]')?.querySelector(':scope > [data-selection-dock] > [role="toolbar"]')
      )){
        const upper=inputRow.top+inputRow.sequenceTop-cameraWorldY;
        const lower=inputRow.top+(index.display.reverseSequence?inputRow.reverseBottom:inputRow.sequenceY+index.metrics.glyphHeight/2)-cameraWorldY;
        // Protect only a previously visible input row that new chrome would clip.
        if(viewportY+upper>=previous.top&&viewportY+lower<=previous.top+previous.height&&(viewportY+upper<box.top||viewportY+lower>box.bottom)){
          const top=box.top+rowEdgePadding-upper,limit=Math.max(top,box.bottom-rowEdgePadding-lower);
          viewportY=Math.max(top,Math.min(limit,viewportY));
        }
      }
      element.scrollTop=Math.max(0,box.top+cameraWorldY-viewportY);
    }
    else if(cameraWorldY!==undefined)element.scrollTop=Math.max(0,cameraWorldY-element.clientHeight);
    element.scrollLeft=inlineOrigin+(camera?.inlineColumn??0)*charWidth+(camera?.inlineOffset??0);
    restoredScrollPositions.set(element,{top:element.scrollTop,left:element.scrollLeft});setScrollTop(element.scrollTop);setScrollLeft(element.scrollLeft);
    projectedCamera.current={camera,worldY:cameraWorldY,charWidth,inlineOrigin,top:box.top,width:box.width,height:box.height,scrollTop:element.scrollTop};
    scheduleCamera('projection');
  },[full,index,camera,cameraBase,cameraWorldY,charWidth,inlineOrigin,width,viewportHeight,viewportReady,layoutPending,scheduleCamera]);
  const revealBoundary=React.useCallback((value:number,span?:Span,center=false)=>{
    const element=viewport.current;if(!element||full)return false;const position=content.circular&&content.length&&(value<0||value>content.length)?(value%content.length+content.length)%content.length:value;
    const row=index.rows.find(item=>position>=item.sourceSpan.start&&(position<item.sourceSpan.end||position===index.length&&item.sourceSpan.end===index.length));if(!row)return false;
    // Read one viewport snapshot before either scroll write can invalidate its layout.
    const previous=element.scrollTop,previousLeft=element.scrollLeft,height=element.clientHeight,width=element.clientWidth;
    const x=worldOffset+index.left,cell=metrics.charWidth;
    let left=x+(position-row.sourceSpan.start)*cell,right=left+cell;
    let first=row,last=row;
    // An exclusive end at a line break belongs to the preceding selected line.
    if(span&&(position===span.start||position===span.end)&&span.end>span.start){
      const start=index.rows.find(item=>span.start>=item.sourceSpan.start&&span.start<item.sourceSpan.end);
      const end=index.rows.find(item=>span.end>item.sourceSpan.start&&span.end<=item.sourceSpan.end);
      if(start&&end){
        const from=x+(start===end?span.start-start.sourceSpan.start:0)*cell;
        const to=x+(start===end?span.end-start.sourceSpan.start:index.columns)*cell;
        if(to-from<=width&&end.top+end.reverseBottom-start.top-start.sequenceTop<=height){
          first=start;last=end;left=from;right=to;
        }
      }
    }
    const top=first.top+first.sequenceTop,bottom=last.top+last.reverseBottom;
    const targetTop=revealScroll(previous,height,top,bottom,center);
    const targetLeft=revealScroll(previousLeft,width,left,right,center);
    if(targetTop!==previous)element.scrollTop=targetTop;
    if(targetLeft!==previousLeft)element.scrollLeft=targetLeft;
    if(element.scrollTop!==previous||element.scrollLeft!==previousLeft){
      restoredScrollPositions.set(element,{top:element.scrollTop,left:element.scrollLeft});
      setScrollTop(element.scrollTop);setScrollLeft(element.scrollLeft);
      // The navigation is consumed in this commit; its logical camera must survive an immediate reflow.
      publishCamera('user');
    }
    return true;
  },[full,content.circular,content.length,index,worldOffset,metrics.charWidth,publishCamera]);
  const firstLayout=React.useRef(true);
  React.useLayoutEffect(()=>{
    if(!viewportReady||layoutPending)return;
    // A capture listener can publish navigation before React's bubble handler starts the drag.
    // Keep its hit target mounted until that handler cancels the old request.
    if(startingPointer.current&&startingPointer.current.eventPhase!==Event.NONE)return;
    const pending=getReveal?.(firstLayout.current);
    firstLayout.current=false;
    if(!pending){lastReveal.current=undefined;return;}
    if(lastReveal.current===getReveal)return;
    // Peer navigation scrolls and renders its virtual rows in this layout commit, before paint.
    // The source pane is excluded by its owner; its pressed hit target stays untouched.
    const span=selected?.parts.length===1?selected.parts[0].span:undefined;
    if(revealBoundary(pending.position,span,props.centerReveal)){lastReveal.current=getReveal;onRevealApplied?.();}
  },[getReveal,revealBoundary,viewportReady,layoutPending,onRevealApplied,selected,props.centerReveal]);
  const focusRow=React.useCallback(()=>{if(onFocusRequest)onFocusRequest();else viewport.current?.focus({preventScroll:true});},[onFocusRequest]);
  const annotationMenu=React.useCallback<NonNullable<RowViewProps['onAnnotationContextMenu']>>((intent,event)=>{
    focusRow();
    onAnnotationContextMenu?.(intent,event);
  },[focusRow,onAnnotationContextMenu]);
  const annotationSelection=React.useRef({selected,activeEnd});annotationSelection.current={selected,activeEnd};
  const selectAnnotation=React.useCallback((intent:CanonicalAnnotationIntent)=>{if(localFocus)setActiveCutsite(intent.ref.collection==='cutsites'?String(intent.ref.annotation.id):null);if(onAnnotationSelect)onAnnotationSelect(intent);else {const {selected,activeEnd}=annotationSelection.current;const value=intent.additive&&intent.cleavage?selectionIncludingCleavage({location:selected,boundary:selected?.parts[0]?.boundary??null,activeEnd},intent.cleavage,{length:content.length,circular:content.circular}):intent.additive?selectionIncludingLocation({location:selected,boundary:selected?.parts[0]?.boundary??null,activeEnd},intent.location,{length:content.length,circular:content.circular}):{location:intent.location,activeEnd:'end' as const};if(value.location)select(value.location,value.activeEnd);}focusRow();},[select,focusRow,onAnnotationSelect,content,localFocus]);
  const point=React.useCallback((element:HTMLDivElement,clientX:number,clientY:number,rect=element.getBoundingClientRect())=>{
    return hitRowBoundary(index,{x:clientX-rect.left+element.scrollLeft-worldOffset,y:clientY-rect.top+element.scrollTop}).position;
  },[index,worldOffset]);
  const range=React.useCallback((anchor:number,focus:number,intent:'user'|'projection'='user')=>{const value=selectionFromAnchor(anchor,focus-anchor,{length:content.length,circular:content.circular});select(value.location??{operator:'join',parts:[{boundary:value.boundary,strand:0}]},value.activeEnd,intent);},[select,content.length,content.circular]);
  const currentSelection:SelectionGeometry={cleavage:props.cleavage,location:selected?.parts[0]?.span?selected:null,boundary:selected?.parts[0]?.boundary??null,activeEnd};
  const autoScroll=()=>{
    dragFrame.current=null;const drag=gesture.current,element=viewport.current;if(!drag||!element||full)return;
    const rect=element.getBoundingClientRect(),dy=drag.clientY<rect.top?drag.clientY-rect.top:drag.clientY>rect.bottom?drag.clientY-rect.bottom:0;
    const dx=drag.clientX<rect.left?drag.clientX-rect.left:drag.clientX>rect.right?drag.clientX-rect.right:0;
    if(!dx&&!dy)return;
    const top=element.scrollTop,left=element.scrollLeft;
    element.scrollTop+=Math.max(-24,Math.min(24,dy));element.scrollLeft+=Math.max(-24,Math.min(24,dx));
    if(top===element.scrollTop&&left===element.scrollLeft)return;
    setScrollTop(element.scrollTop);setScrollLeft(element.scrollLeft);scheduleCamera('user');range(drag.anchor,point(element,drag.clientX,drag.clientY)+drag.offset,'projection');
    dragFrame.current=requestAnimationFrame(autoScroll);
  };
  const down=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(event.button!==0||isNativeControl(event.target))return;event.preventDefault();event.stopPropagation();setActiveCutsite(null);if(hoveredRow!==null)setHoveredRow(null);onInteractionStart?.();focusRow();
    const focus=point(event.currentTarget,event.clientX,event.clientY),span=currentSelection.location?.parts[0]?.span;
    const {handle,anchor,offset}=selectionPress(event,focus,span,
      ()=>selectionAnchor(currentSelection,focus,undefined,{length:index.length,circular:index.circular}),
      fixed=>selectionFocus(fixed,focus,{length:index.length,circular:index.circular}));
    setPressedLayout({index,content});
    gesture.current={root:event.currentTarget,anchor,pointerId:event.pointerId,offset,clientX:event.clientX,clientY:event.clientY,before:{selection:selected,activeEnd}};
    prepareDragCursor({event:event.nativeEvent,selectionStartGrabbed:handle==='start',selectionEndGrabbed:handle==='end'},stopDrag);lockDragCursor();
    onSelectionPendingChange?.(true);event.currentTarget.setPointerCapture(event.pointerId);range(anchor,focus+offset);
  };
  const move=(event:React.PointerEvent<HTMLDivElement>)=>{
    const node=event.target instanceof Element?event.target.closest<SVGSVGElement>('[data-row-number]'):null;
    const nextHoveredRow=node?Number(node.dataset.rowNumber):null;
    if(!full&&nextHoveredRow!==hoveredRow)setHoveredRow(nextHoveredRow);
    const drag=gesture.current;if(!drag||drag.pointerId!==event.pointerId)return;drag.clientX=event.clientX;drag.clientY=event.clientY;
    const rect=event.currentTarget.getBoundingClientRect();
    range(drag.anchor,point(event.currentTarget,event.clientX,event.clientY,rect)+drag.offset,'projection');
    if(dragFrame.current===null&&!full&&(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom))dragFrame.current=requestAnimationFrame(autoScroll);
  };
  const up=(event:React.PointerEvent<HTMLDivElement>)=>{
    const drag=gesture.current;if(!drag||drag.pointerId!==event.pointerId)return;
    const focus=point(event.currentTarget,event.clientX,event.clientY);
    // If new lanes are about to appear, anchor the released row rather than the first visible row.
    if(index!==latestIndex||analysisPending)publishCamera('user',Math.min(focus,index.length-1));
    range(drag.anchor,focus+drag.offset);stopDrag();
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const key=(event:React.KeyboardEvent)=>{
    if(event.nativeEvent.isComposing||event.keyCode===229)return;
    onInteractionStart?.();
    if(event.key==='Escape'&&(onClearAnnotationFocus||activeCutsite||hoveredCutsite)){event.preventDefault();event.stopPropagation();onClearAnnotationFocus?.();setActiveCutsite(null);setHoveredCutsite(null);return;}
    if((event.ctrlKey||event.metaKey)&&event.key==='a'){event.preventDefault();event.stopPropagation();range(0,content.length);return;}
    if(event.altKey||event.ctrlKey||event.metaKey)return;
    const next=selectionForKey(currentSelection,event.key,event.shiftKey,{length:content.length,circular:content.circular},index.columns);
    if(!next)return;event.preventDefault();event.stopPropagation();setActiveCutsite(null);setHoveredCutsite(null);
    const value=next.selection;
    select(value.location??{operator:'join',parts:[{boundary:value.boundary,strand:0}]},value.activeEnd);revealBoundary(next.focus);
  };
  const caret=inputRow&&inputPosition!==undefined?{x:index.left+(inputPosition-inputRow.sourceSpan.start)*metrics.charWidth,y:inputRow.top+inputRow.sequenceY-metrics.fontSize/2,width:metrics.charWidth,height:metrics.fontSize}:null;
  const inputCaret=caret?{...caret,x:worldOffset+caret.x-scrollLeft,y:caret.y-scrollTop}:null;
  const scene=<div ref={viewport} tabIndex={0} role="region" aria-busy={analysisPending || layoutPending} aria-label={ariaLabel} data-canonical-row="true" data-editor-interaction-root={renderInput?undefined:true} data-bases-per-row={index.columns} onCopy={onCopy} onKeyDown={key} onContextMenu={event=>{if(event.shiftKey||isNativeControl(event.target))return;if(onBackgroundContextMenu){event.preventDefault();event.stopPropagation();focusRow();onBackgroundContextMenu({position:point(event.currentTarget,event.clientX,event.clientY)},event);}}}
    onPointerDownCapture={event=>{startingPointer.current=event.button===0&&!isNativeControl(event.target)?event.nativeEvent:null;}}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>stopDrag()} onLostPointerCapture={()=>stopDrag()} onPointerLeave={()=>{if(hoveredRow!==null)setHoveredRow(null);}}
    onScroll={event=>{
      // Commit the visible slice before a native scroll paints, including jumps beyond overscan.
      const element=event.currentTarget,top=element.scrollTop,left=element.scrollLeft,restored=isRestoredRowScroll(element);restoredScrollPositions.delete(element);
      // Capture the camera before flushing virtual rows: their DOM must not invalidate this read.
      // A restoration echo is not a new user anchor; horizontal browsing retains the vertical base.
      if(!restored){
        // Manual browsing supersedes the destination, including across a pane remount.
        if(getReveal?.(true))onInteractionStart?.();
        publishCamera('user',top===projectedCamera.current?.scrollTop?cameraBase:undefined);
      }
      if(top!==scrollTop||left!==scrollLeft)flushSync(()=>{setScrollTop(top);setScrollLeft(left);});
    }}
    // The row camera owns resize anchoring. Native anchoring can scroll before its restoration receipt and dismiss a newly docked toolbar.
    style={{position:'relative',width:'100%',height:full?undefined:height==='fill'?'100%':height,overflow:full?'visible':'auto',overflowAnchor:full?undefined:'none',scrollbarGutter:full?undefined:'stable',outline:'none',userSelect:'none'}}>
    <div data-testid="sequence-paint-envelope" style={{position:'relative',height:index.height,width:index.width,marginLeft:worldOffset}}>
      {!full&&<RowUnderlay index={index} rows={rows} selection={selected} hoveredRow={hoveredRow} hoveredCutsite={hoveredCutsite} activeCutsite={activeCutsite}/>}
      {!!props.highlights?.length&&<RowHighlights index={index} rows={rows} highlights={props.highlights}/>}
      {rows.map(row=><RowScene key={row.number} row={row} index={index} viewKind={props.viewKind} sourceColors={props.sourceColors} onAnnotation={selectAnnotation} onAnnotationEdit={onAnnotationEdit} onAnnotationContextMenu={onAnnotationContextMenu?annotationMenu:undefined} onCutsiteHover={setHoveredCutsite} axisLabel={axisLabel}/>)}
      <RowOverlay onAnnotationContextMenu={onAnnotationContextMenu?annotationMenu:undefined} onAnnotationSelect={selectAnnotation} fragment={props.fragment} agentFragment={props.agentFragment} handles={selectionHandles} agentSelection={agentSelection} index={index} rows={rows} selection={selected} length={content.length} circular={content.circular} isProtein={content.molecule.isProtein} searchHits={content.molecule.noSequence?undefined:searchHits} hoveredCutsite={hoveredCutsite} activeCutsite={activeCutsite} onCutsiteHover={setHoveredCutsite}/>
    </div>
  </div>;
  return <div data-editor-interaction-root={renderInput?true:undefined} style={{position:'relative',width:'100%',height:full?undefined:height==='fill'?'100%':height}}>
    {scene}
    {!layoutPending&&<AnalysisLayerStatus layers={analysisLayers}/>}
    {renderInput&&<div data-canonical-input-layer="true" onKeyDown={key} onCopy={onCopy} style={{position:'absolute',inset:0,pointerEvents:'none',zIndex:1}}>
      {renderInput({caret:inputCaret,metrics,onNavigateKeyDown:key})}
    </div>}
    <LayoutSkeleton shape={props.viewKind === 'linear' ? 'line' : 'rows'} visible={layoutPending} sequence={{length:content.length,charWidth:baseSpacing,columns,minimumColumns,maximumColumns,edgePadding:index.edgePadding}}/>
  </div>;
}
