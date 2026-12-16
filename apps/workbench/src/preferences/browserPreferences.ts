import { isEqual } from 'lodash-es';
import defaultMainEditorProps from '@molbench/ui/config/defaultMainEditorProps';
import { validateGelLadder } from '@molbench/utils/gelLadders';
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { i18n, t } from '@molbench/i18n';
import { validateEnzymeGroups } from '@molbench/utils/enzymeGroups';
import { isEditorViewPanels } from '@molbench/core/editor/viewTypes';

export const PREFERENCES_KEY = 'molbench.preferences';
export const PREFERENCES_EVENT = 'molbench-preferences-changed';
export const PREFERENCES_ERROR_EVENT = 'molbench-preferences-write-failed';
export const preferenceDefaults = { minBasesPerRow: 60, maxBasesPerRow: 160, minimumDisplayedTm: 40, filesWidth: 210, contextWidth: 360, filesVisible: true, bottomInspector: null, editor: {}, seenLibraryAnomalies: [] as string[] };
export const EDITOR_PREFERENCE_KEYS = ['panelsShown', 'copyOptions', 'charWidth', 'findBarInline', 'labelSize', 'labelLineIntensity', 'uppercaseSequenceMapFont', 'showGCContent', 'aaColorType', 'frameTranslations', 'minimumOrfSize', 'useAdditionalOrfStartCodons', 'restrictionEnzymes', 'preferredEnzymes'] as const;
// DataTable stores layout only under its explicit formName, never its row entities.
export const TABLE_PREFERENCE_KEYS = ['cutLocations', 'duplicatesToRemove'] as const;
const jsonKeys = [...TABLE_PREFERENCE_KEYS, 'enzymeGroups', PREFERENCES_KEY, 'tg-additional-ladder'] as const;
export const PORTABLE_KEYS = ['molbench.language', ...jsonKeys] as const;
type Catalog = Parameters<typeof validateEnzymeGroups>[1];
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
function readStoredPreferences(raw: string | null) {
  const value: unknown = JSON.parse(raw || '{}');
  if (object(value) && object(value.editor) && value.editor.panelsShown !== undefined && !isEditorViewPanels(value.editor.panelsShown)) {
    const editor = { ...value.editor }; delete editor.panelsShown;
    return validateApp({ ...value, editor });
  }
  return validateApp(value);
}
export function readBrowserPreferences() { return readStoredPreferences(localStorage.getItem(PREFERENCES_KEY)); }
export function notifyPreferencesChanged() { window.dispatchEvent(new Event(PREFERENCES_EVENT)); }
export function writeEditorPreferences(editor: Record<string, unknown>) {
  const current = readBrowserPreferences();
  const value = Object.fromEntries(Object.entries(editor).filter(([key]) => EDITOR_PREFERENCE_KEYS.some(name => name === key)));
  if (isEditorViewPanels(value.panelsShown)) value.panelsShown = value.panelsShown.map(group => group.map(({ mapLayout: _mapLayout, ...panel }) => panel));
  const rows = Object.fromEntries(['minBasesPerRow', 'maxBasesPerRow'].filter(key => editor[key] !== undefined).map((key): [string, unknown] => [key, editor[key]]));
  try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ ...current, ...rows, editor: value })); }
  catch (cause) { window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: message(cause) })); return; }
  notifyPreferencesChanged();
}
export function subscribeBrowserPreferences(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (event.key === PREFERENCES_KEY || event.key === null)) listener();
  };
  window.addEventListener(PREFERENCES_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(PREFERENCES_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}
type PreferenceValues = ReturnType<typeof validateApp>;
function persistPreferences(value: PreferenceValues) {
  try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value)); }
  catch (cause) {
    const reason = message(cause);
    window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: reason }));
    return reason;
  }
  notifyPreferencesChanged();
  return '';
}

export function applyDisplayPreferences(editorPatch: Record<string, unknown>, display: Pick<PreferenceValues, 'minBasesPerRow' | 'maxBasesPerRow' | 'minimumDisplayedTm'>) {
  const current = readBrowserPreferences();
  return persistPreferences(validateApp({ ...current, ...display, editor: { ...current.editor, ...editorPatch } }));
}
export function useBrowserPreference<Key extends keyof PreferenceValues>(key: Key): [PreferenceValues[Key], (next: PreferenceValues[Key] | ((previous: PreferenceValues[Key]) => PreferenceValues[Key])) => void] {
  const snapshot = useCallback(() => JSON.stringify(readBrowserPreferences()[key]), [key]);
  const raw = useSyncExternalStore(subscribeBrowserPreferences, snapshot);
  const value = useMemo(() => JSON.parse(raw) as PreferenceValues[Key], [raw]);
  const set = useCallback((next: PreferenceValues[Key] | ((previous: PreferenceValues[Key]) => PreferenceValues[Key])) => {
    const current = readBrowserPreferences();
    const value = typeof next === 'function' ? next(current[key]) : next;
    if (JSON.stringify(value) === JSON.stringify(current[key])) return;
    persistPreferences({ ...current, [key]: value });
  }, [key]);
  return [value, set];
}
// Stored keys are internal; users see the setting group they correspond to.
export function preferenceLabel(key: string) {
  let group = 'sequenceView';
  if (key === 'copyOptions') return t('ove:copyOptions');
  if (key === 'molbench.language') group = 'language';
  else if (['minBasesPerRow', 'maxBasesPerRow', 'minimumDisplayedTm'].includes(key)) group = 'sequenceView';
  else if (key === PREFERENCES_KEY || key === 'panelsShown' || Object.hasOwn(preferenceDefaults, key)) group = 'layout';
  else if (TABLE_PREFERENCE_KEYS.some(name => name === key)) group = 'tables';
  else if (key === 'enzymeGroups' || key === 'preferredEnzymes' || key === 'restrictionEnzymes' || key === 'enzymeDisplayFilter' || key.startsWith('enzymeDisplayFilter.')) group = 'enzymes';
  else if (key.includes('Visibility')) group = 'annotations';
  else if (key === 'tg-additional-ladder') group = 'ladder';
  return t('collab:browserPreferences.items.' + group);
}
function parseJson(text: string): unknown {
  try { const value: unknown = JSON.parse(text); return value; }
  catch { throw Object.assign(new Error(t('collab:browserPreferences.invalidFormat')), { code: 'BROWSER_PREFERENCES_INVALID_FORMAT' }); }
}
function invalid(key: string): never { throw Object.assign(new Error(t('collab:browserPreferences.invalidValue', { name: preferenceLabel(key) })), { code: 'BROWSER_PREFERENCES_INVALID_VALUE' }); }
function validateApp(value: unknown, catalog?: Catalog) {
  if (!object(value) || Object.keys(value).some(key => !Object.hasOwn(preferenceDefaults, key))) invalid(PREFERENCES_KEY);
  const p = { ...preferenceDefaults, ...value,
    editor: Object.hasOwn(value, 'editor') ? value.editor : preferenceDefaults.editor,
    bottomInspector: Object.hasOwn(value, 'bottomInspector') ? value.bottomInspector : preferenceDefaults.bottomInspector,
    seenLibraryAnomalies: Object.hasOwn(value, 'seenLibraryAnomalies') ? value.seenLibraryAnomalies : preferenceDefaults.seenLibraryAnomalies };
  if (!Array.isArray(p.seenLibraryAnomalies) || !p.seenLibraryAnomalies.every((key): key is string => typeof key === 'string')) invalid(PREFERENCES_KEY);
  if (!Number.isInteger(p.minBasesPerRow) || p.minBasesPerRow < 40 || p.minBasesPerRow > 2000 || !Number.isInteger(p.maxBasesPerRow) || p.maxBasesPerRow < p.minBasesPerRow || p.maxBasesPerRow > 2000
    || !Number.isFinite(p.minimumDisplayedTm) || p.minimumDisplayedTm < 0 || p.minimumDisplayedTm > 120 || !Number.isFinite(p.filesWidth) || p.filesWidth < 0 || !Number.isFinite(p.contextWidth) || p.contextWidth < 0 || typeof p.filesVisible !== 'boolean'
    || (p.bottomInspector !== null && p.bottomInspector !== 'history' && p.bottomInspector !== 'diagnostics')) invalid(PREFERENCES_KEY);
  if (!object(p.editor) || Object.keys(p.editor).some(key => !EDITOR_PREFERENCE_KEYS.some(name => name === key))) invalid('editor');
  const boolTree = (value: unknown): boolean => typeof value === 'boolean' || (object(value) && Object.values(value).every(boolTree));
  for (const [key, v] of Object.entries(p.editor)) {
    if (key === 'preferredEnzymes') {
      if (!Array.isArray(v) || !v.every(name => typeof name === 'string')) invalid(key);
      if (catalog) validateEnzymeGroups({ preferred: v }, catalog);
    }
    if (key === 'frameTranslations' && !boolTree(v)) invalid(key);
    if (key === 'copyOptions') {
      const keys = Object.keys(defaultMainEditorProps.copyOptions);
      if (!object(v) || Object.keys(v).length !== keys.length || !keys.every(name => typeof v[name] === 'boolean')) invalid(key);
    }
    if (['charWidth', 'labelSize', 'labelLineIntensity', 'minimumOrfSize'].includes(key) && (typeof v !== 'number' || !Number.isFinite(v))) invalid(key);
    if (['findBarInline', 'showGCContent', 'useAdditionalOrfStartCodons'].includes(key) && typeof v !== 'boolean') invalid(key);
  }
  if (p.editor.panelsShown !== undefined && !isEditorViewPanels(p.editor.panelsShown)) invalid('panelsShown');
  const uppercaseSequenceMapFont = p.editor.uppercaseSequenceMapFont, aaColorType = p.editor.aaColorType;
  if (uppercaseSequenceMapFont !== undefined && !['noPreference', 'uppercase', 'lowercase'].some(value => value === uppercaseSequenceMapFont)) invalid('uppercaseSequenceMapFont');
  if (aaColorType !== undefined && !['byHydrophobicity', 'byFamily'].some(value => value === aaColorType)) invalid('aaColorType');
  if (p.editor.restrictionEnzymes) {
    const restriction = p.editor.restrictionEnzymes;
    if (!object(restriction)) invalid('enzymeDisplayFilter');
    const filter = restriction.enzymeDisplayFilter;
    if (!object(filter) || !['all', 'commercial', 'nondegenerate6plus', 'typeIIS', 'group', 'specified'].some(value => value === filter.source)
      || typeof filter.commercialOnly !== 'boolean' || typeof filter.groupName !== 'string' || !object(filter.count) || !object(filter.advanced)) invalid('enzymeDisplayFilter');
    // The catalog is available during file import, not during synchronous local preference reads.
    if (catalog) validateEnzymeGroups({ imported: filter.names }, catalog);
    for (const v of Object.values(filter.count)) if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 0)) invalid('enzymeDisplayFilter.count');
    const advanced = filter.advanced;
    if (!['any', 'known', 'unknown'].some(value => value === advanced.cutKnown) || !['any', 'nondegenerate', 'degenerate'].some(value => value === advanced.degeneracy)
      || !['any', 'blunt', 'fivePrime', 'threePrime', 'mixed', 'unknown'].some(value => value === advanced.endType)) invalid('enzymeDisplayFilter.advanced');
    for (const v of [advanced.minLength, advanced.maxLength]) if (v !== null && (typeof v !== 'number' || !Number.isInteger(v) || v < 0)) invalid('enzymeDisplayFilter.length');
  }
  return { ...p, editor: p.editor, bottomInspector: p.bottomInspector, seenLibraryAnomalies: p.seenLibraryAnomalies };
}
function validateTable(value: unknown, key: string) {
  if (!object(value) || Object.keys(value).some(field => !['fieldOptions', 'columnOrderings', 'resized', 'density', 'userSetPageSize'].includes(field))) invalid(key);
  if (value.fieldOptions !== undefined && (!Array.isArray(value.fieldOptions) || value.fieldOptions.some((field: unknown) => !object(field) || typeof field.path !== 'string' || (field.isHidden !== undefined && typeof field.isHidden !== 'boolean')))) invalid(key);
  if (value.columnOrderings !== undefined && (!Array.isArray(value.columnOrderings) || value.columnOrderings.some((path: unknown) => typeof path !== 'string'))) invalid(key);
  if (value.resized !== undefined && (!Array.isArray(value.resized) || value.resized.some((column: unknown) => !object(column) || typeof column.id !== 'string' || typeof column.value !== 'number' || !Number.isFinite(column.value) || column.value < 0))) invalid(key);
  if (value.density !== undefined && typeof value.density !== 'string') invalid(key);
  if (value.userSetPageSize !== undefined && (typeof value.userSetPageSize !== 'number' || !Number.isInteger(value.userSetPageSize) || value.userSetPageSize < 1)) invalid(key);
}
export function exportBrowserPreferences() {
  return { format: 'MolBenchPreferences', version: 1, preferences: Object.fromEntries(PORTABLE_KEYS.map((key): [string, string | null | undefined] => [key, key === 'molbench.language' ? i18n.resolvedLanguage : localStorage.getItem(key)])) };
}
// Validate the complete file before touching storage or view state.
export function previewBrowserPreferences(text: string, catalog: Catalog) {
  const envelope = parseJson(text);
  if (!object(envelope) || envelope.format !== 'MolBenchPreferences' || envelope.version !== 1 || !object(envelope.preferences)) throw Object.assign(new Error(t('collab:browserPreferences.invalidFormat')), { code: 'BROWSER_PREFERENCES_INVALID_FORMAT' });
  const values = envelope.preferences;
  if (Object.keys(values).length !== PORTABLE_KEYS.length || PORTABLE_KEYS.some(key => !Object.hasOwn(values, key)) || Object.keys(values).some(key => !PORTABLE_KEYS.some(name => name === key))) throw Object.assign(new Error(t('collab:browserPreferences.invalidFormat')), { code: 'BROWSER_PREFERENCES_INVALID_FORMAT' });
  const preferences: Record<string, string | null> = {};
  for (const [key, raw] of Object.entries(values)) {
    if (raw === null) { preferences[key] = null; continue; }
    if (typeof raw !== 'string') invalid(key);
    if (key === 'molbench.language' && !['zh', 'en'].includes(raw)) invalid(key);
    if (jsonKeys.some(name => name === key)) {
      const value = parseJson(raw);
      if (TABLE_PREFERENCE_KEYS.some(name => name === key)) validateTable(value, key);
      else if (key === 'enzymeGroups') validateEnzymeGroups(value, catalog);
      else if (key === PREFERENCES_KEY) validateApp(value, catalog);
      else if (key === 'tg-additional-ladder') {
        if (!Array.isArray(value)) invalid(key);
        value.forEach(validateGelLadder);
      }
    }
    preferences[key] = raw;
  }
  const changes = PORTABLE_KEYS.flatMap((key): string[] => {
    if (key === 'molbench.language') return i18n.resolvedLanguage === preferences[key] ? [] : [key];
    if (key !== PREFERENCES_KEY) return localStorage.getItem(key) === preferences[key] ? [] : [key];
    const before = readBrowserPreferences(), after = readStoredPreferences(preferences[key]);
    const layoutAndRows = (Object.keys(preferenceDefaults) as (keyof PreferenceValues)[])
      .filter(name => name !== 'editor' && !isEqual(before[name], after[name]));
    return [...layoutAndRows, ...EDITOR_PREFERENCE_KEYS.filter(name => !isEqual(before.editor[name], after.editor[name]))];
  });
  return { envelope: { ...envelope, preferences }, changes };
}
export function importBrowserPreferences(preview: ReturnType<typeof previewBrowserPreferences>, catalog: Catalog) {
  const checked = previewBrowserPreferences(JSON.stringify(preview.envelope), catalog);
  const before = Object.fromEntries(PORTABLE_KEYS.map((key): [string, string | null] => [key, localStorage.getItem(key)]));
  const write = (values: Record<string, string | null>) => { for (const [key, raw] of Object.entries(values)) { if (raw === null) localStorage.removeItem(key); else localStorage.setItem(key, raw); } };
  try { write(checked.envelope.preferences); }
  catch (cause) { write(before); throw cause; } // Quota/privacy failure must not leave a partial import.
  window.dispatchEvent(new Event('molbench-enzyme-groups-changed'));
  notifyPreferencesChanged();
  for (const key of PORTABLE_KEYS) window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage, newValue: checked.envelope.preferences[key] }));
  const language = checked.envelope.preferences['molbench.language'];
  if (language) void i18n.changeLanguage(language);
}
