import React from 'react';
import { Accordion, AccordionDetails, AccordionSummary, Autocomplete, Box, Checkbox, FormControlLabel, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { useTranslation } from '@molbench/i18n';
import { defaultRowDisplay, type AnnotationLengthFilter, type RowDisplay } from '@molbench/core/editor/types';
import type { OrfSettings } from '@molbench/core/editor/orfs';
import type { Annotation } from '@molbench/protocol/schema';
import type { CoordinateContext } from '@molbench/protocol/coordinates';
import AnnotationVisibilityChoices from './AnnotationVisibilityChoices';

export type AnalysisDisplaySection = 'translations' | 'orfs' | 'featureFilters' | 'primerFilters' | 'sequenceDisplay' | 'aminoAcids';

export interface AnalysisDisplayControlsProps {
  sections?: readonly AnalysisDisplaySection[];
  initiallyExpanded?: readonly AnalysisDisplaySection[];
  isProtein?: boolean;
  display: RowDisplay;
  frames: readonly number[];
  orfSettings: OrfSettings;
  features?: readonly Annotation[];
  primers?: readonly Annotation[];
  context?: CoordinateContext;
  disabled?: boolean;
  primaryLayerToggles?: boolean;
  layer?: 'translations' | 'orfs';
  individualControls?: (kind: 'feature' | 'primer', entries: readonly Annotation[]) => React.ReactNode;
  onDisplayChange: (patch: Partial<RowDisplay>) => void;
  onFramesChange: (frames: readonly number[]) => void;
  onOrfSettingsChange: (patch: Partial<OrfSettings>) => void;
}

const sectionStyle = { boxShadow: 'none', background: 'transparent', '&:before': { display: 'none' }, borderBottom: '1px solid', borderColor: 'divider', '&.Mui-expanded': { margin: 0 } };
const numberInput = (raw: string) => { const value = Number(raw); return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0; };
function Check({ label, checked, disabled, reason, onChange }: { label: string; checked: boolean; disabled: boolean; reason?: string; onChange: (checked: boolean) => void }) {
  const control = <FormControlLabel sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }} label={label}
    control={<Checkbox size="small" checked={checked} disabled={disabled} onChange={(_, value) => onChange(value)} />} />;
  return reason ? <Tooltip title={reason}><span>{control}</span></Tooltip> : control;
}

// All settings are controlled inputs. Analysis, layout, document edits and persistence belong to the host.
export default function AnalysisDisplayControls({ display, frames, orfSettings, features = [], primers = [], context, disabled = false, sections,
  onDisplayChange, onFramesChange, onOrfSettingsChange, individualControls, initiallyExpanded, isProtein = false, primaryLayerToggles = true, layer }: AnalysisDisplayControlsProps) {
  const { t } = useTranslation('editorControls');
  const controlId = React.useId();
  // Main exposes primary switches and their dependent options together on the rail.
  const railLayers: readonly (keyof RowDisplay)[] = ['features', 'primers', 'translations', 'orfs', 'sequence', 'reverseSequence', 'cutsites', 'cutsitesInSequence'];
  const toggle = (key: keyof RowDisplay, label: string) => {
    if (!primaryLayerToggles && railLayers.includes(key)) return null;
    const requirements: readonly (keyof RowDisplay)[] = !layer ? [] : key === 'cdsFeatureTranslations' ? ['translations', 'features'] : key === 'orfTranslations' ? ['orfs', 'translations'] : [];
    const missing = requirements.find(key => !display[key]);
    return <Check key={key} label={label} disabled={disabled || !!missing} reason={missing ? t('enableLayerFirst', { layer: t('collab:sequenceDisplay.' + missing) }) : undefined}
      checked={Boolean(display[key] ?? defaultRowDisplay[key])} onChange={checked => onDisplayChange({ [key]: checked })} />;
  };
  const section = (key: AnalysisDisplaySection, title: string, children: React.ReactNode, expanded = false) => sections && !sections.includes(key) ? null : <Accordion disableGutters defaultExpanded={initiallyExpanded ? initiallyExpanded.includes(key) : expanded} sx={sectionStyle}>
    <AccordionSummary id={controlId + key + '-title'} aria-controls={controlId + key + '-content'} expandIcon={<ExpandMore />} sx={{ px: 1, minHeight: 40, '& .MuiAccordionSummary-content': { my: .5 } }}>
      <Typography component="h3" variant="subtitle2">{title}</Typography>
    </AccordionSummary>
    <AccordionDetails sx={{ px: 1, pt: 0, pb: 1.5 }}>{children}</AccordionDetails>
  </Accordion>;
  const selectFrames = (group: readonly number[], selected: boolean) => {
    onFramesChange(selected ? [...frames, ...group.filter(frame => !frames.includes(frame))] : frames.filter(frame => !group.includes(frame)));
    if (selected) onDisplayChange({ translations: true });
  };
  const frameRow = (group: readonly number[], label: string) => <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(92px, 1.4fr) repeat(3, minmax(0, 1fr))', alignItems: 'center' }}>
    <FormControlLabel label={label} sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }} control={<Checkbox size="small" disabled={disabled}
      checked={group.every(frame => frames.includes(frame))} indeterminate={group.some(frame => frames.includes(frame)) && !group.every(frame => frames.includes(frame))}
      onChange={(_, checked) => selectFrames(group, checked)} />} />
    {group.map(frame => <FormControlLabel key={frame} label={frame > 0 ? '+' + frame : String(frame)} sx={{ m: 0, '& .MuiCheckbox-root': { p: .5 }, '& .MuiFormControlLabel-label': { fontSize: 13 } }} control={<Checkbox size="small" disabled={disabled}
      inputProps={{ 'aria-label': t('frame', { value: frame > 0 ? '+' + frame : String(frame) }) }} checked={frames.includes(frame)} onChange={(_, checked) => selectFrames([frame], checked)} />} />)}
  </Box>;
  const lengthFilter = (kind: 'feature' | 'primer') => {
    const key = kind === 'feature' ? 'featureLengthsToHide' : 'primerLengthsToHide';
    const filter = display[key] ?? defaultRowDisplay[key];
    const update = (field: 'min' | 'max', raw: string) => {
      const value = numberInput(raw);
      const next: AnnotationLengthFilter = field === 'min' ? { enabled: true, min: value, max: Math.max(filter.max, value) }
        : { enabled: true, min: Math.min(filter.min, value), max: value };
      onDisplayChange({ [key]: next });
    };
    return <Stack spacing={1}>
      <Check label={t('limitLength', { kind: t(kind) })} checked={filter.enabled} disabled={disabled}
        onChange={enabled => onDisplayChange({ [key]: { ...filter, enabled } })} />
      <Stack direction="row" spacing={1}>
        <TextField size="small" fullWidth type="number" label={t('minimumLength', { kind: t(kind) })} value={filter.min} disabled={disabled}
          inputProps={{ min: 0, step: 1 }} onChange={event => update('min', event.target.value)} />
        <TextField size="small" fullWidth type="number" label={t('maximumLength', { kind: t(kind) })} value={filter.max} disabled={disabled}
          inputProps={{ min: 0, step: 1 }} onChange={event => update('max', event.target.value)} />
      </Stack>
    </Stack>;
  };
  const individualFilter = (kind: 'feature' | 'primer', entries: readonly Annotation[]) => {
    if (individualControls) return individualControls(kind, entries);
    const key = kind === 'feature' ? 'hiddenFeatureIds' : 'hiddenPrimerIds';
    return <AnnotationVisibilityChoices entries={entries} context={context} hiddenIds={display[key] ?? []} disabled={disabled}
      label={t('hideIndividually', { kind: t(kind) })} onChange={hiddenIds => onDisplayChange({ [key]: hiddenIds })} />;
  };
  const featureTypes = [...new Set(features.flatMap(feature => feature.type ? [feature.type] : []))].sort();
  const hiddenTypes = display.featureTypesToHide ?? {};
  const aminoAcidDisplay = <>
    {toggle('aminoAcidNumbers', t('aminoAcidNumbers'))}
    <Tooltip title={display.aminoAcidColor === 'byFamily' ? t('familyLegend') : t('hydrophobicityLegend')}>
      <TextField select size="small" fullWidth SelectProps={{ native: true }} label={t('aminoAcidColors')}
        value={display.aminoAcidColor ?? defaultRowDisplay.aminoAcidColor} disabled={disabled}
        onChange={event => onDisplayChange({ aminoAcidColor: event.target.value === 'byFamily' ? 'byFamily' : 'byHydrophobicity' })}>
        <option value="byHydrophobicity">{t('hydrophobicity')}</option><option value="byFamily">{t('family')}</option>
      </TextField>
    </Tooltip>
  </>;
  return <Box component="section" aria-label={t('analysisDisplay')} sx={{ width: '100%', maxWidth: 480, minWidth: 0, color: 'text.primary' }}>
    {sections?.includes('aminoAcids') && section('aminoAcids', t('aminoAcidColors'), <Stack spacing={.5}>{aminoAcidDisplay}</Stack>)}
    {section('translations', t('translations'), <Stack spacing={.5}>
      {!isProtein && <>{toggle('translations', t('showTranslations'))}
      {toggle('cdsFeatureTranslations', t('cdsTranslations'))}
      {!layer && toggle('orfTranslations', t('orfTranslations'))}
      <Typography variant="caption" color="text.secondary" sx={{ px: 1, pt: .5 }}>{t('readingFrames')}</Typography>
      {frameRow([1, 2, 3], t('forwardFrames'))}
      {frameRow([-1, -2, -3], t('reverseFrames'))}</>}
      {!layer && aminoAcidDisplay}
    </Stack>, true)}
    {!isProtein && section('orfs', t('orfs'), <Stack spacing={1}>
      {toggle('orfs', t('showOrfs'))}
      {layer === 'orfs' && toggle('orfTranslations', t('orfTranslations'))}
      <TextField size="small" type="number" label={t('minimumOrfLength')} value={orfSettings.minimumSize} disabled={disabled} inputProps={{ min: 0, step: 1 }}
        onChange={event => { onOrfSettingsChange({ minimumSize: numberInput(event.target.value) }); onDisplayChange({ orfs: true }); }} />
      <Check label={t('additionalStarts')} disabled={disabled} checked={orfSettings.additionalStartCodons}
        onChange={additionalStartCodons => onOrfSettingsChange({ additionalStartCodons })} />
    </Stack>)}
    {section('featureFilters', t('featureFilters'), <Stack spacing={1.5}>
      {toggle('features', t('showFeatures'))}
      <Autocomplete multiple disableCloseOnSelect size="small" disabled={disabled || !featureTypes.length} options={featureTypes}
        value={featureTypes.filter(type => hiddenTypes[type])} clearText={t('showAll')} openText={t('openChoices')} closeText={t('closeChoices')} noOptionsText={t('noMatches')}
        onChange={(_, selected) => onDisplayChange({ featureTypesToHide: { ...hiddenTypes, ...Object.fromEntries(featureTypes.map(type => [type, selected.includes(type)])) } })}
        renderInput={params => <TextField {...params} label={t('hiddenFeatureTypes')} />} />
      {lengthFilter('feature')}{individualFilter('feature', features)}
    </Stack>)}
    {!isProtein && section('primerFilters', t('primerFilters'), <Stack spacing={1.5}>
      {toggle('primers', t('showPrimers'))}
      {lengthFilter('primer')}{individualFilter('primer', primers)}
    </Stack>)}
    {section('sequenceDisplay', t('sequenceDisplay'), <Stack spacing={.5}>
      {toggle('sequence', t('showSequence'))}{!isProtein && <>{toggle('reverseSequence', t('showReverse'))}
      {toggle('sequenceColors', t('sequenceColors'))}{toggle('fivePrimeThreePrimeHints', t('endHints'))}</>}
      <TextField select size="small" fullWidth SelectProps={{ native: true }} label={t('sequenceCase')} value={display.sequenceCase ?? defaultRowDisplay.sequenceCase}
        disabled={disabled} onChange={event => onDisplayChange({ sequenceCase: event.target.value === 'upper' ? 'upper' : event.target.value === 'lower' ? 'lower' : 'raw' })}>
        <option value="raw">{t('originalCase')}</option><option value="upper">{t('upperCase')}</option><option value="lower">{t('lowerCase')}</option>
      </TextField>
      {toggle('axis', t('showAxis'))}{toggle('axisNumbers', t('axisNumbers'))}
      {!isProtein && <>{toggle('cutsites', t('showCutsites'))}{toggle('cutsitesInSequence', t('cutsitesInSequence'))}</>}
    </Stack>)}
  </Box>;
}
