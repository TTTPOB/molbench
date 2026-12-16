import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import React from 'react';
import { LocalFilePicker } from '@molbench/ui/components';
import { Alert, Button, Checkbox, FormControlLabel, Divider, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import SettingsOutlined from '@mui/icons-material/SettingsOutlined';
import useSequenceDisplaySettings from '@molbench/ui/components/settings/SequenceDisplaySettings';
import { CharacterSpacing, LetterCase, AminoAcidColor, LabelIntensity, LabelSize } from '@molbench/ui/editor/controls/DisplayFields';
import { editorDisplayDefaults } from '../editor/controllerPort.ts';
import { sharedDisplayDefaults } from '../editor/viewState.ts';
import type { EDITOR_PREFERENCE_KEYS, PORTABLE_KEYS, preferenceDefaults } from './browserPreferences.ts';
import LanguageSelector from '../workspace/LanguageSelector.tsx';
import LoadingState from '@molbench/ui/components/LoadingState';
import { applyDisplayPreferences, useBrowserPreference } from './browserPreferences.ts';
import { useTranslation } from '@molbench/i18n';
import { pickSaveFile, writeFile, downloadFile } from '@molbench/utils/browserFileAccess';
import { useEnzymeCatalog } from "@molbench/ui/providers/EnzymeCatalogContext";
import { exportBrowserPreferences, previewBrowserPreferences, importBrowserPreferences, preferenceLabel } from './browserPreferences.ts';

const errorMessage = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function BrowserPreferencesPanel({ headingRef }: { headingRef?: React.Ref<HTMLHeadingElement> }) {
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
  return <Stack spacing={1} data-testid="browser-preferences-panel">
    <Typography ref={headingRef} tabIndex={-1} variant="subtitle2" component="h3">{t('browserPreferences.backupTitle')}</Typography>
    <Typography variant="body2" color="text.secondary">{t('browserPreferences.scope')} {t('browserPreferences.excluded')}</Typography>
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="flex-start">
      <Button onClick={savePreferences}>{t('browserPreferences.export')}</Button>
      <Stack spacing={0.5}>
        <Typography variant="subtitle2">{t('browserPreferences.import')}</Typography>
        <LocalFilePicker label={t('browserPreferences.import')} disabled={phase !== 'ready'} accept=".json,application/json"
          inputProps={{ 'data-testid': 'browser-preferences-file' }} onFiles={files => prepare(files[0])} />
      </Stack>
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
  const [open, setOpen] = React.useState(false);
  return <><Tooltip disableFocusListener title={t('browserPreferences.title')}><IconButton aria-label={t('browserPreferences.title')} onClick={() => setOpen(true)}><SettingsOutlined fontSize="small" /></IconButton></Tooltip>
    {open && <PreferencesDialog onClose={() => setOpen(false)} />}</>;
}

type Destination = React.ReactElement | 'memory' | 'unused' | { [key: string]: Destination };
type Routes<T> = { [K in keyof T]-?: T[K] extends readonly unknown[] ? React.ReactElement : T[K] extends object ? Routes<T[K]> : React.ReactElement };

// Several preferences may share a single form or destination.
function uniqueFields(routes: Destination) {
  const fields = new Map<React.ReactElement, string>();
  const visit = (route: Destination, key: string) => {
    if (typeof route === 'string') return;
    if (React.isValidElement(route)) fields.set(route, key);
    else for (const [name, field] of Object.entries(route)) visit(field, key + name);
  };
  visit(routes, '');
  return [...fields].map(([field, key]) => <React.Fragment key={key}>{field}</React.Fragment>);
}

function PreferencesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('collab');
  const [minBasesPerRow] = useBrowserPreference('minBasesPerRow');
  const [maxBasesPerRow] = useBrowserPreference('maxBasesPerRow');
  const [minimumDisplayedTm] = useBrowserPreference('minimumDisplayedTm');
  const [editor] = useBrowserPreference('editor');
  const saved = React.useMemo(() => {
    const defaults = { ...sharedDisplayDefaults, ...editorDisplayDefaults };
    const copy = editor.copyOptions;
    return {
      charWidth: typeof editor.charWidth === 'number' ? editor.charWidth : defaults.charWidth,
      labelSize: typeof editor.labelSize === 'number' ? editor.labelSize : defaults.labelSize,
      labelLineIntensity: typeof editor.labelLineIntensity === 'number' ? editor.labelLineIntensity : defaults.labelLineIntensity,
      aaColorType: editor.aaColorType === 'byFamily' || editor.aaColorType === 'byHydrophobicity' ? editor.aaColorType : defaults.aaColorType,
      uppercaseSequenceMapFont: editor.uppercaseSequenceMapFont ?? defaults.uppercaseSequenceMapFont,
      copyOptions: copy && typeof copy === 'object' ? copy as Record<string, boolean> : defaults.copyOptions,
    } as const;
  }, [editor]);
  const backup = React.useRef<HTMLHeadingElement>(null);
  const [saveError, setSaveError] = React.useState('');
  const [draft, setDraft] = React.useState(saved);
  React.useEffect(() => setDraft(saved), [saved]);
  const patch = Object.fromEntries(Object.entries(draft).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(saved[key as keyof typeof saved])));
  const { fields, action, changed } = useSequenceDisplaySettings({ minBasesPerRow, maxBasesPerRow, minimumDisplayedTm,
    charWidth: saved.charWidth, editorChanged: Object.keys(patch).length > 0, onApply: display => setSaveError(applyDisplayPreferences(patch, display)) });
  const language = <Stack direction="row" alignItems="center" spacing={2} flexWrap="wrap" useFlexGap>
    <Typography variant="subtitle2">{t('common:language')}</Typography><LanguageSelector />
    <Typography variant="body2" color="text.secondary">{t('browserPreferences.immediate')}</Typography>
  </Stack>;
  const pair = (left: React.ReactElement, right: React.ReactElement) => <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>{left}{right}</Stack>;
  const letters = pair(
    <LetterCase value={draft.uppercaseSequenceMapFont === 'uppercase' ? 'upper' : draft.uppercaseSequenceMapFont === 'lowercase' ? 'lower' : 'raw'}
      onChange={value => setDraft({ ...draft, uppercaseSequenceMapFont: value === 'upper' ? 'uppercase' : value === 'lower' ? 'lowercase' : 'noPreference' })} />,
    <AminoAcidColor value={draft.aaColorType} onChange={aaColorType => setDraft({ ...draft, aaColorType })} />);
  const labels = pair(<LabelSize value={draft.labelSize} onChange={labelSize => setDraft({ ...draft, labelSize })} />,
    <LabelIntensity value={draft.labelLineIntensity} onChange={labelLineIntensity => setDraft({ ...draft, labelLineIntensity })} />);
  type CopyKey = keyof typeof editorDisplayDefaults.copyOptions;
  const copyChoice = (key: CopyKey, parent?: CopyKey) => <FormControlLabel label={t('ove:annotationTypes.' + key)}
    control={<Checkbox size="small" checked={!!draft.copyOptions[key]} disabled={!!parent && !draft.copyOptions[parent]}
      onChange={(_, checked) => setDraft({ ...draft, copyOptions: { ...draft.copyOptions, [key]: checked } })} />} />;
  const choices = {
    features: copyChoice('features'), partialFeatures: copyChoice('partialFeatures', 'features'),
    parts: copyChoice('parts'), partialParts: copyChoice('partialParts', 'parts'),
  } satisfies Record<CopyKey, React.ReactElement>;
  const copy = <Stack>
    <Typography variant="subtitle2" component="h3">{t('ove:copyOptions')}</Typography>
    <Stack direction="row" flexWrap="wrap">{Object.entries(choices).map(([key, choice]) => <React.Fragment key={key}>{choice}</React.Fragment>)}</Stack>
  </Stack>;
  const guide = (key: string) => <Typography variant="body2" color="text.secondary">{t('browserPreferences.' + key)}</Typography>;
  const otherSettings = <Stack spacing={1}>
    <Typography variant="subtitle2" component="h3">{t('browserPreferences.elsewhere')}</Typography>
    <Typography variant="body2" color="text.secondary">{t('browserPreferences.projectPath', { settings: t('ui:navigationScope.settings') })}</Typography>
    {guide('panelsPath')}{guide('translationPath')}{guide('enzymesPath')}{guide('ladderPath')}
  </Stack>;
  const filter = {
    source: otherSettings, commercialOnly: otherSettings, groupName: otherSettings, names: otherSettings,
    count: { min: otherSettings, max: otherSettings },
    advanced: { cutKnown: otherSettings, minLength: otherSettings, maxLength: otherSettings, degeneracy: otherSettings, endType: otherSettings },
  } satisfies Routes<typeof editorDisplayDefaults.restrictionEnzymes.enzymeDisplayFilter>;
  const editorRoutes = {
    charWidth: <CharacterSpacing value={draft.charWidth} onChange={charWidth => setDraft({ ...draft, charWidth })} />,
    uppercaseSequenceMapFont: letters, aaColorType: letters, labelSize: labels, labelLineIntensity: labels,
    copyOptions: copy, panelsShown: otherSettings,
    frameTranslations: { 1: otherSettings, 2: otherSettings, 3: otherSettings, '-1': otherSettings, '-2': otherSettings, '-3': otherSettings } satisfies Routes<typeof editorDisplayDefaults.frameTranslations>,
    minimumOrfSize: otherSettings, useAdditionalOrfStartCodons: otherSettings,
    restrictionEnzymes: { enzymeDisplayFilter: filter } satisfies Routes<typeof editorDisplayDefaults.restrictionEnzymes>, preferredEnzymes: otherSettings,
    findBarInline: 'unused', showGCContent: 'unused',
  } satisfies Record<typeof EDITOR_PREFERENCE_KEYS[number], Destination>;
  const rows = <Stack spacing={1.5}>{guide('defaultsScope')}{fields}</Stack>;
  const app = {
    minBasesPerRow: rows, maxBasesPerRow: rows, minimumDisplayedTm: rows, editor: editorRoutes,
    filesWidth: 'memory', filesVisible: 'memory', contextWidth: 'memory', bottomInspector: 'memory', seenLibraryAnomalies: 'memory',
  } satisfies Record<keyof typeof preferenceDefaults, Destination>;
  const routes = {
    'molbench.language': language, 'molbench.preferences': app, enzymeGroups: otherSettings, 'tg-additional-ladder': otherSettings,
    cutLocations: 'memory', duplicatesToRemove: 'memory',
  } satisfies Record<typeof PORTABLE_KEYS[number], Destination>;
  return <WorkbenchDialog maxWidth="md" PaperProps={{ sx: { maxWidth: 720 } }} onClose={onClose} hideCloseButton closeOnBackdrop title={t('browserPreferences.title')}
    actions={<Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} alignItems="center" justifyContent="flex-end" sx={{ width: '100%' }}>
      {changed && saveError && <Alert severity="error" sx={{ width: '100%', maxHeight: '25vh', overflow: 'auto', overflowWrap: 'anywhere' }}>{t('browserPreferences.applyFailed', { reason: saveError })}</Alert>}
      {!changed && <Button sx={{ mr: 'auto' }} onClick={() => { backup.current?.focus(); backup.current?.scrollIntoView({ block: 'start' }); }}>{t('browserPreferences.backupTitle')}</Button>}
      {changed && <Typography role="status" variant="body2" sx={{ flex: '1 1 180px' }}>{t('ui:displayPending')}</Typography>}
      <Stack direction="row" spacing={1}>
        <Button onClick={onClose}>{t('shared.close')}</Button>{action}
      </Stack>
    </Stack>}>
    <Stack spacing={2} divider={<Divider />}>
      <Stack spacing={1.5}>{uniqueFields(routes)}</Stack>
      <BrowserPreferencesPanel headingRef={backup} />
    </Stack>
  </WorkbenchDialog>;
}
