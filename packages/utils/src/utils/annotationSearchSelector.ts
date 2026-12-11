import { createSelector } from "reselect";
import type { Annotations } from '@molbench/protocol/schema';
type SearchState = { findTool?: { isOpen?: boolean; searchText?: string }; sequenceData: Partial<Record<'parts' | 'features' | 'primers', Annotations | null>> };
export const searchableTypes: ('parts' | 'features' | 'primers')[] = ["parts", "features", "primers"];

export const annotationNameMatches = (name: string | null | undefined, query: string) => (name || '').toLowerCase().includes(query.toLowerCase());

function annotationSearchSelector(isOpen: boolean | undefined, searchString: string | undefined, ...rest: (Annotations | null | undefined)[]) {
  if (!searchString || !isOpen) return [];
  const collections = rest.map(collection => Object.values(collection || {}));
  return collections.map(annotations => annotations.filter(annotation => annotationNameMatches(annotation.name, searchString)));
}

export default createSelector(
  (state: SearchState) => state.findTool && state.findTool.isOpen,
  (state: SearchState) => state.findTool && state.findTool.searchText,
  ...searchableTypes.map(type => (state: SearchState) => state.sequenceData[type]),
  annotationSearchSelector
);
