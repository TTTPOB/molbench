import { createSearchAnalysis } from '@molbench/core/editor/search';
import { searchRecords } from '@molbench/core/materialSearch/search';

export function createEditorSearch() {
  const analyze = createSearchAnalysis();
  return (args: Parameters<typeof analyze>) => analyze(...args);
}

export const searchMaterials = (args: Parameters<typeof searchRecords>) => searchRecords(...args);
