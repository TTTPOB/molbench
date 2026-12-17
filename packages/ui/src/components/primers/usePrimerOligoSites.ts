import { useMemo } from 'react';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';
import { defineTask, useBackgroundTask } from '../../background/index.ts';
import { createPrimerOligoSitesExecutor } from './primerRestrictionTasks.ts';

const createPrimerOligoSitesClient = defineTask(
  () => new Worker(new URL('./primerOligoSites.worker.ts', import.meta.url), { type: 'module' }),
  createPrimerOligoSitesExecutor,
);

export default function usePrimerOligoSites(sequence: string | null, catalog: CatalogModel, names?: readonly string[]) {
  const input = useMemo(() => sequence && names?.length !== 0 ? { sequence, catalog, names } : null,
    [sequence, catalog, names]);
  return useBackgroundTask(createPrimerOligoSitesClient, input);
}
