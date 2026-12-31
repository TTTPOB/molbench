import { useTranslation } from '@molbench/i18n';
import React from 'react';
import { useProjectSelector, useProjectView } from '../WorkbenchViewContext';
import { Box, Chip, InputLabel, MenuItem, Select } from '@mui/material';
import type { SelectChangeEvent } from '@mui/material';
import type { ValidatedProject } from '@molbench/core/document/projectModel';

type SequenceId = ValidatedProject['strategy']['sequences'][number]['id'];
type Choice = SequenceId | 'all';
interface MultipleInputsSelectorProps { inputSequenceIds: SequenceId[]; onChange: (ids: SequenceId[]) => void; label: string; targetSourceId?: number }
import { isEqual } from 'lodash-es';
import { blockedStepInputIds } from '@molbench/core/document/projectGraph';
import { supersededMaterialIds } from '@molbench/utils/projectMaterials';

function MultipleInputsSelector({ inputSequenceIds, onChange, label, targetSourceId }: MultipleInputsSelectorProps) {
  const { t } = useTranslation('ui');
  const { getMaterialDisplayName } = useProjectView();
  // A source rename changes option labels even when the sequence records are unchanged.
  useProjectSelector(project => project.sources);
  const superseded = useProjectSelector(cloning => [...supersededMaterialIds(cloning)], isEqual);
  const sequences = useProjectSelector(cloning => cloning.sequences);
  const blocked = useProjectSelector(cloning => [...blockedStepInputIds(cloning, targetSourceId)], isEqual);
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
