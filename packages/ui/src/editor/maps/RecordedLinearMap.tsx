import React from 'react';
import { useTranslation } from '@molbench/i18n';
import type { SequencedMolecule } from '@molbench/utils/sequenceValidation';
import type { RecordedMapCut } from '@molbench/core/editor/cutsites';
import { moleculeLength } from '@molbench/utils/sequenceContent';
import { defaultRowDisplay, type MapHighlight, type RowDisplay } from '@molbench/core/editor/types';
import RowView from '../row/RowView';
import { linearMapBaseSpacing } from './linearMapSizing';

interface Props { molecule:SequencedMolecule; width:number; compact:boolean; recordedCutsites:readonly RecordedMapCut[]; highlights:readonly MapHighlight[] }

/** A read-only projection of recorded facts, not a second analysis or editor session. */
export default function RecordedLinearMap({molecule,width,compact,recordedCutsites,highlights}:Props) {
  const {t}=useTranslation('ui');
  const length=moleculeLength(molecule);
  const settings=React.useMemo(()=>({recorded:{cutsites:recordedCutsites}}),[recordedCutsites]);
  const display=React.useMemo<RowDisplay>(()=>({...defaultRowDisplay,
    sequence:false,reverseSequence:false,translations:false,cdsFeatureTranslations:false,orfTranslations:false,orfs:false,
    axis:true,axisNumbers:!compact,fivePrimeThreePrimeHints:false,cutsites:recordedCutsites.length>0,cutsitesInSequence:false,
    annotationLabelVisibility:{features:!compact,primers:true},mapFeatures:{maximumLanes:compact?3:4,discloseOverflow:!compact},
  }),[compact,recordedCutsites]);
  return <div style={{width,minWidth:0}}><RowView molecule={molecule} settings={settings} display={display} viewKind="linear"
    columns={Math.max(1,length)} baseSpacing={linearMapBaseSpacing(width,length)}
    fontSize={10} full selection={null} highlights={highlights} ariaLabel={t('map_display_linear')}/></div>;
}
