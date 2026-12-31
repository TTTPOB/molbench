import React from 'react';
import Add from '@mui/icons-material/Add';
import Remove from '@mui/icons-material/Remove';
import { Box, IconButton, Slider, Stack, Tooltip } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { rowViewEdgePadding } from '@molbench/core/editor/rowLayout';
import type { RowDisplay } from '@molbench/core/editor/types';
import type { DocumentViewState } from '@molbench/core/editor/viewTypes';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import { fitsBaseGlyph, linearMapBaseSpacing } from './linearMapSizing';
import useFontVersion from '../../hooks/useFontVersion';
import { MAIN_ROW_FONT_SIZE, createRowMetrics } from '../row/mainRowMetrics.ts';
import { useDocumentViewport } from '../../components/WorkbenchViewContext';
import { useSequenceAnalysis } from '../SequenceAnalysisContext';
import CanonicalMainRow from '../row/CanonicalMainRow';
import { useSettledLayoutValue } from '../../hooks/useSettledSize';
import LayoutSkeleton from '../../components/LayoutSkeleton';


const LinearZoomControls=React.memo(function LinearZoomControls({zoom,maxZoom,onZoom}:{zoom:number;maxZoom:number;onZoom:(value:number)=>void}) {
  const {t}=useTranslation('ove');
  return <Stack direction="row" alignItems="center" sx={{width:180,minHeight:32,flexShrink:0,'& .MuiSlider-root':{mx:1}}}>
    <Tooltip title={t('zoomOut')}><span><IconButton size="small" aria-label={t('zoomOut')} disabled={zoom<=1} onClick={()=>onZoom(zoom/1.2)}><Remove fontSize="small"/></IconButton></span></Tooltip>
    <Slider data-testid="linear-map-zoom" size="small" min={0} max={Math.log2(maxZoom)} step={.01} value={Math.log2(zoom)} aria-label={t('adjustZoomLevel')}
      onChange={(_,value)=>onZoom(2**Number(value))}/>
    <Tooltip title={t('zoomIn')}><span><IconButton size="small" aria-label={t('zoomIn')} disabled={zoom>=maxZoom} onClick={()=>onZoom(zoom*1.2)}><Add fontSize="small"/></IconButton></span></Tooltip>
  </Stack>;
});

function BoundMainLinearMap({owner,molecule,display,width,length,paneId,readOnly}:{owner:DocumentViewState;molecule:SequencedMolecule;display:RowDisplay;width:number;length:number;paneId:string;readOnly:boolean}) {
  const readCamera=React.useCallback(()=>owner.read('camera',paneId),[owner,paneId]);
  const camera=React.useSyncExternalStore(owner.subscribe,readCamera,readCamera);
  const fontVersion=useFontVersion();
  const metrics=React.useMemo(()=>createRowMetrics(MAIN_ROW_FONT_SIZE,1,fontVersion),[fontVersion]);
  const fittedSpacing=React.useMemo(()=>{
    const initialPadding=rowViewEdgePadding(molecule,display,metrics);
    const initialSpacing=linearMapBaseSpacing(width,length,initialPadding);
    if(!fitsBaseGlyph(initialSpacing,metrics.glyphWidth)){
      const collapsedPadding=rowViewEdgePadding(molecule,{...display,sequence:false,reverseSequence:false},metrics);
      return linearMapBaseSpacing(width,length,collapsedPadding);
    }
    return initialSpacing;
  },[molecule,display,metrics,width,length]);
  const maxZoom=Math.max(1,20/fittedSpacing),zoom=Math.max(1,Math.min(maxZoom,camera?.zoom??1));
  const canvas=React.useRef<HTMLDivElement>(null),settledZoom=useSettledLayoutValue(zoom,canvas);
  const onZoom=React.useCallback((value:number)=>owner.write('camera',{...owner.read('camera',paneId),zoom:Math.max(1,Math.min(maxZoom,value))},'user',paneId),[owner,paneId,maxZoom]);
  return <Box sx={{height:'100%',minHeight:0,minWidth:0,display:'flex',flexDirection:'column'}}>
    {maxZoom>1&&<LinearZoomControls zoom={zoom} maxZoom={maxZoom} onZoom={onZoom}/>}
    <Box ref={canvas} sx={{flex:'1 1 0',minHeight:0,minWidth:0,position:'relative'}}><CanonicalMainRow paneId={paneId} readOnly={readOnly} viewKind="linear"
      columns={Math.max(1,length)} baseSpacing={fittedSpacing*settledZoom.value}/><LayoutSkeleton shape="line" visible={settledZoom.pending}/></Box>
  </Box>;
}

/** Full-length map projection uses the same facts, interactions and pixel metrics as owned rows. */
export default function MainLinearMap({width,paneId='map',readOnly=false}:{width:number;paneId?:string;readOnly?:boolean}) {
  const shared=useSequenceAnalysis(),owner=useDocumentViewport().getDocumentViewState();
  return shared.phase==='ready'&&owner?<BoundMainLinearMap owner={owner} molecule={shared.source.molecule} display={shared.rowDisplay} width={width} length={shared.analysis.content.length} paneId={paneId} readOnly={readOnly}/>:null;
}
