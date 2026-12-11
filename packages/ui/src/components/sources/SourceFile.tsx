import { useTaskParameter } from './sourceParameters';
import { sourceNumberFieldSx } from './sourceFieldStyles';
import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import React from 'react';
import type { NewSourceDraft } from '@molbench/core/operations/materialRequests';
import { Button, FormHelperText, Alert, Checkbox, FormControl, FormControlLabel, InputLabel, MenuItem, Select, TextField } from '@mui/material';
import LocalFilePicker from '../LocalFilePicker.tsx';
import LoadingState from '../LoadingState';
import { useWorkbenchView } from '../WorkbenchViewContext';
import type { WorkbenchView } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import type RequestStatusWrapper from '../form/RequestStatusWrapper';
import { BrowserFileContext } from '../BrowserFileContext.tsx';
import useLatestCallback from '../../hooks/useLatestCallback';
import { assertSequenceFile, SEQUENCE_FILE_ACCEPT } from '@molbench/utils/sequenceFileSelection';
import LabelWithTooltip from '../form/LabelWithTooltip';

// A component providing an interface to import a file
interface SourceFileProps {
  source: Pick<ProjectSnapshotData['sources'][number], 'id' | 'file_name' | 'output_name'> | NewSourceDraft;
  requestStatus: Partial<React.ComponentProps<typeof RequestStatusWrapper>['requestStatus']>;
  previewMaterial: (...args: Parameters<WorkbenchView['previewMaterial']>) => unknown;
  allowSidebarSelection?: boolean;
  autoOpen?: boolean;
}
function SourceFile({ source, requestStatus, previewMaterial, allowSidebarSelection = false, autoOpen = false }: SourceFileProps) {
  const { t } = useTranslation('ui');
  const { getHasDraft, getTaskDraft, subscribeTaskDraft, previewTaskDraft, flushTaskDraft } = useWorkbenchView();
  const task = React.useSyncExternalStore(subscribeTaskDraft, getTaskDraft);
  const hasStoredFile = task?.method === 'file' && task.targetSourceId === (source.id ?? null) && !!task.parameters.file;
  const hasDraft = getHasDraft();
  const [circularize, setCircularize] = useTaskParameter('circularize', false);
  const [showCoordinates, setShowCoordinates] = useTaskParameter('showCoordinates', false);
  const [start, setStart] = useTaskParameter<string | null>('start', null);
  const [end, setEnd] = useTaskParameter<string | null>('end', null);
  const coordinates = { start, end };
  const [fileFormat, setFileFormat] = useTaskParameter('fileFormat', '');
  const [alert, setAlert] = React.useState<string | null>(null);
  const pickerRef = React.useRef<React.ComponentRef<typeof LocalFilePicker>>(null);
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (autoOpen && !hasStoredFile && !opened.current) { opened.current = true; pickerRef.current?.open(); }
  }, [autoOpen, hasStoredFile]);
  const { beginSelection, cancelSelection } = React.useContext(BrowserFileContext);
  const outputName = 'output_name' in source ? source.output_name : undefined;
  const [selectedFile, setSelectedFile] = useTaskParameter('selectedFile', ('file_name' in source ? source.file_name : undefined) || '');
  const onFiles = useLatestCallback(async (files: Parameters<React.ComponentProps<typeof LocalFilePicker>['onFiles']>[0]) => {
    setAlert(null);
    if (files.length === 0) {
      return;
    }
    assertSequenceFile(files[0]);
    if (['.json', '.zip'].some(extension => files[0].name.toLowerCase().endsWith(extension))) {
      setAlert(t('ui:open_complete_projects_from_the_file_panel_above_only_the_current_schemaversion_1_env'));
      return;
    }
    setSelectedFile(files[0].name);
    cancelSelection?.();
    await previewMaterial({ method: 'file', targetSourceId: source.id, file: files[0], formValues: { circularize, fileFormat, ...coordinates } });
  });
  const loading = requestStatus.status === 'loading';
  React.useEffect(() => { if (requestStatus.status === 'error') setSelectedFile(''); }, [requestStatus.status, setSelectedFile]);
  React.useEffect(() => {
    if (!allowSidebarSelection || source.id == null || selectedFile || loading || hasDraft) return undefined;
    return beginSelection?.({ sourceId: source.id, name: outputName || t('ui:localFilePicker.unnamedMaterial'), accept: SEQUENCE_FILE_ACCEPT, onFiles });
  }, [allowSidebarSelection, source.id, outputName, selectedFile, loading, hasDraft, beginSelection, onFiles, t]);

  const updateCoordinates = (value: string, isStart: boolean) => {
    if (isStart) setStart(value); else setEnd(value);
  };

  const onShowCoordinatesChange = () => {
    const newShowCoordinates = !showCoordinates;
    setShowCoordinates(newShowCoordinates);
    if (!newShowCoordinates) {
      setStart(null); setEnd(null);
    }
  };

  return (
    <form className="submit-sequence-file" onSubmit={(e) => e.preventDefault()}>
      <LocalFilePicker ref={pickerRef} label={t('ui:choose_local_file')} accept={SEQUENCE_FILE_ACCEPT} onFiles={onFiles}
        disabled={hasDraft || requestStatus.status === 'loading'} variant={hasStoredFile ? 'text' : 'contained'} />
      {hasStoredFile && <Button variant="contained" disabled={hasDraft || requestStatus.status === 'loading'} onClick={() => {
        void flushTaskDraft().then(() => previewTaskDraft()).catch(error => setAlert(errorDisplayMessage(error)));
      }}>{t('collab:taskOperation.previewResults')}</Button>}
      <details><summary data-testid="source-file-advanced">{t('ui:startingMaterial.advanced')}</summary>
      <FormControl fullWidth>
        <InputLabel id="select-file-format" shrink>{t('ui:file_format')}</InputLabel>
        <Select
          labelId="select-file-format"
          id="select-file-format"
          value={fileFormat}
          onChange={(e) => setFileFormat(e.target.value)}
          label={t('ui:file_format')}
          displayEmpty
        >
          <MenuItem value="">{t('ui:guess_from_extension')}</MenuItem>
          <MenuItem value="genbank">{t('ui:genbank_ape')}</MenuItem>
          <MenuItem value="fasta">FASTA</MenuItem>
          <MenuItem value="snapgene">SnapGene (.dna)</MenuItem>
          <MenuItem value="embl">EMBL</MenuItem>
        </Select>
      </FormControl>

      <FormControl fullWidth>
        <FormControlLabel
          control={<Checkbox checked={circularize} onChange={() => setCircularize(!circularize)} />}
          label={<LabelWithTooltip label={t('ui:circularize')} tooltip={t('ui:make_the_sequence_circular_for_genbank_or_snapgene_files_it_will_override_the_topolog')} />}
        />
        <FormControlLabel
          control={<Checkbox checked={showCoordinates} onChange={onShowCoordinatesChange} />}
          label={t('ui:extract_subsequence')}
        />
        {showCoordinates && (
          <FormControl fullWidth className="extract-subsequence">
            <TextField
              label={t('ui:start')}
              value={coordinates.start ?? ''}
              onChange={(e) => updateCoordinates(e.target.value, true)}
              type="number" sx={sourceNumberFieldSx}
            />
            <TextField
              label={t('ui:end')}
              value={coordinates.end ?? ''}
              onChange={(e) => updateCoordinates(e.target.value, false)}
              type="number" sx={sourceNumberFieldSx}
            />
          </FormControl>
        )}
      </FormControl>

      {alert && (<Alert sx={{ marginTop: '10px' }} severity="error">{alert}</Alert>)}
      </details>
      {requestStatus.status === 'loading' && <LoadingState label={t('ui:loading')} />}
      {requestStatus.status === 'error' && <Alert severity="error" sx={{ mt: 1 }}>{requestStatus.message}</Alert>}
      <FormHelperText>{t('ui:supports_gb_dna_embl_fasta_fa_ape')}</FormHelperText>
    </form>
  );
}

export default SourceFile;
