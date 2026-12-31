import { useMemo } from 'react';
import { useDispatch } from 'react-redux';
import { defineTask, useBackgroundTask } from '../background/index.ts';
import { projectSavedReads, projectSequencingReference } from '@molbench/core/editor/sequencingAlignment';
import type { ProjectSnapshotData } from '@molbench/core/sequenceProjection';
import { businessError } from '@molbench/protocol/errors';
import { parseSequenceBytes } from '@molbench/utils/sequenceFiles';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import { viewActions } from '../state/workbenchView.ts';
import { useDocumentViewport, useVerificationActions, type EditorSourceView, type VerificationActions } from '../components/WorkbenchViewContext';
import useLatestCallback from './useLatestCallback';

const createSavedClient = defineTask(
  () => new Worker(new URL('./sequencing/model.worker.ts', import.meta.url), { type: 'module' }),
  () => projectSavedReads,
);
const createReferenceClient = defineTask(
  () => new Worker(new URL('./sequencing/reference.worker.ts', import.meta.url), { type: 'module' }),
  () => projectSequencingReference,
);

type Files = ProjectSnapshotData['files'];
type Source = ReturnType<EditorSourceView['getCurrentEditorSource']>;

type SavedInput = {
  files: Files;
  circular: boolean;
  read: VerificationActions['readAttachment'];
  dispatch: ReturnType<typeof useDispatch>;
};

function createReader() {
  const client = createSavedClient();
  return {
    dispose: client.dispose,
    async run({ files, circular, read, dispatch }: SavedInput, signal?: AbortSignal) {
      const reads = await Promise.all(files.map(async file => {
        const attachment = read(file.attachmentId);
        if (!attachment) throw businessError('VERIFICATION_ATTACHMENT_MISSING', { v0: file.file_name });
        const { sequence, metadataLosses } = await parseSequenceBytes(attachment.bytes, file.file_name, { signal });
        signal?.throwIfAborted();
        for (const notice of metadataLossNotices(metadataLosses)) dispatch(viewActions.addAlert({ message: errorDisplayMessage(notice), severity: 'warning' }));
        return { id: file.attachmentId, name: file.file_name, alignment: file.alignment, molecule: sequence };
      }));
      return client.run({ reads, circular }, signal);
    },
  };
}

/** The panel owns both requests. A draft edit invalidates the mapping, not the saved columns or traces. */
export default function useSequencingProjection(files: Files, circular: boolean, source: Source) {
  const { getDocumentViewState } = useDocumentViewport();
  const { readAttachment } = useVerificationActions();
  const documentKey = getDocumentViewState()?.sceneKey;
  const read = useLatestCallback(readAttachment);
  const dispatch = useDispatch();
  const molecule = source?.molecule;
  const savedInput = useMemo(() => documentKey && files.length ? { files, circular, read, dispatch } : null, [documentKey, files, circular, read, dispatch]);
  const saved = useBackgroundTask(createReader, savedInput);
  const rows = saved.phase === 'ready' ? saved.value : null;
  // The saved reference is available before any attachment has been decoded.
  const pair = files[0]?.alignment;
  const aligned = Array.isArray(pair) ? pair[0] : undefined;
  const mappingInput = useMemo(() => molecule && aligned ? { reference: molecule, aligned } : null, [molecule, aligned]);
  const mapping = useBackgroundTask(createReferenceClient, mappingInput);
  const mapped = mapping.phase === 'ready' ? mapping.value : null;
  const name = molecule?.name;
  const tracks = useMemo(() => rows && [mapped ?? { ...rows.row, name: name ?? '' }, ...rows.tracks], [rows, mapped, name]);
  return { tracks, differences: rows?.differences, mapped, status: rows ? mapping : saved };
}
