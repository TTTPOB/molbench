import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { Button, Card, CardContent, CardHeader, Stack, TextField, InputAdornment, IconButton, Box, Tooltip } from '@mui/material';
import { useWorkbenchView } from '../WorkbenchViewContext';
import InfoIcon from '@mui/icons-material/Info';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type Settings = NonNullable<ProjectSnapshotData['globalPrimerSettings']>;
type Props = { settings: Settings };
type Form = { [Key in 'primer_dna_conc' | 'primer_salt_monovalent' | 'primer_salt_divalent']: Settings[Key] | string };

function HeaderWithTooltip() {
  const { t } = useTranslation('ui');
    const tooltipMessage = (
        <Box>{t('ui:these_settings_affect_thermodynamic_calculations_for')}<ul>
                <li>{t('ui:primer_design')}</li>
                <li>{t('ui:values_displayed_in_the_primer_table')}</li>
                <li>{t('ui:values_displayed_in_the_pcr_details')}</li>
            </ul>
        </Box>
    )
    const title = (
        <Box>{t('ui:global_primer_settings')}<Tooltip disableInteractive={false} title={tooltipMessage} arrow placement="right">
                <IconButton size="small">
                    <InfoIcon />
                </IconButton>
            </Tooltip>
        </Box>
    )
    return (
        <CardHeader
            title={title}
        />
    )
}





function GlobalPrimerSettingsSection({ settings }: Props) {
  const { t } = useTranslation('ui');
    const { commitProjectChange } = useWorkbenchView();
    const current = settings;
    const [editing, setEditing] = React.useState(false);
    const [form, setForm] = React.useState<Form>({
        primer_dna_conc: current.primer_dna_conc,
        primer_salt_monovalent: current.primer_salt_monovalent,
        primer_salt_divalent: current.primer_salt_divalent,
    });

    const fieldsValid = {
        primer_dna_conc: Number(form.primer_dna_conc) > 0,
        primer_salt_monovalent: Number(form.primer_salt_monovalent) > 0,
        primer_salt_divalent: Number(form.primer_salt_divalent) > 0,
    }
    const allFieldsValid = Object.values(fieldsValid).every((valid) => valid);

    React.useEffect(() => {
        if (!editing) {
            setForm({
                primer_dna_conc: current.primer_dna_conc,
                primer_salt_monovalent: current.primer_salt_monovalent,
                primer_salt_divalent: current.primer_salt_divalent,
            });
        }
    }, [current, editing]);

    const onChange = (key: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        setForm((prev) => ({ ...prev, [key]: e.target.value }));
    };

    const onCancel = () => {
        setEditing(false);
        setForm({
            primer_dna_conc: current.primer_dna_conc,
            primer_salt_monovalent: current.primer_salt_monovalent,
            primer_salt_divalent: current.primer_salt_divalent,
        });
    };

    const onSave = async () => {
        await commitProjectChange({ operation: 'previewProjectDetails', globalPrimerSettings: {
            primer_dna_conc: Number(form.primer_dna_conc),
            primer_salt_monovalent: Number(form.primer_salt_monovalent),
            primer_salt_divalent: Number(form.primer_salt_divalent),
        } });
        setEditing(false);
    };

    return (
        <Card className="settings-tab">
            <HeaderWithTooltip />
            <CardContent>

                <Stack spacing={2} sx={{ maxWidth: 320 }}>
                    <TextField
                        label={t('ui:primer_dna_concentration')}
                        type="number"
                        value={form.primer_dna_conc}
                        onChange={onChange('primer_dna_conc')}
                        inputProps={{ min: 0, step: '1' }}
                        variant="outlined"
                        required
                        disabled={!editing}
                        InputProps={{
                            endAdornment: <InputAdornment position="end">nM</InputAdornment>,
                        }}
                        error={!fieldsValid.primer_dna_conc}
                        helperText={!fieldsValid.primer_dna_conc ? t('ui:must_be_greater_than_0') : ''}
                    />
                    <TextField
                        label={t('ui:monovalent_ions')}
                        type="number"
                        value={form.primer_salt_monovalent}
                        onChange={onChange('primer_salt_monovalent')}
                        inputProps={{ min: 0, step: '0.1' }}
                        variant="outlined"
                        required
                        disabled={!editing}
                        InputProps={{
                            endAdornment: <InputAdornment position="end">mM</InputAdornment>,
                        }}
                        error={!fieldsValid.primer_salt_monovalent}
                        helperText={!fieldsValid.primer_salt_monovalent ? t('ui:must_be_greater_than_0') : ''}
                    />
                    <TextField
                        label={t('ui:divalent_ions')}
                        type="number"
                        value={form.primer_salt_divalent}
                        onChange={onChange('primer_salt_divalent')}
                        inputProps={{ min: 0, step: '0.1' }}
                        variant="outlined"
                        required
                        disabled={!editing}
                        InputProps={{
                            endAdornment: <InputAdornment position="end">mM</InputAdornment>,
                        }}
                        error={!fieldsValid.primer_salt_divalent}
                        helperText={!fieldsValid.primer_salt_divalent ? t('ui:must_be_greater_than_0') : ''}
                    />
                    {!editing ? (
                        <Stack direction="row" justifyContent="flex-start">
                            <Button onClick={() => setEditing(true)}>{t('ui:edit')}</Button>
                        </Stack>
                    ) : (
                        <Stack direction="row" spacing={1} justifyContent="flex-start">
                            <Button onClick={onCancel}>{t('ui:cancel')}</Button>
                            <Button variant="contained" onClick={() => onSave().catch(() => {})} disabled={!allFieldsValid}>{t('ui:save')}</Button>
                        </Stack>
                    )}
                </Stack>
            </CardContent>
        </Card>
    );
}


function SettingsTab({ settings }: Props) {
    return (
        <div style={{ padding: 16, display: 'flex' }}>
            <Stack spacing={2} sx={{ maxWidth: 600, width: '100%' }}>
                <GlobalPrimerSettingsSection settings={settings} />
            </Stack>
        </div>
    );
}

export default SettingsTab;
