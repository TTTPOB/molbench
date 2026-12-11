import React from 'react';
import { useTranslation } from '@molbench/i18n';
import { Alert, Box, Button, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { parseProjectArchive } from '@molbench/core/document/projectArchive';
import type { ProjectReferenceKind } from '@molbench/protocol/schema';
import ReferenceFilePicker from './ReferenceFilePicker.tsx';

import WorkbenchDialog from '@molbench/ui/components/dialogs/WorkbenchDialog';
import { SourceForm } from '@molbench/ui/components/sources/Source';
import { startingSourceOptions } from '@molbench/ui/components/sources/startingSourceOptions';
import { useConfig } from '@molbench/ui/hooks/useConfig';
import WorkbenchViewContext, { useWorkbenchView } from '@molbench/ui/components/WorkbenchViewContext';
import StepProductEnds from '@molbench/ui/components/StepProductEnds';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { sourceTaskMethod } from '@molbench/core/operations/taskMethods';
import { useWorkbench } from '../workspace/WorkbenchContext';
import { candidateDisplayPreview } from '../operations/candidateLabels';
import CandidatePanel from '../operations/CandidatePanel';
import LoadingState from '@molbench/ui/components/LoadingState';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';
import { OPERATIONS } from '@molbench/protocol/operations';
import type { Command } from '@molbench/protocol';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import type { WorkspaceCommandInput } from '../session/workspaceCommands.ts';
import type { CommandResult } from '../../../bridge/session.ts';
type ProjectChangeOperation = { [Operation in keyof typeof OPERATIONS]: typeof OPERATIONS[Operation]['projectChange'] extends true ? Operation : never }[keyof typeof OPERATIONS];
type PreviewOperation = ProjectChangeOperation | 'previewMaterial' | 'previewOperation' | 'previewImportMaterials';
type PreviewCommand = WorkspaceCommandInput<Command<PreviewOperation>>;
type SourcePreviewOperation = { [Operation in PreviewOperation]: 'source' extends keyof typeof OPERATIONS[Operation]['params'] ? Operation : never }[PreviewOperation];
type PreviewResult = CommandResult<PreviewOperation>;
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
function isProjectChange(command: Command): command is Command<ProjectChangeOperation> { return OPERATIONS[command.operation].projectChange; }
function hasSourceParameter(command: PreviewCommand): command is WorkspaceCommandInput<Command<SourcePreviewOperation>> {
  return Object.hasOwn(OPERATIONS[command.operation].params, 'source');
}

// Reuses source forms and the authoritative preview/candidate commit; no graph placeholder is created.
export default function StartingMaterialDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('ui');
  const config = useConfig();
  const callbacks = useWorkbenchView();
  const workbench = useWorkbench();
  if (!workbench?.state) throw businessError('WORKBENCH_UNINITIALIZED');
  const { state, invoke, setProjectSection, view } = workbench;
  const choices = startingSourceOptions(config, !!state.project.strategy.sequences.length);
  const pendingTask = state.taskDraft;
  const pendingSource = isRecord(pendingTask?.parameters.source) ? pendingTask.parameters.source : null;
  const pendingType = typeof pendingTask?.parameters.sourceType === 'string' ? pendingTask.parameters.sourceType
    : typeof pendingSource?.type === 'string' ? pendingSource.type : null;
  const ownsTask = pendingTask?.targetSourceId === null && (choices.some(choice => choice.type === pendingType && sourceTaskMethod(choice.type) === pendingTask.method)
    || pendingTask.method === '' && pendingTask.inputIds.length === 0 && pendingSource?.type === null);
  const task = ownsTask ? pendingTask : null;
  const type = ownsTask ? pendingType : null;
  const setType = (type: string | null | undefined) => {
    if (pendingTask && !ownsTask) { setError(businessErrorData(businessError('TASK_DRAFT_ACTIVE'))); return; }
    void callbacks.updateTaskDraft({ method: sourceTaskMethod(type), targetSourceId: null, inputIds: [], parameters: { sourceType: type, source: { type } } })
      .catch(cause => setError(businessErrorData(cause)));
  };
  const [referenceFile, setReferenceFile] = React.useState<{ handle: FileSystemFileHandle; name: string } | null>(null);
  const referenceKindId = React.useId();
  const [referenceKind, setReferenceKind] = React.useState<ProjectReferenceKind>('PROJECT_TARGET');
  const previewReference = async () => {
    if (!referenceFile) return;
    setError('');
    try {
      await invoke(r => r.run({ operation: 'previewAddProjectReference', referenceFile: referenceFile.handle, kind: referenceKind, content: 'full' }));
      onClose();
    } catch (cause) { setError(businessErrorData(cause)); }
  };
  const [ownedPreview, setOwnedPreview]
 = React.useState<string | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [error, setError] = React.useState<ReturnType<typeof businessErrorData> | string>('');
  const source = React.useMemo<NewSourceDraft | null>(() => type ? { type, input: [] } : null, [type]);
  const rawPreview = state.preview && (task?.previewId === state.preview.previewId || ownedPreview && state.preview.candidates.some(candidate => candidate.candidateId === ownedPreview)) ? state.preview : null;
  const preview = candidateDisplayPreview(rawPreview);
  const selected = rawPreview?.candidates.find(candidate => candidate.candidateId === selectedId);
  const product = selected?.sequence || selected?.imported?.[0]?.sequence;
  const productData = React.useMemo(() => product ? recordMolecule(product) : null, [product]);
  const adoptPreview = (result: PreviewResult | CommandResult<'previewTaskDraft'>) => {
    if (result === null || typeof result !== 'object' || !('candidates' in result)) throw businessError('CANDIDATE_REQUIRED');
    const first = result.candidates[0];
    if (!first) throw businessError('CANDIDATE_REQUIRED');
    setOwnedPreview(first.candidateId);
    setSelectedId(result.candidates.length === 1 ? result.candidates[0].candidateId : null);
    return result;
  };
  const runPreview = (command: PreviewCommand) => invoke(async r => {
    if (!source) throw businessError('INVALID_REQUEST', {}, { field: 'source' });
    let result: PreviewResult;
    if (hasSourceParameter(command)) {
      const suppliedSource = command.source;
      if (suppliedSource !== undefined && !isRecord(suppliedSource)) throw businessError('INVALID_REQUEST', {}, { field: 'source' });
      result = await r.run<Command<SourcePreviewOperation>>({ ...command, source: { ...source, ...suppliedSource }, humanConfirmation: true });
    } else {
      result = await r.run<Command<Exclude<PreviewOperation, SourcePreviewOperation>>>({ ...command, humanConfirmation: true });
    }
    return adoptPreview(result);
  });
  const discard = async () => {
    if (rawPreview) await invoke(r => r.run({ operation: 'discardPreview' }));
    setOwnedPreview(null); setSelectedId(null);
  };
  const cancel = () => onClose();
  const abandon = async () => {
    try {
      const choice = await callbacks.requestDecision({ title: t('ui:taskDraft.closeTitle'), message: t('ui:taskDraft.discardWarning'), options: [
        { value: 'keep', label: t('ui:cancel') }, { value: 'discard', label: t('ui:taskDraft.discard'), destructive: true, primary: true },
      ] });
      if (choice !== 'discard') return;
      await callbacks.discardTaskDraft(); onClose();
    } catch (cause) { setError(businessErrorData(cause)); }
  };
  const commit = async (candidateId: string) => {
    if (!rawPreview) throw businessError('STALE_PREVIEW');
    await invoke(async r => {
      const { outputIds: [id] } = await r.run({ operation: 'commitCandidate', candidateId, baseState: rawPreview.baseState });
      await r.run({ operation: 'discardPreview' });
      await r.selectSequence(id);
      setProjectSection('sequence');
    });
    onClose();
  };
  return <WorkbenchDialog title={t('ui:add_starting_material')} maxWidth="md" onClose={cancel} closeDisabled={view.busy}
    actions={<>{task && <Button variant="text" color="error" disabled={view.busy} onClick={abandon}>{t('ui:taskDraft.discard')}</Button>}<Button variant="text" disabled={view.busy} onClick={cancel}>{t('ui:taskDraft.collapse')}</Button></>}>
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{errorDisplayMessage(error)}</Alert>}
    {view.busy && <LoadingState label={t('common:loadingState.working')} />}
    <Box hidden={view.busy}>{referenceFile ? <Stack spacing={1.5} alignItems="flex-start">
      <Typography variant="body2">{referenceFile.name}</Typography>
      <TextField id={referenceKindId} select size="small" label={t('collab:projectReferences.kind')} value={referenceKind}
        onChange={event => setReferenceKind(event.target.value === 'MOLECULE_ROOT' ? 'MOLECULE_ROOT' : 'PROJECT_TARGET')}>
        <MenuItem value="PROJECT_TARGET">{t('collab:projectReferences.projectTarget')}</MenuItem>
        <MenuItem value="MOLECULE_ROOT">{t('collab:projectReferences.moleculeRoot')}</MenuItem>
      </TextField>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" onClick={previewReference}>{t('collab:projectReferences.preview')}</Button>
        <Button onClick={() => { setReferenceFile(null); setError(''); }}>{t('ui:startingMaterial.changeSource')}</Button>
      </Stack>
    </Stack> : !type ? <Stack spacing={1.5}>

      {choices.filter(choice => choice.common).map(choice => <Button key={choice.type} color="primary" sx={{ p: 2, justifyContent: 'flex-start', textAlign: 'left', textTransform: 'none' }} onClick={() => setType(choice.type)}>
        <Box><Typography component="span" display="block" fontWeight={600}>{t(choice.label)}</Typography><Typography component="span" display="block" variant="body2" color="text.secondary">{choice.hint ? t(choice.hint) : ''}</Typography></Box>
      </Button>)}
      {/* The entry stays visible while a task is unfinished; a disabled button shows no tooltip, so the reason sits on a wrapper. */}
      <Tooltip title={pendingTask ? t('ui:taskDraft.otherTask') : ''}>
        <Box>
          <ReferenceFilePicker disabled={!!pendingTask} label={t('collab:projectReferences.entry')} description={t('collab:projectReferences.entryHint')} onPick={async ({ file, handle }) => {
            const archive = await parseProjectArchive(file, { lazy: true });
            setReferenceKind(archive.document?.kind === 'molecule' ? 'MOLECULE_ROOT' : 'PROJECT_TARGET');
            setReferenceFile({ handle, name: file.name });
          }} />
        </Box>
      </Tooltip>
      {choices.some(choice => !choice.common) && <details>
<summary>{t('ui:startingMaterial.other')}</summary><Stack>{choices.filter(choice => !choice.common).map(choice => <Button variant="text" key={choice.type} onClick={() => setType(choice.type)}>{t(choice.label)}</Button>)}</Stack></details>}
    </Stack> : <>
      {!preview && <Button variant="text" disabled={view.busy} sx={{ mb: 1.5 }} onClick={() => setType(null)}>{t('ui:startingMaterial.changeSource')}</Button>}
      {source && <Box hidden={!!preview}><WorkbenchViewContext.Provider value={{ ...callbacks, previewTaskDraft: () => invoke(async r => adoptPreview(await r.run({ operation: 'previewTaskDraft', content: 'full', humanConfirmation: true }))), commitProjectChange: async command => {
        if (!isProjectChange(command)) throw businessError('UNKNOWN_OPERATION');
        try { const result = await runPreview(command); return result.candidates[0]; }
        catch (cause) { setError(businessErrorData(cause)); throw cause; }
      } }}><SourceForm source={source} hideTaskActions showTypeSelector={false} autoOpenFile={type === 'UploadedFileSource'} previewMaterial={command => runPreview({ ...command, operation: 'previewMaterial', content: 'full' })} previewOperation={command => runPreview({ ...command, operation: 'previewOperation', content: 'full' })} /></WorkbenchViewContext.Provider></Box>}
      {preview && <>
        {product && product.id !== undefined && productData && !productData.circular && <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}><StepProductEnds sequenceId={product.id} sequenceData={productData} contextBases={60} /></Box>}
        <CandidatePanel compact commitLabel={t('ui:startingMaterial.confirm')} preview={preview} selectedCandidateId={selectedId} onSelect={setSelectedId} onCommit={commit} onDiscard={discard} disabled={view.busy}
          onMaterialSelection={(candidateId, selectedRecords) => runPreview({ operation: 'previewImportMaterials', content: 'full', candidateId, selectedRecords, baseState: rawPreview?.baseState })} />
        <Button variant="text" disabled={view.busy} onClick={discard}>{t('ui:startingMaterial.editInput')}</Button>
      </>}
    </>}</Box>
  </WorkbenchDialog>;
}
