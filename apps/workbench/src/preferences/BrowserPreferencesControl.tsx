import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import React from 'react';
import { LocalFilePicker } from '@molbench/ui/components';
import { Alert, Button, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import SequenceDisplaySettings from '@molbench/ui/components/settings/SequenceDisplaySettings';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import { MAIN_CHAR_WIDTH } from '@molbench/ui/editor/row/mainRowMetrics';
import LanguageSelector from '../workspace/LanguageSelector.tsx';
import LoadingState from '@molbench/ui/components/LoadingState';
import { useBrowserPreference } from './browserPreferences.ts';
import { useTranslation } from '@molbench/i18n';
import { pickSaveFile, writeFile, downloadFile } from '@molbench/utils/browserFileAccess';
import { useEnzymeCatalog } from "@molbench/ui/providers/EnzymeCatalogContext";
import { exportBrowserPreferences, previewBrowserPreferences, importBrowserPreferences, preferenceLabel } from './browserPreferences.ts';

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function BrowserPreferencesPanel() {
  const { t } = useTranslation('collab');
  const catalogState = useEnzymeCatalog();
  const { catalog, phase, retry } = catalogState;
  const catalogError = 'error' in catalogState ? catalogState.error : undefined;
  const catalogReason = catalogError && typeof catalogError === 'object' && 'message' in catalogError && typeof catalogError.message === 'string' ? catalogError.message : undefined;
  const [pending, setPending] = React.useState<ReturnType<typeof previewBrowserPreferences> | null>(null), [error, setError] = React.useState(''), [done, setDone] = React.useState(false);
  const prepare = async (file: File | undefined) => {
    setError(''); setDone(false); setPending(null);
    if (!file) return;
    try { setPending(previewBrowserPreferences(await file.text(), catalog.byName)); }
    catch (cause) { setError(errorMessage(cause)); }
  };
  const savePreferences = async () => {
    setError(''); setDone(false);
    try {
      const result = await pickSaveFile({ suggestedName: 'molbench-settings.json' });
      if (result.status === 'cancelled') return;
      const value = exportBrowserPreferences();
      if (result.handle) await writeFile(result.handle, JSON.stringify(value, null, 2));
      else downloadFile(JSON.stringify(value, null, 2), 'molbench-settings.json', { type: 'application/json' });
    } catch (cause) { setError(t('ui:fileExport.failed', { reason: errorMessage(cause) })); }
  };
  const confirm = () => {
    if (!pending) return;
    try { importBrowserPreferences(pending, catalog.byName); setPending(null); setDone(true); setError(''); }
    catch (cause) { setPending(null); setError(errorMessage(cause)); }
  };
  return <Stack spacing={2} data-testid="browser-preferences-panel">
    <Typography>{t('browserPreferences.scope')}</Typography>
    <Typography variant="body2">{t('browserPreferences.excluded')}</Typography>
    <Stack direction="row" spacing={1}>
      <Button onClick={savePreferences}>{t('browserPreferences.export')}</Button>
      <LocalFilePicker label={t('browserPreferences.import')} disabled={phase !== 'ready'} accept=".json,application/json"
        inputProps={{ 'data-testid': 'browser-preferences-file' }} onFiles={files => prepare(files[0])} />
    </Stack>
    {phase === 'loading' && <LoadingState label={t('browserPreferences.needCatalog')} />}
    {phase === 'error' && <Alert severity="error" action={<Button onClick={retry}>{t('ui:retry')}</Button>}>{t('browserPreferences.catalogFailed', { reason: catalogReason })}</Alert>}
    {error && <Alert severity="error">{error}</Alert>}
    {done && <Alert severity="success">{t('browserPreferences.restored')}</Alert>}
    <WorkbenchDialog open={!!pending} onClose={() => setPending(null)} hideCloseButton closeOnBackdrop title={t('browserPreferences.confirmTitle')}
      actions={<><Button onClick={() => setPending(null)}>{t('documentSessions.cancel')}</Button><Button variant="contained" onClick={confirm}>{t('browserPreferences.confirm')}</Button></>}>
        <Typography>{t('browserPreferences.confirmDescription')}</Typography>
        <ul>{[...new Set(pending?.changes.map(preferenceLabel))].map(label => <li key={label}>{label}</li>)}</ul>
        {pending?.changes.length === 0 && <Typography>{t('browserPreferences.noChanges')}</Typography>}
    </WorkbenchDialog>
  </Stack>;
}
export default function BrowserPreferencesControl() {
  const { t } = useTranslation('collab');
  const owner = useWorkbenchView().getDocumentViewState();
  const subscribe = React.useCallback((listener: () => void) => owner?.subscribe(listener) ?? (() => {}), [owner]);
  const readCharWidth = React.useCallback(() => {
    const width = owner?.read('display').charWidth;
    return typeof width === 'number' ? width : MAIN_CHAR_WIDTH;
  }, [owner]);
  const charWidth = React.useSyncExternalStore(subscribe, readCharWidth, readCharWidth);
  const [open, setOpen] = React.useState(false);
  const [minBasesPerRow, setMinBasesPerRow] = useBrowserPreference('minBasesPerRow');
  const [maxBasesPerRow, setMaxBasesPerRow] = useBrowserPreference('maxBasesPerRow');
  const [minimumDisplayedTm, setMinimumDisplayedTm] = useBrowserPreference('minimumDisplayedTm');
  return <><Tooltip title={t('browserPreferences.title')}><IconButton aria-label={t('browserPreferences.title')} onClick={() => setOpen(true)}><SettingsOutlined fontSize="small" /></IconButton></Tooltip>
    <WorkbenchDialog open={open} onClose={() => setOpen(false)} hideCloseButton closeOnBackdrop title={t('browserPreferences.title')}
      actions={<Button onClick={() => setOpen(false)}>{t('shared.close')}</Button>}>
      <Stack spacing={2}>
        <Stack direction="row" alignItems="center" spacing={2}><Typography>{t('common:language')}</Typography><LanguageSelector /></Stack>
        <SequenceDisplaySettings display={{ minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, minimumDisplayedTm, setMinimumDisplayedTm, charWidth }} />
        <BrowserPreferencesPanel />
      </Stack>
    </WorkbenchDialog></>;
}
