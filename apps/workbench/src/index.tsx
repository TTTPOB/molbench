import '@molbench/i18n';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import store from './store/index.ts';
import { businessError } from '@molbench/protocol/errors';
import App from './App';

const container = document.getElementById('root');
if (!container) throw businessError('WORKBENCH_UNINITIALIZED');
const root = createRoot(container);

root.render(
  <Provider store={store}>
    <App />
  </Provider>
);
