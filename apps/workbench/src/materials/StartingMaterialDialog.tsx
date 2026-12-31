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
import { useTaskDraftActions } from '@molbench/ui/components/WorkbenchViewContext';
import ToolPanel from '@molbench/ui/components/ToolPanel';
import { operationTaskSource } from '@molbench/core/operations/taskMethods';
import { isStartingMaterialTask } from '../operations/startingMaterialTask';
import StepProductEnds from '@molbench/ui/components/StepProductEnds';
import { recordMolecule } from '@molbench/utils/sequenceRecord';
import { useWorkbench } from '../workspace/WorkbenchContext';
import { candidateDisplayPreview } from '../operations/candidateLabels';
import CandidatePanel from '../operations/CandidatePanel';
import { selectImportRecords } from '../operations/candidateActions.ts';
import LoadingState from '@molbench/ui/components/LoadingState';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { errorDisplayMessage } from '@molbench/i18n';

type Presentation = { onClose: () => void } | { titleProvidedBy?: string; onDiscarded?: () => void };

export default function StartingMaterialDialog({ onClose }: { onClose: () => void }) {
  return <StartingMaterialTask onClose={onClose} />;
}

export function StartingMaterialTask(props: Presentation) {
  const { t } = useTranslation('ui');
  const config = useConfig();
  const taskDraft = useTaskDraftActions();
  const workbench = useWorkbench();
  if (!workbench?.state) throw businessError('WORKBENCH_UNINITIALIZED');
  const { state, invoke, view, candidateId, setCandidateId } = workbench;
  const disabled = view.busy || !!state.draft;
  const choices = startingSourceOptions(config, !!state.project.strategy.sequences.length);
  const pendingTask = state.taskDraft;
  const task = isStartingMaterialTask(pendingTask) ? pendingTask : null;
  const [changingSource, setChangingSource] = React.useState(false);
  const source = task && !changingSource ? operationTaskSource(task) : null;
  const type = source?.type;
  const [error, setError] = React.useState<ReturnType<typeof businessErrorData> | string>('');
  const run = async (action: () => Promise<void>) => {
    setError('');
    try { await action(); } catch (cause) { setError(businessErrorData(cause)); }
  };
  const setType = (type: string) => run(async () => {
    const choice = await taskDraft.chooseStartingSource(type);
    if (choice === 'cancel') return;
    if (choice === 'continue' && !task && 'onClose' in props) props.onClose();
    setChangingSource(false);
  });
  const [referenceFile, setReferenceFile] = React.useState<{ handle: FileSystemFileHandle; name: string } | null>(null);
  const referenceKindId = React.useId();
  const [referenceKind, setReferenceKind] = React.useState<ProjectReferenceKind>('PROJECT_TARGET');
  const previewReference = () => run(async () => {
    if (!referenceFile || !('onClose' in props)) return;
    await invoke(r => r.run({ operation: 'previewAddProjectReference', referenceFile: referenceFile.handle, kind: referenceKind, content: 'full' }), 'inline');
    props.onClose();
  });
  const rawPreview = task?.previewId && task.previewId === state.preview?.previewId ? state.preview : null;
  const preview = candidateDisplayPreview(rawPreview);
  const selected = rawPreview?.candidates.find(candidate => candidate.candidateId === candidateId);
  const product = selected?.sequence || selected?.imported?.[0]?.sequence;
  const productData = React.useMemo(() => product ? recordMolecule(product) : null, [product]);
  const commit = async (id: string) => {
    await invoke(r => r.commitCandidate(id), 'inline');
    if ('onClose' in props) props.onClose();
  };
  const abandon = () => run(async () => {
    if (!await taskDraft.discardTaskDraft()) return;
    if ('onClose' in props) props.onClose();
    else props.onDiscarded?.();
  });
  const discard = task && <Button variant="text" color="error" disabled={disabled} onClick={abandon}>{t('ui:taskDraft.discard')}</Button>;
  const body = <>
    {error && <Alert severity="error" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{errorDisplayMessage(error)}</Alert>}
    {'onClose' in props && view.busy && <LoadingState label={t('common:loadingState.working')} />}
    <Box hidden={view.busy} ref={(element: HTMLDivElement | null) => { element?.toggleAttribute('inert', disabled); }}>{referenceFile ? <Stack spacing={1.5} alignItems="flex-start">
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
      {'onClose' in props && <Tooltip title={pendingTask ? t('ui:taskDraft.otherTask') : ''}>
        <Box>
          <ReferenceFilePicker disabled={!!pendingTask} label={t('collab:projectReferences.entry')} description={t('collab:projectReferences.entryHint')} onPick={async ({ file, handle }) => {
            const archive = await parseProjectArchive(file, { lazy: true });
            setReferenceKind(archive.document?.kind === 'molecule' ? 'MOLECULE_ROOT' : 'PROJECT_TARGET');
            setReferenceFile({ handle, name: file.name });
          }} />
        </Box>
      </Tooltip>}
      {choices.some(choice => !choice.common) && <details>
<summary>{t('ui:startingMaterial.other')}</summary><Stack>{choices.filter(choice => !choice.common).map(choice => <Button variant="text" key={choice.type} onClick={() => setType(choice.type)}>{t(choice.label)}</Button>)}</Stack></details>}
    </Stack> : <>
      {!preview && <Button variant="text" disabled={disabled} sx={{ mb: 1.5 }} onClick={() => setChangingSource(true)}>{t('ui:startingMaterial.changeSource')}</Button>}
      {source && <Box hidden={!!preview}><SourceForm source={source} showTypeSelector={false} autoOpenFile={'onClose' in props && type === 'UploadedFileSource'} /></Box>}
      {preview && rawPreview && <>
        {product && product.id !== undefined && productData && !productData.circular && <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}><StepProductEnds sequenceId={product.id} sequenceData={productData} contextBases={60} /></Box>}
        <CandidatePanel compact commitLabel={t('ui:startingMaterial.confirm')} preview={preview} selectedCandidateId={candidateId} onSelect={setCandidateId} onCommit={commit} disabled={disabled}
          onMaterialSelection={(id, selectedRecords) => invoke(r => r.run({ ...selectImportRecords(rawPreview, id, selectedRecords), humanConfirmation: true }), 'inline')} />
        <Button variant="text" disabled={disabled} onClick={() => run(async () => { await taskDraft.discardTaskPreview(); })}>{t('ui:startingMaterial.editInput')}</Button>
      </>}
    </>}</Box>
  </>;
  if ('onClose' in props) return <WorkbenchDialog title={t('ui:add_starting_material')} maxWidth="md" onClose={props.onClose} closeDisabled={view.busy}
    actions={<>{discard}<Button variant="text" disabled={view.busy} onClick={props.onClose}>{t('ui:taskDraft.collapse')}</Button></>}>
    {body}
  </WorkbenchDialog>;
  return <ToolPanel titleProvidedBy={props.titleProvidedBy} title={t('collab:taskOperation.task')} summary={t('ui:add_starting_material')} actions={discard}>
    {body}
  </ToolPanel>;
}
