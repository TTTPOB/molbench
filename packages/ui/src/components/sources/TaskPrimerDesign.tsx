import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { fromDisplay, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import ButtonWithDisabledReason from '../form/ButtonWithDisabledReason';
import { useTemplateSelectionReason } from './useTemplateSelectionReason';
import { Alert, Button, Checkbox, FormControlLabel, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import { sourceDisplayName } from './sourceDisplayName';
import { taskPrimerTemplates, primerTaskCommand } from './primerTaskRequest';

// Optional generation belongs to an ordinary PCR; no template placeholder is created.
type Template = Omit<ReturnType<typeof taskPrimerTemplates>['templates'][number], 'span'> & Pick<Parameters<typeof primerTaskCommand>[0]['templates'][number], 'span' | 'location'>;
type TemplatePatch = Partial<Pick<Template, 'span' | 'location'>> | Pick<Template, 'strand'>;
type Selection = ReturnType<WorkbenchView['getEditorSelection']>;
type TaskState = { cloning: Pick<ProjectSnapshotData, 'sources' | 'sequences'> };
type SelectedLocation = NonNullable<NonNullable<Selection>['location']>;

function TemplateSelectionButton({ sequenceId, pending, onUse }: { sequenceId: Template['sequenceId']; pending: boolean; onUse(location: SelectedLocation): void }) {
  const { t } = useTranslation('ui');
  const { getEditorSelection } = useWorkbenchView();
  const reason = useTemplateSelectionReason(sequenceId, false);
  return <ButtonWithDisabledReason disabled={pending} disabledReason={reason} onClick={() => {
    const selection = getEditorSelection();
    if (selection?.sequenceId === sequenceId && selection.location?.parts.length) onUse(selection.location);
  }}>{t('ui:use_selection_in_template_diagram')}</ButtonWithDisabledReason>;
}

export default function TaskPrimerDesign({ source }: { source: ValidatedProject['strategy']['sources'][number] }) {
  const { t } = useTranslation('ui');
  const { designTaskPrimers, openTaskTemplate, getConfirmedSequenceData } = useWorkbenchView();
  const strategy = useSelector(({ cloning }: TaskState) => ({ sources: cloning.sources, sequences: cloning.sequences }), shallowEqual);
  const [assemblyId, setAssemblyId] = useTaskParameter<number | ''>('assemblyId', '');
  const [tm, setTm] = useTaskParameter<number | string>('tm', 60);
  const [annealing, setAnnealing] = useTaskParameter<number | string>('annealing', 15);
  const [homology, setHomology] = useTaskParameter<number | string>('homology', 30);
  const [circular, setCircular] = useTaskParameter('circular', true);
  const [error, setError] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [roiInputs, setRoiInputs] = useTaskParameter<Record<number, { start: number | string; end: number | string }>>('roiInputs', {});
  const { sources, sequences } = strategy;
  const context = React.useMemo<{ result?: ReturnType<typeof taskPrimerTemplates>; error?: string }>(() => {
    try { return { result: taskPrimerTemplates({ sources, sequences }, source.id, assemblyId) }; }
    catch (cause) { return { error: errorDisplayMessage(cause) }; }
  }, [sources, sequences, source.id, assemblyId]);
  const [templates, setTemplates] = useTaskParameter<Template[]>('templates', context.result?.templates ?? []);
  const previousContext = React.useRef(context);
  React.useEffect(() => {
    if (previousContext.current === context) return;
    previousContext.current = context;
    setTemplates(context.result?.templates ?? []); setRoiInputs({}); setCircular(true);
  }, [context, setTemplates, setRoiInputs, setCircular]);
  const method = context.result?.assembly ? 'gibson_assembly' : 'simple_pair';
  const update = (index: number, patch: TemplatePatch) => setTemplates(previous => previous.map((item, i) => {
    if (i !== index) return item;
    const next = { ...item, ...patch };
    if (next.span === undefined) delete next.span;
    if (next.location === undefined) delete next.location;
    return next;
  }));
  const generate = async () => {
    setError(''); setPending(true);
    try {
      const handler = designTaskPrimers;
      if (!handler) throw new Error(t('ui:generate_candidates_within_the_collaboration_workbench'));
      await handler(primerTaskCommand({ templates: templates.map((item, index) => {
        if (!roiInputs[index]) return item;
        const { location, ...rest } = item;
        return { ...rest, span: validateSpan(fromDisplay({ start: Number(roiInputs[index].start), end: Number(roiInputs[index].end) }, item), item) };
      }), method, tm, annealing, homology, circular }));
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setPending(false); }
  };
  const roiDisplay = (item: Template, index: number) => {
    if (roiInputs[index]) return roiInputs[index];
    const spans = item.location?.parts.filter(part => part.span).map(part => part.span) ?? [item.span];
    return { start: toDisplay(validateSpan(spans[0], item), item).start, end: toDisplay(validateSpan(spans.at(-1), item), item).end };
  };
  const editRoi = (item: Template, index: number, field: 'start' | 'end', value: string) => setRoiInputs(previous => ({ ...previous, [index]: { ...roiDisplay(item, index), [field]: value } }));
  return <details className="task-primer-design"><summary data-testid="task-primer-design-toggle">{t('ui:generate_primers_from_roi_automatically_optional')}</summary><Stack spacing={1.5} useFlexGap sx={{ py: 1 }}>
    {!!context.result?.assemblies.length && <TextField select size="small" label={t('ui:generation_scope')} SelectProps={{ displayEmpty: true, onChange: event => {
      // Menu items emit numeric IDs; this control does not participate in string autofill.
      const value = event.target.value;
      if (typeof value === 'number' || value === '') setAssemblyId(value);
    } }} InputLabelProps={{ shrink: true }} value={assemblyId} disabled={pending}>
      <MenuItem value="">{t('ui:current_pcr_only')}{source.id}</MenuItem>
      {context.result?.assemblies.map(item => <MenuItem key={item.id} value={item.id}>{t('ui:downstream_joining_primers', { method: sourceDisplayName(item.type, { source: item, readMolecule: getConfirmedSequenceData }), id: item.id })}</MenuItem>)}
    </TextField>}
    {context.result?.restriction && <Alert severity="info">{t('ui:digestion_enzymes')}{context.result?.restriction.restriction_enzymes?.join(t('ui:punct_list_separator')) || t('ui:not_specified')}{t('ui:insert_new_primer_sites_while_editing_candidates')}</Alert>}
    {templates.map((item, index) => <Stack key={`${item.sourceId ?? 'direct'}-${index}`} spacing={1.5} useFlexGap sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 1 }}>
      <Typography variant="body2">{index + 1}. {item.name} · {item.amplify ? `PCR #${item.sourceId}` : t('ui:direct_material_no_primer_generation')}</Typography>
      {item.amplify && <Button disabled={pending} onClick={() => openTaskTemplate(item.sequenceId).catch(cause => setError(cause.message))}>{t('ui:view_template_and_select_roi')}</Button>}
      {item.amplify && <div className="task-primer-roi">
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_start', { number: index + 1 })} value={roiDisplay(item, index).start} disabled={pending} onChange={event => editRoi(item, index, 'start', event.target.value)} />
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_end', { number: index + 1 })} value={roiDisplay(item, index).end} disabled={pending} onChange={event => editRoi(item, index, 'end', event.target.value)} />
        <TemplateSelectionButton sequenceId={item.sequenceId} pending={pending} onUse={location => { update(index, location.parts.length === 1 && location.parts[0].span ? { location: undefined, span: location.parts[0].span } : { span: undefined, location }); setRoiInputs(previous => { const next = { ...previous }; delete next[index]; return next; }); }} />
      </div>}
      <TextField select size="small" label={t('ui:template_direction', { number: index + 1 })} value={item.strand} disabled={pending} onChange={event => update(index, { strand: Number(event.target.value) })}><MenuItem value={1}>{t('ui:forward')}</MenuItem><MenuItem value={-1}>{t('ui:reverse_complement')}</MenuItem></TextField>
    </Stack>)}
    <TextField size="small" label={t('ui:target_annealing_tm_c')} type="number" sx={sourceNumberFieldSx} value={tm} disabled={pending} onChange={event => setTm(event.target.value)} />
    <TextField size="small" label={t('ui:minimum_generated_annealing_length_bp')} type="number" sx={sourceNumberFieldSx} value={annealing} disabled={pending} onChange={event => setAnnealing(event.target.value)} />
    {method === 'gibson_assembly' && <>
      <TextField size="small" label={t('ui:global_homology_length_bp')} type="number" sx={sourceNumberFieldSx} value={homology} disabled={pending} onChange={event => setHomology(event.target.value)} />
      <FormControlLabel control={<Checkbox checked={circular} disabled={pending} onChange={event => setCircular(event.target.checked)} />} label={t('ui:circular_joining_primers')} />
    </>}
    <Button disabled={pending || !templates.length} onClick={generate}>{pending ? t('ui:generating_candidates') : method === 'gibson_assembly' ? t('ui:generate_complete_joining_primer_candidates') : t('ui:generate_primer_pair_candidates')}</Button>
    {(error || context.error) && <Alert severity="error">{error || context.error}</Alert>}
  </Stack></details>;
}
