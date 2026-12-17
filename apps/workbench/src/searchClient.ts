import { defineTask } from '@molbench/ui/background';
import { createEditorSearch, searchMaterials } from './searchTask.ts';

export const createEditorSearchClient = defineTask(
  () => new Worker(new URL('./search.worker.ts', import.meta.url), { type: 'module' }),
  createEditorSearch,
);
export const createMaterialSearchClient = defineTask(
  () => new Worker(new URL('./materials/searchMaterials.worker.ts', import.meta.url), { type: 'module' }),
  () => searchMaterials,
);
