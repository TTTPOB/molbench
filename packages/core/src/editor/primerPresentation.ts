import { t } from '@molbench/i18n/runtime';
import type { Annotation, Location } from '@molbench/protocol/schema';
import { toDisplay, type CoordinateContext } from '@molbench/protocol/coordinates';
import type { PrimerPaint } from './types.ts';

/** Display a real canonical footprint without converting a drawing back into biological facts. */
export function primerLocationText(location:Location|null|undefined,context:CoordinateContext):string {
  return location?.parts.map(part=>{
    if(part.span){const span=toDisplay(part.span,context);return span.start+' .. '+span.end;}
    return part.boundary?String(toDisplay(part.boundary,context).position):'';
  }).join(', ')??'';
}

/** One presentation of recorded primer evidence for both remaining and owned drawings. */
export function primerDetails(annotation:Annotation,display?:PrimerPaint) {
  const candidate=annotation.bindingSearch?.candidates?.[annotation.bindingCandidateIndex??0];
  const comparison=display?.sourceComparison?.status==='different'?display.sourceComparison:null;
  const comparisonText=comparison?t('ove:primerDrawing.comparisonDifferent',{detail:comparison.message?t('ove:primerDrawing.detail',{message:comparison.message}):''}):'';
  const thermo=display?display.thermodynamics:candidate?.thermodynamics;
  const structureSource=display?.structure_source??candidate?.duplex?.structure_source;
  const calculationStatus=structureSource==='seeded-semiglobal'?t('ove:primerDrawing.tmTemplateN')
    :display?.status==='pending'?t('ove:primerDrawing.tmPending')
    :display&&['unavailable','unsupported'].includes(display.status)?t('ove:primerDrawing.tmUnavailable')
    :display?.status==='stale'||annotation.bindingSearch?.stale?t('ove:primerDrawing.tmStale')
    :typeof thermo?.tm_c==='number'&&Number.isFinite(thermo.tm_c)?t('ove:primerDrawing.tmValue',{value:thermo.tm_c.toFixed(1)})
    :thermo?.status&&thermo.status!=='calculated'?t('ove:primerDrawing.tmUnavailable'):t('ove:primerDrawing.tmUncalculated');
  const threePrime=display?display.threePrime?.paired_run_length:candidate?.three_prime?.paired_run_length;
  const threePrimeText=typeof threePrime==='number'&&Number.isInteger(threePrime)&&threePrime>=0?threePrime?t('ove:primerDrawing.threePrimePaired',{count:threePrime}):t('ove:primerDrawing.threePrimeUnpaired'):'';
  return {comparison,comparisonText,calculationStatus,threePrimeText};
}
