import { createWorkbenchStore } from './createStore.ts';

import type { compose } from 'redux';

const devtoolsOptions = {
  actionsBlacklist: ['HOVEREDANNOTATIONUPDATE', 'HOVEREDANNOTATIONCLEAR'],
  latency: 1000,
  name: 'openVE',
};
// The external DevTools hook returns Redux's enhancer composer, not a second store API.
declare global {
  interface Window {
    __REDUX_DEVTOOLS_EXTENSION_COMPOSE__?: (options: typeof devtoolsOptions) => typeof compose;
  }
}
const composeEnhancer = window.__REDUX_DEVTOOLS_EXTENSION_COMPOSE__?.(devtoolsOptions);

export default createWorkbenchStore({ composeEnhancer });
