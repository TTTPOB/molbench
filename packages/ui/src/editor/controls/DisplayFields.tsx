import React from 'react';
import { Slider, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useTranslation } from '@molbench/i18n';
import { defaultRowDisplay, type RowDisplay } from '@molbench/core/editor/types';
import { MAIN_CHAR_WIDTH } from '../row/mainRowMetrics';

type Choice<T> = { value?: T; disabled?: boolean; onChange: (value: NonNullable<T>) => void };

export function CharacterSpacing({ value, onChange }: Choice<number>) {
  const { t } = useTranslation();
  const id = React.useId();
  return <Stack sx={{ px: 1 }}>
    <Typography variant="body2" id={id}>{t('ove:spacingInSequenceMap')}<span aria-hidden="true"> · {value ?? MAIN_CHAR_WIDTH} px</span></Typography>
    <Slider data-testid="main-sequence-spacing" aria-labelledby={id} min={8} max={16} step={.5} value={value ?? MAIN_CHAR_WIDTH}
      onChange={(_, next) => { if (typeof next === 'number') onChange(next); }} valueLabelDisplay="auto" />
  </Stack>;
}

function LabelChoice({ value, onChange, label, options }: Choice<number> & { label: string; options: [number, string][] }) {
  const { t } = useTranslation();
  return <TextField select fullWidth size="small" label={label} value={value ?? ''} SelectProps={{ native: true }}
    onChange={event => onChange(Number(event.target.value))}>
    <option value="" disabled>{t('editorControls:automatic')}</option>
    {value !== undefined && !options.some(([key]) => key === value) && <option value={value}>{value}</option>}
    {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
  </TextField>;
}

export function LabelIntensity(props: Choice<number>) {
  const { t } = useTranslation();
  return <LabelChoice {...props} label={t('ove:labelLineIntensity')} options={[
    [.1, t('editorControls:low')], [.4, t('editorControls:medium')], [.9, t('editorControls:high')],
  ]} />;
}

export function LabelSize(props: Choice<number>) {
  const { t } = useTranslation();
  return <LabelChoice {...props} label={t('ove:circularLabelSize')} options={[
    [3, '33%'], [4, '50%'], [6, '75%'], [8, '100%'], [10, '125%'], [12, '150%'], [16, '200%'],
  ]} />;
}

export function LetterCase({ value, disabled, onChange }: Choice<RowDisplay['sequenceCase']>) {
  const { t } = useTranslation('editorControls');
  return <TextField select size="small" fullWidth SelectProps={{ native: true }} label={t('sequenceCase')} value={value ?? defaultRowDisplay.sequenceCase}
        disabled={disabled} onChange={event => onChange(event.target.value === 'upper' ? 'upper' : event.target.value === 'lower' ? 'lower' : 'raw')}>
        <option value="raw">{t('originalCase')}</option><option value="upper">{t('upperCase')}</option><option value="lower">{t('lowerCase')}</option>
      </TextField>;
}

export function AminoAcidColor({ value, disabled, onChange }: Choice<RowDisplay['aminoAcidColor']>) {
  const { t } = useTranslation('editorControls');
  return <Tooltip title={value === 'byFamily' ? t('familyLegend') : t('hydrophobicityLegend')}>
      <TextField select size="small" fullWidth SelectProps={{ native: true }} label={t('aminoAcidColors')}
        value={value ?? defaultRowDisplay.aminoAcidColor} disabled={disabled}
        onChange={event => onChange(event.target.value === 'byFamily' ? 'byFamily' : 'byHydrophobicity')}>
        <option value="byHydrophobicity">{t('hydrophobicity')}</option><option value="byFamily">{t('family')}</option>
      </TextField>
    </Tooltip>;
}
