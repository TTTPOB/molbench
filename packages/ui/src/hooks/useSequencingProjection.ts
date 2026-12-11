import { useMemo } from 'react';
import { useStore } from 'react-redux';
import type { Dispatch } from 'redux';
import { createSequencingAlignmentModel } from '@molbench/core/editor/sequencingAlignment';
import type { createCollabController } from '@molbench/core/document/controller';
import type { projectSnapshotData } from '@molbench/core/sequenceProjection';
import { businessError } from '@molbench/protocol/errors';
import { parseSequenceBytes } from '@molbench/utils/sequenceFiles';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import { errorDisplayMessage } from '@molbench/i18n/runtime';
import { viewActions } from '../state/workbenchView.ts';

type Controller = ReturnType<typeof createCollabController>;
type ModelInput = Parameters<typeof createSequencingAlignmentModel>[0];
type ProjectionAction = ReturnType<typeof viewActions.publishSequencing | typeof viewActions.addAlert>;
interface Input {
  documentKey: string;
  sequenceId: ModelInput['referenceId'] | null;
  molecule: ModelInput['reference'] | null;
  files: ReturnType<typeof projectSnapshotData>['files'];
  readAttachment: Controller['getAttachment'];
}

/** Decode every saved read before one atomic publication; the native viewport uses this same factory. */
export function createSequencingProjection(dispatch: Dispatch<ProjectionAction>) {
  return async ({ documentKey, sequenceId, molecule, files, readAttachment }: Input) => {
    let model: ReturnType<typeof createSequencingAlignmentModel> | null = null;
    if (sequenceId !== null && molecule !== null) {
      const reads = await Promise.all(files.filter(file => file.sequence_id === sequenceId).map(async file => {
        const attachment = await readAttachment(file.attachmentId);
        if (!attachment) throw businessError('VERIFICATION_ATTACHMENT_MISSING', { v0: file.file_name });
        const { sequence: read, metadataLosses } = await parseSequenceBytes(attachment.bytes, file.file_name);
        for (const notice of metadataLossNotices(metadataLosses)) dispatch(viewActions.addAlert({ message: errorDisplayMessage(notice), severity: 'warning' }));
        return { id: file.attachmentId, name: file.file_name, alignment: file.alignment, molecule: read };
      }));
      if (reads.length) model = createSequencingAlignmentModel({ referenceId: sequenceId, reference: molecule, reads });
    }
    const projection = model ? { documentKey, sequenceId: model.referenceId, model } : null;
    return () => { dispatch(viewActions.publishSequencing(projection)); };
  };
}

export default function useSequencingProjection() {
  const store = useStore();
  return useMemo(() => createSequencingProjection(store.dispatch), [store]);
}
