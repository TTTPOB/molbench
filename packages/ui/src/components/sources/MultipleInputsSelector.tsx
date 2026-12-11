import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useWorkbenchView } from '../WorkbenchViewContext';
import { useSelector } from 'react-redux';
import { Box, Chip, InputLabel, MenuItem, Select } from '@mui/material';
import type { SelectChangeEvent } from '@mui/material';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type { ValidatedProject } from '@molbench/core/document/projectEnvelope';

type SequenceId = ValidatedProject['strategy']['sequences'][number]['id'];
type Choice = SequenceId | 'all';
type SelectorState = { cloning: ProjectSnapshotData & Pick<ValidatedProject, 'target' | 'replayRecipes'> };
interface MultipleInputsSelectorProps { inputSequenceIds: SequenceId[]; onChange: (ids: SequenceId[]) => void; label: string; targetSourceId?: number }
import { isEqual } from 'lodash-es';
import { blockedStepInputIds } from '@molbench/core/document/projectGraph';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

function MultipleInputsSelector({ inputSequenceIds, onChange, label, targetSourceId }: MultipleInputsSelectorProps) {
  const { t } = useTranslation('ui');
  const { getMaterialDisplayName } = useWorkbenchView();
  useSelector(({ cloning }: SelectorState) => cloning);
  const superseded = useSelector(({ cloning }: SelectorState) => [...supersededMaterialIds(cloning)], isEqual);
  const sequences = useSelector(({ cloning }: SelectorState) => cloning.sequences);
  const blocked = useSelector(({ cloning }: SelectorState) => [...blockedStepInputIds(cloning, targetSourceId)], isEqual);
  const sequenceNames = sequences.filter(sequence => !blocked.includes(sequence.id) && !superseded.includes(sequence.id))
    .map(sequence => ({ ...sequence, name: getMaterialDisplayName(sequence.id) })).sort((a, b) => a.id - b.id);
  const options = sequenceNames.map(sequence => sequence.id);

  const onInputChange = (event: SelectChangeEvent<Choice[]>) => {
    const selectedIds = event.target.value;
    // This multiple Select emits arrays; string autofill is irrelevant because this control does not participate in autofill.
    if (!Array.isArray(selectedIds)) return;
    if (selectedIds.includes('all')) {
      onChange(options);
    } else if (selectedIds.every((id): id is SequenceId => typeof id === 'number')) {
      onChange(selectedIds);
    }
  };

  return (
    <>
      <InputLabel id="demo-multiple-chip-label">{label}</InputLabel>
      <Select<Choice[]>
        labelId="demo-multiple-chip-label"
        id="demo-multiple-chip"
        multiple
        value={inputSequenceIds}
        onChange={onInputChange}
        label={label}
        // input={<OutlinedInput id="select-multiple-chip" label="Select input sequences" />}
        renderValue={() => (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
            {inputSequenceIds.map((value) => (
              <Chip key={value} label={`${value} - ${sequenceNames.find(sequence => sequence.id === value)?.name ?? getMaterialDisplayName(value)}`} />
            ))}
          </Box>
        )}
      >
        <MenuItem
          key="all"
          value="all"
        >
          <em>{t('ui:select_all')}</em>
        </MenuItem>
        {options.map((id, index) => (
          <MenuItem
            key={id}
            value={id}
          >
            {`${id} - ${sequenceNames[index].name}`}
          </MenuItem>
        ))}

      </Select>
    </>
  );
}

export default MultipleInputsSelector;
