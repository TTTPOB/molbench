import type { Span } from '@molbench/protocol/schema';
import { findSequenceMatches, findApproxMatches } from '@teselagen/sequence-utils';

export type SearchOptions = { sequence: string; circular: boolean; searchText: string; dnaOrAA: 'DNA' | 'AA'; ambiguousOrLiteral: 'LITERAL' | 'AMBIGUOUS'; mismatchesAllowed: number; isProtein?: boolean; proteinSequence?: string; searchReverseStrand?: boolean };
export type SearchHit = { span: Span; strand: number; matchedString?: string; mismatchPositions?: number[]; numMismatches?: number };
export type SearchQuery=Pick<SearchOptions,'searchText'|'dnaOrAA'|'ambiguousOrLiteral'|'mismatchesAllowed'>;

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
