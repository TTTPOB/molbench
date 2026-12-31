import React from 'react';
import { Box, IconButton, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutline';
import { useTranslation } from '@molbench/i18n';
import SelectPrimerForm from '@molbench/ui/components/primers/SelectPrimerForm';
import EnzymeSelect from '@molbench/ui/components/form/EnzymeSelect';
import useSelectMenuProps from '@molbench/ui/components/form/useSelectMenuProps';
import type { InputPreparation } from '@molbench/core/operations/operationTask';
import { useProjectView } from '@molbench/ui/components/WorkbenchViewContext';
import TaskTargetRegionEditor, { taskPrimerDesignDefaults } from './TaskTargetRegionEditor.tsx';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { TaskDraft } from '@molbench/core/document/taskDraft';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

interface Props {
  task: TaskDraft;
  materials: readonly { id: number; name: string }[];
  primers: ProjectSnapshotData['primers'];
  onChange: (inputIds: number[], preparations: InputPreparation[]) => Promise<unknown>;
  onError: (error: unknown) => void;
  onOpenPrimers: () => void;
}

/** Preparation stays attached to an input position, including repeated uses of one template. */
export default function InputPreparationEditor({ task, materials, primers, onChange, onError, onOpenPrimers }: Props) {
  const { t } = useTranslation('collab');
  const { getConfirmedSequenceData } = useProjectView();
  const [model, setModel] = React.useState(task);
  const { MenuProps, onOpen } = useSelectMenuProps();
  const pending = React.useRef(0);
  const authoritative = React.useRef(task);
  authoritative.current = task;
  React.useEffect(() => { if (!pending.current) setModel(task); }, [task]);
  const publish = (inputIds: number[], inputPreparations: InputPreparation[]) => {
    setModel(previous => ({ ...previous, inputIds, parameters: { ...previous.parameters, inputPreparations } }));
    pending.current += 1;
    return onChange(inputIds, inputPreparations).catch(error => { setModel(authoritative.current); onError(error); }).finally(() => {
      pending.current -= 1;
    });
  };
  const preparations = (Array.isArray(model.parameters.inputPreparations) ? model.parameters.inputPreparations : []) as InputPreparation[];
  const update = (inputIndex: number, preparation: InputPreparation) => {
    return publish(model.inputIds, [...preparations.filter(item => item.inputIndex !== inputIndex), preparation]);
  };
  const reorder = (indices: number[]) => publish(indices.map(index => model.inputIds[index]), indices.flatMap((oldIndex, inputIndex) => {
    const preparation = preparations.find(item => item.inputIndex === oldIndex);
    return preparation ? [{ ...preparation, inputIndex, candidateIndex: undefined }] : [];
  }));
  return <Stack spacing={1.5}>
    {model.inputIds.map((id, inputIndex) => {
      const preparation = preparations.find(item => item.inputIndex === inputIndex) ?? { inputIndex, method: 'direct' as const };
      return <Box component="section" key={inputIndex} aria-label={t('taskOperation.input', { number: inputIndex + 1 })} sx={{ minWidth: 0, borderTop: 1, borderColor: 'divider', pt: 1.5 }}>
        <Stack spacing={1.5}>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto auto', alignItems: 'center', gap: .5 }}>
            <TextField select fullWidth SelectProps={{ MenuProps, onOpen }} sx={{ '& .MuiSelect-select': { whiteSpace: 'normal', overflowWrap: 'anywhere' } }} size="small" label={t('taskOperation.input', { number: inputIndex + 1 })} value={id} onChange={event => {
              publish(model.inputIds.map((value, index) => index === inputIndex ? Number(event.target.value) : value), preparations.filter(item => item.inputIndex !== inputIndex));
            }}>
              {materials.map(material => <MenuItem key={material.id} value={material.id}>{material.name}</MenuItem>)}
            </TextField>
            <Tooltip title={t('taskOperation.moveUp', { number: inputIndex + 1 })}><span><IconButton disabled={inputIndex === 0} aria-label={t('taskOperation.moveUp', { number: inputIndex + 1 })} onClick={() => {
              const indices = model.inputIds.map((_, index) => index);
              [indices[inputIndex - 1], indices[inputIndex]] = [indices[inputIndex], indices[inputIndex - 1]];
              reorder(indices);
            }}><ArrowUpward fontSize="small" /></IconButton></span></Tooltip>
            <Tooltip title={t('taskOperation.removeInput', { number: inputIndex + 1 })}><IconButton aria-label={t('taskOperation.removeInput', { number: inputIndex + 1 })} onClick={() => reorder(model.inputIds.map((_, index) => index).filter(index => index !== inputIndex))}><DeleteOutline fontSize="small" /></IconButton></Tooltip>
          </Box>
          <TextField select fullWidth size="small" SelectProps={{ MenuProps, onOpen }} label={t('taskOperation.preparation')} value={preparation.method}
            onChange={event => update(inputIndex, { inputIndex, method: event.target.value as InputPreparation['method'] })}>
            <MenuItem value="direct">{t('taskOperation.direct')}</MenuItem>
            <MenuItem value="pcr">{t('taskOperation.pcrFirst')}</MenuItem>
            <MenuItem value="restriction">{t('taskOperation.digestFirst')}</MenuItem>
          </TextField>
          {preparation.method === 'direct' && (task.parameters.selection as ViewSelection | undefined)?.sequenceId === id && <Typography variant="body2">{t('taskOperation.selectionPreparationHint')}</Typography>}
          {preparation.method === 'pcr' && <>
            <TextField select fullWidth size="small" SelectProps={{ MenuProps, onOpen }} label={t('taskOperation.primerMode')} value={preparation.primerDesign ? 'design' : 'existing'} onChange={event => {
              const molecule = getConfirmedSequenceData(id);
              try { update(inputIndex, { ...preparation, primerIds: undefined, primerDesign: event.target.value === 'design' && molecule ? taskPrimerDesignDefaults(task, id, molecule) : undefined, candidateIndex: undefined }); }
              catch (cause) { onError(cause); }
            }}><MenuItem value="existing">{t('taskOperation.useExistingPrimers')}</MenuItem><MenuItem value="design">{t('taskOperation.designPrimers')}</MenuItem></TextField>
            {preparation.primerDesign ? <TaskTargetRegionEditor sequenceId={id} design={preparation.primerDesign}
              onChange={primerDesign => update(inputIndex, { ...preparation, primerDesign, candidateIndex: undefined })} /> : <>
            <SelectPrimerForm label={t('ui:forward_primer')} primers={primers} templateId={id} selected={preparation.primerIds?.[0] || ''} goToPrimerTab={onOpenPrimers}
              onChange={value => update(inputIndex, { ...preparation, primerIds: [typeof value === 'number' ? value : 0, preparation.primerIds?.[1] ?? 0], candidateIndex: undefined })} />
            <SelectPrimerForm label={t('ui:reverse_primer')} primers={primers} templateId={id} selected={preparation.primerIds?.[1] || ''} goToPrimerTab={onOpenPrimers}
              onChange={value => update(inputIndex, { ...preparation, primerIds: [preparation.primerIds?.[0] ?? 0, typeof value === 'number' ? value : 0], candidateIndex: undefined })} />
            </>}
          </>}
          {preparation.method === 'restriction' && <EnzymeSelect requireCuts value={preparation.formValues?.enzymes ?? []}
            onChange={enzymes => update(inputIndex, { ...preparation, formValues: { ...preparation.formValues, enzymes }, candidateIndex: undefined })} />}
        </Stack>
      </Box>;
    })}
    <TextField select fullWidth size="small" SelectProps={{ MenuProps, onOpen }} label={t('taskOperation.addMaterial')} value="" onChange={event => publish([...model.inputIds, Number(event.target.value)], preparations)}>
      {materials.map(material => <MenuItem key={material.id} value={material.id}>{material.name}</MenuItem>)}
    </TextField>
  </Stack>;
}
