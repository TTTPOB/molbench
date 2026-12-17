import React from 'react';
import type { DocumentViewState, EditorSource, ViewSelection } from '@molbench/core/editor/viewTypes';
import { resolveNavigationBoundary, selectionIncludingLocation, selectionIncludingCleavage, type CanonicalAnnotationIntent } from '@molbench/core/editor/interactions';
import type { Location } from '@molbench/protocol/schema';
import { locationEnvelope } from '@molbench/utils/coordinates';
import { resolvePrimerSelection } from '@molbench/utils/primerSelection';
import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { cleavageEndpoint, endpointAtBoundary, fragmentAnchor, fragmentSelection } from '@molbench/core/editor/fragmentSelection';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { visibleSearchResults } from '@molbench/core/editor/search';
import { useTranslation } from '@molbench/i18n';
import { Alert } from '@mui/material';
import { useWorkbenchView, type WorkbenchView } from '../../components/WorkbenchViewContext';
import defaultMainEditorProps from '../../config/defaultMainEditorProps';
import { useSequenceAnalysis, type SequenceAnalysis } from '../SequenceAnalysisContext';
import { useEditorContextMenu, type EditorAnnotationTarget } from '../EditorContextMenu';
import useCanonicalSequenceInput from '../useCanonicalSequenceInput';
import RowView, { type RowInputSlot } from './RowView';
import { createRowMetrics, MAIN_CHAR_WIDTH, MAIN_ROW_FONT_SIZE } from './mainRowMetrics';
import { fitsBaseGlyph } from '../maps/linearMapSizing';
import useFontVersion from '../../hooks/useFontVersion';

export interface CanonicalMainRowProps {
  readonly paneId: string;
  readonly readOnly: boolean;
  readonly displayToolbar?: React.ReactElement|null;
  readonly columns?: number;
  readonly baseSpacing?: number;
  readonly viewKind?: 'sequence'|'linear';
}

type ReadyAnalysis = Extract<SequenceAnalysis,{phase:'ready'}>;

function selectedLocation(selection:ViewSelection|null|undefined,source:EditorSource):Location|null {
  return selection?.sequenceId===source.sequenceId
    ? selection.location??(selection.boundary?{operator:'join',parts:[{boundary:selection.boundary,strand:0}]}:null)
    : null;
}

function annotationSelection(intent:CanonicalAnnotationIntent,shared:ReadyAnalysis):ViewSelection|undefined {
  const boundary=intent.location.parts[0]?.boundary,sequenceId=shared.source.sequenceId;
  if(boundary)return {sequenceId,location:null,boundary,...(intent.cleavage?{cleavage:intent.cleavage}:{})};
  const span=locationEnvelope(intent.location,{length:shared.analysis.content.length,circular:shared.analysis.content.circular});
  return span?{sequenceId,location:{operator:'join',parts:[{span,strand:0}]},boundary:null,activeEnd:'end'}:undefined;
}

function storedCollection(intent:CanonicalAnnotationIntent):string|null {
  const collection=intent.ref.collection;
  return collection==='cutsites'||collection==='orfs'||collection==='translations'&&intent.translationKind!=='User Created'?null:collection;
}

function editorTarget(intent:CanonicalAnnotationIntent,source:EditorSource):EditorAnnotationTarget|null {
  const collection=storedCollection(intent),id=intent.ref.annotation.id;
  return collection&&id!=null?{ref:{sequenceId:source.sequenceId,collection,id},annotation:intent.ref.annotation}:null;
}

function MainInput({source,readOnly,copyOptions,slot,inputRef}:{source:EditorSource;readOnly:boolean;copyOptions:Readonly<Record<string,boolean>>;slot:RowInputSlot;inputRef:React.RefObject<HTMLTextAreaElement>}) {
  const {t}=useTranslation();
  const input=useCanonicalSequenceInput({source,readOnly,copyOptions,onNavigateKeyDown:slot.onNavigateKeyDown});
  const {metrics,caret}=slot;
  const left='clamp(0px, '+(caret?.x??0)+'px, calc(100% - '+metrics.charWidth+'px))';
  const top='clamp(0px, '+(caret?.y??0)+'px, calc(100% - '+metrics.fontSize+'px))';
  return <>
    {input.error&&<Alert severity="error" onClose={input.clearError} sx={{position:'sticky',top:0,zIndex:2,pointerEvents:'auto'}}>{input.error}</Alert>}
    {input.notice&&<Alert severity="warning" onClose={input.clearNotice} sx={{position:'sticky',top:0,zIndex:2,pointerEvents:'auto'}}>{input.notice}</Alert>}
    <textarea {...input.inputProps} ref={inputRef} data-testid="sequence-edit-input" data-collab-sequence-input="true"
      aria-label={t('ove:sequence')} wrap="off" spellCheck={false} autoCapitalize="off" autoComplete="off" autoCorrect="off"
      style={{position:'absolute',left,top,zIndex:1,width:Math.max(1,String(input.inputProps.value??'').length)*metrics.charWidth,maxWidth:'calc(100% - '+left+')',
        height:metrics.fontSize,lineHeight:metrics.fontSize+'px',fontFamily:metrics.fontFamily,fontSize:metrics.fontSize,
        letterSpacing:metrics.charWidth-metrics.glyphWidth,padding:0,margin:0,border:0,outline:0,resize:'none',overflow:'hidden',
        background:input.inputProps.value?'#fff':'transparent',color:'inherit',caretColor:'transparent',pointerEvents:input.inputProps.value?'auto':'none'}}/>
  </>;
}

function MainRow({shared,owner,context,paneId,readOnly,displayToolbar,columns,baseSpacing=MAIN_CHAR_WIDTH,viewKind='sequence'}:CanonicalMainRowProps&{shared:ReadyAnalysis;owner:DocumentViewState;context:Pick<WorkbenchView,'onSelectionPendingChange'|'getAgentSelection'>}) {
  const read=React.useMemo(()=>({
    selection:()=>owner.read('selection'),
    camera:()=>owner.read('camera',paneId),
    navigation:()=>owner.read('navigation'),
    agent:()=>context.getAgentSelection(),
  }),[owner,paneId,context]);
  const selection=React.useSyncExternalStore(owner.subscribe,read.selection,read.selection);
  const paneCamera=React.useSyncExternalStore(owner.subscribe,read.camera,read.camera);
  const navigation=React.useSyncExternalStore(owner.subscribe,read.navigation,read.navigation);
  const agentSelection=React.useSyncExternalStore(owner.subscribe,read.agent,read.agent);
  const {t}=useTranslation(),groups=useEnzymeGroups();
  const source=shared.source;
  const inputRef=React.useRef<HTMLTextAreaElement>(null);
  const copyOptions=shared.display.copyOptions??defaultMainEditorProps.copyOptions;
  const menu=useEditorContextMenu(()=>({molecule:source.molecule,sequenceId:source.sequenceId,selection:owner.read('selection'),copyOptions,readOnly,linkView:viewKind}));
  const live=React.useRef({shared,owner,context,menu,paneId,viewKind});live.current={shared,owner,context,menu,paneId,viewKind};
  const begin=React.useCallback(()=>live.current.owner.beginInteraction(),[]);
  const focus=React.useCallback(()=>inputRef.current?.focus({preventScroll:true}),[]);
  const beforeDrag=React.useRef<ViewSelection|null>(null);
  const pending=React.useCallback((value:boolean,cancelled=false)=>{
    const {owner,context,paneId}=live.current;context.onSelectionPendingChange(value);
    if(value)beforeDrag.current=owner.read('selection');
    else if(cancelled)owner.select(beforeDrag.current,'user');
    const selection=owner.read('selection');
    if(!value&&selection)owner.navigate(selection,{edge:'active',sourcePaneId:paneId});
  },[]);
  const select=React.useCallback<NonNullable<React.ComponentProps<typeof RowView>['onSelectionChange']>>((location,activeEnd,intent='user',held=false)=>{
    if(!location){live.current.owner.select(null,intent);return;}
    const boundary=location.parts[0]?.boundary;
    const value={sequenceId:live.current.shared.source.sequenceId,location:boundary?null:location,boundary:boundary??null,activeEnd};
    live.current.owner.select(value,intent);
    live.current.owner.navigate(value,held?{edge:'active',sourcePaneId:live.current.paneId,heldSourceViewKind:live.current.viewKind}:{edge:'active',sourcePaneId:live.current.paneId});
  },[]);
  const selectAnnotation=React.useCallback((intent:CanonicalAnnotationIntent)=>{
    const {owner,shared,menu}=live.current,id=intent.ref.annotation.id;
    let selection=annotationSelection(intent,shared);
    if(intent.ref.collection==='cutsites'&&intent.additive){
      const molecule=shared.source.molecule,site=shared.analysis.cutsites.find(site=>site.annotation.id===id);
      const previous=owner.read('selection');
      const left=fragmentAnchor(previous,molecule);
      const boundary=intent.location.parts[0]?.boundary;
      const right=intent.cleavage??(site?(boundary?endpointAtBoundary(site,boundary):cleavageEndpoint(site)):null);
      const fragment=left&&right?fragmentSelection(shared.source.sequenceId,left,right,molecule):null;
      if(fragment){owner.select(fragment,'user');owner.navigate(fragment,{edge:'active',sourcePaneId:live.current.paneId});return;}
      if(!right){menu.reportError(t('ove:fragmentSelectionUnavailable'));return;}
      selection={sequenceId:shared.source.sequenceId,...selectionIncludingCleavage(previous,right,{length:shared.analysis.content.length,circular:!!molecule.circular})};
    }
    if(intent.ref.collection==='primers'){
      const content=shared.analysis.content;
      const target=resolvePrimerSelection(intent.ref.annotation,shared.analysis.primers.find(item=>item.annotation.id===id)?.paint,{length:content.length,circular:content.circular});
      if(!target.span){menu.reportError(target.message);return;}
      selection={sequenceId:shared.source.sequenceId,location:{operator:'join',parts:[{span:target.span,strand:0}]},boundary:null,activeEnd:'end'};
    }
    if(intent.additive&&intent.ref.collection!=='cutsites'&&selection?.location)selection={...selection,...selectionIncludingLocation(owner.read('selection'),selection.location,{length:shared.analysis.content.length,circular:shared.analysis.content.circular})};
    if(id!=null)owner.focusAnnotation({sequenceId:shared.source.sequenceId,collection:storedCollection(intent),id},{selection,previous:intent.additive?owner.read('focus'):null});
    else if(selection)owner.select(selection,'user');
    if(selection)owner.navigate(selection,{edge:'active',sourcePaneId:live.current.paneId});
  },[t]);
  const editAnnotation=React.useCallback((intent:CanonicalAnnotationIntent)=>{const {shared,menu}=live.current,target=editorTarget(intent,shared.source);if(target)menu.editAnnotation(target);},[]);
  const annotationMenu=React.useCallback<NonNullable<React.ComponentProps<typeof RowView>['onAnnotationContextMenu']>>((intent,event)=>{
    const {shared,menu}=live.current,selection=annotationSelection(intent,shared);
    menu.open({hit:editorTarget(intent,shared.source),boundary:selection?.boundary??{position:selection?.location?.parts[0]?.span?.start??0},clientX:event.clientX,clientY:event.clientY});
  },[]);
  const backgroundMenu=React.useCallback<NonNullable<React.ComponentProps<typeof RowView>['onBackgroundContextMenu']>>((boundary,event)=>{
    live.current.owner.beginInteraction();live.current.menu.open({hit:null,boundary,clientX:event.clientX,clientY:event.clientY});
  },[]);
  const clearAnnotationFocus=React.useCallback(()=>live.current.owner.focusAnnotation(null),[]);
  const camera=React.useCallback<NonNullable<React.ComponentProps<typeof RowView>['onCameraChange']>>((value,intent)=>{const {owner,paneId}=live.current;owner.write('camera',{...owner.read('camera',paneId),...value},intent,paneId);},[]);
  // The row paints letters at this spacing; a slot narrower than one glyph would stack them into an unreadable band.
  const fontVersion=useFontVersion();
  const glyphWidth=React.useMemo(()=>createRowMetrics(MAIN_ROW_FONT_SIZE,baseSpacing,fontVersion).glyphWidth,[baseSpacing,fontVersion]);
  const rowDisplay=React.useMemo(()=>viewKind==='linear'&&!fitsBaseGlyph(baseSpacing,glyphWidth)
    ?{...shared.rowDisplay,mapFeatures:{},sequence:false,reverseSequence:false,translations:false}:shared.rowDisplay,[shared.rowDisplay,viewKind,baseSpacing,glyphWidth]);
  const {requestAnalysis}=shared,{cutsites:showCutsites,orfs:showOrfs}=shared.rowDisplay;
  React.useEffect(()=>{if(showCutsites)requestAnalysis('cutsites');if(showOrfs)requestAnalysis('orfs');},[showCutsites,showOrfs,requestAnalysis]);
  const filter=shared.display.restrictionEnzymes?.enzymeDisplayFilter??defaultEnzymeDisplayFilter;
  const sites=shared.analysis.cutsites;
  const shownSites=React.useMemo(()=>{const counts=cutsiteCounts(sites),names=new Set(selectEnzymeNames(shared.catalog.byName,counts,filter,groups));return sites.filter(site=>names.has(site.enzyme.name.toLowerCase()));},[sites,shared.catalog.byName,filter,groups]);
  const search = shared.search.phase === 'ready' ? shared.search.value : undefined;
  const searchHits=React.useMemo(()=>search&&visibleSearchResults(search.hits,shared.find),[search,shared.find]);
  const searchTranslations=React.useMemo(()=>search&&visibleSearchResults(search.translations,shared.find),[search,shared.find]);
  const displayAnalysis=React.useMemo(()=>({...shared.analysis,cutsites:shownSites}),[shared.analysis,shownSites]);
  const analysis=React.useMemo(()=>searchTranslations?.length?{...displayAnalysis,translations:[...displayAnalysis.translations,...searchTranslations]}:displayAnalysis,[displayAnalysis,searchTranslations]);
  const reveal=React.useMemo(()=>navigation&&navigation.selection.sequenceId===source.sequenceId&&navigation.sourcePaneId!==paneId&&navigation.heldSourceViewKind!==viewKind
    ?resolveNavigationBoundary(navigation,{length:shared.analysis.content.length,circular:shared.analysis.content.circular}):null,
  [navigation,paneId,source.sequenceId,shared.analysis.content.length,shared.analysis.content.circular,viewKind]);
  // Splitting can remount the pane. Keep an explicit destination until the reader takes over.
  const getReveal=React.useCallback((includeApplied:boolean)=>{
    const current=includeApplied&&viewKind==='sequence'&&!navigation?.sourcePaneId?owner.read('navigation'):owner.pendingNavigation(paneId);
    return current===navigation?reveal:null;
  },[owner,paneId,navigation,reveal,viewKind]);
  const revealApplied=React.useCallback(()=>{if(navigation)owner.consumeNavigation(paneId,navigation.request);},[owner,paneId,navigation]);
  const layers = [rowDisplay.translations ? shared.translations : undefined,
    rowDisplay.cutsites ? shared.cutsites : undefined, rowDisplay.orfs ? shared.orfs : undefined];
  return <div data-testid={viewKind==='linear'?'linear-display-panel':'sequence-display-panel'} data-pane-id={paneId} style={{display:'flex',height:'100%',minHeight:0,minWidth:0,overflow:'hidden'}}>
    {displayToolbar}
    <div data-testid={viewKind==='linear'?'linear-row-content':'display-view-content'} style={{flex:'1 1 0',height:'100%',minHeight:0,minWidth:0,overflow:'hidden'}}>
      <RowView molecule={source.molecule} analysis={analysis} analysisLayers={layers} viewKind={viewKind} display={rowDisplay} columns={columns} fontSize={MAIN_ROW_FONT_SIZE} baseSpacing={baseSpacing} height="fill"
        minimumColumns={shared.display.minBasesPerRow&&shared.display.minBasesPerRow>0?shared.display.minBasesPerRow:undefined}
        maximumColumns={shared.display.maxBasesPerRow&&shared.display.maxBasesPerRow>0?shared.display.maxBasesPerRow:undefined}
        fragment={selection?.sequenceId===source.sequenceId?selection.fragment:undefined} agentFragment={agentSelection?.sequenceId===source.sequenceId?agentSelection.fragment:undefined} selection={selectedLocation(selection,source)} cleavage={selection?.sequenceId===source.sequenceId?selection.cleavage:undefined} agentSelection={selectedLocation(agentSelection,source)} activeEnd={selection?.activeEnd} onSelectionChange={select}
        onInteractionStart={begin} onFocusRequest={focus} onSelectionPendingChange={pending} onAnnotationSelect={selectAnnotation}
        onClearAnnotationFocus={clearAnnotationFocus} onAnnotationEdit={readOnly?undefined:editAnnotation} onAnnotationContextMenu={annotationMenu} onBackgroundContextMenu={backgroundMenu}
        camera={paneCamera} onCameraChange={camera} searchHits={searchHits}
        sourceColors={shared.display.showSourceColors && shared.sourceColoring.status === 'ready' ? shared.sourceColoring.runs : undefined}
        getReveal={getReveal} onRevealApplied={revealApplied} ariaLabel={t('ove:sequence')}
        renderInput={slot=><MainInput source={source} readOnly={readOnly} copyOptions={copyOptions} slot={slot} inputRef={inputRef}/>}/>
    </div>{menu.element}
  </div>;
}

/** Main consumes the frame's facts and the document's real viewport owner, never a native drawing DTO. */
export default function CanonicalMainRow(props:CanonicalMainRowProps) {
  const shared=useSequenceAnalysis(),context=useWorkbenchView(),owner=context.getDocumentViewState();
  return shared.phase==='ready'&&owner?<MainRow key={owner.sceneKey+':'+props.paneId} {...props} shared={shared} owner={owner} context={context}/>:null;
}
