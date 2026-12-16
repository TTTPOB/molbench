import React from 'react';
import { Alert, Button, Menu, MenuItem, Popover, Stack, Typography } from '@mui/material';
import { t, useTranslation } from '@molbench/i18n';
import type { Boundary, Location } from '@molbench/protocol/schema';
import { toDisplay } from '@molbench/protocol/coordinates';
import { createEffectiveContent } from '@molbench/core/editor/effectiveContent';
import { createRowAnalysis } from '@molbench/core/editor/analysis';
import { resolveNavigationBoundary, type SelectionGeometry } from '@molbench/core/editor/interactions';
import { cutsiteCounts } from '@molbench/core/editor/cutsites';
import { createSearchAnalysis, visibleSearchResults } from '@molbench/core/editor/search';
import { defaultRowDisplay, type RowCamera, type RowDisplay } from '@molbench/core/editor/types';
import type { OrfSettings } from '@molbench/core/editor/orfs';
import annotationSearchSelector, { searchableTypes } from '@molbench/utils/annotationSearchSelector';
import { defaultEnzymeDisplayFilter, selectEnzymeNames } from '@molbench/utils/enzymeDisplayFilter';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import useAnnotatedCopy from '@molbench/ui/hooks/useAnnotatedCopy';
import RowView from '@molbench/ui/editor/row/RowView';
import EditorLayerControls from '@molbench/ui/editor/controls/EditorLayerControls';
import AnalysisDisplayControls from '@molbench/ui/editor/controls/AnalysisDisplayControls';
import FindBar, { defaultFindBarState, type FindBarState } from '@molbench/ui/editor/controls/FindBar';
import EnzymeFilter from '@molbench/ui/editor/controls/EnzymeFilter';
import EnzymeSiteInfo from '@molbench/ui/editor/properties/EnzymeSiteInfo';
import { useEnzymeCatalog } from "@molbench/ui/providers/EnzymeCatalogContext";
import { useEnzymeGroups } from '@molbench/utils/enzymeGroups';
import EnzymeCatalogManager from '@molbench/ui/editor/EnzymeCatalogManager';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import { useCanonicalEditorView, useEditorPreference } from './useEditorView.ts';
import { referenceSequenceData, type ReferenceSnapshot } from '@molbench/core/editor/reference';

type Props={reference:ReferenceSnapshot;onClose:()=>void;reverse?:boolean;onReverseChange?:(reverse:boolean)=>void};
const initialFind:FindBarState={...defaultFindBarState,highlightAll:true};
/** A frozen canonical molecule owns the reference; the original scoped view owner retains selection and camera. */
export default function SequenceReference({reference,onClose,reverse:controlledReverse,onReverseChange}:Props){
  useTranslation('collab');
  const {snapshot,select:selectView,camera:writeCamera,key:viewKey}=useCanonicalEditorView('workbenchReference');
  const {requestDecision}=useWorkbenchView();
  const select=React.useCallback((location:Location|null,activeEnd?:SelectionGeometry['activeEnd'],intent:'user'|'projection'='user')=>selectView(location?{sequenceId:'fixed-reference',location,activeEnd}:null,intent),[selectView]);
  const changeCamera=React.useCallback((camera:RowCamera,intent:'user'|'projection'|'correction')=>writeCamera('sequence',camera,intent),[writeCamera]);
  const [managerOpen,setManagerOpen]=React.useState(false);
  const [localReverse,setLocalReverse]=React.useState(false),reverse=controlledReverse??localReverse;
  const [collapsed,setCollapsed]=React.useState(false),[copyStatus,setCopyStatus]=React.useState('');
  const [reveal,setReveal]=React.useState<Boundary|null>(null);
  const getReveal=React.useCallback(()=>reveal,[reveal]);
  const cancelReveal=React.useCallback(()=>setReveal(null),[]);
  const [paneDisplay,setDisplay]=React.useState<Omit<RowDisplay,'aminoAcidColor'>>(()=>{const value:RowDisplay={...defaultRowDisplay};delete value.aminoAcidColor;return value;}),[frames,setFrames]=React.useState<readonly number[]>([]);
  const [aaColorType,setAAColorType]=useEditorPreference('aaColorType');
  const [preferred,setPreferredEnzymes]=useEditorPreference('preferredEnzymes');
  const preferredEnzymes = Array.isArray(preferred) ? preferred as string[] : undefined;
  const display=React.useMemo<RowDisplay>(()=>({...paneDisplay,preferredEnzymes,aminoAcidColor:aaColorType==='byFamily'||aaColorType==='byHydrophobicity'?aaColorType:defaultRowDisplay.aminoAcidColor}),[paneDisplay,aaColorType,preferredEnzymes]);
  const [orfSettings,setOrfSettings]=React.useState<OrfSettings>({minimumSize:300,additionalStartCodons:false});
  const [orfsRequested,setOrfsRequested]=React.useState(false),[cutsRequested,setCutsRequested]=React.useState(false);
  const [settingsAnchor,setSettingsAnchor]=React.useState<HTMLElement|null>(null),[enzymesAnchor,setEnzymesAnchor]=React.useState<HTMLElement|null>(null);
  const [filter,setFilter]=React.useState(()=>structuredClone(defaultEnzymeDisplayFilter)),[infoName,setInfoName]=React.useState('');
  const [findOpen,setFindOpen]=React.useState(false),[find,setFind]=React.useState(initialFind);
  const openFind=()=>{setFind(value=>({...value,focusInput:true}));setFindOpen(true);};
  const [contextMenu,setContextMenu]=React.useState<{left:number;top:number}|null>(null);
  const catalogState=useEnzymeCatalog(),{catalog,retry}=catalogState,groups:Record<string,readonly string[]>=useEnzymeGroups();
  const phase=catalogState.phase==='ready'?'ready':catalogState.phase==='error'?'error':'loading';
  const molecule=React.useMemo(()=>referenceSequenceData(reference,reverse),[reference,reverse]);
  const selectionBasis=React.useRef<{molecule:ReferenceSnapshot['sequenceData'];key:typeof viewKey}|null>(null);
  // A new frozen projection cannot render the previous projection's selection before the owner resets it.
  const selection=React.useMemo(()=>selectionBasis.current?.molecule!==molecule||selectionBasis.current.key!==viewKey?null:snapshot.selection?.location??(snapshot.selection?.boundary?{operator:'join',parts:[{boundary:snapshot.selection.boundary,strand:0}]}:null),[snapshot.selection,molecule,viewKey]);
  const frozen=reverse?reference.reverseTranslationAnalysis:reference.translationAnalysis;
  const derive=React.useMemo(()=>createEffectiveContent(),[]),analyze=React.useMemo(()=>createRowAnalysis(),[]);
  const content=React.useMemo(()=>derive(molecule),[derive,molecule]);
  const settings=React.useMemo(()=>({orfs:orfsRequested?orfSettings:undefined,frames,catalog:cutsRequested?catalog.byName:undefined}),[orfsRequested,orfSettings,frames,cutsRequested,catalog.byName]);
  const analysis=React.useMemo(()=>analyze(content,frozen,undefined,settings),[analyze,content,frozen,settings]);
  const countsByName=React.useMemo(()=>cutsiteCounts(analysis.cutsites),[analysis.cutsites]);
  const names=React.useMemo(()=>selectEnzymeNames(catalog.byName,countsByName,filter,groups),[catalog.byName,countsByName,filter,groups]);
  const searchFactory=React.useMemo(()=>createSearchAnalysis(),[]);
  const searchFacts=React.useMemo(()=>searchFactory({sequence:content.sequence,circular:content.circular,isProtein:molecule.isProtein,proteinSequence:molecule.proteinSequence},{searchText:find.searchText,dnaOrAA:find.dnaOrAA,ambiguousOrLiteral:find.ambiguousOrLiteral,mismatchesAllowed:find.mismatchesAllowed}),[searchFactory,content.sequence,content.circular,molecule.isProtein,molecule.proteinSequence,find.searchText,find.dnaOrAA,find.ambiguousOrLiteral,find.mismatchesAllowed]);
  const matches=searchFacts.hits;
  const searchHits=React.useMemo(()=>visibleSearchResults(matches,{isOpen:findOpen,highlightAll:find.highlightAll,matchNumber:find.matchNumber}),[findOpen,find.highlightAll,find.matchNumber,matches]);
  const shownSearchTranslations=React.useMemo(()=>visibleSearchResults(searchFacts.translations,{isOpen:findOpen,highlightAll:find.highlightAll,matchNumber:find.matchNumber}),[findOpen,find.highlightAll,find.matchNumber,searchFacts.translations]);
  const shownCutsites=React.useMemo(()=>{const visible=new Set(names);return analysis.cutsites.filter(site=>visible.has(site.enzyme.name.toLowerCase()));},[analysis.cutsites,names]);
  const layoutAnalysis=React.useMemo(()=>({...analysis,translations:[...analysis.translations,...shownSearchTranslations],cutsites:shownCutsites}),[analysis,shownSearchTranslations,shownCutsites]);
  const annotationMatches=React.useMemo(()=>annotationSearchSelector({sequenceData:molecule,findTool:{isOpen:findOpen,searchText:find.searchText}}).flatMap((annotations,i)=>annotations.map(annotation=>({collection:searchableTypes[i],annotation}))),[molecule,findOpen,find.searchText]);
  const {onCopy,copy:copySelection}=useAnnotatedCopy(()=>({molecule,span:selection?.parts[0]?.span??null}),{keyboard:true});
  React.useLayoutEffect(()=>{selectionBasis.current={molecule,key:viewKey};selectView(null,'projection');setReveal(null);setCopyStatus('');},[molecule,selectView,viewKey]);
  React.useEffect(()=>{const hit=matches[find.matchNumber];if(findOpen&&hit){setReveal({position:hit.span.start});select({operator:'join',parts:[{span:hit.span,strand:0}]},'end');}},[findOpen,matches,find.matchNumber,select]);
  const changeDisplay=React.useCallback((patch:Partial<RowDisplay>)=>{const {aminoAcidColor,...panePatch}=patch;if(aminoAcidColor!==undefined)setAAColorType(aminoAcidColor);if(panePatch.orfs||panePatch.orfTranslations)setOrfsRequested(true);if(panePatch.cutsites)setCutsRequested(true);setDisplay(value=>({...value,...panePatch}));},[setAAColorType]);
  const copyAll=async()=>{try{await navigator.clipboard.writeText(content.sequence);setCopyStatus('copied');}catch{setCopyStatus('failed');}};
  const copyChosen=(strand:number)=>{try{setCopyStatus(copySelection(strand)?'copied':'failed');}catch{setCopyStatus('failed');}setContextMenu(null);};
  const context={length:content.sequence.length,circular:content.circular},description=toDisplay(reference.sourceSpan,reference.sourceContext);
  const selected=!!selection?.parts.some(part=>part.span);
  return <ToolPanel compact title={t('collab:sequenceReference.title',{v1:reference.sourceName})} onClose={onClose} aria-label={t('collab:sequenceReference.label')}>
    <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
      <Button size="small" onClick={()=>onReverseChange?onReverseChange(!reverse):setLocalReverse(!reverse)} aria-pressed={reverse}>{t(reverse?'collab:shared.reverseComplement5to3':'collab:shared.forward5to3')}</Button>
      <Button size="small" onClick={()=>void copyAll()}>{t('collab:sequenceReference.copy')}</Button>
      <Button size="small" onClick={()=>setCollapsed(value=>!value)} aria-expanded={!collapsed}>{t(collapsed?'collab:sequenceReference.expand':'collab:sequenceReference.collapse')}</Button>
    </Stack>
    <Typography component="p" variant="body2" color="text.secondary" sx={{m:0}}>{t('collab:sequenceReference.description',{v1:description.start,v2:description.end,v3:reference.sourceSpan.end>reference.sourceContext.length?t('collab:shared.acrossOrigin'):'',v4:content.sequence.length})}</Typography>
    {copyStatus&&<Alert severity={copyStatus==='copied'?'success':'warning'} onClose={()=>setCopyStatus('')} sx={{py:0}}>{t(copyStatus==='copied'?'collab:sequenceReference.copied':'collab:sequenceReference.copyFailed')}</Alert>}
    {!collapsed&&<div data-testid="sequence-reference-content" style={{ display: 'flex', flexDirection: 'column', flex: '1 0 auto', minHeight: 0 }} onKeyDown={event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='f'){event.preventDefault();openFind();}}} onContextMenu={event=>{event.preventDefault();setContextMenu({left:event.clientX,top:event.clientY});}}>
      <Stack direction="row" flexWrap="wrap" alignItems="center" flexShrink={0}>
        <EditorLayerControls orientation="horizontal" visibility={display} onToggle={layer=>changeDisplay({[layer]:!display[layer]})}/>
        <Button onClick={()=>openFind()}>{t('ove:sequenceSearch')}</Button>
        <Button onClick={event=>setSettingsAnchor(event.currentTarget)}>{t('ove:visibilityOptions')}</Button>
        <Button onClick={event=>{setCutsRequested(true);setEnzymesAnchor(event.currentTarget);}}>{t('ove:filterCutSitesLabel')}</Button>
      </Stack>
      <div style={{ flex: '1 0 160px', minHeight: 0 }}>
        <RowView height="fill" molecule={molecule} analysis={layoutAnalysis} display={display} selection={selection} activeEnd={snapshot.selection?.activeEnd} onSelectionChange={select} camera={snapshot.panes.sequence} onCameraChange={changeCamera} onCopy={onCopy} searchHits={searchHits} getReveal={getReveal} onInteractionStart={cancelReveal} ariaLabel={t('collab:sequenceReference.label')}/>
      </div>
      {findOpen&&<FindBar context={context} state={{...find,matchesTotal:matches.length}} onChange={patch=>setFind(value=>({...value,...patch,matchNumber:patch.searchText!==undefined?0:patch.matchNumber??value.matchNumber}))} onMatchNumber={matchNumber=>{setFind(value=>({...value,matchNumber}));if(matchNumber===find.matchNumber&&matches[matchNumber])setReveal({position:matches[matchNumber].span.start});}} onClose={()=>setFindOpen(false)} onFocusConsumed={()=>setFind(value=>({...value,focusInput:false}))} annotationMatches={annotationMatches} onAnnotationSelect={({annotation})=>{if(annotation.location){select(annotation.location);setReveal(resolveNavigationBoundary({selection:{location:annotation.location},edge:'start'},context));}}}/> }
      <Popover open={!!settingsAnchor} anchorEl={settingsAnchor} onClose={()=>setSettingsAnchor(null)} anchorOrigin={{vertical:'bottom',horizontal:'left'}}>
        <div style={{padding:12,width:360,maxWidth:'85vw',maxHeight:'70vh',overflow:'auto'}}><AnalysisDisplayControls display={display} frames={frames} orfSettings={orfSettings} features={content.features} primers={content.primers} context={context} onDisplayChange={changeDisplay} onFramesChange={setFrames} onOrfSettingsChange={patch=>setOrfSettings(value=>({...value,...patch}))}/></div>
      </Popover>
      <Popover open={!!enzymesAnchor} anchorEl={enzymesAnchor} onClose={()=>setEnzymesAnchor(null)} anchorOrigin={{vertical:'bottom',horizontal:'left'}}><div style={{padding:12,width:360,maxWidth:'85vw',maxHeight:'70vh',overflow:'auto'}}>
        <EnzymeFilter preferredEnzymes={preferredEnzymes} onPreferredEnzymesChange={setPreferredEnzymes} catalog={catalog} phase={phase} retry={retry} filter={filter} countsByName={countsByName} visibleNames={names} groups={groups} onFilterChange={setFilter} onManage={()=>{setManagerOpen(true);setEnzymesAnchor(null);}} onInfo={setInfoName}/>
      </div></Popover>
      <EnzymeSiteInfo open={!!infoName} onClose={()=>setInfoName('')} name={infoName} catalog={catalog} phase={phase} retry={retry} sites={analysis.cutsites} coordinateContext={context} groups={groups} onCopyRecognition={sequence=>navigator.clipboard.writeText(sequence)} onSelectSite={(site,boundary)=>{select(boundary?{operator:'join',parts:[{boundary,strand:0}]}:site.recognition);setReveal(boundary??resolveNavigationBoundary({selection:{location:site.recognition},edge:'start'},context));setInfoName('');}}/>
      <EnzymeCatalogManager open={managerOpen} onClose={()=>setManagerOpen(false)} catalog={catalog} phase={phase} retry={retry} countsByName={countsByName} currentNames={names} onInfo={setInfoName} onCopyRecognition={sequence=>navigator.clipboard.writeText(sequence)} requestDecision={requestDecision}/>
      <Menu open={!!contextMenu} onClose={()=>setContextMenu(null)} anchorReference="anchorPosition" anchorPosition={contextMenu??undefined}>
        <MenuItem disabled={!selected} onClick={()=>copyChosen(1)}>{t('ove:copy')}</MenuItem><MenuItem disabled={!selected} onClick={()=>copyChosen(-1)}>{t('ove:copyReverseComplement')}</MenuItem>
      </Menu>
    </div>}
  </ToolPanel>;
}
