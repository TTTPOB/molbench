import React from 'react';
import { Alert, Box, Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation, errorDisplayMessage } from '@molbench/i18n';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import { SourceForm } from '@molbench/ui/components/sources/Source';
import NativeCandidateSummary from '@molbench/ui/components/sources/NativeCandidateSummary';
import { sourceDisplayName } from '@molbench/ui/components/sources/sourceDisplayName';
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
  disabled?: boolean;
  hasResult?: boolean;
  results?: (controls: React.ReactNode) => React.ReactNode;
  onClose: () => void;
}

/** One existing source form and its real candidates share the document's task sidebar. */
export default function TaskOperationPanel({ task, source, materials, primers, primerPair, titleProvidedBy, disabled, hasResult = false, results, onClose }: TaskOperationPanelProps) {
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
  const controls = <Stack spacing={1}>
    {error && <Alert severity="error">{error}</Alert>}
    {typeof task.parameters.selectionPreparationError === 'string' && <Alert severity="error" action={<Button onClick={() => run(() => view.previewTaskDraft())}>{t('selectionOperationContext.retry')}</Button>}>{task.parameters.selectionPreparationError}</Alert>}
    {task.parameters.selectionPreparationReady === true && task.inputIds.length === 1 && (task.parameters.inputPreparations as InputPreparation[] | undefined)?.some(preparation => !!preparation.primerDesign?.result) && <Alert severity="info">{t('selectionOperationContext.preparationReady')}</Alert>}
    {showPair && (pair.tmWarning ? <Alert severity="warning">{t('selectionOperationContext.tmDifference', { difference: pair.tmDifference?.toFixed(1) })}</Alert>
      : pair.tmDifference === null ? <Typography variant="body2">{t('selectionOperationContext.tmUnavailable')}</Typography> : null)}
    <Stack direction="row" alignItems="center" spacing={1} flexWrap="wrap" useFlexGap>
      {editing && <Typography component="h3" variant="subtitle2">{sourceDisplayName(sourceType)}</Typography>}
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        {hasResult && <Button size="small" onClick={() => setEditing(value => !value)}>{t(editing ? 'taskOperation.showResult' : 'taskOperation.editInputs')}</Button>}
        <Button size="small" variant="text" onClick={onClose}>{t('collab:resultPanelUx.collapseTask')}</Button>
        <Button size="small" color="error" variant="text" disabled={disabled} onClick={() => run(() => view.discardTaskDraft())}>{t('ui:taskDraft.discard')}</Button>
      </Stack>
    </Stack>
  </Stack>;
  // Results own one scrolling body and one fixed confirmation bar; task controls scroll with the body.
  if (hasResult && !editing) return <>{results?.(controls)}</>;
  return <ToolPanel titleProvidedBy={titleProvidedBy} title={sourceDisplayName(sourceType)} onClose={onClose}>
    {controls}
    {!task.method && <TextField select fullWidth size="small" SelectProps={{ MenuProps, onOpen }} label={t('taskOperation.method')} value="" onChange={event => {
      const selected = taskMethodDefaults(event.target.value);
      const inputIds = ['pcr', 'restriction'].includes(selected.method) ? task.inputIds.slice(0, 1) : task.inputIds;
      run(() => view.updateTaskDraft({ method: selected.method, inputIds, parameters: selected.parameters }));
    }}>{['pcr', 'restriction_ligation', 'restriction', 'gibson', 'overlap_pcr', 'golden_gate'].map(kind => {
      const labels: Record<string, string> = { pcr: 'pcr', restriction_ligation: 'restrictionLigation', restriction: 'restriction', gibson: 'gibson', overlap_pcr: 'overlapPcr', golden_gate: 'goldenGate' };
      return <MenuItem key={kind} value={kind}>{t('ui:selectionToolbar.operations.' + labels[kind])}</MenuItem>;
    })}</TextField>}
    <Box ref={inert} hidden={!editing || !task.method || !!preparationSelection} sx={{ '& form': { display: 'flex', flexDirection: 'column', gap: 1.5 } }}>
      <Stack spacing={1.5}>
        {!multiple && <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{materials.find(material => material.id === task.inputIds[0])?.name ?? '#' + task.inputIds[0]}</Typography>}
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
