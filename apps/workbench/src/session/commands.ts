import { t, errorDisplayMessage } from '@molbench/i18n';
import { branchImpact } from '@molbench/core/operations/projectChanges';
import { computePrimerDeletionImpact } from '@molbench/core/document/primerDeletion';
import { file2base64 } from '@molbench/utils/browserFileReaders';
import { businessError, businessErrorData } from '@molbench/protocol/errors';
import { OPERATIONS } from '@molbench/protocol/operations';
import type { Command } from '@molbench/protocol';
import type { computeOperationCandidates } from '@molbench/core/executeOperation';
import type { SessionSnapshot } from '../../../bridge/snapshot.ts';
import type { WorkbenchFileStatus } from './createRuntime.ts';
import type { createSessionMirror } from './mirror.ts';
import type { WorkspaceRun } from './workspaceCommands.ts';
import { assertEditorCompositionAllowsCommand } from '../editor/editorComposition.ts';
import { saveReplayNativeFile } from './replayFiles.ts';

type Controller = ReturnType<typeof createSessionMirror>;
type OpenedDocument = SessionSnapshot['workspace']['openedDocuments'][number];
type ProjectChangeOperation = { [Operation in keyof typeof OPERATIONS]: typeof OPERATIONS[Operation]['projectChange'] extends true ? Operation : never }[keyof typeof OPERATIONS];
type FileStatus = WorkbenchFileStatus;
type CommandRuntime = { run: WorkspaceRun; compositionGate: Parameters<typeof assertEditorCompositionAllowsCommand>[0];
  operationPresentation: import('./operationPresentation.ts').OperationPresentation;
  fileStatus: FileStatus; updateFileStatus: (status: FileStatus) => void };
function isProjectChangeCommand(command: Command): command is Command<ProjectChangeOperation> {
  return OPERATIONS[command.operation].projectChange;
}

// Browser-only conveniences; every business command goes through the session.
export function installCommands({ getRuntime, c }: { getRuntime: () => CommandRuntime; c: Controller }) {
  const readBranchImpact = (sourceId: Parameters<typeof branchImpact>[1]) => branchImpact(c.getState().project, sourceId);
  const primerDeletionImpact = (primerIds: Parameters<typeof computePrimerDeletionImpact>[1]) => ({ ...computePrimerDeletionImpact(c.getState().project, primerIds), baseState: c.getState().baseState });
  const commitProjectChange = async (command: Command) => {
    if (!isProjectChangeCommand(command)) throw businessError('UNKNOWN_OPERATION');
    const runtime = getRuntime();
    const description = command.operation === 'previewProjectDetails' && command.name === undefined
      && command.globalPrimerSettings === undefined && !command.actor ? command.description : undefined;
    if (description !== undefined && c.getState().preview?.status === 'ready') throw businessError('DESCRIPTION_PENDING_REVIEW');
    const matchesDescription = (preview: ReturnType<Controller['getState']>['preview']) => {
      if (description === undefined || preview?.status !== 'ready' || preview.method !== 'previewProjectDetails' || preview.candidates.length !== 1) return false;
      const candidate = preview.candidates[0];
      return candidate.kind === 'project' && !candidate.warnings?.length && candidate.project.strategy.description === description;
    };
    const commit = async () => {
      const preview = await runtime.run<Command<ProjectChangeOperation>>({ ...command, content: 'full', humanConfirmation: true });
      if (preview === null || !('candidates' in preview)) throw businessError('STALE_PREVIEW');
      const candidate = preview.candidates[0];
      if (!candidate) throw businessError('CANDIDATE_REQUIRED');
      const inline = matchesDescription(c.getState().preview) && c.getState().preview?.candidates[0].candidateId === candidate.candidateId;
      const restorePresentation = inline ? runtime.operationPresentation.presentCommitInline(candidate.candidateId) : undefined;
      await runtime.run({ operation: 'commitCandidate', candidateId: candidate.candidateId, baseState: preview.baseState }).catch(async error => {
        restorePresentation?.();
        // Inline details have no separate result to review if the commit does not complete.
        const current = c.getState().preview;
        if (command.operation === 'previewProjectDetails' && !command.actor && current?.status === 'ready'
          && current.candidates.some(item => item.candidateId === candidate.candidateId)) {
          await runtime.run({ operation: 'discardPreview' });
        }
        throw error;
      });
      return candidate;
    };
    return description === undefined ? commit() : runtime.operationPresentation.withInlinePreview(matchesDescription, commit);
  };
  const importVerification = async (sequenceId: NonNullable<Command<'previewVerificationImport'>['sequenceId']>, files: readonly File[], isCurrent: () => boolean) => {
    const { baseState, preview: pending } = c.getState();
    if (pending?.status === 'ready') {
      throw businessError('SEQUENCING_UPLOAD_PENDING_REVIEW');
    }
    const runtime = getRuntime();
    return runtime.operationPresentation.withInlinePreview(preview => preview?.method === 'previewVerificationImport', async () => {
      const inputs = await Promise.all(files.map(async file => {
        try { return { name: file.name, contentBase64: await file2base64(file) }; }
        catch (cause) {
          const { code, params, details } = businessErrorData(cause, 'FILE_READ_FAILED');
          throw businessError(code, params, { ...details, fileName: file.name });
        }
      }));
      const preview = await getRuntime().run<Command<'previewVerificationImport'>>({ operation: 'previewVerificationImport', content: 'full', sequenceId, files: inputs, baseState, humanConfirmation: true });
      if (preview === null) throw businessError('STALE_PREVIEW');
      const candidate = preview.candidates[0];
      if (!candidate) throw businessError('CANDIDATE_REQUIRED');
      if (!isCurrent()) {
        if (c.getState().preview?.candidates.some(current => current.candidateId === candidate.candidateId)) {
          await getRuntime().run({ operation: 'discardPreview' });
        }
        throw Object.assign(new Error(t('ui:sequencing_upload_cancelled')), { code: 'SEQUENCING_UPLOAD_CANCELLED' });
      }
      // The imported tracks are the result; this receipt needs no separate candidate panel.
      const restorePresentation = runtime.operationPresentation.presentCommitInline(candidate.candidateId);
      const result = await runtime.run({ operation: 'commitCandidate', candidateId: candidate.candidateId, baseState: preview.baseState }).catch(error => {
        restorePresentation();
        throw error;
      });
      if (candidate.warnings?.length) getRuntime().updateFileStatus({ ...getRuntime().fileStatus, messages: candidate.warnings.map(notice => ({ severity: 'warning', message: errorDisplayMessage(notice) })) });
      return result;
    });
  };
  const saveReplayFile = (candidateId: string, kind: OpenedDocument['kind']) => {
    assertEditorCompositionAllowsCommand(getRuntime().compositionGate, 'exportNativeFile');
    return saveReplayNativeFile({ candidateId, baseState: c.getState().preview?.baseState, kind }, getRuntime());
  };
  const previewOperation = (command: Parameters<typeof computeOperationCandidates>[0]['command']) => getRuntime().run({ ...command, operation: 'previewOperation', content: 'full' });
  let taskWrites: Promise<unknown> = Promise.resolve();
  let taskWriteError: unknown;
  const updateTaskDraft = (command: Omit<Command<'updateTaskDraft'>, 'operation'>) => {
    const write = taskWrites.then(() => getRuntime().run({ ...command, operation: 'updateTaskDraft' }));
    // Preserve the rejection for the caller while allowing an explicit corrected edit.
    taskWrites = write.then(result => { taskWriteError = undefined; return result; }, error => { taskWriteError = error; });
    return write;
  };
  const flushTaskDraft = async () => { await taskWrites; if (taskWriteError) throw taskWriteError; };
  const discardTaskDraft = async () => { await taskWrites; return getRuntime().run({ operation: 'discardTaskDraft' }); };
  return { updateTaskDraft, flushTaskDraft, discardTaskDraft, branchImpact: readBranchImpact, primerDeletionImpact, commitProjectChange, importVerification, saveReplayFile, previewOperation };
}
