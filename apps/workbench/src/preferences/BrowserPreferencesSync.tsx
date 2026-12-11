import React from 'react';
import { useStore } from 'react-redux';
import { Alert } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { editorDisplayDefaults, editorViews } from '../editor/controllerPort.ts';
import { PREFERENCES_ERROR_EVENT, PREFERENCES_EVENT, readBrowserPreferences } from './browserPreferences.ts';

declare global {
  interface WindowEventMap {
    [PREFERENCES_ERROR_EVENT]: CustomEvent<string>;
  }
}

// Loading settings paints defaults; only explicit user commands use the owner's write port.
export default function BrowserPreferencesSync() {
  const { t } = useTranslation('collab');
  const store = useStore();
  const [error, setError] = React.useState('');
  React.useEffect(() => {
    const apply = () => {
      const settings = readBrowserPreferences();
      editorViews(store).state.setDefaults({ ...editorDisplayDefaults, ...settings.editor, minBasesPerRow: settings.minBasesPerRow, maxBasesPerRow: settings.maxBasesPerRow }, 'restore');
      setError('');
    };
    const failed = (event: WindowEventMap[typeof PREFERENCES_ERROR_EVENT]) => setError(event.detail);
    apply();
    window.addEventListener(PREFERENCES_EVENT, apply);
    window.addEventListener(PREFERENCES_ERROR_EVENT, failed);
    return () => { window.removeEventListener(PREFERENCES_EVENT, apply); window.removeEventListener(PREFERENCES_ERROR_EVENT, failed); };
  }, [store]);
  return error ? <Alert severity="error">{t('browserPreferences.saveFailed', { reason: error })}</Alert> : null;
}
