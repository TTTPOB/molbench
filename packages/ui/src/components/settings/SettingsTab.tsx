import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Button, Stack, TextField, InputAdornment, IconButton, Box, Tooltip, Typography } from '@mui/material';
import { useProjectChanges, useProjectView } from '../WorkbenchViewContext';
import { sourceCountFieldSx } from '../sources/sourceFieldStyles';
import InfoIcon from '@mui/icons-material/Info';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type Settings = NonNullable<ProjectSnapshotData['globalPrimerSettings']>;
type Props = { settings: Settings; owner?: object };
type Form = { [Key in 'primer_dna_conc' | 'primer_salt_monovalent' | 'primer_salt_divalent']: Settings[Key] | string };

const concentrationFieldSx = {
    ...sourceCountFieldSx,
    '--unit-slot': '2.2rem',
    width: '100%',
    '& .MuiInputBase-root': { paddingRight: 0 },
    '& .MuiInputLabel-root.Mui-disabled': { color: 'text.secondary' },
    '& .MuiInputBase-input.Mui-disabled': { WebkitTextFillColor: 'currentColor', color: 'text.primary' },
    '& .MuiInputAdornment-root': { ...sourceCountFieldSx['& .MuiInputAdornment-root'], font: 'inherit', minWidth: '1.75em' },
};

function HeaderWithTooltip({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation('ui');
    const tooltipMessage = (
        <Box>{t('ui:these_settings_affect_thermodynamic_calculations_for')}<ul>
                <li>{t('ui:primer_design')}</li>
                <li>{t('ui:values_displayed_in_the_primer_table')}</li>
                <li>{t('ui:values_displayed_in_the_pcr_details')}</li>
            </ul>
        </Box>
    )
    return (
        <Stack direction="row" alignItems="center">
            <Typography component="h2" variant="subtitle2">{t('ui:global_primer_settings')}</Typography>
            <Tooltip disableInteractive={false} title={tooltipMessage} arrow placement="right">
                <IconButton size="small" aria-label={t('ui:primerSettingsImpact')}>
                    <InfoIcon fontSize="small" />
                </IconButton>
            </Tooltip>
            {children}
        </Stack>
    );
}

// Keep unsubmitted inputs only for the lifetime of their open project session.
const pendingForms = new WeakMap<object, Form>();

function SettingsTab({ settings, owner }: Props) {
    const { t } = useTranslation('ui');
    const { commitProjectChange } = useProjectChanges();
    const { getHasDraft } = useProjectView();
    const [pending, setPending] = React.useState<Form | null>(() => owner ? pendingForms.get(owner) ?? null : null);
    const updateForm = (next: Form | null) => {
        if (owner) {
            if (next) pendingForms.set(owner, next);
            else pendingForms.delete(owner);
        }
        setPending(next);
    };
    const hasDraft = getHasDraft();
    const editing = pending !== null && !hasDraft;
    const form: Form = editing ? pending : {
        primer_dna_conc: settings.primer_dna_conc,
        primer_salt_monovalent: settings.primer_salt_monovalent,
        primer_salt_divalent: settings.primer_salt_divalent,
    };

    const fieldsValid = {
        primer_dna_conc: Number(form.primer_dna_conc) > 0,
        primer_salt_monovalent: Number(form.primer_salt_monovalent) > 0,
        primer_salt_divalent: Number(form.primer_salt_divalent) > 0,
    }
    const allFieldsValid = Object.values(fieldsValid).every((valid) => valid);

    const onChange = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        updateForm({ ...form, [key]: e.target.value });
    };

    const onSave = async () => {
        await commitProjectChange({ operation: 'previewProjectDetails', globalPrimerSettings: {
            primer_dna_conc: Number(form.primer_dna_conc),
            primer_salt_monovalent: Number(form.primer_salt_monovalent),
            primer_salt_divalent: Number(form.primer_salt_divalent),
        } });
        updateForm(null);
    };

    return (
        <Stack spacing={1.5} sx={{ mx: 2, mb: 2, maxWidth: 320 }}>
            <HeaderWithTooltip>
                {!editing && <Button sx={{ ml: 'auto' }} disabled={hasDraft} onClick={() => updateForm(form)}>{t('ui:edit')}</Button>}
            </HeaderWithTooltip>
            <TextField sx={concentrationFieldSx}
                label={t('ui:primer_dna_concentration')}
                type="number"
                value={form.primer_dna_conc}
                onChange={onChange('primer_dna_conc')}
                inputProps={{ min: 0, step: '1' }}
                variant="outlined"
                required
                disabled={!editing}
                InputProps={{
                    endAdornment: <InputAdornment disableTypography position="end">nM</InputAdornment>,
                }}
                error={!fieldsValid.primer_dna_conc}
                helperText={!fieldsValid.primer_dna_conc ? t('ui:must_be_greater_than_0') : ''}
            />
            <TextField sx={concentrationFieldSx}
                label={t('ui:monovalent_ions')}
                type="number"
                value={form.primer_salt_monovalent}
                onChange={onChange('primer_salt_monovalent')}
                inputProps={{ min: 0, step: '0.1' }}
                variant="outlined"
                required
                disabled={!editing}
                InputProps={{
                    endAdornment: <InputAdornment disableTypography position="end">mM</InputAdornment>,
                }}
                error={!fieldsValid.primer_salt_monovalent}
                helperText={!fieldsValid.primer_salt_monovalent ? t('ui:must_be_greater_than_0') : ''}
            />
            <TextField sx={concentrationFieldSx}
                label={t('ui:divalent_ions')}
                type="number"
                value={form.primer_salt_divalent}
                onChange={onChange('primer_salt_divalent')}
                inputProps={{ min: 0, step: '0.1' }}
                variant="outlined"
                required
                disabled={!editing}
                InputProps={{
                    endAdornment: <InputAdornment disableTypography position="end">mM</InputAdornment>,
                }}
                error={!fieldsValid.primer_salt_divalent}
                helperText={!fieldsValid.primer_salt_divalent ? t('ui:must_be_greater_than_0') : ''}
            />
            {editing && (
                <Stack direction="row" spacing={1} justifyContent="flex-start">
                    <Button onClick={() => updateForm(null)}>{t('ui:cancel')}</Button>
                    {/* The workbench reports rejected commands globally; keep the form open for correction. */}
                    <Button variant="contained" onClick={() => onSave().catch(() => {})} disabled={!allFieldsValid}>{t('ui:save')}</Button>
                </Stack>
            )}
        </Stack>
    );
}

export default SettingsTab;
