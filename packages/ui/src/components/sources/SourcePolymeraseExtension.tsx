import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { WorkbenchView } from '../WorkbenchViewContext';

interface Props {
  source: ValidatedProject['strategy']['sources'][number];
  requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus'];
  previewOperation: WorkbenchView['previewOperation'];
}

import { shallowEqual, useSelector } from 'react-redux';
import { Alert } from '@mui/material';
import { getInputSequencesFromSourceId } from '@molbench/core/document/projectGraph';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';

function SourcePolymeraseExtension({ source, requestStatus, previewOperation }: Props) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const inputSequences = useSelector((state: { cloning: ProjectSnapshotData }) => getInputSequencesFromSourceId(state.cloning, sourceId), shallowEqual);
  const input = inputSequences[0];
  const molecule = input?.molecular_content ? recordMolecule(input) : undefined;
  const crick = molecule?.overhang_crick_3prime, watson = molecule?.overhang_watson_3prime;
  const invalidInput = typeof crick === 'number' && crick >= 0 && typeof watson === 'number' && watson >= 0;
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    previewOperation({ method: 'polymerase_extension', targetSourceId: sourceId, inputIds: inputSequences.map(sequence => sequence.id) });
  };
  // No need for MultipleOutputsSelector, since there is only one output
  return (
    <div className="PolymeraseExtensionSource">
      <form onSubmit={onSubmit}>
        {invalidInput ? (
          <Alert severity="error">
            <strong>{t('ui:invalid_input')}</strong>
            {' '}{t('ui:no_5_overhangs')}</Alert>
        ) : (
          <SubmitButtonBackendAPI
            requestStatus={requestStatus}
          >{t('ui:extend_with_polymerase')}</SubmitButtonBackendAPI>
        )}
      </form>
    </div>
  );
}

export default SourcePolymeraseExtension;
