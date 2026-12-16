import { useLengthField } from './useLengthField';
import { useTaskParameter } from './sourceParameters';
import { sourceLengthFieldSx, sourceCountFieldSx } from './sourceFieldStyles';
import { dnaNonEmpty } from '@molbench/utils/sequenceValidation';
import { useTranslation } from '@molbench/i18n';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import { shallowEqual, useSelector } from 'react-redux';
import { Checkbox, FormControl, FormControlLabel, InputAdornment, TextField } from '@mui/material';

import OligoInput from './OligoInput';
import type { OligoInputValue } from './OligoInput';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { WorkbenchView } from '../WorkbenchViewContext';

type PreviewInput = Parameters<WorkbenchView['previewOperation']>[0];
type PrimerSelection = React.ComponentProps<typeof PCRUnitForm>['forwardPrimerId'];
interface SourcePCRProps { source: ValidatedProject['strategy']['sources'][number] | NewSourceDraft; requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus']; previewOperation: WorkbenchView['previewOperation']; primerPair?: ReturnType<WorkbenchView['getPrimerEnzymePair']> }
import { useWorkbenchView } from '../WorkbenchViewContext';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import PCRUnitForm from './PCRUnitForm';
import TaskPrimerDesign from './TaskPrimerDesign';
import LabelWithTooltip from '../form/LabelWithTooltip';

function SourcePCRorHybridization({ source, requestStatus, previewOperation, primerPair }: SourcePCRProps) {
  const { t } = useTranslation('ui');
  // Represents a PCR if inputs != [], else is a oligo hybridization

  const { id: sourceId } = source;
  const outputName = 'output_name' in source ? source.output_name : undefined;
  const savedPrimerFeatures = 'add_primer_features' in source ? source.add_primer_features : undefined;

  const inputSequences = useSelector((state: { cloning: ProjectSnapshotData }) => source.input.map(ref => state.cloning.sequences.find(sequence => sequence.id === ref.sequence)).filter(sequence => !!sequence), shallowEqual);
  const primers = useSelector((state: { cloning: ProjectSnapshotData }) => state.cloning.primers);
  const isPcr = inputSequences.length !== 0;

  const [primerIds, setPrimerIds] = useTaskParameter<PrimerSelection[]>('primerIds', source.input.length >= 2 ? [source.input[0]?.sequence ?? '', source.input.at(-1)?.sequence ?? ''] : ['', ''], 'parameters');
  const [forwardPrimerId, reversePrimerId] = primerIds;
  const setForwardPrimerId = React.useCallback((id: PrimerSelection) => setPrimerIds(previous => [id, previous[1]]), [setPrimerIds]);
  const setReversePrimerId = React.useCallback((id: PrimerSelection) => setPrimerIds(previous => [previous[0], id]), [setPrimerIds]);
  const [addPrimerFeatures, setAddPrimerFeatures] = useTaskParameter('addPrimerFeatures', savedPrimerFeatures ?? false);
  const { onNavigateView } = useWorkbenchView();
  type OligoParameter = { primerId?: number; sequence?: string; name?: string };
  const [oligoParameters, setOligoParameters] = useTaskParameter<OligoParameter[]>('oligos', () => [0, 1].map(index => source.input[index] ? { primerId: source.input[index].sequence } : { sequence: '', name: '' }), 'parameters');
  const oligos: OligoInputValue[] = oligoParameters.map(oligo => ({ mode: oligo.primerId === undefined ? 'paste' : 'library', primerId: oligo.primerId ?? '', sequence: oligo.sequence ?? '', name: oligo.name ?? '' }));
  const setOligo = (index: number, next: OligoInputValue) => setOligoParameters(previous => previous.map((item, i) => i === index
    ? next.mode === 'library' && typeof next.primerId === 'number' ? { primerId: next.primerId } : { sequence: next.sequence, name: next.name } : item));
  const oligosValid = oligos.every(oligo => oligo.mode === 'library' ? !!oligo.primerId : dnaNonEmpty.test(oligo.sequence));

  const [minimalAnnealing, setMinimalAnnealing, annealingHint] = useLengthField(source.id, 'minimalAnnealing', 12);
  const [allowedMismatches, setAllowedMismatches] = useTaskParameter<number | string>('allowedMismatches', 0);
  React.useEffect(() => {
    if (primerPair) { setForwardPrimerId(primerPair.forwardPrimerId); setReversePrimerId(primerPair.reversePrimerId); }
  }, [primerPair, setForwardPrimerId, setReversePrimerId]);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const command: PreviewInput = { method: isPcr ? 'pcr' : 'oligonucleotide_hybridization', targetSourceId: sourceId,
      inputIds: inputSequences.map(sequence => sequence.id), formValues: { minimalAnnealing, allowedMismatches, addPrimerFeatures } };
    if (isPcr) {
      if (typeof forwardPrimerId !== 'number' || typeof reversePrimerId !== 'number') return;
      command.primerIds = [forwardPrimerId, reversePrimerId];
    }
    else {
      // Derive the product name before filling blank new-oligo names.
      const names = oligos.map(oligo => oligo.mode === 'library' ? primers.find(primer => primer.id === oligo.primerId)?.name : oligo.name.trim());
      command.source = { output_name: typeof outputName === 'string' && outputName.trim() ? outputName
        : names.every(Boolean) ? t('ui:startingMaterial.annealedNames', { first: names[0], second: names[1] }) : t('ui:startingMaterial.annealedProduct') };
      command.oligos = oligos.map((oligo, index) => oligo.mode === 'library' ? { primerId: oligo.primerId }
        : { sequence: oligo.sequence, name: oligo.name.trim() || t(index ? 'ui:reverse_primer' : 'ui:forward_primer') });
    }
    previewOperation(command);
  };

  return (
    <div className="pcr_or_hybridization">
      <form onSubmit={onSubmit}>
        {(isPcr ? !forwardPrimerId || !reversePrimerId : !oligosValid) && <p role="status">{t('ui:taskDraft.completePrimers')}</p>}
        {isPcr ? <PCRUnitForm
          sourceId={sourceId}
          templateId={inputSequences[0]?.id}
          primers={primers}
          forwardPrimerId={forwardPrimerId}
          reversePrimerId={reversePrimerId}
          onChangeForward={setForwardPrimerId}
          onChangeReverse={setReversePrimerId}
        /> : oligos.map((value, index) => <OligoInput key={index} label={t(index ? 'ui:reverse_primer' : 'ui:forward_primer')} value={value} primers={primers} goToPrimerTab={() => onNavigateView?.('primers')} onChange={next => setOligo(index, next)} />)}
        {isPcr && source.id !== undefined && <TaskPrimerDesign source={source} />}
        {!isPcr && <details><summary>{t('ui:startingMaterial.advanced')}</summary>
          <TextField label={t('ui:minimal_annealing_length')} helperText={annealingHint} value={minimalAnnealing} onChange={event => setMinimalAnnealing(event.target.value)} type="number" sx={sourceLengthFieldSx} InputProps={{ endAdornment: <InputAdornment position="end">bp</InputAdornment> }} />
        </details>}
        {isPcr && <TextField
          label={t('ui:minimal_annealing_length')}
          helperText={annealingHint} value={minimalAnnealing} onChange={event => setMinimalAnnealing(event.target.value)}
          type="number" sx={sourceLengthFieldSx}

          InputProps={{
            endAdornment: <InputAdornment position="end">bp</InputAdornment>,
          }}
        />}
        {isPcr && (
          <>
            <TextField
              label={t('ui:mismatches_allowed')}
              value={allowedMismatches} onChange={event => setAllowedMismatches(event.target.value)}
              type="number" sx={sourceCountFieldSx}
            />
            <FormControl fullWidth>
              <FormControlLabel
                control={<Checkbox checked={addPrimerFeatures} onChange={() => setAddPrimerFeatures(!addPrimerFeatures)} />}
                label={(
                  <LabelWithTooltip label={t('ui:add_primer_features')} tooltip={t('ui:add_features_representing_the_primers_to_the_pcr_product')} />
            )}
              />
            </FormControl>
          </>
        )}
        {(
          <SubmitButtonBackendAPI
            disabled={isPcr ? !forwardPrimerId || !reversePrimerId : !oligosValid} requestStatus={requestStatus}
          >
            {!isPcr ? t('ui:preview_hybridization_product') : t('ui:preview_pcr_product')}
          </SubmitButtonBackendAPI>
        )}
      </form>
    </div>
  );
}

export default SourcePCRorHybridization;
