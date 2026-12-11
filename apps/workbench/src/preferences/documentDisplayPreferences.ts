import { PREFERENCES_ERROR_EVENT } from './browserPreferences.ts';
import { sessionStoragePrefix } from '../workspace/sessionContext.ts';
import type { ViewKey, ViewSnapshot } from '@molbench/core/editor/viewTypes';

type DocumentDisplayPreferences = ViewSnapshot['fields'] & {
  readonly annotationView?: ViewSnapshot['display'];
  readonly panes?: ViewSnapshot['panes'];
};
const prefixFor = (stateKey: ViewKey) => sessionStoragePrefix() + 'document-view.' + encodeURIComponent(stateKey) + '/';
const keyFor = (stateKey: ViewKey, viewKey: ViewKey) => prefixFor(stateKey) + encodeURIComponent(viewKey);
const fields = ['projectSection', 'materialId', 'panes', 'graphViewport', 'graphSchemeStatusOpen', 'annotationView'];

// Disposable viewport preferences are not a recovery source for document content.
export function readDocumentDisplayPreferences(stateKey: ViewKey, viewKey: ViewKey): DocumentDisplayPreferences | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(keyFor(stateKey, viewKey)) || 'null');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return Object.fromEntries<unknown>(fields.filter(field => Object.hasOwn(value, field)).map(field => [field, Reflect.get(value, field)]));
  } catch { return null; } // A missing or damaged display preference uses the normal layout.
}
export function writeDocumentDisplayPreferences(stateKey: ViewKey, viewKey: ViewKey, view: DocumentDisplayPreferences) {
  const value = Object.fromEntries<unknown>(fields.filter(field => Reflect.get(view, field) !== undefined).map(field => [field, Reflect.get(view, field)]));
  try { localStorage.setItem(keyFor(stateKey, viewKey), JSON.stringify(value)); }
  catch (cause) { window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined })); }
}
export function readDocumentSelectionPreference(stateKey: ViewKey): ViewSnapshot['selection'] {
  try { return JSON.parse(localStorage.getItem(keyFor(stateKey, 'selection')) || 'null'); }
  catch { return null; } // Selection is disposable viewport state, just like the scene.
}

export function writeDocumentSelectionPreference(stateKey: ViewKey, selection: ViewSnapshot['selection']) {
  try { localStorage.setItem(keyFor(stateKey, 'selection'), JSON.stringify(selection)); }
  catch (cause) { window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined })); }
}

export function removeDocumentDisplayPreferences(stateKey: ViewKey) {
  const prefix = prefixFor(stateKey);
  for (const key of Object.keys(localStorage)) if (key.startsWith(prefix)) localStorage.removeItem(key);
}
export function rebindDocumentDisplayPreferences(previousKey: ViewKey, nextKey: ViewKey) {
  const previousPrefix = prefixFor(previousKey), nextPrefix = prefixFor(nextKey);
  try {
    removeDocumentDisplayPreferences(nextKey);
    for (const key of Object.keys(localStorage)) if (key.startsWith(previousPrefix)) {
      localStorage.setItem(nextPrefix + key.slice(previousPrefix.length), String(localStorage.getItem(key)));
      if (previousKey.startsWith('document:')) localStorage.removeItem(key);
    }
  } catch (cause) { window.dispatchEvent(new CustomEvent(PREFERENCES_ERROR_EVENT, { detail: cause !== null && typeof cause === 'object' && 'message' in cause ? cause.message : undefined })); }
}
