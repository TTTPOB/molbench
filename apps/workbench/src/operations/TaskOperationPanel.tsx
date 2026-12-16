import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import OperationTypeIcon, { operationChoices } from '@molbench/ui/components/OperationTypeIcon';
import { SourceForm } from '@molbench/ui/components/sources/Source';
import NativeCandidateSummary from '@molbench/ui/components/sources/NativeCandidateSummary';
import { taskDisplayName } from '@molbench/ui/components/sources/sourceDisplayName';
import { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import useSelectMenuProps from '@molbench/ui/components/form/useSelectMenuProps';
import InputPreparationEditor from './InputPreparationEditor.tsx';
import TaskTargetRegionEditor, { taskPrimerDesignDefaults } from './TaskTargetRegionEditor.tsx';
import type { InputPreparation, TaskPrimerDesign } from '@molbench/core/operations/operationTask';
import type { SelectionPreparation } from '@molbench/core/operations/selectionOperationContext';
import { taskMethodDefaults } from '@molbench/core/operations/taskMethods';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import type { TaskDraft } from '@molbench/core/document/controller';
import type { ViewSelection } from '@molbench/core/editor/viewTypes';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

export interface TaskOperationPanelProps {
  task: TaskDraft;
  source: React.ComponentProps<typeof SourceForm>['source'];
  materials: readonly { id: number; name: string }[];
  primers: ProjectSnapshotData['primers'];
  primerPair?: React.ComponentProps<typeof SourceForm>['primerPair'];
  titleProvidedBy?: string;
  onDiscarded?: () => void;
  disabled?: boolean;
  hasResult?: boolean;
  results?: (controls: React.ReactNode) => React.ReactNode;
}

/** One existing source form and its real candidates share the document's task sidebar. */
export default function TaskOperationPanel({ task, source, materials, primers, primerPair, titleProvidedBy, onDiscarded, disabled, hasResult = false, results }: TaskOperationPanelProps) {
  const { t } = useTranslation('collab');
  const view = useWorkbenchView();
  const [editing, setEditing] = React.useState(!hasResult);
  const [error, setError] = React.useState('');
  const { MenuProps, onOpen } = useSelectMenuProps();
  React.useEffect(() => setEditing(!hasResult), [hasResult]);
  const multiple = !['pcr', 'restriction'].includes(task.method);
  const sourceType = typeof source.type === 'string' ? source.type : null;
  const primerDesign = task.parameters.primerDesign as TaskPrimerDesign | undefined;
  const newPcr = task.method === 'pcr' && task.targetSourceId === null;
  const pair = task.parameters.selectionPrimerPair as Extract<SelectionPreparation, { kind: 'primers' }> | undefined;
  const pairSequenceId = (task.parameters.selection as ViewSelection | undefined)?.sequenceId;
  const samePair = (ids: readonly number[] | null | undefined) => !!pair && ids?.[0] === pair.primerIds[0] && ids?.[1] === pair.primerIds[1];
  const showPair = pair && pairSequenceId !== undefined && (multiple
    ? (task.parameters.inputPreparations as InputPreparation[] | undefined)?.some(input => task.inputIds[input.inputIndex] === pairSequenceId && samePair(input.primerIds))
    : task.inputIds[0] === pairSequenceId && samePair(task.parameters.primerIds as number[] | undefined));
  const preparationSelection = task.parameters.preparationSelection;
  const run = (operation: () => Promise<unknown>) => {
    setError('');
    void operation().catch(cause => setError(errorDisplayMessage(cause)));
  };
  const inert = React.useCallback((element: HTMLDivElement | null) => element?.toggleAttribute('inert', !!disabled), [disabled]);
  const materialName = (id: number) => materials.find(material => material.id === id)?.name ?? '#' + id;
  const methodName = taskDisplayName(sourceType, task.parameters.taskType, {
    source: source.id === undefined ? null : source, readMolecule: view.getConfirmedSequenceData,
  });
  const taskTitle = task.targetSourceId !== null
    ? t('taskOperation.editStep', { name: source.output_name ? t('selectionTaskConflict.input', { name: source.output_name, id: task.targetSourceId }) : '#' + task.targetSourceId })
    : t('taskOperation.newTask');
  const inputLabel = t(task.method === 'pcr' ? 'taskOperation.template' : 'taskOperation.input', { number: 1 });
  const context = <Stack spacing={0.25} sx={{ overflowWrap: 'anywhere' }}>
    <Typography component="h2" variant="subtitle1" sx={{ fontWeight: 600 }}>{taskTitle}</Typography>
    {task.method && <Typography variant="body2" color="text.secondary">{methodName}</Typography>}
    {task.inputIds.length > 0 && (!task.method || !multiple) && <Typography variant="body2">
      {t('taskOperation.materialContext', { label: inputLabel, name: task.inputIds.map(materialName).join(t('shared.listSeparator')) })}
    </Typography>}
  </Stack>;
  const discard = <Button size="small" color="error" disabled={disabled} onClick={() => run(async () => { await view.discardTaskDraft(); onDiscarded?.(); })}>{t('ui:taskDraft.discard')}</Button>;
  const notices = <>
    {error && <Alert severity="error">{error}</Alert>}
    {typeof task.parameters.selectionPreparationError === 'string' && <Alert severity="error" action={<Button onClick={() => run(() => view.previewTaskDraft())}>{t('selectionOperationContext.retry')}</Button>}>{task.parameters.selectionPreparationError}</Alert>}
    {task.parameters.selectionPreparationReady === true && task.inputIds.length === 1 && (task.parameters.inputPreparations as InputPreparation[] | undefined)?.some(preparation => !!preparation.primerDesign?.result) && <Alert severity="info">{t('selectionOperationContext.preparationReady')}</Alert>}
    {showPair && (pair.tmWarning ? <Alert severity="warning">{t('selectionOperationContext.tmDifference', { difference: pair.tmDifference?.toFixed(1) })}</Alert>
      : pair.tmDifference === null ? <Typography variant="body2">{t('selectionOperationContext.tmUnavailable')}</Typography> : null)}
  </>;
  // Results own one scrolling body and one fixed confirmation bar.
  if (hasResult && !editing) return <>{results?.(<Stack spacing={1}>
    {context}
    {notices}
    <Stack direction="row" justifyContent="space-between" flexWrap="wrap" useFlexGap>
      <Button size="small" onClick={() => setEditing(true)}>{t('taskOperation.editInputs')}</Button>
      {discard}
    </Stack>
  </Stack>)}</>;
  return <ToolPanel titleProvidedBy={titleProvidedBy} title={t('taskOperation.task')} summary={context} actions={<>
    {hasResult && <Button size="small" onClick={() => setEditing(false)}>{t('taskOperation.showResult')}</Button>}
    {discard}
  </>}>

    {notices}
    {!task.method && <Stack ref={inert} spacing={0.5}>
      <Typography component="h3" variant="subtitle2">{t('taskOperation.chooseMethod')}</Typography>
      {operationChoices.map(({ method: kind, label, icon }) => <Button key={kind} startIcon={<OperationTypeIcon type={icon} decorative />}
        sx={{ justifyContent: 'flex-start', textAlign: 'start', '& .MuiButton-startIcon': { color: 'text.secondary' } }}
        onClick={() => {
          const selected = taskMethodDefaults(kind);
          const inputIds = ['pcr', 'restriction'].includes(selected.method) ? task.inputIds.slice(0, 1) : task.inputIds;
          run(() => view.updateTaskDraft({ method: selected.method, inputIds, parameters: selected.parameters }));
        }}>{t('ui:selectionToolbar.operations.' + label)}</Button>)}
    </Stack>}
    <Box ref={inert} hidden={!editing || !task.method || !!preparationSelection} sx={{ '& form': { display: 'flex', flexDirection: 'column', gap: 1.5 } }}>
      <Stack spacing={1.5}>
        {multiple && <InputPreparationEditor task={task} materials={materials} primers={primers} onOpenPrimers={() => view.onNavigateView?.('primers')}
          onChange={(inputIds, inputPreparations) => view.updateTaskDraft({ inputIds, parameters: { inputPreparations } })} onError={cause => setError(errorDisplayMessage(cause))} />}
        {newPcr && <TextField select fullWidth size="small" SelectProps={{ MenuProps, onOpen }} label={t('taskOperation.primerMode')} value={primerDesign ? 'design' : 'existing'} onChange={event => {
          const template = view.getConfirmedSequenceData(task.inputIds[0]);
          if (event.target.value === 'design' && template) run(async () => view.updateTaskDraft({ parameters: { primerIds: null, primerDesign: taskPrimerDesignDefaults(task, task.inputIds[0], template) } }));
          else run(() => view.updateTaskDraft({ parameters: { primerDesign: null } }));
        }}><MenuItem value="existing">{t('taskOperation.useExistingPrimers')}</MenuItem><MenuItem value="design">{t('taskOperation.designPrimers')}</MenuItem></TextField>}
        {newPcr && primerDesign ? <Stack spacing={1.5}>
          <TaskTargetRegionEditor sequenceId={task.inputIds[0]} design={primerDesign}
            onChange={design => view.updateTaskDraft({ parameters: { primerDesign: design } })} />
          <Button sx={{ alignSelf: 'flex-start' }} variant="contained" onClick={() => run(() => view.previewTaskDraft())}>{t('taskOperation.previewResults')}</Button>
        </Stack> : <SourceForm source={source} primerPair={primerPair} allowSidebarSelection showTypeSelector={false} hideTaskActions hideInputs={multiple} previewOperation={() => view.previewTaskDraft()} previewMaterial={view.previewMaterial} />}
      </Stack>
    </Box>
    {preparationSelection && <Stack spacing={1.5}>
      <Typography variant="subtitle2">{t('taskOperation.selectPreparation', { number: preparationSelection.inputIndex + 1 })}</Typography>
      <Button onClick={() => run(() => view.updateTaskDraft({ parameters: { preparationSelection: null } }))}>{t('taskOperation.editInputs')}</Button>
      {preparationSelection.candidates.map(candidate => <Stack key={candidate.index} spacing={1}>
        {candidate.sequence && <NativeCandidateSummary candidate={{ sequence: candidate.sequence }} />}
        <Button variant="text" onClick={() => run(async () => {
        const inputPreparations = (task.parameters.inputPreparations ?? []) as InputPreparation[];
        await view.updateTaskDraft({ parameters: { inputPreparations: inputPreparations.map(item => item.inputIndex === preparationSelection.inputIndex ? { ...item, candidateIndex: candidate.index } : item) } });
        await view.previewTaskDraft();
      })}>{t('taskOperation.candidate', { number: candidate.index + 1, length: candidate.sequence ? recordMolecule(candidate.sequence).sequence.length : 0 })}</Button></Stack>)}
    </Stack>}
  </ToolPanel>;
}
