import { freeze } from 'immer';
import { defaultRowDisplay } from '@molbench/core/editor/types';
import type { AnnotationFocus, Camera, DisplaySettings, FindState, EditorPreferencePort, RestoreTicket, ViewIntent, ViewKey, ViewNavigation, ViewSelection, ViewSnapshot } from '@molbench/core/editor/viewTypes';

export const sharedDisplayDefaults = Object.freeze({
  preferredEnzymes: [] as readonly string[],
  labelSize: 8, labelLineIntensity: 0.1, uppercaseSequenceMapFont: 'noPreference', showGCContent: false, aaColorType: defaultRowDisplay.aminoAcidColor,
});
const sharedKeys = new Set(Object.keys(sharedDisplayDefaults));
const defaultKeys = new Set([...sharedKeys, 'panelsShown', 'copyOptions', 'frameTranslations',
  'minimumOrfSize', 'useAdditionalOrfStartCodons', 'restrictionEnzymes', 'charWidth']);
const empty: ViewSnapshot = freeze({ display: {}, panes: {}, fields: {} }, true);
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const immutable = <T>(value: T): T => freeze(structuredClone(value), true);

/** One workspace owns canonical interaction state; renderers receive only snapshots. */
export function createEditorViewState({ defaults = {}, preferences }: {
  defaults?: DisplaySettings; preferences: EditorPreferencePort;
}) {
  let globalDefaults: DisplaySettings = immutable({ ...sharedDisplayDefaults, ...defaults });
  let version = 0, generation = 0, navigationRequest = 0;
  const entries = new Map<ViewKey, { value: ViewSnapshot; generation: number; reading: number; appliedRequestIdByPane: Record<string, number> }>();
  const listeners = new Set<() => void>();
  const consumed = new WeakSet<RestoreTicket>();
  const displays = new Map<ViewKey, { local: DisplaySettings; defaults: DisplaySettings; value: DisplaySettings }>();
  const entry = (key: ViewKey) => {
    let current = entries.get(key);
    if (!current) { current = { value: empty, generation: ++generation, reading: 0, appliedRequestIdByPane: {} }; entries.set(key, current); }
    return current;
  };
  const publish = () => { version += 1; for (const listener of listeners) listener(); };
  const change = (key: ViewKey, next: ViewSnapshot, intent: ViewIntent, preferencePatch: Partial<ViewSnapshot> = {}) => {
    const current = entry(key);
    if (intent === 'user' || intent === 'correction') {
      current.generation = ++generation;
      // Presentation preferences invalidate restoration, but do not supersede a pending Find step.
      if ('selection' in preferencePatch || 'panes' in preferencePatch) current.reading = generation;
    }
    if (equal(current.value, next)) {
      if (intent === 'user') preferences.writeView(key, preferencePatch);
      return;
    }
    current.value = freeze(next, true);
    if (intent === 'user') preferences.writeView(key, preferencePatch);
    publish();
  };
  const clearProjectedLayouts = () => {
    for (const current of entries.values()) {
      if (!Object.hasOwn(current.value.display, 'panelsShown')) continue;
      const display = { ...current.value.display }; delete display.panelsShown;
      current.value = freeze({ ...current.value, display }, true);
    }
  };
  return {
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot: () => version,
    invalidate: publish,
    beginInteraction(key: ViewKey) {
      const current = entry(key); current.reading = current.generation = ++generation;
      if (current.value.fields.navigation) change(key, { ...current.value, fields: { ...current.value.fields, navigation: null } }, 'projection');
    },
    navigate(key: ViewKey, selection: ViewSelection | null, options: Pick<ViewNavigation, 'edge' | 'sourcePaneId' | 'heldSourceViewKind'> = { edge: 'active' }) {
      const owned = entry(key), current = owned.value;
      const navigation: ViewNavigation | null = selection ? immutable({ request: ++navigationRequest, selection, ...options }) : null;
      owned.appliedRequestIdByPane = {};
      change(key, { ...current, fields: { ...current.fields, navigation } }, 'projection');
    },
    pendingNavigation(key: ViewKey, pane: string) {
      const current = entry(key), navigation = current.value.fields.navigation;
      return navigation && current.appliedRequestIdByPane[pane] !== navigation.request ? navigation : null;
    },
    consumeNavigation(key: ViewKey, pane: string, requestId: number) {
      const current = entry(key);
      if (current.value.fields.navigation?.request === requestId) current.appliedRequestIdByPane[pane] = requestId;
    },
    defaults: () => globalDefaults,
    read: (key: ViewKey) => entry(key).value,
    keys: () => [...entries.keys()],
    display(key: ViewKey) {
      const local = entry(key).value.display, previous = displays.get(key);
      if (previous?.local === local && previous.defaults === globalDefaults) return previous.value;
      const value = freeze({ ...globalDefaults, ...local,
        ...Object.fromEntries([...sharedKeys].map(field => [field, globalDefaults[field]])) }, true);
      displays.set(key, { local, defaults: globalDefaults, value });
      return value;
    },
    setDefaults(patch: DisplaySettings, intent: ViewIntent = 'user') {
      const next = { ...(intent === 'restore' ? sharedDisplayDefaults : globalDefaults), ...immutable(patch) };
      if (equal(next, globalDefaults)) return;
      const layoutChanged = !equal(next.panelsShown, globalDefaults.panelsShown);
      globalDefaults = freeze(next, true);
      if (layoutChanged) clearProjectedLayouts();
      if (intent === 'user') preferences.writeDefaults(globalDefaults);
      publish();
    },
    select(key: ViewKey, selection: ViewSelection | null, intent: ViewIntent = 'user') {
      selection = immutable(selection);
      const current = entry(key).value;
      change(key, { ...current, selection, ...(!equal(current.selection, selection) && { focus: null }) }, intent, { selection });
    },
    focus(key: ViewKey, focus: AnnotationFocus | null) {
      change(key, { ...entry(key).value, focus: immutable(focus) }, 'projection');
    },
    camera(key: ViewKey, pane: string, camera: Camera, intent: ViewIntent) {
      const current = entry(key).value;
      camera = immutable(camera);
      change(key, { ...current, panes: { ...current.panes, [pane]: { ...current.panes[pane], ...camera } } }, intent, { panes: { [pane]: camera } });
    },
    fields(key: ViewKey, patch: Readonly<Record<string, unknown>> & { readonly findTool?: FindState }, intent: ViewIntent) {
      const current = entry(key).value;
      const find = patch.findTool;
      if (find) {
        const previous = current.fields.findTool;
        const opened = intent === 'user' && !previous?.isOpen;
        const pending = find.focusInput && (intent === 'user' || previous?.focusInput === true);
        patch = { ...patch, findTool: { ...find, focusInput: find.isOpen && (opened || pending) } };
      }
      patch = immutable(patch);
      const savedFields = find ? { ...patch, findTool: { ...find, focusInput: false } } : patch;
      change(key, { ...current, fields: { ...current.fields, ...patch } }, intent, { fields: savedFields });
    },
    displayChange(key: ViewKey, patch: DisplaySettings, intent: ViewIntent) {
      patch = immutable(patch);
      const localPatch = Object.fromEntries(Object.entries(patch).filter(([field]) => !sharedKeys.has(field) && !(intent === 'user' && field === 'panelsShown')));
      const nextDefaults = intent === 'user' ? { ...globalDefaults,
        ...Object.fromEntries(Object.entries(patch).filter(([field]) => defaultKeys.has(field))) } : globalDefaults;
      const defaultsChanged = !equal(nextDefaults, globalDefaults);
      if (defaultsChanged) {
        const layoutChanged = Object.hasOwn(patch, 'panelsShown') && !equal(nextDefaults.panelsShown, globalDefaults.panelsShown);
        globalDefaults = freeze(nextDefaults, true);
        if (layoutChanged) clearProjectedLayouts();
        preferences.writeDefaults(globalDefaults);
      }
      const before = version, current = entry(key).value;
      const display = { ...current.display, ...localPatch };
      if (intent === 'user' && Object.hasOwn(patch, 'panelsShown')) delete display.panelsShown;
      change(key, { ...current, display }, intent, { display: localPatch });
      if (defaultsChanged && before === version) publish();
    },
    interactionVersion: (key: ViewKey) => entry(key).reading,
    beginRestore(key: ViewKey): RestoreTicket { return Object.freeze({ key, generation: entry(key).generation }); },
    restore(ticket: RestoreTicket, value: Partial<ViewSnapshot>) {
      if (consumed.has(ticket)) return false;
      consumed.add(ticket);
      const current = entry(ticket.key);
      if (current.generation !== ticket.generation) return false;
      value = immutable(value);
      const display = Object.fromEntries(Object.entries(value.display ?? {}).filter(([field]) => !sharedKeys.has(field)));
      const fields = value.fields?.findTool ? { ...value.fields, findTool: { ...value.fields.findTool, focusInput: false } } : value.fields;
      change(ticket.key, { ...current.value, ...value, ...(fields ? { fields } : {}), display: { ...current.value.display, ...display } }, 'restore');
      return true;
    },
    release(key: ViewKey) { entries.delete(key); displays.delete(key); publish(); },
  };
}
export type EditorViewState = ReturnType<typeof createEditorViewState>;
