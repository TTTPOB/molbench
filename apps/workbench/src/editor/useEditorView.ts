import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useStore } from 'react-redux';
import { editorViews } from './controllerPort.ts';
import type { Camera, ViewIntent, ViewSelection } from '@molbench/core/editor/viewTypes';

/** Canonical consumers observe their scoped S0 owner, never an editor drawing projection. */
export function useCanonicalEditorView(editorName: string) {
  const store = useStore(), views = editorViews(store);
  const read = useCallback(() => views.state.read(views.key(editorName)), [views, editorName]);
  const snapshot = useSyncExternalStore(views.state.subscribe, read, read), key = views.key(editorName);
  const select = useCallback((value: ViewSelection | null, intent: ViewIntent = 'user') => views.select(editorName, value, intent), [views, editorName]);
  const camera = useCallback((pane: string, value: Camera, intent: ViewIntent = 'user') => views.state.camera(views.key(editorName), pane, value, intent), [views, editorName]);
  const interactionVersion = views.state.interactionVersion(key);
  return useMemo(() => ({ snapshot, select, camera, key, interactionVersion }), [snapshot, select, camera, key, interactionVersion]);
}

type RowDensity = typeof import('../preferences/browserPreferences.ts').preferenceDefaults['minBasesPerRow'] | undefined;
export function useEditorPreference(key: 'minBasesPerRow' | 'maxBasesPerRow'): readonly [RowDensity, (next: RowDensity | ((value: RowDensity) => RowDensity)) => void];
export function useEditorPreference(key: string): readonly [unknown, (next: unknown | ((value: unknown) => unknown)) => void];
export function useEditorPreference(key: string): unknown {
  const store = useStore(), views = editorViews(store);
  const read = useCallback(() => views.state.defaults()[key], [views, key]);
  const value = useSyncExternalStore(views.state.subscribe, read, read);
  const set = useCallback((next: unknown | ((value: unknown) => unknown)) => {
    const current = views.state.defaults()[key];
    const value: unknown = typeof next === 'function' ? next(current) : next;
    views.state.setDefaults({ [key]: value }, 'user');
  }, [key, views]);
  return [value, set];
}
