import { createContext, useContext } from 'react';
import type { CatalogModel } from '@molbench/utils/enzymeCatalog';

export type EnzymeCatalogState =
  | { catalog: CatalogModel; phase: 'loading' | 'ready' }
  | { catalog: CatalogModel; phase: 'error'; error: unknown };
export type EnzymeCatalogValue = EnzymeCatalogState & { retry: () => void };

export const EnzymeCatalogContext = createContext<EnzymeCatalogValue | null>(null);

export function useEnzymeCatalog(): EnzymeCatalogValue {
  const value = useContext(EnzymeCatalogContext);
  if (!value) throw new Error('useEnzymeCatalog requires EnzymeCatalogProvider');
  return value;
}
