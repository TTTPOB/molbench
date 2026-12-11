import { useTaskParameter } from './sourceParameters';
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import type { WorkbenchView } from '../WorkbenchViewContext';

interface Props {
  source: ValidatedProject['strategy']['sources'][number] | NewSourceDraft;
  requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus'];
  previewOperation: WorkbenchView['previewOperation'];
}

import { shallowEqual, useSelector } from 'react-redux';

import EnzymeSelect from '../form/EnzymeSelect';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';

// A component providing an interface for the user to perform a restriction reaction
// with one or more restriction enzymes, move between output fragments, and eventually
// select one as an output.
function SourceRestriction({ source, requestStatus, previewOperation }: Props) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const [enzymes, setEnzymes] = useTaskParameter<string[]>('enzymes', []);
  const inputSequences = useSelector((state: { cloning: ProjectSnapshotData }) => source.input.flatMap(ref => state.cloning.sequences.filter(sequence => sequence.id === ref.sequence)), shallowEqual);

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (enzymes.length === 0) { return; }
    previewOperation({ method: 'restriction', targetSourceId: sourceId, inputIds: inputSequences.map(sequence => sequence.id), formValues: { enzymes } });
  };

  return (
    <div className="restriction">
      <form onSubmit={onSubmit}>
        {!enzymes.length && <p role="status">{t('ui:taskDraft.chooseEnzyme')}</p>}
        <EnzymeSelect requireCuts value={enzymes} onChange={setEnzymes} comparisonCountsByName={undefined} comparisonLabel={undefined} countsByName={undefined} label={undefined} options={undefined} placeholder={undefined} />
        {(
          <SubmitButtonBackendAPI
            disabled={!enzymes.length} requestStatus={requestStatus}
          >{t('ui:perform_restriction')}</SubmitButtonBackendAPI>
        )}
      </form>
    </div>
  );
}

export default SourceRestriction;
