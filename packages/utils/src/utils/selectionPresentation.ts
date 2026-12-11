import { t } from '@molbench/i18n';

/** Coordinates and length are already expressed in human display units. */
export function formatSelectionRange({customTitle,length,start,end,isProtein=false,showAminoAcidUnitAsCodon=false}:{customTitle?:string;length:number;start:number;end:number;isProtein?:boolean;showAminoAcidUnitAsCodon?:boolean}) {
  return t(customTitle?'ove:selectionWithTitle':'ove:selection',{
    title:customTitle,length,start,end,
    unit:(isProtein?(showAminoAcidUnitAsCodon?'codon':'AA'):'bp')+(length===1?'':'s'),
  });
}
