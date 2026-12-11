import WorkbenchDialog from './dialogs/WorkbenchDialog';
import { useTranslation } from '@molbench/i18n';
import { Alert, Button, FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, TextField } from '@mui/material';
import React from 'react';
import type { SequenceFileExport } from './WorkbenchViewContext';

interface Props { target: SequenceFileExport; dialogOpen: boolean; setDialogOpen: (open: boolean) => void }
import { errorDisplayMessage } from '@molbench/i18n/runtime';

function DownloadSequenceFileDialog({ target, dialogOpen, setDialogOpen }: Props) {
  const { t } = useTranslation('ui');
  const [fileName, setFileName] = React.useState(target.name);
  const [extension, setExtension] = React.useState('.gb');
  const [error, setError] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  return (
    <WorkbenchDialog
      title={t('ui:save_sequence_to_file')}
      actions={
        <>
          <Button
            onClick={() => {
              setDialogOpen(false);
            }}
          >
            {t('ui:cancel')}
          </Button>
          <Button variant="contained" type="submit" disabled={saving}>{t('ui:save_file')}</Button>
        </>
      }
      open={dialogOpen}
      onClose={() => setDialogOpen(false)}
      PaperProps={{
        component: 'form',
        onSubmit: async (event: React.FormEvent<HTMLFormElement>) => {
          event.preventDefault();
          setError(''); setSaving(true);
          try {
            const result = await target.save(extension === '.fasta' ? 'fasta' : 'genbank', fileName + extension);
            if (!result) return;
            setDialogOpen(false);
          } catch (cause) { setError(t('ui:fileExport.failed', { reason: errorDisplayMessage(cause) })); }
          finally { setSaving(false); }
        },
      }}
    >
      {error && <Alert severity="error">{error}</Alert>}
      <FormControl fullWidth>
        <TextField
          autoFocus
          required
          id="file_name"
          label={t('ui:file_name')}
          variant="standard"
          value={fileName}
          onChange={(e) => setFileName(e.target.value)}
          sx={{ mb: 2 }}
        />
        <FormLabel id="save-file-radio-group-label">{t('ui:file_format')}</FormLabel>
        <RadioGroup
          aria-labelledby="save-file-radio-group-label"
          value={extension}
          onChange={(e) => setExtension(e.target.value)}
        >
          <FormControlLabel value=".gb" control={<Radio />} label="genbank" />
          <FormControlLabel value=".fasta" control={<Radio />} label="fasta" />
        </RadioGroup>
      </FormControl>
    </WorkbenchDialog>
  );
}

export default DownloadSequenceFileDialog;
