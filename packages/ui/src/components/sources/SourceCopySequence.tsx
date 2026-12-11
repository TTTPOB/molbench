import { useTranslation } from '@molbench/i18n';
import { useTaskParameter } from './sourceParameters';
import { Button, FormControl } from '@mui/material';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

interface Props { source: ValidatedProject['strategy']['sources'][number] | NewSourceDraft }
import SingleInputSelector from './SingleInputSelector';
import { useWorkbenchView } from '../WorkbenchViewContext';

function SourceCopySequence(_props: Props) {
  const { t } = useTranslation('ui');
  const [id, setId] = useTaskParameter<number | null>('sequenceId', null, 'parameters');
  const { flushTaskDraft, previewTaskDraft } = useWorkbenchView();

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (id === null) return;
    void flushTaskDraft().then(() => previewTaskDraft()).catch(() => {});
  };

  return (
    <form onSubmit={onSubmit}>
      <FormControl fullWidth>
        <SingleInputSelector
          label={t('ui:choose_a_sequence_in_the_current_project')}
          selectedId={id}
          onChange={event => {
            // This menu does not accept unset values or browser string autofill.
            if (typeof event.target.value === 'number') setId(event.target.value);
          }}
        />
      </FormControl>
      <Button type="submit" disabled={id === null} variant="contained" style={{ marginTop: 15 }}>{t('ui:copy_sequence')}</Button>
    </form>
  );
}

export default SourceCopySequence;
