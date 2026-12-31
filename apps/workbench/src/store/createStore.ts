import { legacy_createStore as createStore, combineReducers, applyMiddleware, compose } from 'redux';
import thunk from 'redux-thunk';
import { reducer as form } from 'redux-form';
import type { Store, CombinedState, PreloadedState } from 'redux';
import type { ThunkMiddleware } from 'redux-thunk';
import workbenchView from '@molbench/ui/state/workbenchView';
import { editorViews } from '../editor/controllerPort.ts';

type StoreState = { workbenchView: ReturnType<typeof workbenchView>; form: ReturnType<typeof form> };
type StoreAction = Parameters<typeof workbenchView>[1];
type WorkbenchStore = Store<StoreState, StoreAction>;

/** UI-only state; document content remains session-owned. */
export function createWorkbenchStore({ preloadedState, composeEnhancer = compose }: { preloadedState?: PreloadedState<CombinedState<StoreState>>; composeEnhancer?: typeof compose } = {}): WorkbenchStore {
  const middleware: ThunkMiddleware<StoreState, StoreAction> = thunk;
  const store: WorkbenchStore = createStore<CombinedState<StoreState>, StoreAction, object, object>(
    combineReducers<StoreState, StoreAction>({ workbenchView, form }),
    preloadedState,
    composeEnhancer(applyMiddleware(middleware)),
  );
  editorViews(store);
  return store;
}
