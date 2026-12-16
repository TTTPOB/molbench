import { useLengthField } from './useLengthField';
import { useTaskParameter } from './sourceParameters';
import { sourceLengthFieldSx } from './sourceFieldStyles';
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

import { useWorkbenchView } from '../WorkbenchViewContext';
import { useSelector } from 'react-redux';
import { FormControl, InputAdornment, TextField } from '@mui/material';
import { isEqual } from 'lodash-es';
import SingleInputSelector from './SingleInputSelector';

import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import SelectPrimerForm from '../primers/SelectPrimerForm';
import HRPrimerDesign from './HRPrimerDesign';
import EBICPrimerDesign from './EBICPrimerDesign';

// A component representing the ligation of several fragments
function SourceHomologousRecombination({ source, requestStatus, previewOperation }: Props) {
  const { t } = useTranslation('ui');
  const isCrispr = source.type === 'CRISPRSource';
  const { id: sourceId, input } = source;
  const [selectedInputIds, setInputIds] = useTaskParameter<(number | null)[]>('inputIds', [input[0]?.sequence ?? null, input[1]?.sequence ?? null]);
  const template = selectedInputIds[0] ?? null, insert = selectedInputIds[1] ?? null;
  const setTemplate = (value: number | null) => setInputIds([value, insert]);
  const setInsert = (value: number | null) => setInputIds([template, value]);
  // Check the currently selected materials, not the persisted inputs: a fresh draft has
  // no persisted inputs yet, and a dropdown change must be reflected immediately.
  const selectedSequences = useSelector((state: { cloning: ProjectSnapshotData }) => [template, insert].flatMap(id => id === null ? [] : state.cloning.sequences.filter(sequence => sequence.id === id)), isEqual);
  const templateSequence = selectedSequences.find(sequence => sequence.id === template);
  const inputsAreNotTemplates = selectedSequences.every((sequence) => sequence.type !== 'TemplateSequence');
  const [selectedPrimers, setSelectedPrimers] = useTaskParameter<number[]>('primerIds', [], 'parameters');
  const { onNavigateView } = useWorkbenchView();

  const primers = useSelector((state: { cloning: ProjectSnapshotData }) => state.cloning.primers, isEqual);

  const inputIds = [template, insert].filter(id => id !== null);
  const allowSubmit = (template !== null && insert !== null) && (isCrispr ? selectedPrimers.length > 0 : true) && inputsAreNotTemplates;
  const [minimalHomology, setMinimalHomology, homologyHint] = useLengthField(source.id, 'minimalHomology', 40);
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!allowSubmit) return;
    previewOperation({ method: isCrispr ? 'crispr' : 'homologous_recombination', targetSourceId: sourceId, inputIds, primerIds: selectedPrimers, formValues: { minimalHomology } });
  };

  const onTemplateChange = (event: Parameters<React.ComponentProps<typeof SingleInputSelector>['onChange']>[0]) => {
    // This menu does not accept browser string autofill.
    if (typeof event.target.value === 'number') setTemplate(event.target.value);
  };

  const onInsertChange = (event: Parameters<React.ComponentProps<typeof SingleInputSelector>['onChange']>[0]) => {
    if (event.target.value === '') {
      setInsert(null);
    } else if (typeof event.target.value === 'number') {
      setInsert(event.target.value);
    }
  };

  const goToPrimerTab = () => {
    onNavigateView?.('primers');
  };

  return (
    <div className="homologous-recombination">
      <form onSubmit={onSubmit}>
        <FormControl fullWidth>
          <SingleInputSelector
            label={t('ui:template_sequence')}
            {...{ selectedId: template,
              onChange: onTemplateChange,
              targetSourceId: sourceId }}
          />
        </FormControl>
        <FormControl fullWidth>
          <SingleInputSelector
            label={t('ui:insert_sequence')}
            allowUnset
            {...{ selectedId: insert,
              onChange: onInsertChange,
              targetSourceId: sourceId }}
          />
        </FormControl>
        <FormControl fullWidth>
          <TextField
            label={t('ui:minimal_homology_length')}
            helperText={homologyHint} value={minimalHomology} onChange={event => setMinimalHomology(event.target.value)}
            type="number" sx={sourceLengthFieldSx}
            InputProps={{
              endAdornment: <InputAdornment position="end">bp</InputAdornment>,
            }}
          />
        </FormControl>
        {!isCrispr && template !== null && insert !== null && inputsAreNotTemplates && <HRPrimerDesign templateId={template} insertId={insert} />}
        {!isCrispr && template !== null && templateSequence && templateSequence.type !== 'TemplateSequence' && <EBICPrimerDesign templateId={template} />}
        {isCrispr && (
          <SelectPrimerForm
            primers={primers}
            templateId={template}
            selected={selectedPrimers}
            onChange={setSelectedPrimers}
            label={t('ui:select_grnas_from_primers')}
            goToPrimerTab={goToPrimerTab}
            multiple
          />
        )}
        { allowSubmit && (
        <SubmitButtonBackendAPI
          requestStatus={requestStatus}
          color="primary"
        >
          {isCrispr ? t('ui:perform_crispr') : t('ui:recombine')}
        </SubmitButtonBackendAPI>
        )}
      </form>
    </div>
  );
}

export default SourceHomologousRecombination;
