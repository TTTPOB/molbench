import { useTranslation } from '@molbench/i18n';
import React, { useEffect } from 'react';
import { useSelector, shallowEqual } from 'react-redux';
import { TextField, Button, FormControl, Alert, Stack } from '@mui/material';
import { useWorkbenchView } from './WorkbenchViewContext';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

function DescriptionEditor({ alwaysEdit = false }: { alwaysEdit?: boolean }) {
  const { t } = useTranslation('ui');
  const description = useSelector((state: { cloning: Pick<ProjectSnapshotData, 'description'> }) => state.cloning.description, shallowEqual);
  const { commitProjectChange, getDescriptionDraft, setDescriptionDraft } = useWorkbenchView();
  const descriptionDraft = getDescriptionDraft();
  const text = descriptionDraft ?? description;
  const [typing, setTyping] = React.useState(false);
  const [error, setError] = React.useState('');

  // Reset presentation after confirmation, never copy the controller's draft text.
  useEffect(() => { setTyping(description === ''); }, [description]);

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setDescriptionDraft?.(e.target.value);
  };
  const commitDescription = async () => {
    try {
      if (descriptionDraft !== null && descriptionDraft !== description) await commitProjectChange({ operation: 'previewProjectDetails', description: descriptionDraft });
      setError(''); return true;
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); return false; }
  };
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (await commitDescription()) setTyping(false);
  };
  const onClickEditButton = () => {
    setTyping(true);
  };
  let textShown = (
    <>
      <p>{text}</p>
      <Button onClick={onClickEditButton} color="primary" style={{ marginTop: 15 }}>{t('ui:edit_description')}</Button>

    </>
  );
  if (typing || alwaysEdit) {
    textShown = (
      <form onSubmit={onSubmit}>
        <FormControl fullWidth>
          <TextField
            id="outlined-multiline-flexible"
            multiline
            fullWidth
            onChange={onChange}
            value={text}
            label={alwaysEdit ? t('ui:project_description') : t('ui:add_a_brief_description')}
            helperText={text !== description ? t('ui:pending_project_description') : undefined}
          />
        </FormControl>
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button type="submit" variant="contained">{t('ui:confirm_description')}</Button>
          <Button variant="text" onClick={() => { setDescriptionDraft(null); setTyping(false); setError(''); }}>{t('ui:cancel')}</Button>
        </Stack>
      </form>
    );
  }

  return (
    <div className="description-container">
      {error && <Alert severity="error">{error}</Alert>}
      {textShown}
    </div>
  );
}

export default DescriptionEditor;
