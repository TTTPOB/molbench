import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { fromDisplay, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import { EBIC_PRIMER_DEFAULTS, type EbicPrimerSettingKey } from '@molbench/protocol/ebicPrimerDefaults';
import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import ButtonWithDisabledReason from '../form/ButtonWithDisabledReason';
import { useTemplateSelectionReason } from './useTemplateSelectionReason';
import { Alert, Button, Stack, TextField, Typography } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { ebicTaskTemplate, primerTaskCommand } from './primerTaskRequest';

type Template = ReturnType<typeof ebicTaskTemplate>;
type Selection = ReturnType<ReturnType<typeof useWorkbenchView>['getEditorSelection']>;
type SelectedLocation = NonNullable<NonNullable<Selection>['location']>;
type TaskState = { cloning: Pick<ProjectSnapshotData, 'sources' | 'sequences'> };

function InsertSelectionButton({ sequenceId, pending, onUse }: { sequenceId: number; pending: boolean; onUse(selection: NonNullable<Selection>): void }) {
  const { t } = useTranslation('ui');
  const { getEditorSelection } = useWorkbenchView();
  const reason = useTemplateSelectionReason(sequenceId, false, true);
  return <ButtonWithDisabledReason disabled={pending} disabledReason={reason} onClick={() => {
    const selection = getEditorSelection();
    if (selection && selection.sequenceId === sequenceId && (selection.location?.parts.length || selection.boundary != null)) onUse(selection);
  }}>{t('ui:ebic_use_selection_in_template_diagram')}</ButtonWithDisabledReason>;
}

// Default interior ROI kept as 1-based display values: a full padding_left window before the
// site plus padding_right after it, so the backend sees start >= padding_left (0-based) and
// never rejects a short default. Short templates fall back to a middle interior window.
function defaultRoi(item: Template) {
  return item.length > 2000
    ? { start: 1001, end: item.length - 1000 }
    : { start: Math.floor(item.length / 4) + 1, end: item.length - Math.floor(item.length / 4) };
}

export default function EBICPrimerDesign({ templateId }: { templateId: number }) {
  const { t } = useTranslation('ui');
  const { designTaskPrimers, openTaskTemplate } = useWorkbenchView();
  const strategy = useSelector(({ cloning }: TaskState) => ({ sources: cloning.sources, sequences: cloning.sequences }), shallowEqual);
  const [maxInside, setMaxInside] = useTaskParameter<number | string>('ebic_max_inside', 50);
  const [maxOutside, setMaxOutside] = useTaskParameter<number | string>('ebic_max_outside', 20);
  const [targetTm, setTargetTm] = useTaskParameter<number | string>('ebic_target_tm', 61);
  const [targetTmTolerance, setTargetTmTolerance] = useTaskParameter<number | string>('ebic_target_tm_tolerance', 3);
  const [paddingLeft, setPaddingLeft] = useTaskParameter<number | string>('ebic_padding_left', 1000);
  const [paddingRight, setPaddingRight] = useTaskParameter<number | string>('ebic_padding_right', 1000);
  const [settingOverrides, setSettingOverrides] = React.useState<Partial<Record<EbicPrimerSettingKey, number>>>({});
  const [error, setError] = React.useState('');
  const [selectionError, setSelectionError] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [roiInputs, setRoiInputs] = React.useState<{ start: number | string; end: number | string } | null>(null);
  const [selectedLocation, setSelectedLocation] = React.useState<SelectedLocation | null>(null);

  React.useEffect(() => {
    setRoiInputs(null);
    setSelectedLocation(null);
    setSelectionError('');
    setError('');
  }, [templateId]);

  const { sources, sequences } = strategy;
  const context = React.useMemo<{ template?: Template; error?: string }>(() => {
    try { return { template: ebicTaskTemplate({ sources, sequences }, templateId) }; }
    catch (cause) { return { error: errorDisplayMessage(cause) }; }
  }, [sources, sequences, templateId]);
  const template = context.template;

  const roiDisplay = (item: Template): { start: number | string; end: number | string } => {
    if (roiInputs) return roiInputs;
    const span = selectedLocation?.parts.length === 1 ? selectedLocation.parts[0].span : undefined;
    if (span) return toDisplay(span, item);
    return defaultRoi(item);
  };

  const handleUseSelection = (selection: NonNullable<Selection>, item: Template) => {
    const location = selection.location;
    const part = location?.parts.length === 1 ? location.parts[0] : undefined;
    if (!location || !part?.span || part.boundary != null || part.span.start >= part.span.end || part.span.end > item.length) {
      setSelectedLocation(null);
      setSelectionError(t('ui:ebic_invalid_roi_selection'));
      return;
    }
    setSelectionError('');
    setSelectedLocation(location);
    setRoiInputs(null);
  };

  const generate = async (item: Template) => {
    if (selectionError) return;
    setError(''); setPending(true);
    try {
      const handler = designTaskPrimers;
      if (!handler) throw new Error(t('ui:generate_candidates_within_the_collaboration_workbench'));
      const selectedSpan = selectedLocation?.parts.length === 1 ? selectedLocation.parts[0].span : undefined;
      const roi = roiInputs ?? defaultRoi(item);
      const span = selectedSpan
        ? validateSpan(selectedSpan, item)
        : validateSpan(fromDisplay({ start: Number(roi.start), end: Number(roi.end) }, item), item);
      const hasOverrides = Object.keys(settingOverrides).length > 0;
      await handler(primerTaskCommand({
        templates: [{ ...item, span, location: undefined }],
        method: 'ebic',
        maxInside, maxOutside, targetTm, targetTmTolerance, paddingLeft, paddingRight,
        ...(hasOverrides ? { ebicSettings: settingOverrides as Record<string, unknown> } : {}),
      }));
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setPending(false); }
  };

  const editRoi = (item: Template, field: 'start' | 'end', value: string) => {
    setSelectedLocation(null);
    setSelectionError('');
    setRoiInputs(previous => ({ ...(previous ?? roiDisplay(item)), [field]: value }));
  };

  const editSetting = (field: EbicPrimerSettingKey, value: string) => {
    const numeric = value === '' ? 0 : Number(value);
    setSettingOverrides(previous => {
      if (numeric === EBIC_PRIMER_DEFAULTS[field]) {
        const next = { ...previous };
        delete next[field];
        return next;
      }
      return { ...previous, [field]: numeric };
    });
  };

  const restoreSettings = () => setSettingOverrides({});

  if (!template) return context.error ? <details className="ebic-primer-design"><summary data-testid="ebic-primer-design-toggle">{t('ui:generate_ebic_primers_from_roi_automatically_optional')}</summary><Stack spacing={1.5} useFlexGap sx={{ py: 1 }}><Alert severity="error">{context.error}</Alert></Stack></details> : null;

  const currentRoi = roiDisplay(template);
  return <details className="ebic-primer-design"><summary data-testid="ebic-primer-design-toggle">{t('ui:generate_ebic_primers_from_roi_automatically_optional')}</summary><Stack spacing={1.5} useFlexGap sx={{ py: 1 }}>
    <Typography variant="body2">{t('ui:ebic_template')} · {template.name}</Typography>
    <Button disabled={pending} onClick={() => { openTaskTemplate(templateId).catch(cause => setError(cause.message)); }}>{t('ui:view_template_and_select_roi')}</Button>
    <div className="ebic-roi">
      <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_template_roi_start', { number: 1 })} value={currentRoi.start} disabled={pending} onChange={event => editRoi(template, 'start', event.target.value)} />
      <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_template_roi_end', { number: 1 })} value={currentRoi.end} disabled={pending} onChange={event => editRoi(template, 'end', event.target.value)} />
      <InsertSelectionButton sequenceId={templateId} pending={pending} onUse={selection => handleUseSelection(selection, template)} />
    </div>
    <Stack spacing={1} useFlexGap>
      <Typography variant="body2">{t('ui:ebic_advanced_settings')}</Typography>
      <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1}>
        {(Object.keys(EBIC_PRIMER_DEFAULTS) as EbicPrimerSettingKey[]).map(field => <TextField key={field} size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_' + field)} value={settingOverrides[field] ?? EBIC_PRIMER_DEFAULTS[field]} disabled={pending} onChange={event => editSetting(field, event.target.value)} />)}
      </Stack>
      <Button size="small" onClick={restoreSettings} disabled={pending}>{t('ui:restore_defaults')}</Button>
    </Stack>
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_max_inside')} value={maxInside} disabled={pending} onChange={event => setMaxInside(event.target.value)} />
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_max_outside')} value={maxOutside} disabled={pending} onChange={event => setMaxOutside(event.target.value)} />
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_target_annealing_tm_c')} value={targetTm} disabled={pending} onChange={event => setTargetTm(event.target.value)} />
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_target_tm_tolerance')} value={targetTmTolerance} disabled={pending} onChange={event => setTargetTmTolerance(event.target.value)} />
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_padding_left')} value={paddingLeft} disabled={pending} onChange={event => setPaddingLeft(event.target.value)} />
    <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:ebic_padding_right')} value={paddingRight} disabled={pending} onChange={event => setPaddingRight(event.target.value)} />
    <Button disabled={pending || !template || Boolean(selectionError)} onClick={() => generate(template)}>{pending ? t('ui:generating_candidates') : t('ui:generate_ebic_primer_candidates')}</Button>
    {(selectionError || error || context.error) && <Alert severity="error">{selectionError || error || context.error}</Alert>}
  </Stack></details>;
}
