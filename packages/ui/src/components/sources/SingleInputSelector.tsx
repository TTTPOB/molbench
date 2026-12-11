import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useWorkbenchView } from '../WorkbenchViewContext';
import { shallowEqual, useSelector } from 'react-redux';
import { FormHelperText, InputLabel, MenuItem, Select } from '@mui/material';
import { blockedStepInputIds } from '@molbench/core/document/projectGraph';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';
import type { SelectChangeEvent } from '@mui/material';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

type SequenceId = ValidatedProject['strategy']['sequences'][number]['id'];
type State = { cloning: ProjectSnapshotData & Pick<ValidatedProject, 'target' | 'replayRecipes'> };
interface SingleInputSelectorProps { selectedId: SequenceId | '' | null; onChange: (event: SelectChangeEvent<SequenceId | ''>) => void; label: React.ReactNode; targetSourceId?: number; allowUnset?: boolean; helperText?: React.ReactNode; disabled?: boolean }

function SingleInputSelector({ selectedId, onChange, label, targetSourceId, allowUnset = false, helperText = '', disabled = false }: SingleInputSelectorProps) {
  const { t } = useTranslation('ui');
  const labelId = React.useId();
  const { getMaterialDisplayName } = useWorkbenchView();
  useSelector(({ cloning }: State) => cloning);
  const superseded = useSelector(({ cloning }: State) => [...supersededMaterialIds(cloning)], shallowEqual);
  const sequences = useSelector(({ cloning }: State) => cloning.sequences);
  const blocked = useSelector(({ cloning }: State) => [...blockedStepInputIds(cloning, targetSourceId)], shallowEqual);
  const options = sequences.filter(sequence => !blocked.includes(sequence.id) && !superseded.includes(sequence.id));
  const sequenceOptions = options.map(sequence => ({ ...sequence, name: getMaterialDisplayName(sequence.id) })).sort((a, b) => a.id - b.id);
  const renderedOptions = sequenceOptions.map(({ id, name }) => (
    <MenuItem key={id} value={id}>
      {`${id} - ${name}`}
    </MenuItem>
  ));
  if (allowUnset) {
    renderedOptions.unshift(<MenuItem key="unset" value=""><em>{t('ui:none')}</em></MenuItem>);
  }
  return (
    <>
      <InputLabel id={labelId}>{label}</InputLabel>
      <Select<SequenceId | ''>
        value={selectedId !== null ? selectedId : ''}
        onChange={event => {
          const value = event.target.value;
          // Menu items emit numeric IDs (or the explicit unset value); this control does not participate in string autofill.
          if (typeof value === 'number' || value === '') onChange(event);
        }}
        labelId={labelId}
        label={label}
        disabled={disabled}
      >
        {renderedOptions}
      </Select>
      <FormHelperText>{helperText}</FormHelperText>
    </>
  );
}

export default SingleInputSelector;
