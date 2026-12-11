import defaultMainEditorProps from '@molbench/ui/config/defaultMainEditorProps';
import { MAIN_CHAR_WIDTH } from '@molbench/ui/editor/row/mainRowMetrics';
import { annotationViewDefaults } from '@molbench/core/editor/viewTypes';
import type { DisplaySettings, ViewIntent, ViewKey, ViewSelection, ViewSnapshot } from '@molbench/core/editor/viewTypes';
import { defaultEnzymeDisplayFilter } from '@molbench/utils/enzymeDisplayFilter';
import { createEditorViewState } from './viewState.ts';
import { projectViewPatch } from './viewPatch.ts';
import { readBrowserPreferences, writeEditorPreferences } from '../preferences/browserPreferences.ts';
import { readDocumentDisplayPreferences, readDocumentSelectionPreference, writeDocumentDisplayPreferences, writeDocumentSelectionPreference } from '../preferences/documentDisplayPreferences.ts';

interface Binding { key: ViewKey; stateKey?: string; subkey: string }
export const editorDisplayDefaults = {
  ...annotationViewDefaults,
  annotationVisibility: { ...annotationViewDefaults.annotationVisibility, ...defaultMainEditorProps.annotationVisibility },
  frameTranslations: { 1: false, 2: false, 3: false, '-1': false, '-2': false, '-3': false },
  minimumOrfSize: 300, useAdditionalOrfStartCodons: false,
  copyOptions: defaultMainEditorProps.copyOptions, panelsShown: defaultMainEditorProps.panelsShown,
  restrictionEnzymes: { enzymeDisplayFilter: defaultEnzymeDisplayFilter }, charWidth: MAIN_CHAR_WIDTH,
};
const registry = new WeakMap<object, ReturnType<typeof installEditorViews>>();
const mergePanes = (previous: ViewSnapshot['panes'] = {}, patch: ViewSnapshot['panes'] = {}): ViewSnapshot['panes'] => ({
  ...previous, ...Object.fromEntries(Object.entries(patch).map(([pane, camera]) => [pane, { ...previous[pane], ...camera }]))
});

function installEditorViews() {
  const bindings = new Map<string, Binding>();
  const preferenceBindings = new Map<string, { stateKey: string; subkey: string }>();
  const pendingPreferences = new Map<string, Partial<ViewSnapshot>>();
  let selectionSink: ((value: ViewSelection | null) => void) | undefined;
  let notifying = false;
  const writeViewPreference = (key: string, value: Partial<ViewSnapshot>) => {
      const binding = preferenceBindings.get(key);
      if (!binding) {
        const previous = pendingPreferences.get(key);
        pendingPreferences.set(key, { ...previous, ...value,
          panes: mergePanes(previous?.panes, value.panes), fields: { ...previous?.fields, ...value.fields }, display: { ...previous?.display, ...value.display } });
        return;
      }
      pendingPreferences.delete(key);
      if (key.includes('::material:') && value.selection !== undefined) writeDocumentSelectionPreference(binding.stateKey, value.selection);
      const saved = readDocumentDisplayPreferences(binding.stateKey, binding.subkey) ?? {};
      writeDocumentDisplayPreferences(binding.stateKey, binding.subkey, { ...saved,
        ...value.fields, ...(key.includes('::material:') && value.display ? { annotationView: { ...saved.annotationView, ...value.display } } : {}),
        ...(value.panes ? { panes: mergePanes(saved.panes, value.panes) } : {}),
      });
  };
  const saved = readBrowserPreferences();
  const state = createEditorViewState({ defaults: { ...editorDisplayDefaults, ...saved.editor, minBasesPerRow: saved.minBasesPerRow, maxBasesPerRow: saved.maxBasesPerRow }, preferences: {
    writeDefaults: value => writeEditorPreferences(value), writeView: writeViewPreference,
  } });
  const bindingOf = (name: string): Binding => bindings.get(name) ?? { key: 'editor:' + name, subkey: 'root' };
  const select = (name: string, selection: ViewSelection | null, intent: ViewIntent = 'user') => {
    state.select(bindingOf(name).key, selection, intent);
    if (name === 'mainEditor' && !notifying) { notifying = true; try { selectionSink?.(selection); } finally { notifying = false; } }
  };
  const displayChange = (name: string, patch: DisplaySettings, intent: ViewIntent) => {
    const key = bindingOf(name).key;
    state.displayChange(key, projectViewPatch(state.display(key), patch), intent);
  };
  return {
    state, select, displayChange,
    persist(key: string, stateKey: string, subkey: string) {
      preferenceBindings.set(key, { stateKey, subkey });
      const pending = pendingPreferences.get(key);
      if (pending) writeViewPreference(key, pending);
    },
    snapshot(key: string) {
      const value = state.read(key), position = value.panes.sequence;
      return { ...value.fields, selection: value.selection, focus: value.focus, annotationView: value.display,
        ...(position ? { sequenceViewport: { sequenceId: value.selection?.sequenceId, anchor: { bp: position.base, viewportY: position.viewportY }, inline: { column: position.inlineColumn, offset: position.inlineOffset } } } : {}) };
    },
    retarget(oldKey: string, nextKey: string, oldId: number | string, nextId: number | string) {
      const binding = preferenceBindings.get(oldKey);
      if (!binding) return;
      const subkey = 'material:' + String(nextId);
      preferenceBindings.set(nextKey, { stateKey: binding.stateKey, subkey });
      const saved = readDocumentDisplayPreferences(binding.stateKey, binding.subkey);
      if (saved) writeDocumentDisplayPreferences(binding.stateKey, subkey, saved);
      const selection = readDocumentSelectionPreference(binding.stateKey);
      if (selection?.sequenceId === oldId) writeDocumentSelectionPreference(binding.stateKey, { ...selection, sequenceId: nextId });
    },
    releaseScope(scope: string) {
      for (const key of state.keys()) if (key.startsWith(scope + '::')) { state.release(key); preferenceBindings.delete(key); pendingPreferences.delete(key); }
      for (const [name, binding] of bindings) if (binding.key.startsWith(scope + '::')) { bindings.delete(name); }
    },
    bind(name: string, key: string, stateKey?: string, subkey = 'root') {
      const previous = bindings.get(name), changed = previous?.key !== key;
      if (changed && previous) { state.focus(previous.key, null); }
      bindings.set(name, { key, stateKey, subkey });
      if (changed) { state.navigate(key, null); state.invalidate(); }
    },
    key(name: string) { return bindingOf(name).key; },
    bound(name: string) { return bindings.has(name); },
    selectionListener(listener: (value: ViewSelection | null) => void) { selectionSink = listener; return () => { if (selectionSink === listener) selectionSink = undefined; }; },
  };
}
/** Redux remains application UI state; its identity only scopes this independent S0 owner. */
export function editorViews(store: object) {
  let value = registry.get(store);
  if (!value) { value = installEditorViews(); registry.set(store, value); }
  return value;
}
