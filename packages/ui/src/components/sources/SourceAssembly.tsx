import { useLengthField } from './useLengthField';
import { useTaskParameter } from './sourceParameters';
import { sourceLengthFieldSx, sourceCountFieldSx } from './sourceFieldStyles';
import { t, useTranslation } from '@molbench/i18n';
import React from 'react';
import { useSelector, shallowEqual } from 'react-redux';
import { Checkbox, FormControlLabel, InputLabel, MenuItem, Select, TextField, FormControl, InputAdornment, Typography } from '@mui/material';
import MultipleInputsSelector from './MultipleInputsSelector';
import PCRUnitForm from './PCRUnitForm';

import EnzymeSelect from '../form/EnzymeSelect';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import { classNameToEndPointMap } from '@molbench/utils/sourceFunctions';
import GatewayPrimerDesign from './GatewayPrimerDesign';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import LabelWithTooltip from '../form/LabelWithTooltip';
import RecombinaseList from './RecombinaseList';

const getHelpSingleSite = () => t('ui:even_if_input_sequences_contain_multiple_att_sites')
  + t('ui:typically_2_a_product_could_be_generated_where_only_one_site_recombines')
  + t('ui:select_this_option_to_get_those_products');

// A component representing the ligation or gibson assembly of several fragments
type PreviewInput = Parameters<WorkbenchView['previewOperation']>[0];
type FormValues = NonNullable<PreviewInput['formValues']>;
type AssemblyState = { cloning: ProjectSnapshotData };
// SourceForm dispatches only these operation families to this form.
type AssemblyType = 'LigationSource' | 'GibsonAssemblySource' | 'OverlapExtensionPCRLigationSource' | 'InFusionSource' | 'InVivoAssemblySource' | 'GatewaySource' | 'CreLoxRecombinationSource' | 'RecombinaseSource' | 'RestrictionAndLigationSource';
interface SourceAssemblyProps {
  source: (ValidatedProject['strategy']['sources'][number] | NewSourceDraft) & { type: AssemblyType };
  requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus'];
  previewOperation: (command: PreviewInput) => unknown;
  hideInputs?: boolean;
}

function SourceAssembly({ source, requestStatus, previewOperation, hideInputs = false }: SourceAssemblyProps) {
  const { t } = useTranslation('ui');
  const assemblyType = source.type;
  const overlapPcr = assemblyType === 'OverlapExtensionPCRLigationSource';
  const primers = useSelector((state: AssemblyState) => state.cloning.primers);
  const [primerIds, setPrimerIds] = useTaskParameter<(number | null | '')[]>('primerIds', source.forward_primer == null ? [] : [source.forward_primer, source.reverse_primer ?? ''], 'parameters');
  const useOuterPrimers = primerIds.length > 0;
  const setUseOuterPrimers = (enabled: boolean) => setPrimerIds(enabled ? ['', ''] : []);
  const [forwardPrimerId, reversePrimerId] = primerIds;
  const setForwardPrimerId = (id: number | null | '') => setPrimerIds(previous => [id, previous[1]]);
  const setReversePrimerId = (id: number | null | '') => setPrimerIds(previous => [previous[0], id]);
  const [minimalAnnealing, setMinimalAnnealing, annealingHint] = useLengthField(source.id, 'minimalAnnealing', 12);
  const [allowedMismatches, setAllowedMismatches] = useTaskParameter<number | string>('allowedMismatches', 0);

  const { id: sourceId, input: sourceInput } = source;
  const [inputIds, setInputIds] = useTaskParameter('inputIds', sourceInput.map(edge => edge.sequence));
  const inputSequences = useSelector((state: AssemblyState) => inputIds.flatMap(id => state.cloning.sequences.filter(sequence => sequence.id === id)), shallowEqual);
  const inputContainsTemplates = inputSequences.some((sequence) => sequence.type === 'TemplateSequence');
  useSelector((state: AssemblyState) => state.cloning);
  const [minimalHomology, setMinimalHomology, homologyHint] = useLengthField(source.id, 'minimalHomology', 20);
  const [allowPartialOverlap, setAllowPartialOverlap] = useTaskParameter('allowPartialOverlap', false);
  const [circularOnly, setCircularOnly] = useTaskParameter('circularOnly', assemblyType === 'GatewaySource');
  const [bluntLigation, setBluntLigation] = useTaskParameter('bluntLigation', false);
  const [gatewaySettings, setGatewaySettings] = useTaskParameter<NonNullable<FormValues['gatewaySettings']>>('gatewaySettings', { greedy: false, reactionType: source.reaction_type ?? null, onlyMultiSite: true });
  const [enzymes, setEnzymes] = useTaskParameter<NonNullable<FormValues['enzymes']>>('enzymes', []);
  const [recombinases, setRecombinases] = useTaskParameter<NonNullable<FormValues['recombinases']>>('recombinases', []);
  const [reverseRecombinase, setReverseRecombinase] = useTaskParameter('reverseRecombinase', false);

  const { getConfirmedSequenceData } = useWorkbenchView();
  const anyInputIsLinear = inputIds.some(id => getConfirmedSequenceData(id)?.circular === false);

  const [inputContainsGenome, setInputContainsGenome] = useTaskParameter('inputContainsGenome', inputSequences.length !== 1 && anyInputIsLinear);


  // The first unmet prerequisite is shown beside the disabled preview action; null means the form is ready.
  const missingPrerequisite = (() => {
    if (inputIds.length === 0) return t('ui:taskDraft.chooseInputs');
    if (inputContainsTemplates) return t('ui:inputs_include_pending_products_open_the_corresponding_step_in_the_cloning_graph_prev');
    if (assemblyType === 'RestrictionAndLigationSource' && enzymes.length === 0) return t('ui:taskDraft.chooseEnzyme');
    if (assemblyType === 'GatewaySource' && gatewaySettings.reactionType === null) return t('ui:taskDraft.chooseReactionType');
    if (assemblyType === 'RecombinaseSource' && recombinases.length === 0) return t('ui:taskDraft.chooseRecombinase');
    if (overlapPcr && useOuterPrimers && circularOnly) return t('ui:taskDraft.outerPrimersRequireLinear');
    if (overlapPcr && useOuterPrimers && (!forwardPrimerId || !reversePrimerId)) return t('ui:taskDraft.completePrimers');
    return null;
  })();
  const preventSubmit = missingPrerequisite !== null;

  const flipAllowPartialOverlap = () => {
    setAllowPartialOverlap(!allowPartialOverlap);
    if (!allowPartialOverlap) {
      setBluntLigation(false);
    }
  };

  const flipBluntLigation = () => {
    setBluntLigation(!bluntLigation);
    if (!bluntLigation) {
      setAllowPartialOverlap(false);
    }
  };

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (preventSubmit) return;
    previewOperation({ method: ['GibsonAssemblySource', 'OverlapExtensionPCRLigationSource', 'InFusionSource', 'InVivoAssemblySource'].includes(assemblyType) ? 'gibson_assembly' : classNameToEndPointMap[assemblyType], targetSourceId: sourceId, inputIds: inputSequences.map(sequence => sequence.id), ...(overlapPcr ? { primerIds: useOuterPrimers && forwardPrimerId && reversePrimerId ? [forwardPrimerId, reversePrimerId] : [] } : {}), formValues: { minimalHomology, circularOnly, minimalAnnealing, allowedMismatches, allowPartialOverlap, bluntLigation, gatewaySettings, enzymes, recombinases, reverseRecombinase, inputContainsGenome } });
  };

  const onChangeInput = (newInputSequenceIds: Parameters<React.ComponentProps<typeof MultipleInputsSelector>['onChange']>[0]) => {
    const newInput = newInputSequenceIds.map((id) => ({ sequence: id }));
    // We prevent setting empty input
    if (newInput.length === 0) {
      return;
    }
    setInputIds(newInputSequenceIds);
  };

  return (
    <div className="assembly">
      <form onSubmit={onSubmit}>
        {!hideInputs && <FormControl fullWidth>
          <MultipleInputsSelector {...{
            inputSequenceIds: inputIds, targetSourceId: sourceId, onChange: onChangeInput, label: t('ui:assembly_inputs'),
          }}
          />
        </FormControl>}
        {missingPrerequisite !== null && <Typography variant="body2" color="text.secondary" role="status">{missingPrerequisite}</Typography>}
        {overlapPcr && <>
          <FormControlLabel control={<Checkbox checked={useOuterPrimers} onChange={event => { setUseOuterPrimers(event.target.checked); if (event.target.checked) setCircularOnly(false); }} />} label={t('ui:overlapPcr.outerPrimers')} />
          {useOuterPrimers && <>
            <PCRUnitForm sourceId={sourceId} primers={primers} forwardPrimerId={forwardPrimerId} reversePrimerId={reversePrimerId} onChangeForward={setForwardPrimerId} onChangeReverse={setReversePrimerId} />
            <TextField label={t('ui:minimal_annealing_length')} InputProps={{ endAdornment: <InputAdornment position="end">bp</InputAdornment> }} type="number" sx={sourceLengthFieldSx} helperText={annealingHint} value={minimalAnnealing} onChange={event => setMinimalAnnealing(event.target.value)} />
            <TextField label={t('ui:mismatches_allowed')} type="number" sx={sourceCountFieldSx} value={allowedMismatches} onChange={event => setAllowedMismatches(event.target.value)} />
          </>}
        </>}
        { ['GibsonAssemblySource', 'OverlapExtensionPCRLigationSource', 'InFusionSource', 'InVivoAssemblySource'].includes(assemblyType) && (
          <FormControl fullWidth>
            <TextField
              label={t('ui:minimal_homology_length')}
              helperText={homologyHint} value={minimalHomology}
              onChange={(e) => { setMinimalHomology(e.target.value); }}
              type="number" sx={sourceLengthFieldSx}
              InputProps={{
                endAdornment: <InputAdornment position="end">bp</InputAdornment>,
              }}
            />
          </FormControl>
        )}
        { (assemblyType === 'RestrictionAndLigationSource') && (
          <EnzymeSelect requireCuts value={enzymes} onChange={setEnzymes} label={undefined} placeholder={undefined} options={undefined} countsByName={undefined} comparisonCountsByName={undefined} comparisonLabel={undefined} />
        )}
        { (assemblyType === 'RecombinaseSource') && (
          <>
            <RecombinaseList recombinases={recombinases} setRecombinases={setRecombinases} />
            <FormControl fullWidth style={{ textAlign: 'left' }}>
              <FormControlLabel
                control={<Checkbox checked={reverseRecombinase} onChange={() => setReverseRecombinase(!reverseRecombinase)} />}
                label={(
                  <LabelWithTooltip
                    label={t('ui:reverse_reaction')}
                    tooltip={t('ui:include_the_reverse_reaction_of_each_recombinase_e_g_excision_in_addition_to_integrat')}
                  />
                )}
              />
            </FormControl>
            {(anyInputIsLinear && inputSequences.length > 1) && inputContainsGenome !== undefined && (
              <FormControl fullWidth style={{ textAlign: 'left' }}>
                <FormControlLabel
                  control={(
                    <Checkbox
                      data-testid="input-contains-genome-checkbox"
                      checked={inputContainsGenome}
                      onChange={() => setInputContainsGenome(prev => !prev)}
                    />
                  )}
                  label={(
                    <LabelWithTooltip
                      label={t('ui:input_contains_genome')}
                      tooltip={t('ui:select_this_option_if_any_of_the_linear_input_sequences_is_part_of_a_genome_this_will')}
                    />
                  )}
                />
              </FormControl>
            )}
          </>
        )}
        { (assemblyType === 'GatewaySource') && gatewaySettings.reactionType !== 'LR' && (
          <GatewayPrimerDesign inputIds={inputIds} greedy={gatewaySettings.greedy} reactionType={gatewaySettings.reactionType} />
        )}
        { (assemblyType === 'GatewaySource') && (
          <>
            <FormControl fullWidth>
              <InputLabel id="gateway-reaction-type-label">{t('ui:reaction_type')}</InputLabel>
              <Select
                labelId="gateway-reaction-type-label"
                id="gateway-reaction-type"
                value={gatewaySettings.reactionType || ''}
                onChange={(e) => setGatewaySettings({ ...gatewaySettings, reactionType: e.target.value })}
                label={t('ui:reaction_type')}
              >
                <MenuItem value="BP">BP</MenuItem>
                <MenuItem value="LR">LR</MenuItem>
              </Select>
            </FormControl>
            <FormControl fullWidth>
              <FormControlLabel
                control={<Checkbox checked={gatewaySettings.greedy} onChange={() => setGatewaySettings({ ...gatewaySettings, greedy: !gatewaySettings.greedy })} />}
                label={(
                  <LabelWithTooltip label={t('ui:greedy_attp_finder')} tooltip={t('ui:use_a_more_greedy_consensus_site_to_find_attp_sites_might_give_false_positives')} />
                )}
              />
            </FormControl>
            <FormControl fullWidth>
              <FormControlLabel
                control={<Checkbox checked={!gatewaySettings.onlyMultiSite} onChange={() => setGatewaySettings({ ...gatewaySettings, onlyMultiSite: !gatewaySettings.onlyMultiSite })} />}
                label={(
                  <LabelWithTooltip label={t('ui:single_site_recombination')} tooltip={getHelpSingleSite()} />
                )}
              />
            </FormControl>
          </>
        )}
        { ['RestrictionAndLigationSource', 'GibsonAssemblySource', 'LigationSource', 'OverlapExtensionPCRLigationSource', 'GatewaySource', 'InFusionSource', 'InVivoAssemblySource'].includes(assemblyType) && (
          <FormControl fullWidth style={{ textAlign: 'left' }}>
            <FormControlLabel control={<Checkbox disabled={overlapPcr && useOuterPrimers} checked={circularOnly} onChange={() => setCircularOnly(!circularOnly)} />} label={t('ui:circular_assemblies_only')} />
          </FormControl>
        )}
        { ['LigationSource'].includes(assemblyType) && (
          <FormControl fullWidth style={{ textAlign: 'left' }}>
            <FormControlLabel control={<Checkbox checked={allowPartialOverlap} onChange={flipAllowPartialOverlap} />} label={t('ui:allow_partial_overlaps')} />
          </FormControl>
        )}
        { (assemblyType === 'LigationSource') && (
          <FormControl fullWidth style={{ textAlign: 'left' }}>
            <FormControlLabel control={<Checkbox checked={bluntLigation} onChange={flipBluntLigation} />} label={t('ui:blunt_ligation')} />
          </FormControl>
        )}

        <SubmitButtonBackendAPI
          disabled={preventSubmit} requestStatus={requestStatus}
        >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
      </form>
    </div>
  );
}

export default SourceAssembly;
