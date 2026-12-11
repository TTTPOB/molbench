import { useTaskParameter } from './sourceParameters';
import { useTranslation } from '@molbench/i18n';
import { FormControl, InputLabel, MenuItem, Select } from '@mui/material';
import React from 'react';
import AddCircleIcon from '@mui/icons-material/AddCircle';
import SubmitButtonBackendAPI from '../form/SubmitButtonBackendAPI';
import ObjectTable from '../ObjectTable';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

function stringFields(value: ProjectSnapshotData['sources'][number]['options'][number]['info']) {
  const fields: Record<string, string> = {};
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, field] of Object.entries(value)) if (typeof field === 'string') fields[key] = field;
  }
  return fields;
}
interface CollectionSourceProps {
  source: Pick<ProjectSnapshotData['sources'][number], 'id' | 'options'> & Partial<Pick<ProjectSnapshotData['sources'][number], 'image' | 'title' | 'description'>>;
  requestStatus: React.ComponentProps<typeof SubmitButtonBackendAPI>['requestStatus'];
  previewMaterial: (...args: Parameters<WorkbenchView['previewMaterial']>) => unknown;
}
function CollectionSource({ source, requestStatus, previewMaterial }: CollectionSourceProps) {
  const { t } = useTranslation('ui');
  const { id: sourceId, options, image: imageInfo, title, description } = source;
  const image = typeof imageInfo === 'string' ? imageInfo : Array.isArray(imageInfo) && typeof imageInfo[0] === 'string' ? imageInfo[0] : undefined;
  const imageWidth = Array.isArray(imageInfo) && typeof imageInfo[1] === 'string' ? imageInfo[1] : undefined;
  const [optionId, setOptionId] = useTaskParameter<string | null>('optionId', null);
  const { commitProjectChange } = useWorkbenchView();


  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    previewMaterial({ method: 'collection', targetSourceId: sourceId, formValues: { optionId } });
  };

  const onChange: NonNullable<React.ComponentProps<typeof Select<string>>['onChange']> = (event) => {
    setOptionId(event.target.value);
  };

  const turnIntoBlankSource = () => {
    setOptionId(null);
    commitProjectChange({ operation: 'previewUpdateStep', sourceId, inputIds: [], type: null, replace: true }).catch(() => {});
  };

  const selectedOption = options.find(option => option.optionId === optionId);
  return (
    <div className="collection-source">
      {typeof title === 'string' && title && <h2>{title}</h2>}
      {typeof description === 'string' && description && <p>{description}</p>}
      {image && <img src={image} width={imageWidth} alt={t('ui:collectionSourceIcon')} />}
      <form onSubmit={onSubmit}>
        <FormControl fullWidth>
          <InputLabel id="select-collection-source">{t('ui:select_a_sequence')}</InputLabel>
          <Select
            value={optionId ?? ''}
            onChange={onChange}
            labelId="select-collection-source"
            label={t('ui:select_a_sequence')}
            // Limits the height of the dropdown (adds scroll)
            MenuProps={{ PaperProps: { style: { maxHeight: 250 } } }}
          >
            <MenuItem onClick={turnIntoBlankSource} value="">
              <AddCircleIcon color="primary" />
              <em style={{ marginLeft: 8 }}>{t('ui:add_your_own')}</em>
            </MenuItem>
            {options.map((option) => typeof option.optionId === 'string' && (
              <MenuItem key={option.optionId} value={option.optionId} data-source-option-id={option.optionId}>
                {option.name}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        {selectedOption && (
          <>
            {typeof selectedOption.info === 'string' ? <p>{selectedOption.info}</p> : selectedOption.info && <ObjectTable object={stringFields(selectedOption.info)} />}
            <SubmitButtonBackendAPI
              requestStatus={requestStatus}
            >{t('collab:taskOperation.previewResults')}</SubmitButtonBackendAPI>
          </>
        )}
      </form>
    </div>

  );
}

export default CollectionSource;
