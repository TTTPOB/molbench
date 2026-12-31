import React, { useState } from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import type { Molecule } from '@molbench/protocol/schema';
import WorkbenchDialog from '../../components/dialogs/WorkbenchDialog';

export interface SequenceGeneralPropertiesProps {
  molecule: Readonly<Molecule>;
  readOnly: boolean;
  onRename: () => void;
  onDescriptionChange: (description: string) => Promise<unknown>;
  onTopologyChange: (circular: boolean) => Promise<unknown>;
}

/** Property inputs are presentation buffers; accepted writes use the host's existing transaction ports. */
export default function SequenceGeneralProperties({ molecule, readOnly, onRename, onDescriptionChange, onTopologyChange }: SequenceGeneralPropertiesProps) {
  const { t } = useTranslation();
  const [editingDescription, setEditingDescription] = useState(false);
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changeTopology = async (circular: boolean) => {
    setBusy(true); setError('');
    try { if (await onTopologyChange(circular) === false) setError(t('ui:sequenceProperties.saveFailed')); }
    catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setBusy(false); }
  };
  const closeDescription = () => { setEditingDescription(false); setError(''); };
  const saveDescription = async () => {
    setBusy(true); setError('');
    try {
      if (description !== (molecule.description ?? '') && await onDescriptionChange(description) === false) { setError(t('ui:sequenceProperties.saveFailed')); return; }
      setEditingDescription(false);
    } catch (cause) { setError(errorDisplayMessage(cause)); }
    finally { setBusy(false); }
  };
  return <Stack spacing={2} sx={{ p: 2, overflow: 'auto', maxWidth: 720 }}>
    {!editingDescription && error && <Alert severity="error">{error}</Alert>}
    {/* The name field and the topology select share one column, so their left and right edges match. */}
    <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 2, alignItems: 'last baseline' }}>
      <TextField label={t('ove:name')} value={molecule.name ?? ''} size="small" fullWidth InputProps={{ readOnly: true }} />
      <Button sx={{ flexShrink: 0, whiteSpace: 'nowrap' }} disabled={readOnly || busy} onClick={onRename}>{t('ui:rename')}</Button>
      {!molecule.isProtein && !molecule.isOligo && !molecule.isRna && <TextField select fullWidth size="small" label={t('ove:circularLinear')} value={molecule.circular ? 'circular' : 'linear'} disabled={readOnly || busy}
        onChange={event => { void changeTopology(event.target.value === 'circular'); }}>
        <MenuItem value="linear">{t('ove:linear')}</MenuItem><MenuItem value="circular">{t('ove:circular')}</MenuItem>
      </TextField>}
    </Box>
    <Typography variant="body2">{t('ove:length')}: {molecule.sequence?.length}</Typography>
    <Typography variant="body2">{t(readOnly ? 'ove:readOnly' : 'ove:editable')}</Typography>
    <Box><Typography variant="subtitle2">{t('ui:materialDescription')}</Typography><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{molecule.description}</Typography>
      <Button disabled={readOnly || busy} onClick={() => { setDescription(molecule.description ?? ''); setError(''); setEditingDescription(true); }}>{t('ui:edit_description')}</Button>
    </Box>
    <WorkbenchDialog open={editingDescription} title={t('ui:sequenceProperties.editDescription')} closeDisabled={busy} onClose={closeDescription}
      actions={<><Button disabled={busy} onClick={closeDescription}>{t('ui:cancel')}</Button><Button variant="contained" disabled={busy} onClick={() => { void saveDescription(); }}>{t('ui:save')}</Button></>}>
      <Stack spacing={2}>{error && <Alert severity="error">{error}</Alert>}
        <TextField autoFocus multiline minRows={4} fullWidth disabled={busy} label={t('ove:description')} value={description} onChange={event => setDescription(event.target.value)} />
      </Stack>
    </WorkbenchDialog>
  </Stack>;
}
