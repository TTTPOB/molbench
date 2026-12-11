import { useSyncExternalStore } from 'react';
import { t } from '@molbench/i18n';
import type { CatalogModel } from './enzymeCatalog.ts';

export type EnzymeGroups = Record<string, readonly string[]>;
export const ENZYME_GROUPS_KEY = 'enzymeGroups';
export const ENZYME_GROUPS_EVENT = 'molbench-enzyme-groups-changed';
let lastRaw: string | null | undefined, lastGroups: EnzymeGroups = {};
export function getEnzymeGroups(): EnzymeGroups {
  const raw = localStorage.getItem(ENZYME_GROUPS_KEY);
  if (raw !== lastRaw) { lastGroups = raw ? JSON.parse(raw) : {}; lastRaw = raw; }
  return lastGroups;
}
export function subscribeEnzymeGroups(listener: () => void) {
  const changed = (event: StorageEvent) => { if (!event.key || event.key === ENZYME_GROUPS_KEY) listener(); };
  window.addEventListener('storage', changed); window.addEventListener(ENZYME_GROUPS_EVENT, listener);
  return () => { window.removeEventListener('storage', changed); window.removeEventListener(ENZYME_GROUPS_EVENT, listener); };
}
export const useEnzymeGroups = () => useSyncExternalStore(subscribeEnzymeGroups, getEnzymeGroups);
export function validateEnzymeGroups(groups: unknown, catalog: CatalogModel['byName']): EnzymeGroups {
  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) throw new Error(t('ove:enzymeGroupsInvalid'));
  const unknown = new Set<string>();
  const canonical = Object.fromEntries(Object.entries(groups).map(([name, names]: [string, unknown]) => {
    if (!name.trim() || name !== name.trim() || name === 'All Enzymes' || !Array.isArray(names) || !names.every((value: unknown): value is string => typeof value === 'string')) throw new Error(t('ove:enzymeGroupsInvalid'));
    return [name, [...new Set(names.map(value => {
      const enzyme = catalog[value.toLowerCase()];
      if (!enzyme) unknown.add(value);
      return enzyme?.name ?? value;
    }))]];
  }));
  if (unknown.size) throw new Error(t('ove:enzymeGroupsUnknown', { names: [...unknown].join(', ') }));
  return canonical;
}
export function saveEnzymeGroups(groups: unknown, catalog: CatalogModel['byName']) {
  const value = validateEnzymeGroups(groups, catalog);
  localStorage.setItem(ENZYME_GROUPS_KEY, JSON.stringify(value));
  window.dispatchEvent(new Event(ENZYME_GROUPS_EVENT));
  return value;
}
export function createEnzymeGroup(name: string, names: readonly string[], catalog: CatalogModel['byName']) {
  const groups = getEnzymeGroups(), next = name.trim();
  if (!next || Object.hasOwn(groups, next)) throw new Error(t('ove:chooseADifferentGroupName'));
  return saveEnzymeGroups({ ...groups, [next]: names }, catalog);
}
export function renameEnzymeGroup(oldName: string, newName: string, catalog: CatalogModel['byName']) {
  const groups = getEnzymeGroups(), next = newName.trim();
  if (!next || Object.hasOwn(groups, next)) throw new Error(t('ove:chooseADifferentGroupName'));
  return saveEnzymeGroups(Object.fromEntries(Object.entries(groups).map(([key, names]) => [key === oldName ? next : key, names])), catalog);
}
export function deleteEnzymeGroup(name: string, catalog: CatalogModel['byName']) {
  return saveEnzymeGroups(Object.fromEntries(Object.entries(getEnzymeGroups()).filter(([key]) => key !== name)), catalog);
}
export function updateEnzymeGroup(name: string, names: readonly string[], catalog: CatalogModel['byName']) {
  return saveEnzymeGroups({ ...getEnzymeGroups(), [name]: names }, catalog);
}
