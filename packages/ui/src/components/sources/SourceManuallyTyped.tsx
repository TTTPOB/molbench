import { useTaskParameter } from './sourceParameters';
import { useStartingMaterialName } from './useStartingMaterialName';
import { sourceNumberFieldSx, sourceSequenceFieldSx } from './sourceFieldStyles';
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import { Checkbox, FormControl, FormControlLabel, TextField, Tooltip } from '@mui/material';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import ValidatedTextField from '../form/ValidatedTextField';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { MaterialInput } from './sourcePreview';

interface SourceManuallyTypedProps {
  source: Pick<ProjectSnapshotData['sources'][number], 'id' | 'type' | 'output_name'> | NewSourceDraft;
  requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus'];
  previewMaterial: (command: MaterialInput) => unknown;
}
function SourceManuallyTyped({ source, requestStatus, previewMaterial }: SourceManuallyTypedProps) {
  const { t } = useTranslation('ui');
  const { id: sourceId } = source;
  const sequenceInputId = React.useId();
  const output = useStartingMaterialName(source, t('ui:startingMaterial.pastedProduct'));

  const [userInput, setUserInput] = useTaskParameter('sequence', '');
  const [isCircular, setIsCircular] = useTaskParameter('circular', false);
  const [overhangCrick3prime, setOverhangCrick3prime] = useTaskParameter<number | string>('overhangCrick3prime', 0);
  const [overhangWatson3prime, setOverhangWatson3prime] = useTaskParameter<number | string>('overhangWatson3prime', 0);
  const [errorStatus, setErrorStatus] = React.useState<Record<string, boolean>>(() => ({ sequence: !dnaNonEmpty.test(userInput) }));
  const [touched, setTouched] = React.useState(() => userInput.length > 0);
  const [submissionAttempted, setSubmissionAttempted] = React.useState(false);

  const submissionAllowed = touched && Object.values(errorStatus).every((error) => !error);
  const updateValidationStatus: React.ComponentProps<typeof ValidatedTextField>['updateValidationStatus'] = (_fieldName, valid) => {
    setTouched(true);
    // Keep validation keyed by content, independently of the unique DOM control ID.
    setErrorStatus((prevErrorStatus) => ({
      ...prevErrorStatus,
      sequence: valid,
    }));
  };

  const onInputChange: React.ComponentProps<typeof ValidatedTextField>['onInputChange'] = (event) => {
    // Remove all non-letter characters on paste
    if ('inputType' in event.nativeEvent && event.nativeEvent.inputType === 'insertFromPaste') {
      setUserInput(event.target.value.replace(/[^a-zA-Z]/g, ''));
    } else {
      setUserInput(event.target.value);
    }
  };

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmissionAttempted(true);
    if (submissionAllowed && output.name !== null) {
      previewMaterial({ method: 'manual', targetSourceId: sourceId,
        source: { output_name: output.name }, formValues: {
        sequence: userInput, circular: isCircular, overhangCrick3prime, overhangWatson3prime,
      } });
    }
  };

  const onCircularChange = () => {
    // See constrains of ManuallyTyped in the backend
    const newIsCircular = !isCircular;
    setIsCircular(newIsCircular);
    if (newIsCircular) {
      setOverhangCrick3prime(0);
      setOverhangWatson3prime(0);
    }
  };

  const sequenceErrorChecker = (s: string) => (!dnaNonEmpty.test(s) ? { error: true, helperText: t('collab:business.INVALID_DNA_SEQUENCE') } : { error: false, helperText: '' });

  return (
    <form onSubmit={onSubmit}>
      {output.field}
      <ValidatedTextField
        fullWidth multiline minRows={4} sx={sourceSequenceFieldSx}
        id={sequenceInputId}
        label={t('ui:sequence')}
        variant="outlined"
        value={userInput}
        onInputChange={onInputChange}
        className="sequence"
        submissionAttempted={submissionAttempted}
        required
        errorChecker={sequenceErrorChecker}
        updateValidationStatus={updateValidationStatus}
      />
      <details><summary data-testid="source-manual-advanced">{t('ui:startingMaterial.advanced')}</summary>
      {
        !isCircular && (
          <>
            <FormControl fullWidth>
              <Tooltip title={t('ui:result_strand_identity')} describeChild><TextField
                label={t('ui:overhang_crick_3')}
                value={overhangCrick3prime}
                type="number" sx={sourceNumberFieldSx}
                onChange={(event) => setOverhangCrick3prime(event.target.value)}
              /></Tooltip>
            </FormControl>
            <FormControl fullWidth>
              <Tooltip title={t('ui:result_strand_identity')} describeChild><TextField
                label={t('ui:overhang_watson_3')}
                value={overhangWatson3prime}
                type="number" sx={sourceNumberFieldSx}
                onChange={(event) => setOverhangWatson3prime(event.target.value)}
              /></Tooltip>
            </FormControl>
          </>
        )
      }

      <FormControl fullWidth style={{ textAlign: 'left' }}>
        <FormControlLabel control={<Checkbox checked={isCircular} onChange={onCircularChange} />} label={t('ui:circular_dna')} />
      </FormControl>
      </details>
      <SubmitButtonBackendAPI
        disabled={output.name === null} requestStatus={requestStatus}
      >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
    </form>
  );
}

export default SourceManuallyTyped;
