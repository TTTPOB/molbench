import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { sourceSequenceFieldSx } from './sourceFieldStyles';
import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Box, MenuItem, TextField, Typography } from '@mui/material';
import SelectPrimerForm from '../primers/SelectPrimerForm';

type PrimerProps = Extract<React.ComponentProps<typeof SelectPrimerForm>, { multiple?: false }>;
export interface OligoInputValue { mode: string; primerId: PrimerProps['selected']; sequence: string; name: string }
interface OligoInputProps { label: string; value: OligoInputValue; onChange: (value: OligoInputValue) => void; primers: PrimerProps['primers']; goToPrimerTab: PrimerProps['goToPrimerTab'] }

// Inputs remain local until the operation candidate and its new library entries commit together.
export default function OligoInput({ label, value, onChange, primers, goToPrimerTab }: OligoInputProps) {
  const { t } = useTranslation('ui');
  const change = (patch: Partial<OligoInputValue>) => onChange({ ...value, ...patch });
  const invalid = value.sequence && !dnaNonEmpty.test(value.sequence);
  return <Box component="section" aria-label={label} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, my: 1 }}>
    <Typography component="h3" variant="subtitle2">{label}</Typography>
    <TextField select fullWidth label={t('ui:startingMaterial.oligoInputMode', { label })} value={value.mode} onChange={event => change({ mode: event.target.value })}>
      <MenuItem value="paste">{t('ui:startingMaterial.pasteOligo')}</MenuItem>
      <MenuItem value="library">{t('ui:startingMaterial.libraryOligo')}</MenuItem>
    </TextField>
    {value.mode === 'library' ? <SelectPrimerForm primers={primers} selected={value.primerId || ''} onChange={primerId => change({ primerId })} label={label} goToPrimerTab={goToPrimerTab} /> : <>
      <TextField fullWidth multiline minRows={2} sx={sourceSequenceFieldSx} label={t('ui:startingMaterial.oligoSequence', { label })} value={value.sequence} error={!!invalid}
        helperText={invalid ? t('collab:business.INVALID_DNA_SEQUENCE') : ''} onChange={event => change({ sequence: event.target.value.replace(/\s/g, '').toUpperCase() })} />
      <TextField fullWidth label={t('ui:startingMaterial.oligoName', { label })} value={value.name} onChange={event => change({ name: event.target.value })} />
    </>}
  </Box>;
}
