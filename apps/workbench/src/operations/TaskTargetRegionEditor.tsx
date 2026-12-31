import React from 'react';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { contiguousSpan, toDisplay } from '@molbench/protocol/coordinates';
import { businessError } from '@molbench/protocol/errors';
import { dna } from '@molbench/utils/sequenceValidation';
import type { TaskDraft } from '@molbench/core/document/taskDraft';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import { useEditorSourceView, useProjectView, useTaskDraftActions } from '@molbench/ui/components/WorkbenchViewContext';
import { SequenceDirectionField } from '@molbench/ui/components/form/DirectionField';
import { useEditorSelection } from '@molbench/ui/editor/useEditorSelection';
import ButtonWithDisabledReason from '@molbench/ui/components/form/ButtonWithDisabledReason';
import { useTemplateSelectionReason } from '@molbench/ui/components/sources/useTemplateSelectionReason';
import type { TaskPrimerDesign } from '@molbench/core/operations/operationTask';

export function taskPrimerDesignDefaults(task: TaskDraft, sequenceId: number, molecule: { sequence: string; circular?: boolean | null }): TaskPrimerDesign {
  const selection = task.parameters.selection as ViewSelection | undefined;
  const context = { length: molecule.sequence.length, circular: !!molecule.circular };
  if (selection?.sequenceId === sequenceId && selection.location) {
    const span = contiguousSpan(selection.location, context);
    if (!span) throw businessError('INVALID_REQUEST', {}, { field: 'selection.location' });
    return { span, strand: selection.location.parts[0]?.strand === -1 ? -1 : 1 };
  }
  return { span: { start: 0, end: context.length }, strand: 1 };
}

interface Props {
  sequenceId: number;
  design: TaskPrimerDesign;
  onChange: (design: TaskPrimerDesign) => Promise<unknown>;
}

/** Display coordinates use the same canonical conversion as the existing primer form. */
export default function TaskTargetRegionEditor({ sequenceId, design: confirmedDesign, onChange }: Props) {
  const { t } = useTranslation('ui');
  const { getConfirmedSequenceData } = useProjectView();
  const { openTaskTemplate } = useTaskDraftActions();
  const { getCurrentEditorSource } = useEditorSourceView();
  const fieldId = React.useId();
  const [design, setDesign] = React.useState(confirmedDesign);
  const pending = React.useRef(0);
  const authoritative = React.useRef(confirmedDesign);
  authoritative.current = confirmedDesign;
  React.useEffect(() => { if (!pending.current) setDesign(confirmedDesign); }, [confirmedDesign]);
  const publish = (next: TaskPrimerDesign) => {
    const { result: _result, ...input } = next;
    setDesign(input); pending.current += 1;
    void onChange(input).catch(cause => { setDesign(authoritative.current); setError(errorDisplayMessage(cause)); }).finally(() => { pending.current -= 1; });
  };
  const molecule = getConfirmedSequenceData(sequenceId);
  const [error, setError] = React.useState('');
  const [selecting, setSelecting] = React.useState(false);
  const returnTo = React.useRef<number | undefined>(undefined);
  const finishSelection = async (use: boolean) => {
    if (use && selectedSpan) publish({ ...design, span: selectedSpan });
    setSelecting(false);
    if (returnTo.current !== undefined) await openTaskTemplate(returnTo.current);
  };
  const selectedSpan = useEditorSelection(selection => selection?.sequenceId === sequenceId && selection.location?.parts.length === 1 ? selection.location.parts[0].span : undefined);
  const selectionReason = useTemplateSelectionReason(sequenceId, true);
  if (!molecule) return null;
  const context = { length: molecule.sequence.length, circular: !!molecule.circular };
  const display = toDisplay(design.span, context);
  return <Stack spacing={1.5}>
    {design.result && <Stack spacing={1} aria-label={t('collab:selectionOperationContext.designedPair')}>
      <Typography variant="subtitle2">{t('collab:selectionOperationContext.designedPair')}</Typography>
      {design.result.primers.map((primer, index) => <TextField key={index} label={t(index === 0 ? 'forward_primer' : 'reverse_primer')}
        size="small" multiline minRows={2} value={primer.sequence ?? ''} InputProps={{ readOnly: true }} sx={{ '& textarea': { fontFamily: 'monospace' } }} />)}
    </Stack>}
    <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      {(['start', 'end'] as const).map(edge => <Stack key={edge} spacing={.5} sx={{ width: '10rem', maxWidth: '100%' }}>
        <Typography component="label" variant="body2" htmlFor={`${fieldId}-${edge}`}>{t(edge === 'start' ? 'template_roi_start' : 'template_roi_end', { number: 1 })}</Typography>
        <TextField id={`${fieldId}-${edge}`} size="small" type="number" value={display[edge]} InputProps={{ readOnly: true }} sx={{ '& input': { textAlign: 'right' } }} />
      </Stack>)}
    </Stack>
    {error && <Alert severity="error">{error}</Alert>}
    {selecting ? <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
      <ButtonWithDisabledReason variant="text" disabledReason={selectionReason} onClick={() => { void finishSelection(true).catch(cause => setError(errorDisplayMessage(cause))); }}>{t('use_selection_in_template_diagram')}</ButtonWithDisabledReason>
      <Button onClick={() => { void finishSelection(false).catch(cause => setError(errorDisplayMessage(cause))); }}>{t('ui:cancel')}</Button>
    </Stack> : <Button sx={{ alignSelf: 'flex-start' }} onClick={() => {
      returnTo.current = getCurrentEditorSource()?.sequenceId;
      void openTaskTemplate(sequenceId).then(() => setSelecting(true)).catch(cause => setError(errorDisplayMessage(cause)));
    }}>{t('view_template_and_select_roi')}</Button>}
    <SequenceDirectionField label={t('template_direction', { number: 1 })} value={design.strand ?? 1} onChange={strand => publish({ ...design, strand })} />
    {[0, 1].map(index => {
      const value = design.spacers?.[index] ?? '';
      const invalid = !dna.test(value);
      return <TextField key={index} size="small" multiline minRows={2} sx={{ '& textarea': { fontFamily: 'monospace' } }} label={t(index === 0 ? 'collab:taskOperation.leftTail' : 'collab:taskOperation.rightTail')} value={value}
        error={invalid} helperText={invalid ? t('collab:business.INVALID_DNA_SEQUENCE') : t('collab:taskOperation.tailHint')}
        onChange={event => publish({ ...design, spacers: [0, 1].map(slot => slot === index ? event.target.value.replace(/\s/g, '').toUpperCase() : design.spacers?.[slot] ?? '') })} />;
    })}
    <Stack spacing={.5}>
      <Typography component="label" variant="body2" htmlFor={`${fieldId}-tm`}>{t('target_annealing_tm_c')}</Typography>
      <TextField id={`${fieldId}-tm`} sx={{ width: '9rem', maxWidth: '100%', '& input': { textAlign: 'right' } }} size="small" type="number" value={design.options?.target_tm ?? 60} onChange={event => publish({ ...design, options: { ...design.options, target_tm: Number(event.target.value) } })} />
    </Stack>
  </Stack>;
}
