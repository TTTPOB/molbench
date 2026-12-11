import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { fromDisplay, toDisplay, validateSpan } from '@molbench/protocol/coordinates';
import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import ButtonWithDisabledReason from '../form/ButtonWithDisabledReason';
import { useTemplateSelectionReason } from './useTemplateSelectionReason';
import { Alert, Button, FormControlLabel, MenuItem, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { hrTaskTemplates, primerTaskCommand } from './primerTaskRequest';

type Template = ReturnType<typeof hrTaskTemplates>['templates'][number];
type Selection = ReturnType<WorkbenchView['getEditorSelection']>;
type SelectedLocation = NonNullable<NonNullable<Selection>['location']>;
type TaskState = { cloning: Pick<ProjectSnapshotData, 'sources' | 'sequences'> };

function InsertSelectionButton({ sequenceId, pending, onUse }: { sequenceId: number; pending: boolean; onUse(location: SelectedLocation): void }) {
  const { t } = useTranslation('ui');
  const { getEditorSelection } = useWorkbenchView();
  const reason = useTemplateSelectionReason(sequenceId, false);
  return <ButtonWithDisabledReason disabled={pending} disabledReason={reason} onClick={() => {
    const selection = getEditorSelection();
    if (selection && selection.sequenceId === sequenceId && selection.location?.parts.length) onUse(selection.location);
  }}>{t('ui:use_selection_in_template_diagram')}</ButtonWithDisabledReason>;
}

// Per-material input keys: switching a material in the parent dropdown must not carry
// over edits made against the previous material's coordinates.
const roiKey = (index: number, sequenceId: number | undefined) => `${index}:${sequenceId ?? 'unresolved'}`;

// Optional HR primer generation belongs inside the HR operation form; the insert is
// amplified with homologous arms built from the target flanks of the insertion site.
// The parent form owns the two named roles: index 0 is the insert (PCR template),
// index 1 is the HR target whose insertion site the arms flank.
export default function HRPrimerDesign({ templateId, insertId }: { templateId: number; insertId: number }) {
  const { t } = useTranslation('ui');
  const { designTaskPrimers, openTaskTemplate } = useWorkbenchView();
  const strategy = useSelector(({ cloning }: TaskState) => ({ sources: cloning.sources, sequences: cloning.sequences }), shallowEqual);
  const [tm, setTm] = useTaskParameter<number | string>('tm', 60);
  const [annealing, setAnnealing] = useTaskParameter<number | string>('annealing', 15);
  const [homology, setHomology] = useTaskParameter<number | string>('homology', 30);
  // Target site mode: a zero-length insertion boundary (between two bases) or a
  // replacement span. toInsdc serializes each mode as the backend INSDC grammar.
  const [siteMode, setSiteMode] = useTaskParameter<'boundary' | 'span'>('siteMode', 'boundary');
  const [direction, setDirection] = useTaskParameter<1 | -1>('direction', 1);
  const [error, setError] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [roiInputs, setRoiInputs] = React.useState<Record<string, { start: number | string; end: number | string }>>({});
  const [selectedLocations, setSelectedLocations] = React.useState<Record<string, SelectedLocation>>({});
  const [positionInput, setPositionInput] = React.useState<Record<string, { position: number | string }>>({});
  const { sources, sequences } = strategy;
  const context = React.useMemo<{ templates?: Template[]; error?: string }>(() => {
    try { return { templates: hrTaskTemplates({ sources, sequences }, insertId, templateId).templates }; }
    catch (cause) { return { error: errorDisplayMessage(cause) }; }
  }, [sources, sequences, insertId, templateId]);
  const templates = context.templates ?? [];
  const generate = async () => {
    setError(''); setPending(true);
    try {
      const handler = designTaskPrimers;
      if (!handler) throw new Error(t('ui:generate_candidates_within_the_collaboration_workbench'));
      // templateId = HR target (not amplified); insertId = amplification input (PCR template).
      await handler(primerTaskCommand({
        templates: templates.map((item, index) => {
          if (index === 0) {
            // Insert fragment: honour an edited numeric ROI, else a diagram selection, else full template.
            const key = roiKey(0, item.sequenceId);
            const roi = roiInputs[key];
            const strand = direction;
            if (roi) return { ...item, strand, location: undefined, span: validateSpan(fromDisplay({ start: Number(roi.start), end: Number(roi.end) }, item), item) };
            const selected = selectedLocations[key];
            if (!selected) return { ...item, strand };
            return selected.parts.length === 1 && selected.parts[0].span
              ? { ...item, strand, location: undefined, span: validateSpan(selected.parts[0].span, item) }
              : { ...item, strand, span: undefined, location: selected };
          }
          // HR target: boundary insertion or span replacement, both explicitly built.
          if (siteMode === 'boundary') {
            const edited = positionInput[roiKey(1, item.sequenceId)];
            const fallback = item.location?.parts.find(part => part.boundary !== undefined)?.boundary?.position;
            const raw = edited !== undefined ? edited.position : fallback;
            const position = raw === undefined || String(raw).trim() === '' ? Number.NaN : Number(raw);
            return { ...item, strand: 1, span: undefined, location: { operator: 'join', parts: [{ boundary: { position }, strand: 1 }] } };
          }
          const roi = roiInputs[roiKey(1, item.sequenceId)];
          const display = roi ?? roiDisplay(item, 1);
          return { ...item, strand: 1, location: undefined, span: validateSpan(fromDisplay({ start: Number(display.start), end: Number(display.end) }, item), item) };
        }),
        method: 'homologous_recombination', tm, annealing, homology,
      }));
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setPending(false); }
  };
  // Display the current material's footprint: an edited ROI wins, otherwise the default
  // span (target) or full-molecule span (insert), both as 1-based inclusive display values.
  const roiDisplay = (item: Template, index: number) => {
    const key = roiKey(index, item.sequenceId);
    if (roiInputs[key]) return roiInputs[key];
    const sourceLocation = index === 0 ? (selectedLocations[key] ?? item.location) : item.location;
    const locationSpans = sourceLocation?.parts.flatMap(part => part.span ? [part.span] : []) ?? [];
    const spans = locationSpans.length ? locationSpans : (item.span ? [item.span] : []);
    const first = spans[0], last = spans.at(-1);
    if (!first || !last) return { start: 0, end: 0 };
    return { start: toDisplay(validateSpan(first, item), item).start, end: toDisplay(validateSpan(last, item), item).end };
  };
  const editRoi = (item: Template, index: number, field: 'start' | 'end', value: string) => setRoiInputs(previous => ({ ...previous, [roiKey(index, item.sequenceId)]: { ...roiDisplay(item, index), [field]: value } }));
  // The boundary input shows the default insertion position (the molecule midpoint)
  // until the user types; the submit path re-validates whatever is shown.
  const boundaryDisplay = (item: Template) => positionInput[roiKey(1, item.sequenceId)]?.position
    ?? item.location?.parts.find(part => part.boundary !== undefined)?.boundary?.position
    ?? '';
  return <details className="hr-primer-design"><summary data-testid="hr-primer-design-toggle">{t('ui:generate_hr_primers_from_roi_automatically_optional')}</summary><Stack spacing={1.5} useFlexGap sx={{ py: 1 }}>
    {templates.map((item, index) => <Stack key={item.sequenceId} spacing={1.5} useFlexGap sx={{ borderBottom: '1px solid', borderColor: 'divider', pb: 1 }}>
      <Typography variant="body2">{index === 0 ? t('ui:hr_insert_template') : t('ui:hr_target_template')} · {item.name}</Typography>
      {index === 0 && <Button disabled={pending || item.sequenceId === undefined} onClick={() => { if (item.sequenceId !== undefined) openTaskTemplate(item.sequenceId).catch(cause => setError(cause.message)); }}>{t('ui:view_template_and_select_roi')}</Button>}
      {index === 0 && <div className="hr-primer-roi">
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_start', { number: 1 })} value={roiDisplay(item, 0).start} disabled={pending} onChange={event => editRoi(item, 0, 'start', event.target.value)} />
        <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:template_roi_end', { number: 1 })} value={roiDisplay(item, 0).end} disabled={pending} onChange={event => editRoi(item, 0, 'end', event.target.value)} />
        {item.sequenceId !== undefined && <InsertSelectionButton sequenceId={item.sequenceId} pending={pending} onUse={location => {
          const key = roiKey(0, item.sequenceId);
          setSelectedLocations(previous => ({ ...previous, [key]: location }));
          setRoiInputs(previous => { const next = { ...previous }; delete next[key]; return next; });
        }} />}
        <TextField select size="small" label={t('ui:hr_insert_direction')} value={direction} disabled={pending} onChange={event => setDirection(Number(event.target.value) as 1 | -1)}><MenuItem value={1}>{t('ui:forward')}</MenuItem><MenuItem value={-1}>{t('ui:reverse_complement')}</MenuItem></TextField>
      </div>}
      {index === 1 && <div className="hr-primer-target-site">
        <RadioGroup row aria-label={t('ui:hr_target_site_mode')} value={siteMode} onChange={event => setSiteMode(event.target.value as 'boundary' | 'span')}>
          <FormControlLabel value="boundary" control={<Radio disabled={pending} />} label={t('ui:hr_target_site_insertion')} />
          <FormControlLabel value="span" control={<Radio disabled={pending} />} label={t('ui:hr_target_site_replacement')} />
        </RadioGroup>
        {siteMode === 'boundary'
          ? <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:hr_target_site_boundary')} value={boundaryDisplay(item)} disabled={pending} onChange={event => setPositionInput({ ...positionInput, [roiKey(1, item.sequenceId)]: { position: event.target.value } })} />
          : <>
              <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:hr_target_site_start')} value={roiDisplay(item, 1).start} disabled={pending} onChange={event => editRoi(item, 1, 'start', event.target.value)} />
              <TextField size="small" type="number" sx={sourceNumberFieldSx} label={t('ui:hr_target_site_end')} value={roiDisplay(item, 1).end} disabled={pending} onChange={event => editRoi(item, 1, 'end', event.target.value)} />
            </>}
      </div>}
    </Stack>)}
    <TextField size="small" label={t('ui:target_annealing_tm_c')} type="number" sx={sourceNumberFieldSx} value={tm} disabled={pending} onChange={event => setTm(event.target.value)} />
    <TextField size="small" label={t('ui:minimum_generated_annealing_length_bp')} type="number" sx={sourceNumberFieldSx} value={annealing} disabled={pending} onChange={event => setAnnealing(event.target.value)} />
    <TextField size="small" label={t('ui:global_homology_length_bp')} type="number" sx={sourceNumberFieldSx} value={homology} disabled={pending} onChange={event => setHomology(event.target.value)} />
    <Button disabled={pending || !templates.length} onClick={generate}>{pending ? t('ui:generating_candidates') : t('ui:generate_hr_primer_candidates')}</Button>
    {(error || context.error) && <Alert severity="error">{error || context.error}</Alert>}
  </Stack></details>;
}
