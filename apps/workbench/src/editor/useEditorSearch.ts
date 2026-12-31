import { useMemo } from 'react';
import type { SearchQuery } from '@molbench/core/sequenceSearch';
import type { FindState } from '@molbench/core/editor/viewTypes';
import { useBackgroundTask } from '@molbench/ui/background';
import { createEditorSearchClient } from '../searchClient.ts';
import type { createEditorSearch } from '../searchTask.ts';

type EditorRequest = Parameters<ReturnType<typeof createEditorSearch>>[0];

export function useEditorSearch(input: EditorRequest[0] | null, { isOpen, searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed }: SearchQuery & Pick<FindState, 'isOpen'>) {
  const request = useMemo<EditorRequest | null>(() => isOpen && searchText && input
    ? [input, { searchText, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed }] : null,
  [isOpen, searchText, input, dnaOrAA, ambiguousOrLiteral, mismatchesAllowed]);
  return useBackgroundTask(createEditorSearchClient, request);
}
