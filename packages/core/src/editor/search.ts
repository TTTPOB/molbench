import type { Molecule, Span } from '@molbench/protocol/schema';
import { createTranslationAnalysis, type ClassifiedTranslation } from './translations.ts';
import type { FindState } from './viewTypes.ts';
import { findSequenceMatches, findApproxMatches } from '@teselagen/sequence-utils';
// Other analysis owners use these same mature matchers before their own canonical projection.
export { findSequenceMatches, findApproxMatches };

export type SearchOptions = { sequence: string; circular: boolean; searchText: string; dnaOrAA: 'DNA' | 'AA'; ambiguousOrLiteral: 'LITERAL' | 'AMBIGUOUS'; mismatchesAllowed: number; isProtein?: boolean; proteinSequence?: string; searchReverseStrand?: boolean };
export type SearchHit = { span: Span; strand: number; matchedString?: string; mismatchPositions?: number[]; numMismatches?: number };
export type SearchQuery=Pick<SearchOptions,'searchText'|'dnaOrAA'|'ambiguousOrLiteral'|'mismatchesAllowed'>;
export type SearchAnalysis={readonly hits:readonly SearchHit[];readonly translations:readonly ClassifiedTranslation[]};
type SearchContent={sequence:string;circular:boolean}&Pick<Molecule,'isProtein'|'proteinSequence'>;

/** Query facts have a separate lifecycle from content facts: DNA matches cannot invalidate row layout. */
export function createSearchAnalysis(){
  const translate=createTranslationAnalysis();let previous:SearchAnalysis|undefined,key:string|undefined;
  return(input:SearchContent,query:SearchQuery):SearchAnalysis=>{
    const next=JSON.stringify([input.sequence,input.circular,input.isProtein,input.proteinSequence,query.searchText,query.dnaOrAA,query.ambiguousOrLiteral,query.mismatchesAllowed]);
    if(previous&&key===next)return previous;
    const hits=searchSequence({...query,sequence:input.sequence,circular:input.circular,isProtein:!!input.isProtein,proteinSequence:input.proteinSequence??undefined});
    const translations=query.dnaOrAA==='AA'&&!input.isProtein&&hits.length?translate({sequence:input.sequence,circular:input.circular,extraLines:[],translations:hits.map(hit=>({id:'search:'+hit.strand+':'+hit.span.start+':'+hit.span.end,location:{operator:'join',parts:[{span:hit.span,strand:hit.strand}]}}))},{minimumSize:Number.MAX_SAFE_INTEGER,additionalStartCodons:false,frames:[]}).map(track=>({...track,kind:'AA Search Match' as const})):[];
    key=next;previous={hits,translations};return previous;
  };
}
const noVisibleSearchResults:readonly never[]=[];
/** Existing bounded all-highlights policy; facts themselves remain complete. */
export function visibleSearchResults<T>(facts:readonly T[],state:Pick<FindState,'isOpen'|'highlightAll'|'matchNumber'>):readonly T[]{
  if(!state.isOpen)return noVisibleSearchResults;if(state.highlightAll&&facts.length<=1000)return facts;
  const selected=facts[state.matchNumber];return selected?[selected]:noVisibleSearchResults;
}

type LibraryMatch = { start: number; end: number; bottomStrand?: boolean; matchedString?: string; mismatchPositions?: number[]; numMismatches?: number };
type ApproxMatch = { index: number; match: string; mismatchPositions: number[]; numMismatches: number };

/** Inclusive matches end at this mature-library boundary; callers only see canonical spans. */
export function searchSequence(options: SearchOptions): SearchHit[] {
  const { sequence, circular, searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed, isProtein = false, proteinSequence = '' } = options;
  if (!searchText || !sequence) return [];
  if (!isProtein && dnaOrAA === 'DNA' && ambiguousOrLiteral === 'LITERAL' && mismatchesAllowed > 0) {
    const matches: ApproxMatch[] = findApproxMatches(searchText, sequence, mismatchesAllowed, circular);
    return matches.map(match => ({ span: { start: match.index, end: match.index + match.match.length }, strand: 1, matchedString: match.match, mismatchPositions: match.mismatchPositions, numMismatches: match.numMismatches })).sort((a, b) => a.span.start - b.span.start);
  }
  const matches: LibraryMatch[] = findSequenceMatches(isProtein && dnaOrAA === 'AA' ? proteinSequence : sequence, searchText, {
    isCircular: isProtein ? false : circular, isAmbiguous: ambiguousOrLiteral === 'AMBIGUOUS',
    ...(isProtein ? { isProteinSequence: true, searchReverseStrand: false } : { isProteinSearch: dnaOrAA !== 'DNA', searchReverseStrand: options.searchReverseStrand ?? true }),
  });
  return matches.map(({ start, end, bottomStrand, ...metadata }) => {
    const scale = isProtein && dnaOrAA === 'AA' ? 3 : 1;
    return { ...metadata, span: { start: start * scale, end: (end + 1 + (end < start ? sequence.length : 0)) * scale }, strand: bottomStrand ? -1 : 1 };
  }).sort((a, b) => a.span.start - b.span.start);
}
