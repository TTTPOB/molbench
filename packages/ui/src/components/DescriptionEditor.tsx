import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useSelector, shallowEqual } from 'react-redux';
import { TextField, Button, FormControl, Stack, Typography } from '@mui/material';
import { useWorkbenchView } from './WorkbenchViewContext';

import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

function DescriptionEditor({ readOnlyReason }: { readOnlyReason?: string }) {
  const { t } = useTranslation('ui');
  const description = useSelector((state: { cloning: Pick<ProjectSnapshotData, 'description'> }) => state.cloning.description, shallowEqual);
  const { commitProjectChange, getDescriptionDraft, setDescriptionDraft } = useWorkbenchView();
  const descriptionDraft = getDescriptionDraft();
  const text = descriptionDraft ?? description;
  const [confirmed, setConfirmed] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const readOnly = submitting || !!readOnlyReason;
  const pending = text !== description;
  const feedbackId = React.useId();

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setConfirmed(null);
    setDescriptionDraft?.(e.target.value);
  };
  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (readOnly || descriptionDraft === null || !pending) return;
    setSubmitting(true);
    try {
      await commitProjectChange({ operation: 'previewProjectDetails', description: descriptionDraft });
      setConfirmed(descriptionDraft);
    } catch {
      // The workbench command path reports real failures and suppresses user cancellations.
    } finally { setSubmitting(false); }
  };

  return (
    <div className="description-container">
      <form onSubmit={onSubmit}>
        <FormControl fullWidth>
          <TextField
            id="outlined-multiline-flexible"
            multiline
            minRows={3}
            maxRows={18}
            inputProps={{ readOnly, 'aria-describedby': feedbackId }}
            fullWidth
            onChange={onChange}
            value={text}
            label={t('ui:project_description')}
          />
        </FormControl>
        <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
          <Button type="submit" variant="contained" disabled={readOnly || !pending}>{t('ui:confirm_description')}</Button>
          {descriptionDraft !== null && <Button variant="text" disabled={readOnly} onClick={() => { setDescriptionDraft(null); setConfirmed(null); }}>{t('ui:cancel_description')}</Button>}
        </Stack>
        <Typography id={feedbackId} role="status" variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {readOnlyReason ?? (pending ? t('ui:pending_project_description') : confirmed !== null && confirmed === description ? t('ui:project_description_confirmed') : null)}
        </Typography>
      </form>
    </div>
  );
}

export default DescriptionEditor;
