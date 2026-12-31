import React from 'react';
import { selectionIncludingLocation } from '@molbench/core/editor/interactions';
import type { Location } from '@molbench/protocol/schema';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { resolvePrimerSelection } from '@molbench/utils/primerSelection';
import { useDocumentViewport, useSelectionActions, type SelectionActions } from '../../components/WorkbenchViewContext';
import { annotationTarget } from '../annotationHit';
import { useEditorContextMenu } from '../EditorContextMenu';
import ReadonlyLinearMap from './ReadonlyLinearMap';

type MapProps=React.ComponentProps<typeof ReadonlyLinearMap>;
interface ProcessLinearMapProps { molecule:SequencedMolecule; sequenceId:Parameters<SelectionActions['onMaterialSelectionChange']>[0]; selection:ViewSelection|null }

/** Bind the process preview to canonical selection without installing a content-edit sink. */
export default function ProcessLinearMap({molecule,sequenceId,selection}:ProcessLinearMapProps) {
  const context=useSelectionActions(),view=useDocumentViewport().getDocumentViewState();

  React.useLayoutEffect(()=>{view?.prepareMaterial(sequenceId);},[view,sequenceId]);
  const menu=useEditorContextMenu(()=>({molecule,sequenceId,selection,readOnly:true,copyOptions:view?.read('display','process',sequenceId).copyOptions}));
  const live=React.useRef({context,view,menu,molecule,sequenceId});live.current={context,view,menu,molecule,sequenceId};
  const latest=React.useRef<ViewSelection|null>(selection);latest.current=selection;
  const select=React.useCallback<NonNullable<MapProps['onSelectionChange']>>((location,activeEnd,intent='user',held=false)=>{
    const {context,sequenceId}=live.current,boundary=location?.parts[0]?.boundary;
    const value:ViewSelection|null=location?{sequenceId,location:boundary?null:location,boundary:boundary??null,activeEnd}:null;
    latest.current=value;void context.onMaterialSelectionChange(sequenceId,value,intent);
    if(!held&&value)void context.onMaterialSelectionFinished(sequenceId,value);
  },[]);
  const beforeDrag=React.useRef<ViewSelection|null>(null);
  const pending=React.useCallback((value:boolean,cancelled=false)=>{
    const {context,sequenceId}=live.current;context.onSelectionPendingChange(value);
    if(value)beforeDrag.current=latest.current;
    else if(cancelled){latest.current=beforeDrag.current;void context.onMaterialSelectionChange(sequenceId,beforeDrag.current,'user');}
    if(!value&&latest.current)void context.onMaterialSelectionFinished(sequenceId,latest.current);
  },[]);
  const begin=React.useCallback(()=>{const {view,sequenceId}=live.current;view?.beginInteraction(sequenceId);},[]);
  const annotation=React.useCallback<NonNullable<MapProps['onAnnotationSelect']>>(intent=>{
    const {molecule,menu}=live.current;
    const activate=(location:Location)=>{const value=intent.additive?selectionIncludingLocation(latest.current,location,{length:moleculeLength(molecule),circular:!!molecule.circular}):{location,activeEnd:'end' as const};if(value.location)select(value.location,value.activeEnd);};
    if(intent.ref.collection==='primers'){
      const target=resolvePrimerSelection(intent.ref.annotation,undefined,{length:moleculeLength(molecule),circular:!!molecule.circular});
      if(!target.span){menu.reportError(target.message);return;}
      activate({operator:'join',parts:[{span:target.span,strand:0}]});
    }else activate({...intent.location,parts:intent.location.parts.map(part=>({...part,strand:0}))});
  },[select]);
  const backgroundMenu=React.useCallback<NonNullable<MapProps['onBackgroundContextMenu']>>((boundary,event)=>{
    begin();live.current.menu.open({hit:null,boundary,clientX:event.clientX,clientY:event.clientY});
  },[begin]);
  const annotationMenu=React.useCallback<NonNullable<MapProps['onAnnotationContextMenu']>>((intent,event)=>{
    begin();
    const { annotation, collection } = intent.ref;
    const hit = annotation.id == null ? null : annotationTarget(live.current, collection, annotation, intent.location, intent.translationKind);
    live.current.menu.open({hit,boundary:intent.location.parts[0]?.boundary??{position:intent.location.parts[0]?.span?.start??0},clientX:event.clientX,clientY:event.clientY});
  },[begin]);
  const location:Location|null=selection?.location??(selection?.boundary?{operator:'join',parts:[{boundary:selection.boundary,strand:0}]}:null);
  return <div style={{width:300,minWidth:0}}>
    <ReadonlyLinearMap molecule={molecule} width={300} selection={location} activeEnd={selection?.activeEnd}
      onSelectionChange={select} onSelectionPendingChange={pending} onInteractionStart={begin} onAnnotationSelect={annotation}
      onBackgroundContextMenu={backgroundMenu} onAnnotationContextMenu={annotationMenu} onCopy={menu.onCopy}/>
    {menu.element}
  </div>;
}
