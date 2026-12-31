import { useDraftWriteFeedback } from '../history/useDraftWriteFeedback.ts';
import { dna } from '@molbench/utils/sequenceValidation';
import { t, useTranslation } from '@molbench/i18n';
import { errorDisplayMessage } from '@molbench/i18n';
import { isHistoryDecisionCancelled } from '../session/historyDecision.ts';
import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import LoadingState from '@molbench/ui/components/LoadingState';
import SequenceEndStateSummary from './SequenceEndStateSummary.tsx';
import SequenceEndDuplexView from './SequenceEndDuplexView.tsx';
import { displayPhosphorylation, validateEndDisplay } from '@molbench/utils/sequenceEndDisplay';

import type { createDocumentRuntime } from '../session/createRuntime.ts';
type Runtime = ReturnType<typeof createDocumentRuntime>;
type Inspected = Awaited<ReturnType<Runtime['inspectTerminalState']>>;
type Preview = Awaited<ReturnType<Runtime['previewTerminalEdit']>>;
type Value = Inspected | Preview;
type Duplex = Extract<ReturnType<typeof validateEndDisplay>, { duplex: unknown }>['duplex'];
type Chemistry = NonNullable<Value['sequence']['endChemistry']>;
type CheckedSequence = Value['sequence'] & { endChemistry: Chemistry };
type CheckedValue = Value & { duplex: Duplex; sequence: CheckedSequence };
type CheckedPreview = Preview & { duplex: Duplex; sequence: CheckedSequence };
function hasChemistry<Input extends Value>(value: Input): value is Input & { sequence: Input['sequence'] & { endChemistry: Chemistry } } {
  return value.sequence.endChemistry !== undefined;
}
type Side = NonNullable<React.ComponentProps<typeof SequenceEndDuplexView>['side']>;
type Strand = NonNullable<React.ComponentProps<typeof SequenceEndDuplexView>['strand']>;
type Props = { sequenceId?: Parameters<Runtime['inspectTerminalState']>[0]['sequenceId']; name?: string;
  sourceBasis?: unknown; busy?: boolean; readOnly?: boolean; draftActive?: boolean; draftVersion?: number;
  onConfirmDraft?: () => unknown; onCancelDraft?: () => unknown; onInspect?: Runtime['inspectTerminalState'];
  onPreview?: Runtime['previewTerminalEdit']; onApply?: Runtime['applyTerminalEdit']; onClose?: () => void; };
class GeometryFailure extends Error {
  readonly geometry: Value;
  constructor(geometry: Value) { super(); this.geometry = geometry; }
}
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
const readGeometry = (value: Value | null | undefined) => validateEndDisplay(value?.duplex, displayPhosphorylation(value?.sequence?.endChemistry));

/** Dedicated context-slot UI. All physical edits and shared-draft events are owned by callbacks. */
export default function SequenceEndEditorPanel({ sequenceId, name, sourceBasis, busy = false, readOnly = false,
  draftActive = false, draftVersion, onConfirmDraft, onCancelDraft, onInspect, onPreview, onApply, onClose }: Props) {
  useTranslation('collab');
  const feedback = useDraftWriteFeedback(draftVersion);
  const removeFieldId = React.useId();
  const [source, setSource] = React.useState<CheckedValue | null>(null);
  const [preview, setPreview] = React.useState<CheckedPreview | null>(null);
  const [pending, setPending] = React.useState('');
  const [error, setError] = React.useState<unknown>('');
  const [mode, setMode] = React.useState<'geometry' | 'chemistry'>('geometry');
  const [side, setSide] = React.useState<Side>('left');
  const [strand, setStrand] = React.useState<Strand>('watson');
  const [remove, setRemove] = React.useState('0');
  const [insert, setInsert] = React.useState('');
  const [chemistry, setChemistry] = React.useState<Chemistry | null>(null);
  const [chemistryMenuOpen, setChemistryMenuOpen] = React.useState(false);
  const generation = React.useRef(0);
  const callbacks = React.useRef({ onInspect, onPreview, onApply });
  callbacks.current = { onInspect, onPreview, onApply };
  const basisKey = JSON.stringify(sourceBasis ?? null);

  React.useEffect(() => {
    const token = ++generation.current;
    setSource(null); setPreview(null); setChemistry(null); setError('');
    setRemove('0'); setInsert(''); setPending('inspect');
    Promise.resolve().then(() => {
      if (sequenceId == null || !callbacks.current.onInspect) throw Object.assign(new Error(), { translationKey: 'collab:sequenceEndEditor.missingTarget' });
      return callbacks.current.onInspect({ sequenceId });
    }).then(value => {
      if (token !== generation.current) return;
      const checked = readGeometry(value);
      if ('error' in checked || !hasChemistry(value)) throw new GeometryFailure(value);
      setSource({ ...value, duplex: checked.duplex }); setChemistry(value.sequence.endChemistry);
    }).catch(reason => { if (token === generation.current) setError(reason); })
      .finally(() => { if (token === generation.current) setPending(''); });
    // This is an invalidation counter, not a DOM ref whose value needs restoring.
    const requestGeneration = generation;
    return () => { ++requestGeneration.current; };
  }, [sequenceId, basisKey]);

  const change = <Changed,>(setter: React.Dispatch<React.SetStateAction<Changed>>, value: Changed) => {
    feedback.clear(); ++generation.current;
    setter(value); setPreview(null); setError(''); setPending('');
  };
  const locked = busy || readOnly || pending === 'inspect' || pending === 'apply' || pending === 'resolve' || !source;
  const selectedFivePrime = (side === 'left') === (strand === 'watson');
  let inputError = '';
  if (source && mode === 'geometry') {
    if (!/^\d+$/.test(remove) || !Number.isSafeInteger(Number(remove)) || Number(remove) >= source.duplex[strand].length) {
      inputError = t('collab:sequenceEndEditor.invalidRemoval');
    } else if (!dna.test(insert)) inputError = t('collab:business.INVALID_DNA_SEQUENCE');
  }
  const chemistryChanged = source && chemistry && (chemistry.watson5Prime !== source.sequence.endChemistry.watson5Prime
    || chemistry.crick5Prime !== source.sequence.endChemistry.crick5Prime);
  const changed = mode === 'geometry' ? Number(remove) > 0 || insert.length > 0 || chemistryChanged : chemistryChanged;

  const chemistryOnly = mode === 'chemistry' || (Number(remove) === 0 && insert.length === 0);
  const writeDraft = async (value: CheckedPreview, token: number) => {
    if (!callbacks.current.onApply) throw Object.assign(new Error(), { translationKey: 'collab:sequenceEndEditor.missingTarget' });
    const result = await callbacks.current.onApply(value);
    feedback.accept(result);
    if (token !== generation.current) return;
    setSource(value); setChemistry(value.sequence.endChemistry); setPreview(null); setRemove('0'); setInsert('');
  };
  const compute = async (applyImmediately = false) => {
    if (locked || pending || inputError || !changed || sequenceId == null || !chemistry || !callbacks.current.onPreview) return;
    const token = ++generation.current;
    setPending(applyImmediately ? 'apply' : 'preview'); setPreview(null); setError('');
    try {
      const operation = { sequenceId, endChemistry: chemistry,
        ...(!chemistryOnly ? { side, strand, remove: Number(remove), insert } : {}) };
      const value = await callbacks.current.onPreview(operation);
      if (token !== generation.current) return;
      const checked = readGeometry(value);
      if ('error' in checked || !hasChemistry(value)) throw new GeometryFailure(value);
      if (!value.edit || !value.sequenceData) throw Object.assign(new Error(), { translationKey: 'collab:sequenceEndEditor.missingPreview' });
      const accepted = { ...value, duplex: checked.duplex };
      if (applyImmediately) await writeDraft(accepted, token);
      else setPreview(accepted);
    } catch (reason) { if (token === generation.current && !isHistoryDecisionCancelled(reason)) setError(reason); }
    finally { if (token === generation.current) setPending(''); }
  };
  const apply = async () => {
    if (!preview || locked || pending) return;
    const token = ++generation.current;
    setPending('apply'); setError('');
    try {
      await writeDraft(preview, token);
    } catch (reason) {
      if (token === generation.current && !isHistoryDecisionCancelled(reason)) { setError(reason); setPreview(null); }
    } finally { if (token === generation.current) setPending(''); }
  };

  const resolveDraft = async (callback: (() => unknown) | undefined) => {
    if (!callback) return;
    feedback.clear(); setPending('resolve'); setError('');
    try { await callback(); }
    catch (reason) { if (!isHistoryDecisionCancelled(reason)) setError(reason); }
    finally { setPending(''); }
  };

  const errorLabel = () => {
    if (error instanceof GeometryFailure) { const checked = readGeometry(error.geometry); return 'error' in checked ? checked.error : undefined; }
    if (isRecord(error) && typeof error.translationKey === 'string') return t(error.translationKey);
    return errorDisplayMessage(error);
  };
  return <ToolPanel data-testid="sequence-end-editor" title={t('collab:sequenceEndEditor.title', { v1: name || `#${sequenceId}` })} aria-label={t('collab:sequenceEndEditor.label')} onClose={pending === 'apply' || pending === 'resolve' ? undefined : onClose}
    actions={<><Button variant={draftActive ? 'text' : 'contained'} onClick={chemistryOnly ? () => compute(true) : apply} disabled={locked || Boolean(pending) || Boolean(inputError) || (chemistryOnly ? !changed || !onPreview : !preview) || !onApply}>{t('collab:sequenceEndEditor.apply')}</Button>
      {draftActive && <><Button variant="contained" disabled={busy || Boolean(pending) || !onConfirmDraft} onClick={() => resolveDraft(onConfirmDraft)}>{t('collab:sequenceEndEditor.confirm')}</Button><Button color="error" disabled={busy || Boolean(pending) || !onCancelDraft} onClick={() => resolveDraft(onCancelDraft)}>{t('collab:sequenceEndEditor.discard')}</Button></>}</>}>
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{t('collab:sequenceEndEditor.chemistryHint')}</Typography>
      {readOnly && <Alert severity="info">{t('collab:sequenceEndEditor.readOnly')}</Alert>}
      {pending === 'inspect' && <LoadingState label={t('collab:sequenceEndEditor.inspecting')} />}
      {!!error && <Alert severity="error">{errorLabel()}</Alert>}
      {draftActive && feedback.current && <Typography role="status" data-testid="draft-tool-success" variant="body2" sx={{ my: 1 }}>{t('collab:sequenceEndEditor.applied')}</Typography>}
      {(preview ?? source)?.warnings.map((warning, index) => <Alert key={index} severity="warning">{errorDisplayMessage(warning)}</Alert>)}
      {source && chemistry && <>
        <SequenceEndDuplexView {...source} endChemistry={source.sequence.endChemistry} side={side} strand={strand} disabled={locked}
          onSelect={target => {
            if (target.side === side && target.strand === strand) return;
            change(setSide, target.side); setStrand(target.strand);
          }} />
        <SequenceEndStateSummary {...source} phosphorylation={displayPhosphorylation(source.sequence.endChemistry)} side={side} strand={strand} />
        <Stack gap={1} sx={{ mt: 1.5 }}>
          <TextField sx={{ width: '22rem', maxWidth: '100%' }} select size="small" label={t('collab:sequenceEndEditor.operation')} value={mode} disabled={locked}
            onChange={event => { const value = event.target.value; if (value === 'geometry' || value === 'chemistry') change(setMode, value); }}>
            <MenuItem value="geometry">{t('collab:sequenceEndEditor.geometry')}</MenuItem><MenuItem value="chemistry">{t('collab:sequenceEndEditor.chemistry')}</MenuItem>
          </TextField>
          {mode === 'geometry' && <>
            <Stack direction="row" gap={1} flexWrap="wrap">
              <TextField sx={{ width: '14rem', maxWidth: '100%' }} select size="small" label={t('collab:sequenceEndEditor.physicalEnd')} value={side} disabled={locked}
                onChange={event => { const value = event.target.value; if (value === 'left' || value === 'right') change(setSide, value); }}><MenuItem value="left">{t('collab:sequenceEndEditor.leftEnd')}</MenuItem><MenuItem value="right">{t('collab:sequenceEndEditor.rightEnd')}</MenuItem></TextField>
              <TextField sx={{ width: '14rem', maxWidth: '100%' }} select size="small" label={t('collab:sequenceEndEditor.strand')} value={strand} disabled={locked}
                onChange={event => { const value = event.target.value; if (value === 'watson' || value === 'crick') change(setStrand, value); }}><MenuItem value="watson">{t('collab:sequenceEndEditor.upperStrand')}</MenuItem><MenuItem value="crick">{t('collab:sequenceEndEditor.lowerStrand')}</MenuItem></TextField>
            </Stack>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{t('collab:sequenceEndEditor.editing', { v1: side === 'left' ? t('collab:shared.left') : t('collab:shared.right'), v2: t(strand === 'watson' ? 'collab:sequenceEndEditor.upperStrand' : 'collab:sequenceEndEditor.lowerStrand'), v3: selectedFivePrime ? t('collab:sequenceEndEditor.fivePrime') : t('collab:sequenceEndEditor.threePrime') })}</Typography>
            <Stack spacing={.5}>
              <Typography component="label" variant="body2" htmlFor={removeFieldId}>{t('collab:sequenceEndEditor.remove')}</Typography>
              <TextField id={removeFieldId} sx={{ width: '10rem', maxWidth: '100%', '& input': { textAlign: 'right' } }} size="small" value={remove} disabled={locked} inputProps={{ inputMode: 'numeric' }} onChange={event => change(setRemove, event.target.value)} />
            </Stack>
            <TextField size="small" label={t('collab:sequenceEndEditor.insert')} value={insert} disabled={locked} multiline minRows={2} sx={{ '& textarea': { fontFamily: 'monospace' } }} onChange={event => change(setInsert, event.target.value)} />
            <Typography variant="body2" color="text.secondary">{t('collab:sequenceEndEditor.insertHint')}</Typography>
          </>}
          {([['watson5Prime', t('collab:sequenceEndEditor.watsonState')], ['crick5Prime', t('collab:sequenceEndEditor.crickState')]] satisfies [keyof Chemistry, string][]).map(([field, label]) => <Tooltip key={field} title={chemistryMenuOpen ? '' : t(field === 'watson5Prime' ? 'collab:sequenceEndEditor.upperStrandHint' : 'collab:sequenceEndEditor.lowerStrandHint')}><TextField sx={{ width: '22rem', maxWidth: '100%' }} select size="small" label={label} value={chemistry[field]} disabled={locked}
            SelectProps={{ onOpen: () => setChemistryMenuOpen(true), onClose: () => setChemistryMenuOpen(false) }}
            onChange={event => change<Chemistry | null>(setChemistry, { ...chemistry, [field]: event.target.value })}>
            <MenuItem value="P">{t('collab:shared.phosphate')}</MenuItem><MenuItem value="OH">{t('collab:shared.hydroxyl')}</MenuItem><MenuItem value="unknown">{t('collab:shared.unknown')}</MenuItem>
          </TextField></Tooltip>)}
          {inputError && <Alert severity="warning">{inputError}</Alert>}
          {!chemistryOnly && <Button sx={{ alignSelf: 'flex-start' }} onClick={() => compute()} disabled={locked || Boolean(pending) || Boolean(inputError) || !changed || !onPreview}>{t('collab:sequenceEndEditor.preview')}</Button>}
          {(pending === 'preview' || pending === 'apply') && <LoadingState label={t('collab:sequenceEndEditor.calculating')} />}
          {preview && <>
            <SequenceEndDuplexView {...preview} endChemistry={preview.sequence.endChemistry} title={t('collab:sequenceEndEditor.previewDuplex')} side={side} strand={strand} />
            <SequenceEndStateSummary {...preview} phosphorylation={displayPhosphorylation(preview.sequence.endChemistry)} title={t('collab:sequenceEndEditor.previewEnds')} side={side} strand={strand} />
          </>}
        </Stack>
      </>}
    </Box>
  </ToolPanel>;
}
