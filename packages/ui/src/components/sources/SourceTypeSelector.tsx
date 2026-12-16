import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import React from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { Alert, InputLabel, ListSubheader, MenuItem, FormControl, Select } from '@mui/material';

import { startingSourceOptions } from './startingSourceOptions';
import { sourceTypeCategory } from './sourceTypeCategory';
import { useWorkbenchView } from '../WorkbenchViewContext';
import { useConfig } from '../../hooks/useConfig';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { SelectChangeEvent } from '@mui/material';



function SourceTypeSelector({ source }: { source: Pick<ProjectSnapshotData['sources'][number], 'type'> & { id?: number; input?: ProjectSnapshotData['sources'][number]['input'] } }) {
  const { t } = useTranslation('ui');
  const { id: sourceId, type: sourceType } = source;
  const { updateTaskDraft } = useWorkbenchView();
  const { externalRequestsEnabled } = useConfig();

  const category = sourceTypeCategory(sourceType);
  const type = category;
  const [error, setError] = React.useState('');
  const onChange = (event: SelectChangeEvent<string>) => {
    const type = event.target.value;
    setError('');
    void updateTaskDraft({ targetSourceId: sourceId, method: sourceTaskMethod(type), parameters: { sourceType: type } })
      .catch(cause => setError(t('ui:method_change_failed', { reason: errorDisplayMessage(cause) })));
  };
  const inputSequences = useSelector((state: { cloning: ProjectSnapshotData }) => (source.input ?? []).flatMap(ref => state.cloning.sequences.filter(sequence => sequence.id === ref.sequence)), shallowEqual);
  const sequencesExist = useSelector((state: { cloning: ProjectSnapshotData }) => state.cloning.sequences.length > 0, shallowEqual);
  const options: React.ReactElement<{ children: string }>[] = [];
  if (inputSequences.length === 0) {
    const starts = startingSourceOptions({ externalRequestsEnabled }, sequencesExist);
    for (const item of starts) {
      if (!item.common && !options.some(option => option.type === ListSubheader)) options.push(<ListSubheader key="other">{t('ui:startingMaterial.other')}</ListSubheader>);
      options.push(<MenuItem key={item.type} value={typeof item.type === 'string' ? item.type : undefined}>{t(item.label)}</MenuItem>);
    }
  } else {
    // See https://github.com/OpenCloning/OpenCloning_frontend/issues/101
    if (inputSequences.length < 2) {
      options.push(<MenuItem key="RestrictionEnzymeDigestionSource" value="RestrictionEnzymeDigestionSource">{t('ui:restriction')}</MenuItem>);
      options.push(<MenuItem key="PCRSource" value="PCRSource">{t('ui:selectionToolbar.operations.pcr')}</MenuItem>);
      options.push(<MenuItem key="PolymeraseExtensionSource" value="PolymeraseExtensionSource">{t('ui:polymerase_extension')}</MenuItem>);
    }
    options.push(<MenuItem key="LigationSource" value="LigationSource">{t('ui:ligation')}</MenuItem>);
    options.push(<MenuItem key="GibsonAssemblySource" value="GibsonAssemblySource">{t('ui:gibson_assembly')}</MenuItem>);
    options.push(<MenuItem key="HomologousRecombinationSource" value="HomologousRecombinationSource">{t('ui:homologous_recombination')}</MenuItem>);
    options.push(<MenuItem key="CRISPRSource" value="CRISPRSource">{t('ui:operationTypes.crispr')}</MenuItem>);
    options.push(<MenuItem key="RestrictionAndLigationSource" value="RestrictionAndLigationSource">{t('ui:restriction_ligation_golden_gate')}</MenuItem>);
    options.push(<MenuItem key="OverlapExtensionPCRLigationSource" value="OverlapExtensionPCRLigationSource">{t('ui:join_overlap_extension_pcr_fragments')}</MenuItem>);
    options.push(<MenuItem key="InFusionSource" value="InFusionSource">{t('ui:operationTypes.inFusion')}</MenuItem>);
    options.push(<MenuItem key="InVivoAssemblySource" value="InVivoAssemblySource">{t('ui:in_vivo_assembly')}</MenuItem>);
    options.push(<MenuItem key="GatewaySource" value="GatewaySource">{t('ui:operationTypes.gateway')}</MenuItem>);
    options.push(<MenuItem key="CreLoxRecombinationSource" value="CreLoxRecombinationSource">{t('ui:cre_lox_recombination')}</MenuItem>);
    options.push(<MenuItem key="RecombinaseSource" value="RecombinaseSource">{t('ui:recombinase')}</MenuItem>);
  }

  // Sort options by text content
  if (inputSequences.length) options.sort((a, b) => a.props.children.localeCompare(b.props.children));

  const fieldLabel = inputSequences.length === 0 ? t('ui:material_source') : t('ui:operation');
  return (
    <>
      {!sourceType && (<h2 className="empty-source-title">{inputSequences.length === 0 ? t('ui:choose_material_source') : t('ui:choose_cloning_operation')}</h2>)}
      <FormControl fullWidth>
        <InputLabel id={`select-source-${sourceId}-label`}>{fieldLabel}</InputLabel>
        <Select
          value={type || ''}
          onChange={onChange}
          labelId={`select-source-${sourceId}-label`}
          // Note how you have to set the label in two places
          // see https://stackoverflow.com/questions/67064682/material-ui-outlined-select-label-is-not-rendering-properly
          label={fieldLabel}
        >
          {!externalRequestsEnabled && category === 'RepositoryIdSource' && <MenuItem value={category} disabled>{t('ui:public_database')}</MenuItem>}
          {options}
        </Select>
      </FormControl>
      {error && <Alert severity="error">{error}</Alert>}
    </>

  );
}

export default SourceTypeSelector;
