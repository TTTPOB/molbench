import WorkbenchDialog from './dialogs/WorkbenchDialog';
import { useTranslation } from '@molbench/i18n';
import { Alert, Button, FormControl, TextField } from '@mui/material';
import React from 'react';
import { materialName } from '@molbench/utils/sequenceValidation';
import error2String from '@molbench/utils/error2String';

interface Props {
  currentName: string; onRename: (name: string) => Promise<unknown>;
  dialogOpen: boolean; setDialogOpen: (open: boolean) => void;
}

function EditSequenceNameDialog({ currentName, onRename, dialogOpen, setDialogOpen }: Props) {
  const { t } = useTranslation('ui');
  const [name, setName] = React.useState('');
  const [originalName, setOriginalName] = React.useState('');
  const [error, setError] = React.useState<ReturnType<typeof error2String>>('');

  const changeName = async (newName: string) => {
    setError('');
    try {
      if (await onRename(materialName(newName)) === false) { setError(t('ui:sequenceProperties.saveFailed')); return; }
      setDialogOpen(false);
    } catch (e) {
      setError(error2String(e));
    }
  };

  React.useEffect(() => {
    setName(currentName);
    setOriginalName(currentName);
  }, [currentName]);

  let normalizedName: string | null = null;
  try { normalizedName = materialName(name); } catch { /* Invalid input stays editable until it passes the shared validation. */ }
  const nameIsNotValid = name.length > 0 && normalizedName === null;
  const submissionAllowed = normalizedName !== null && normalizedName !== originalName;
  return (
    <WorkbenchDialog
      title={t('ui:rename_sequence')}
      actions={
        <>
          <Button
            onClick={() => {
              setDialogOpen(false);
            }}
          >
            {t('ui:cancel')}
          </Button>
          {submissionAllowed && <Button variant="contained" type="submit">{t('ui:rename')}</Button>}
        </>
      }
      open={dialogOpen}
      onClose={() => setDialogOpen(false)}
      PaperProps={{
        component: 'form',
        onSubmit: async (event: React.FormEvent) => {
          event.preventDefault();
          changeName(name);
        },
      }}
    >
      <FormControl fullWidth>
        <TextField
          autoFocus
          required
          id="sequence_rename"
          label={t('ui:new_name')}
          variant="standard"
          value={name}
          onChange={(e) => setName(e.target.value)}
          sx={{ mb: 2 }}
          error={nameIsNotValid}
          helperText={nameIsNotValid && t('ui:name_cannot_contain_spaces')}
        />
      </FormControl>

      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}
    </WorkbenchDialog>
  );
}

export default EditSequenceNameDialog;
