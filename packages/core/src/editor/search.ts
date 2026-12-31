import type { Molecule } from '@molbench/protocol/schema';
import { searchSequence, type SearchHit, type SearchQuery } from '../sequenceSearch.ts';
import { createTranslationAnalysis } from './translations.ts';
import type { ClassifiedTranslation } from './types.ts';
import type { FindState } from './viewTypes.ts';

export type SearchAnalysis={readonly hits:readonly SearchHit[];readonly translations:readonly ClassifiedTranslation[]};
type SearchContent={sequence:string;circular:boolean}&Pick<Molecule,'isProtein'|'proteinSequence'>;

/** Query facts have a separate lifecycle from content facts: DNA matches cannot invalidate row layout. */
export function createSearchAnalysis(){
  const translate=createTranslationAnalysis();let previous:SearchAnalysis|undefined,key:string|undefined;
  return(input:SearchContent,query:SearchQuery):SearchAnalysis=>{
    const next=JSON.stringify([input.sequence,input.circular,input.isProtein,input.proteinSequence,query.searchText,query.dnaOrAA,query.ambiguousOrLiteral,query.mismatchesAllowed]);
    if(previous&&key===next)return previous;
    const hits=searchSequence({...query,sequence:input.sequence,circular:input.circular,isProtein:!!input.isProtein,proteinSequence:input.proteinSequence??undefined});
    const translations=query.dnaOrAA==='AA'&&!input.isProtein&&hits.length?translate({sequence:input.sequence,circular:input.circular,extraLines:[],translations:hits.map(hit=>({id:'search:'+hit.strand+':'+hit.span.start+':'+hit.span.end,location:{operator:'join',parts:[{span:hit.span,strand:hit.strand}]}}))}).map(track=>({...track,kind:'AA Search Match' as const})):[];
    key=next;previous={hits,translations};return previous;
  };
}
const noVisibleSearchResults:readonly never[]=[];
/** Existing bounded all-highlights policy; facts themselves remain complete. */
export function visibleSearchResults<T>(facts:readonly T[],state:Pick<FindState,'isOpen'|'highlightAll'|'matchNumber'>):readonly T[]{
  if(!state.isOpen)return noVisibleSearchResults;if(state.highlightAll&&facts.length<=1000)return facts;
  const selected=facts[state.matchNumber];return selected?[selected]:noVisibleSearchResults;
}
