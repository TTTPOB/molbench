import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Button, Card, CardContent, CardHeader, Stack, TextField, InputAdornment, Typography } from '@mui/material';

// Rows below this many bases are no longer readable.
const HARD_MIN_BASES_PER_ROW = 40;

type DisplaySettings = {
  minBasesPerRow: number; maxBasesPerRow: number; minimumDisplayedTm: number; charWidth: number;
  setMinBasesPerRow: (value: number) => void; setMaxBasesPerRow: (value: number) => void; setMinimumDisplayedTm: (value: number) => void;
};

export default function SequenceDisplaySettings({ display }: { display: DisplaySettings }) {
  const { t } = useTranslation('ui');
    const { minBasesPerRow, setMinBasesPerRow, maxBasesPerRow, setMaxBasesPerRow, minimumDisplayedTm, setMinimumDisplayedTm, charWidth } = display;
    const [draftMin, setDraftMin] = React.useState(String(minBasesPerRow));
    const [draftMax, setDraftMax] = React.useState(String(maxBasesPerRow));
    const [draftTm, setDraftTm] = React.useState(String(minimumDisplayedTm));

    React.useEffect(() => { setDraftMin(String(minBasesPerRow)); }, [minBasesPerRow]);
    React.useEffect(() => { setDraftMax(String(maxBasesPerRow)); }, [maxBasesPerRow]);
    React.useEffect(() => { setDraftTm(String(minimumDisplayedTm)); }, [minimumDisplayedTm]);

    const minBp = Math.round(Number(draftMin));
    const maxBp = Math.round(Number(draftMax));
    const minValid = Number.isFinite(minBp) && minBp >= HARD_MIN_BASES_PER_ROW && minBp <= 2000;
    const maxValid = Number.isFinite(maxBp) && maxBp >= minBp && maxBp <= 2000;
    const boundsValid = minValid && maxValid;
    const tm = Number(draftTm);
    const tmValid = Number.isFinite(tm) && tm >= 0 && tm <= 120;
    const apply = () => {
        if (boundsValid) { setMinBasesPerRow(minBp); setMaxBasesPerRow(maxBp); }
        if (tmValid) setMinimumDisplayedTm(tm);
    };

    return (
        <Card className="settings-tab" data-testid="sequence-display-settings">
            <CardHeader title={t('ui:sequence_display')} />
            <CardContent>
                <Stack spacing={2} sx={{ maxWidth: 300 }}>
                    <TextField
                        label={t('ui:minimum_bases_per_row')}
                        type="number"
                        value={draftMin}
                        onChange={event => setDraftMin(event.target.value)}
                        inputProps={{ min: HARD_MIN_BASES_PER_ROW, max: 2000, step: 10 }}
                        variant="outlined"
                        required
                        error={!minValid}
                        helperText={minValid ? t('ui:minimum_row_bases_help', { minimum: HARD_MIN_BASES_PER_ROW }) : t('ui:row_bases_range', { minimum: HARD_MIN_BASES_PER_ROW })}
                    />
                    <TextField
                        label={t('ui:maximum_bases_per_row')}
                        type="number"
                        value={draftMax}
                        onChange={event => setDraftMax(event.target.value)}
                        inputProps={{ min: HARD_MIN_BASES_PER_ROW, max: 2000, step: 10 }}
                        variant="outlined"
                        required
                        error={!maxValid}
                        helperText={maxValid ? t('ui:default_160_row_groups_are_centered_when_the_container_is_wider') : t('ui:must_not_be_less_than_the_minimum_bases_per_row')}
                    />
                    <Typography variant="caption" color="text.secondary">{t('ui:current')}{minBasesPerRow}–{maxBasesPerRow}{' '}{t('ui:bp_row_width')}{' '}{Math.round(minBasesPerRow * charWidth)}–{Math.round(maxBasesPerRow * charWidth)} px
                    </Typography>
                    <TextField
                        label={t('ui:minimum_displayed_tm')}
                        type="number"
                        value={draftTm}
                        onChange={event => setDraftTm(event.target.value)}
                        inputProps={{ min: 0, max: 120, step: 1 }}
                        variant="outlined"
                        error={!tmValid}
                        InputProps={{ endAdornment: <InputAdornment position="end">°C</InputAdornment> }}
                        helperText={tmValid ? t('ui:default_40_primer_binding_sites_below_this_tm_are_not_drawn') : t('ui:enter_a_value_from_0_to_120')}
                    />
                    <Stack direction="row" justifyContent="flex-start">
                        <Button variant="contained" onClick={apply} disabled={!boundsValid || !tmValid}>{t('ui:apply')}</Button>
                    </Stack>
                </Stack>
            </CardContent>
        </Card>
    );
}

