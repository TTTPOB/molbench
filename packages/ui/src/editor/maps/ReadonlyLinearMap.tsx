import React from 'react';
import { Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { defaultRowDisplay, type Analysis, type RowDisplay } from '@molbench/core/editor/types';
import RowView from '../row/RowView';
import { linearMapBaseSpacing } from './linearMapSizing';
import { rowEdgePadding, rowViewEdgePadding } from '@molbench/core/editor/rowLayout';
import useFontVersion from '../../hooks/useFontVersion';
import { createRowMetrics } from '../row/mainRowMetrics.ts';
import ViewportWindowOverlay, { type ViewportWindow } from './ViewportWindowOverlay';

interface ReadonlyLinearMapProps extends Pick<React.ComponentProps<typeof RowView>,
  'sourceColors'|'selection'|'activeEnd'|'onSelectionChange'|'onSelectionPendingChange'|'onAnnotationSelect'|'onInteractionStart'|'onAnnotationContextMenu'|'onBackgroundContextMenu'|'onCopy'> {
  molecule:SequencedMolecule;
  width:number;
  analysis?:Analysis;
  display?:RowDisplay;
  wrapSequence?:boolean;
  showHeading?:boolean;
  viewportWindow?:ViewportWindow;
  children?:React.ReactNode;
}

export function useLinearMapEdgePadding(molecule:SequencedMolecule|undefined,display:RowDisplay=defaultRowDisplay,wrapSequence=false) {
  const length=molecule?moleculeLength(molecule):0;
  const rowDisplay=React.useMemo(()=>!wrapSequence&&length>=50?{...display,sequence:false,reverseSequence:false,translations:false}:display,[display,length,wrapSequence]);
  const fontVersion=useFontVersion();
  const metrics=React.useMemo(()=>createRowMetrics(14,1,fontVersion),[fontVersion]);
  return React.useMemo(()=>molecule?rowViewEdgePadding(molecule,rowDisplay,metrics):rowEdgePadding,[molecule,rowDisplay,metrics]);
}

/** Natural-height, non-editable maps consume real frozen facts or the existing core producer. */
export default function ReadonlyLinearMap({molecule,width,analysis,display=defaultRowDisplay,wrapSequence=false,showHeading=true,selection=null,viewportWindow,children,...interaction}:ReadonlyLinearMapProps) {
  const {t}=useTranslation('ui');
  const length=moleculeLength(molecule);
  const rowDisplay=React.useMemo(()=>!wrapSequence&&length>=50?{...display,sequence:false,reverseSequence:false,translations:false}:display,[display,length,wrapSequence]);
  const edgePadding=useLinearMapEdgePadding(molecule,display,wrapSequence);
  const baseSpacing=linearMapBaseSpacing(width,length,edgePadding);
  const map=<><RowView molecule={molecule} analysis={analysis} viewKind="linear" columns={wrapSequence?undefined:Math.max(1,length)} baseSpacing={wrapSequence?undefined:baseSpacing}
    full selectionHandles={!!interaction.onSelectionChange} selection={selection} {...interaction} display={rowDisplay} ariaLabel={t('map_display_linear')}/>{children}</>;
  return <div style={{width,minWidth:0}}>
    {showHeading&&molecule.name&&<Typography variant="caption" component="div" title={molecule.name}>{molecule.name}</Typography>}
    {showHeading&&<Typography variant="caption" component="div">{t(molecule.isProtein?'readonlyLinearMap.proteinLength':'readonlyLinearMap.dnaLength',{length})}</Typography>}
    {viewportWindow?<ViewportWindowOverlay {...viewportWindow} length={length} left={edgePadding} width={baseSpacing*length}>{map}</ViewportWindowOverlay>:map}
  </div>;
}
