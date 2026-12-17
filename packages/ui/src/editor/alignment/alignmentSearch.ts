import { createAlignmentColumnMap, projectAlignmentRange } from '@molbench/core/editor/alignmentColumns';
import type { AlignmentTrack } from '@molbench/core/editor/alignmentLayout';
import { searchSequence, type SearchQuery } from '@molbench/core/editor/search';
import type { Annotation } from '@molbench/protocol/schema';
import type { AnnotationSearchMatch } from '../controls/FindBar';

export type AlignmentSearchReference = Pick<AlignmentTrack, 'sequence' | 'annotations'> & {
  aligned: string;
  translationAnnotations?: readonly Annotation[];
};
export type AlignmentSearchInput = { reference: AlignmentSearchReference; query: SearchQuery };

export function createAlignmentSearch() {
  return ({ reference: { aligned, sequence, annotations, translationAnnotations }, query }: AlignmentSearchInput) => {
    const map = createAlignmentColumnMap(aligned);
    const hits = searchSequence({ ...query, sequence: sequence.toUpperCase(), circular: false,
      searchText: query.searchText.replace(/\s/g, '').toUpperCase(), searchReverseStrand: query.dnaOrAA === 'DNA' }).flatMap(hit => {
      const range = projectAlignmentRange(map, { startOrdinal: hit.span.start, endOrdinal: hit.span.end });
      return range ? [{ ...range, mismatchColumns: (hit.mismatchPositions ?? []).flatMap(offset => {
        const column = map.columnByOrdinal[hit.span.start + offset]; return column === undefined ? [] : [column];
      }) }] : [];
    });
    const nameQuery = query.searchText.trim().toLowerCase();
    const candidates: readonly AnnotationSearchMatch[] = [...annotations, ...(translationAnnotations ?? []).map(annotation => ({ collection: 'translations', annotation }))];
    const annotationMatches = candidates.filter(item => item.annotation.name?.toLowerCase().includes(nameQuery));
    return { hits, annotationMatches };
  };
}
