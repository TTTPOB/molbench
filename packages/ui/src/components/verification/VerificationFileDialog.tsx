import { errorDisplayMessage, useTranslation } from '@molbench/i18n';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Button,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Box,
  Alert,
} from '@mui/material';
import { shallowEqual } from 'react-redux';
import { activateSequencePanel } from '../../config/sequenceViewPanels';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { pickSaveFile, writeFile, downloadFile as downloadLocalFile } from '@molbench/utils/browserFileAccess';
import WorkbenchDialog from '../dialogs/WorkbenchDialog';
import LoadingState from '../LoadingState';
import SequencingFileRow from './SequencingFileRow';
import ImportSequencingFilesInput from './ImportSequencingFilesInput';
import { useProjectSelector, useDocumentViewport, useProjectChanges, useProjectNavigation, useProjectView, useVerificationActions, type VerificationActions } from '../WorkbenchViewContext';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';

type SequenceId = Parameters<VerificationActions['importVerification']>[0];
type InputFiles = Parameters<VerificationActions['importVerification']>[1];
type FileName = ProjectSnapshotData['files'][number]['file_name'];
interface DialogProps { id: SequenceId; dialogOpen: boolean; setDialogOpen: (open: boolean) => void }
interface PanelProps {
  id: SequenceId;
  onSelectRead?: (name: FileName) => unknown;
  renderVisibility?: (name: FileName) => React.ReactNode;
  onViewAlignments?: () => unknown;
  uploadLabel?: string;
  emptyLabel?: string;
  sharedUploadGeneration?: React.MutableRefObject<number>;
}
interface Failure { error: unknown; fileName?: string; export?: boolean }

export default function VerificationFileDialog({ id, dialogOpen, setDialogOpen }: DialogProps) {
  const { t } = useTranslation('ui');
  const { onSelectSequence } = useProjectNavigation();
  const { getDocumentViewState } = useDocumentViewport();
  const { getMaterialDisplayName } = useProjectView();
  const uploadGeneration = useRef(0);
  const close = () => { uploadGeneration.current++; setDialogOpen(false); };
  return <WorkbenchDialog title={t('ui:verification_files')} open={dialogOpen} onClose={close} className="verification-file-dialog" maxWidth="md" fullWidth
    actions={<Button onClick={close}>{t('ui:close')}</Button>}>
    <Typography sx={{ overflowWrap: 'anywhere', fontWeight: 500 }}>#{id} · {getMaterialDisplayName(id)}</Typography>
    <VerificationFilesPanel id={id} emptyLabel={t('ui:verificationImport.empty')} sharedUploadGeneration={uploadGeneration} uploadLabel={t('ui:submit_files')} onViewAlignments={async () => {
      close(); await onSelectSequence(id);
      const owner = getDocumentViewState(), panels = owner?.read('display').panelsShown;
      if (owner && panels) owner.write('display', { panelsShown: activateSequencePanel(panels, 'sequencing') }, 'user');
    }} />
  </WorkbenchDialog>;
}

export function VerificationFilesPanel({ id, renderVisibility, onSelectRead, onViewAlignments, uploadLabel, emptyLabel, sharedUploadGeneration }: PanelProps) {
  const { t } = useTranslation('ui');
  const files = useProjectSelector(cloning => cloning.files.filter(file => file.sequence_id === id), shallowEqual);
  const fileNames = files.map(file => file.file_name);
  const hasSequencingFile = files.length > 0;

  const [loadingMessage, setLoadingMessage] = useState('');
  const [failure, setFailure] = useState<Failure | null>(null);
  const { importVerification, readAttachment } = useVerificationActions();
  const { commitProjectChange } = useProjectChanges();
  const { getBusy } = useProjectView();
  const busy = getBusy();
  const loading = loadingMessage || (busy ? t('common:loadingState.working') : '');

  const localUploadGeneration = useRef(0);
  const uploadGeneration = sharedUploadGeneration || localUploadGeneration;
  useEffect(() => {
    const generation = uploadGeneration;
    return () => { generation.current++; };
  }, [id, uploadGeneration]);

  const handleFileUpload = useCallback(async (newFiles: InputFiles) => {
    const generation = ++uploadGeneration.current;
    await importVerification(id, newFiles, () => generation === uploadGeneration.current);
    setLoadingMessage('');
  }, [id, importVerification, uploadGeneration]);

  const onFileChange = useCallback(async (files: InputFiles) => {
    setLoadingMessage(t('ui:aligning'));
    setFailure(null);
    try {
      await handleFileUpload(files);
      setLoadingMessage('');
    } catch (e) {
      const { params, details } = businessErrorData(e);
      const named = typeof params === 'object' && 'name' in params && params.name;
      setFailure({ error: e, fileName: 'fileName' in details && typeof details.fileName === 'string' ? details.fileName : named ? undefined : files.map(file => file.name).join(', ') });
      setLoadingMessage('');
    }
  }, [handleFileUpload, t]);

  const removeFile = useCallback(async (fileName: FileName) => {
    try {
      await commitProjectChange({ operation: 'previewRemoveAttachment', sequenceId: id, fileName });
    } catch (error) { setFailure({ error }); }
  }, [id, commitProjectChange]);

  const downloadFile = useCallback(async (fileName: FileName) => {
    setFailure(null);
    try {
      const result = await pickSaveFile({ suggestedName: fileName });
      if (result.status === 'cancelled') return;
      const metadata = files.find(file => file.file_name === fileName);
      if (!metadata) throw businessError('VERIFICATION_ATTACHMENT_MISSING', { v0: fileName });
      const attachment = readAttachment(metadata.attachmentId);
      if (!attachment) throw businessError('VERIFICATION_ATTACHMENT_MISSING', { v0: fileName });
      const bytes = attachment.bytes.slice();
      if (result.handle) await writeFile(result.handle, bytes);
      else downloadLocalFile(bytes, fileName);
    } catch (cause) { setFailure({ error: cause, export: true }); }
  }, [files, readAttachment]);

  const reason = failure && errorDisplayMessage(failure.error);
  const error = failure?.export ? t('ui:fileExport.failed', { reason })
    : failure?.fileName ? t('ui:verificationImport.fileError', { fileName: failure.fileName, reason }) : reason;

  return (
    <>
      {loading && (
        <LoadingState label={loading} />
      )}

      {!hasSequencingFile && !loading && emptyLabel && (
        <Typography color="text.secondary" variant="body2" sx={{ mt: 1 }}>{emptyLabel}</Typography>
      )}
      {hasSequencingFile && <TableContainer component={Paper} sx={{ maxHeight: onSelectRead ? '45dvh' : 170 }}>
        <Table sx={{ tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: renderVisibility ? 116 : 80 }} />
            <col />
            {!onSelectRead && <col style={{ width: '25%' }} />}
          </colgroup>
          {!onSelectRead && <TableHead>
            <TableRow>
              <TableCell />
              <TableCell>{t('ui:file_name_282')}</TableCell>
              <TableCell>{t('ui:type')}</TableCell>
            </TableRow>
          </TableHead>}
          <TableBody>
            {fileNames.map((fileName) => (
              <SequencingFileRow key={fileName} visibility={renderVisibility?.(fileName)} fileName={fileName} removeFile={removeFile} downloadFile={downloadFile} onSelectRead={onSelectRead} />
            ))}
          </TableBody>
        </Table>
      </TableContainer>}

      {error && (
        <Box sx={{ mt: 2 }}>
          <Alert severity="error" sx={{ overflowWrap: 'anywhere' }}>{error}</Alert>
        </Box>
      )}

      <Box sx={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', mt: 2, gap: 2 }}>
        <ImportSequencingFilesInput onFileChange={onFileChange} label={uploadLabel || t('ui:import_sequencing_files')} disabled={!!loading} />

        {hasSequencingFile && onViewAlignments && (
          <Button
            onClick={() => {
              onViewAlignments();
            }}
            color="primary"
          >
            {t('ui:see_alignments_in_editor')}
          </Button>
        )}
      </Box>
    </>
  );
}
