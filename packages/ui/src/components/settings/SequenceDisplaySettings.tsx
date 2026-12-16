import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Button, Stack, TextField, InputAdornment, Typography } from '@mui/material';

// Rows below this many bases are no longer readable.
const HARD_MIN_BASES_PER_ROW = 40;

type DisplayValues = { minBasesPerRow: number; maxBasesPerRow: number; minimumDisplayedTm: number };
type DisplaySettings = DisplayValues & { charWidth: number; editorChanged: boolean; onApply: (values: DisplayValues) => void };

export default function useSequenceDisplaySettings(display: DisplaySettings) {
    const { t } = useTranslation('ui');
    const { minBasesPerRow, maxBasesPerRow, minimumDisplayedTm, charWidth, onApply } = display;
    const [draftMin, setDraftMin] = React.useState(String(minBasesPerRow));
    const [draftMax, setDraftMax] = React.useState(String(maxBasesPerRow));
    const [draftTm, setDraftTm] = React.useState(String(minimumDisplayedTm));

    React.useEffect(() => { setDraftMin(String(minBasesPerRow)); }, [minBasesPerRow]);
    React.useEffect(() => { setDraftMax(String(maxBasesPerRow)); }, [maxBasesPerRow]);
    React.useEffect(() => { setDraftTm(String(minimumDisplayedTm)); }, [minimumDisplayedTm]);

    const minBp = Number(draftMin);
    const maxBp = Number(draftMax);
    const inRange = (value: number) => Number.isInteger(value) && value >= HARD_MIN_BASES_PER_ROW && value <= 2000;
    const minValid = inRange(minBp);
    const reversed = minValid && inRange(maxBp) && maxBp < minBp;
    const maxValid = inRange(maxBp) && !reversed;
    const boundsValid = minValid && maxValid;
    const tm = Number(draftTm);
    const tmValid = draftTm !== '' && Number.isFinite(tm) && tm >= 0 && tm <= 120;
    const apply = () => onApply({ minBasesPerRow: minBp, maxBasesPerRow: maxBp, minimumDisplayedTm: tm });

    const changed = display.editorChanged || !tmValid || minBp !== minBasesPerRow || maxBp !== maxBasesPerRow || tm !== minimumDisplayedTm;
    return {
        changed,
        action: <Button variant="contained" onClick={apply} disabled={!changed || !boundsValid || !tmValid}>{t('ui:applyDisplay')}</Button>,
        fields: <Stack spacing={1.5} data-testid="sequence-display-settings">
            <Stack direction="row" alignItems="baseline" flexWrap="wrap" useFlexGap spacing={1.5}>
                <Typography variant="subtitle2" component="h3">{t('ui:sequence_display')}</Typography>
                <Typography variant="body2" role="status" color="text.secondary">{t('ui:current')}{' '}{minBasesPerRow}–{maxBasesPerRow}{' '}{t('ui:bp_row_width')}{' '}{Math.round(minBasesPerRow * charWidth)}–{Math.round(maxBasesPerRow * charWidth)} px{tm !== minimumDisplayedTm && ` · ${minimumDisplayedTm} °C`}</Typography>
            </Stack>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                    label={t('ui:minimum_bases_per_row')}
                    type="number"
                    value={draftMin}
                    onChange={event => setDraftMin(event.target.value)}
                    inputProps={{ min: HARD_MIN_BASES_PER_ROW, max: 2000, step: 1 }}
                    variant="outlined"
                    fullWidth
                    required
                    error={!minValid}
                    helperText={minValid ? t('ui:minimum_row_bases_help', { minimum: HARD_MIN_BASES_PER_ROW }) : t('ui:row_bases_range', { minimum: HARD_MIN_BASES_PER_ROW })}
                />
                <TextField
                    label={t('ui:maximum_bases_per_row')}
                    type="number"
                    value={draftMax}
                    onChange={event => setDraftMax(event.target.value)}
                    inputProps={{ min: HARD_MIN_BASES_PER_ROW, max: 2000, step: 1 }}
                    variant="outlined"
                    fullWidth
                    required
                    error={!maxValid}
                    helperText={maxValid ? t('ui:default_160_row_groups_are_centered_when_the_container_is_wider') : reversed ? t('ui:must_not_be_less_than_the_minimum_bases_per_row') : t('ui:row_bases_range', { minimum: HARD_MIN_BASES_PER_ROW })}
                />
                <TextField
                    label={t('ui:minimum_displayed_tm')}
                    required
                    type="number"
                    fullWidth
                    value={draftTm}
                    onChange={event => setDraftTm(event.target.value)}
                    inputProps={{ min: 0, max: 120, step: 1 }}
                    variant="outlined"
                    error={!tmValid}
                    InputProps={{ endAdornment: <InputAdornment position="end">°C</InputAdornment> }}
                    helperText={tmValid ? t('ui:default_40_primer_binding_sites_below_this_tm_are_not_drawn') : t('ui:enter_a_value_from_0_to_120')}
                />
            </Stack>
        </Stack>,
    };
}
