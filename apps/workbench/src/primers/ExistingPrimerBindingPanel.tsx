import { useProjectSelector } from '@molbench/ui/components/WorkbenchViewContext';
import { useDraftWriteFeedback } from '../history/useDraftWriteFeedback.ts';
import useLatestCallback from '@molbench/ui/hooks/useLatestCallback';
import { t, useTranslation } from '@molbench/i18n';
import { businessErrorData } from '@molbench/protocol/errors';
import { PRIMER_BINDING_DEFAULTS } from '@molbench/protocol/primerBindingDefaults';
import { errorDisplayMessage, algorithmErrorDetail } from '@molbench/i18n';
import React from 'react';
import type { PrimerTools } from '@molbench/ui/components/WorkbenchViewContext';
import { Alert, Button, Checkbox, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import LoadingState from '@molbench/ui/components/LoadingState';
import PrimerBindingPreview from '@molbench/ui/components/primers/PrimerBindingPreview';
import ThermodynamicSource from '@molbench/ui/components/primers/primer_details/ThermodynamicSource';
import type { searchPrimerBindings } from '@molbench/core/primerBindingSearch';
import type { installEdits } from '../session/edits.ts';
import type { installProjection } from '../session/projection.ts';
import type { ValidatedProject } from '@molbench/core/document/projectModel';
type Edits = ReturnType<typeof installEdits>;
type SearchResult = Awaited<ReturnType<Edits['searchPrimerBindings']>>;
type Props = {
  primer?: Pick<ValidatedProject['strategy']['primers'][number], 'id' | 'name' | 'sequence'>;
  sequenceId: Parameters<Edits['attachExistingPrimer']>[0]['sequenceId'];
  sequenceData?: ReturnType<ReturnType<typeof installProjection>['selectedData']>; busy?: boolean; draftActive?: boolean; draftVersion?: number;
  onConfirmDraft?: () => unknown; onCancelDraft?: () => unknown;
  onSearch?: (request: Parameters<Edits['searchPrimerBindings']>[0] & Pick<Parameters<typeof searchPrimerBindings>[0], 'settings'>) => ReturnType<Edits['searchPrimerBindings']>; onAttachExistingPrimer?: Edits['attachExistingPrimer'];
  onInspect?: ReturnType<PrimerTools['getInspectPrimerBinding']>; onClearQuery?: PrimerTools['clearPrimerQuery']; onClose?: () => void;
};

const defaults = { primer_dna_conc: 50, primer_salt_monovalent: 50, primer_salt_divalent: 1.5, primer_dntp_conc: .6 };
const isSettingKey = (key: string): key is keyof typeof defaults => Object.hasOwn(defaults, key);
const settingKeys = Object.keys(defaults).filter(isSettingKey);
const labels = () => ({ primer_dna_conc: t('collab:existingPrimerBinding.primerConcentration'), primer_salt_monovalent: t('collab:existingPrimerBinding.monovalentSalt'), primer_salt_divalent: t('collab:existingPrimerBinding.divalentSalt'), primer_dntp_conc: t('collab:existingPrimerBinding.dntpConcentration') });
export default function ExistingPrimerBindingPanel({ primer, sequenceId, sequenceData, busy = false, draftActive = false, draftVersion, onConfirmDraft, onCancelDraft, onSearch, onAttachExistingPrimer, onInspect, onClearQuery, onClose }: Props) {
  useTranslation('collab');
  const feedback = useDraftWriteFeedback(draftVersion);
  const common = useProjectSelector(cloning => cloning.globalPrimerSettings);
  const commonSettings = () => Object.fromEntries(settingKeys.flatMap(key => {
    const value = common?.[key];
    return value === undefined ? [] : [[key, value] satisfies [typeof key, typeof value]];
  }));
  const [options, setOptions] = React.useState<{ minimum3PrimeMatch: number | string; minimum5PrimeMatch: number | string | null; minTm: number | string; allowIsolatedMismatch: boolean }>(() => ({ ...PRIMER_BINDING_DEFAULTS }));
  const [settings, setSettings] = React.useState<{ [Key in keyof typeof defaults]: number | string }>(() => ({ ...defaults, ...commonSettings() }));
  const [result, setResult] = React.useState<{ basis: string; value: SearchResult } | null>(null);
  const [error, setError] = React.useState<ReturnType<typeof businessErrorData> | string>('');
  const [searchFailed, setSearchFailed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const basis = JSON.stringify([sequenceId, sequenceData?.sequence, !!sequenceData?.circular,
    sequenceData?.overhang_crick_3prime ?? 0, sequenceData?.overhang_watson_3prime ?? 0,
    primer?.id, primer?.sequence, options, settings]);
  const request = React.useRef(0);
  const currentBasis = React.useRef(basis);
  currentBasis.current = basis;
  const valid = Number.isInteger(Number(options.minimum3PrimeMatch)) && Number(options.minimum3PrimeMatch) > 0
    && (options.minimum5PrimeMatch === null || (Number.isInteger(Number(options.minimum5PrimeMatch)) && Number(options.minimum5PrimeMatch) > 0))
    && options.minTm !== '' && Number.isFinite(Number(options.minTm))
    && Object.entries(settings).every(([key, value]) => value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0 && (key !== 'primer_dna_conc' || Number(value) > 0));
  const validResult = result?.basis === basis ? result.value : null;
  const attachable = validResult?.status === 'hits' && validResult.candidates.some(candidate => candidate.renderable);
  const commonKey = JSON.stringify(common);
  const previousCommon = React.useRef(commonKey);
  const refreshCommon = useLatestCallback(() => {
    if (previousCommon.current === commonKey) return;
    previousCommon.current = commonKey;
    setSettings(current => ({ ...current, ...commonSettings() }));
  });
  React.useLayoutEffect(() => refreshCommon(), [commonKey, refreshCommon]);
  const startSearch = useLatestCallback(() => {
    feedback.clear();
    onClearQuery?.();
    const id = ++request.current;
    setResult(null); setError(''); setSearchFailed(false);
    if (!valid || !primer || !sequenceData || !onSearch) return;
    const timer = setTimeout(async () => {
      try {
        const value = await onSearch({ sequenceId, primer: primer.sequence, ...options,
          minimum3PrimeMatch: Number(options.minimum3PrimeMatch), minimum5PrimeMatch: options.minimum5PrimeMatch === null ? null : Number(options.minimum5PrimeMatch), minTm: Number(options.minTm), settings: Object.fromEntries(Object.entries(settings).map(([key, value]) => ([key, Number(value)] satisfies [string, number]))) });
        if (id === request.current && currentBasis.current === basis) setResult({ basis, value });
      } catch (cause) { if (id === request.current && currentBasis.current === basis) { setError(businessErrorData(cause)); setSearchFailed(true); } }
    }, 300);
    return () => { clearTimeout(timer); request.current += 1; };
  });
  React.useEffect(() => startSearch(), [basis, retry, onSearch, startSearch]);
  const attach = async () => {
    if (!attachable || currentBasis.current !== basis || !validResult || !primer || !sequenceData || !onAttachExistingPrimer) return;
    feedback.clear(); setSaving(true); setError(''); setSearchFailed(false);
    try {
      const result = await onAttachExistingPrimer({ sequenceId, primerId: primer.id, bindingSearch: validResult, expectedSequenceData: structuredClone(sequenceData) });
      if (draftActive) feedback.accept(result);
    } catch (cause) { setError(businessErrorData(cause)); }
    finally { setSaving(false); }
  };
  const resolveDraft = async (callback: (() => unknown) | undefined) => {
    if (!callback) return;
    feedback.clear(); setSaving(true); setError(''); setSearchFailed(false);
    try { await callback(); }
    catch (cause) { setError(businessErrorData(cause)); }
    finally { setSaving(false); }
  };
  const recheck = () => { request.current += 1; setResult(null); setError(''); setRetry(value => value + 1); };
  const disabled = busy || saving;
  return <ToolPanel data-testid="existing-primer-binding-editor" title={t('collab:existingPrimerBinding.title', { v1: primer?.name, v2: primer?.id })} onClose={onClose} aria-label={t('collab:existingPrimerBinding.label')}
    actions={<><Button variant={draftActive ? 'text' : 'contained'} disabled={disabled || !attachable || !onAttachExistingPrimer} onClick={attach}>{t('collab:existingPrimerBinding.attachAll')}</Button>
      {draftActive && <><Button variant="contained" disabled={disabled || !onConfirmDraft} onClick={() => resolveDraft(onConfirmDraft)}>{t('collab:existingPrimerBinding.confirm')}</Button><Button color="error" disabled={disabled || !onCancelDraft} onClick={() => resolveDraft(onCancelDraft)}>{t('collab:existingPrimerBinding.discard')}</Button></>}</>}>
    {draftActive && feedback.current && <Typography role="status" data-testid="draft-tool-success" variant="body2" sx={{ mb: 1 }}>{t('collab:existingPrimerBinding.added')}</Typography>}
    <Typography variant="body2">{t('collab:existingPrimerBinding.templateHint', { v1: sequenceData?.name || sequenceId })}</Typography>
    <Typography sx={{ fontFamily: 'monospace', fontSize: 13, overflowWrap: 'anywhere', my: 1 }}>5′ {primer?.sequence} 3′</Typography>
    <TextField size="small" type="number" label={t('collab:existingPrimerBinding.minimumTm')} value={options.minTm} onChange={event => setOptions(current => ({ ...current, minTm: event.target.value }))} disabled={disabled} />
    <details style={{ margin: '8px 0' }}><summary>{t('collab:existingPrimerBinding.parameters')}</summary><Stack gap={1} sx={{ pt: 1 }}>
      <TextField size="small" type="number" label={t('collab:existingPrimerBinding.seed3')} value={options.minimum3PrimeMatch} disabled={disabled} onChange={event => setOptions(current => ({ ...current, minimum3PrimeMatch: event.target.value }))} />
      <FormControlLabel label={t('collab:existingPrimerBinding.allowMismatch')} control={<Checkbox checked={options.allowIsolatedMismatch} disabled={disabled} onChange={event => setOptions(current => ({ ...current, allowIsolatedMismatch: event.target.checked }))} />} />
      <FormControlLabel label={t('collab:existingPrimerBinding.seed5Enabled')} control={<Checkbox checked={options.minimum5PrimeMatch !== null} disabled={disabled} onChange={event => setOptions(current => ({ ...current, minimum5PrimeMatch: event.target.checked ? 15 : null }))} />} />
      {options.minimum5PrimeMatch !== null && <TextField size="small" type="number" label={t('collab:existingPrimerBinding.seed5')} value={options.minimum5PrimeMatch} disabled={disabled} onChange={event => setOptions(current => ({ ...current, minimum5PrimeMatch: event.target.value }))} />}
      {settingKeys.map(key => <TextField key={key} size="small" type="number" label={labels()[key]} value={settings[key]} disabled={disabled} onChange={event => setSettings(current => ({ ...current, [key]: event.target.value }))} />)}
    </Stack></details>
    {!onSearch && <Alert severity="warning">{t('collab:existingPrimerBinding.disconnected')}</Alert>}
    {!valid && <Alert severity="warning">{t('collab:existingPrimerBinding.invalidParameters')}</Alert>}
    {valid && onSearch && !validResult && !error && <LoadingState label={t('collab:existingPrimerBinding.updating')} />}
    {validResult && <ThermodynamicSource value={validResult.candidates?.[0]?.thermodynamics || validResult.algorithm} label={t('collab:existingPrimerBinding.calculationSource')} />}
    {validResult?.status === 'hits' && sequenceData && primer && <div style={{ height: 330, minWidth: 0 }}><PrimerBindingPreview result={validResult} sequenceData={sequenceData} primer={primer.sequence} name={primer.name} primerKey={`primer:${primer.id}`} onInspect={(candidate, query) => onInspect?.({ sequenceId, ...(candidate.templateLocation === undefined ? {} : { templateLocation: candidate.templateLocation }), query })} /></div>}
    {validResult && validResult.status !== 'hits' && <Alert severity="warning">{validResult.status === 'nohit' ? t('collab:existingPrimerBinding.noHits') : t('collab:existingPrimerBinding.unsupported')}{validResult.reason_details || validResult.reason ? ` ${algorithmErrorDetail(validResult.reason_details || validResult.reason)}` : ''}</Alert>}
    {error && <Alert severity="error">{errorDisplayMessage(error)}{searchFailed && <Button size="small" disabled={disabled || !valid || !onSearch} onClick={recheck}>{t('collab:existingPrimerBinding.recheck')}</Button>}</Alert>}
  </ToolPanel>;
}
