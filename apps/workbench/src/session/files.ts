import { exportOmissionNotices } from '@molbench/utils/metadataLosses';
import { bridgePath, sameFileDiskState } from '@molbench/protocol';
import { localizedError, t, errorDisplayMessage } from '@molbench/i18n';
import { decodeBase64 } from '@molbench/protocol/bytes';
import { businessError, businessErrorData, decodeBusinessError, type BusinessErrorData } from '@molbench/protocol/errors';
import type { Command } from '@molbench/protocol';
import type { SessionBridgeEvents } from '../../../bridge/snapshot.ts';
import { assertEditorCompositionAllowsCommand, hasUncommittedSequenceInput } from '../editor/editorComposition.ts';
import { isFilePickerCancellation, pickSaveFile, writeFile, downloadFile, supportsSaveFilePicker, getBrowserFileDirectory } from '@molbench/utils/browserFileAccess';
import { validEntryName } from '@molbench/utils/browserDirectory';
import { readFileHandle, bindFileHandle } from '../files/fileBindings.ts';
import { authorizedSaveRoots, indexSavedLibraryFile, locateLibraryFile } from '../library/browserRoots.ts';
import { readMaterialFile } from '../files/readMaterialFile.ts';
import { PROJECT_ARCHIVE_EXTENSION, MOLECULE_ARCHIVE_EXTENSION, PROJECT_ARCHIVE_MIME } from '@molbench/core/document/projectArchive';
import { fileDescriptor } from '@molbench/core/operations/materialRequests';
import { moleculeRecord } from '@molbench/utils/sequenceRecord';
import { metadataLossNotices } from '@molbench/utils/metadataLosses';
import type { DocumentData, WorkbenchFileStatus, WorkspaceData } from './viewportState.ts';
import type { BrowserRootsClient } from '../library/browserRoots.ts';
import type { WorkspaceRun } from './workspaceCommands.ts';
import type { createSessionMirror } from './mirror.ts';
import type { installProjection } from './projection.ts';
type Controller = ReturnType<typeof createSessionMirror>;
type CommandFields<Input extends Command> = { [Key in keyof Input as Key extends 'operation' ? never : Key]: Input[Key] };
type FileHandle = NonNullable<DocumentData['handle']>;
type SaveRequest =  Extract<SessionBridgeEvents['viewport-command']['command'], { operation: 'save' }>;
export function isFileHandle(value: unknown): value is FileHandle {
  return value !== null && typeof value === 'object' && 'kind' in value && value.kind === 'file'
    && 'name' in value && typeof value.name === 'string' && 'isSameEntry' in value && typeof value.isSameEntry === 'function'
    && 'getFile' in value && typeof value.getFile === 'function' && 'createWritable' in value && typeof value.createWritable === 'function';
}
type FileContext = Pick<DocumentData, 'handle' | 'origin' | 'kind' | 'fileStatus' | 'pendingSaveTarget' | 'key' | 'lastSavedTime' | 'binding'> & {
  workspace: Pick<WorkspaceData<unknown>, 'sessionId' | 'requestDecision' | 'decisionPending'> & {
    library: Pick<BrowserRootsClient, 'resolveFileForSave'>;
    request: (path: string, body: object) => Promise<unknown>; run: WorkspaceRun;
  };
  compositionGate: Parameters<typeof assertEditorCompositionAllowsCommand>[0];
  currentSequenceId: (viewKey?: string | null) => number | null;
  run: WorkspaceRun; error: (cause: unknown) => void; updateFileStatus: (status: WorkbenchFileStatus) => void;
};
type FileOptions = { getRuntime: () => FileContext; c: Controller;
  selectedData: ReturnType<typeof installProjection>['selectedData']; assertDescriptionCommitted: Controller['assertDescriptionCommitted'] };

export function installFiles({ getRuntime, c, selectedData, assertDescriptionCommitted }: FileOptions) {
  const extension = (kind: DocumentData['kind']) => kind === 'molecule' ? MOLECULE_ARCHIVE_EXTENSION : PROJECT_ARCHIVE_EXTENSION;
  const suggestedName = (kind: DocumentData['kind'], name?: string | null) => (name || (kind === 'molecule' ? 'molecule' : 'molbench-project')).replace(/\.(mbproj|mbmol)$/i, '') + extension(kind);
  const downloadArchive = (bytes: Parameters<typeof downloadFile>[0], name: string) => downloadFile(bytes, name, { type: PROJECT_ARCHIVE_MIME });
  const pickerLocation = () => getRuntime().handle || getRuntime().origin.directory || getRuntime().origin.sourceHandle || getBrowserFileDirectory() || 'documents';
  const assertInputCommitted = () => {
    if (hasUncommittedSequenceInput()) throw localizedError('PROJECT_FILES_FINISH_INPUT');
  };
  const pickHandle = async (kind: DocumentData['kind'], name?: string | null, startIn = pickerLocation()) => {
    const result = await pickSaveFile({ id: 'molbench-files', startIn, suggestedName: suggestedName(kind, name), types: [{ description: t('collab:workbenchFiles.nativeFormat'), accept: { [PROJECT_ARCHIVE_MIME]: [extension(kind)] } }] });
    if (result.status === 'cancelled') throw new DOMException('Cancelled', 'AbortError');
    return result.handle || null;
  };
  const directorySaveHandle = async (name: string, directory: NonNullable<DocumentData['origin']['directory']>, kind: DocumentData['kind'] = 'molecule'): Promise<FileHandle | null> => {
    if (directory.requestPermission && await directory.requestPermission({ mode: 'readwrite' }) !== 'granted') throw localizedError('WORKBENCH_FILES_NO_WRITE_PERMISSION');
    let existing;
    try { existing = await directory.getFileHandle(name); }
    catch (cause) { if (!cause || typeof cause !== 'object' || !('name' in cause) || cause.name !== 'NotFoundError') throw cause; }
    if (existing) {
      const choice = await getRuntime().workspace.requestDecision({ title: t('collab:documentSessions.existingTitle', { name }), options: ['replace', 'saveAs', 'cancel'].map(value => ({ value, label: t('collab:documentSessions.' + value), destructive: value === 'replace', primary: value === 'saveAs' })) });
      if (choice !== 'replace' && choice !== 'saveAs') throw new DOMException('Cancelled', 'AbortError');
      if (choice === 'saveAs') return chooseDestination(kind, name, undefined);
        return existing;
    }
    return directory.getFileHandle(name, { create: true });
  };
  const chooseDestination = async (kind: DocumentData['kind'], name: string, message?: string): Promise<FileHandle | null> => {
    const roots = authorizedSaveRoots(getRuntime().workspace.sessionId);
    if (!roots.length) return pickHandle(kind, name);
    const sourceDirectory = !getRuntime().binding && getRuntime().origin.directory;
    let initial;
    if (sourceDirectory) for (const [rootIndex, root] of roots.entries()) {
      const path = await root.handle.resolve(sourceDirectory);
      if (path) { initial = { rootIndex, directory: sourceDirectory, path: path.join('/') }; break; }
    }
    const result = await getRuntime().workspace.requestDecision({
      title: t('collab:saveDestination.title'), message, timeoutMs: 270_000,
      destination: { roots, label: t('collab:saveDestination.folder'), initial },
      input: { label: t('collab:saveDestination.fileName'), defaultValue: name,
        validate: value => !validEntryName(value)
          ? t('ui:directoryMenu.invalidName') : undefined },
      options: [{ value: 'save', label: t('collab:documentSessions.save'), primary: true },
        { value: 'system', label: t('collab:saveDestination.system'), onChoose: input => pickHandle(kind, input || name) },
        { value: 'cancel', label: t('collab:documentSessions.cancel') }],
    });
    if (result === 'timeout') throw businessError(getRuntime().binding ? 'DOCUMENT_SAVE_DECISION_TIMEOUT' : 'DOCUMENT_FIRST_SAVE_TIMEOUT', { name });
    if (isFileHandle(result)) return result;
    if (result && typeof result === 'object' && 'input' in result && typeof result.input === 'string'
      && 'directory' in result && result.directory) {
      return directorySaveHandle(suggestedName(kind, result.input), result.directory as FileSystemDirectoryHandle, kind);
    }
    throw new DOMException('Cancelled', 'AbortError');
  };
  const assertSaveAllowed = (descriptionHistoryCandidateId?: string) => {
    assertInputCommitted(); assertEditorCompositionAllowsCommand(getRuntime().compositionGate, 'save');
    if (descriptionHistoryCandidateId === undefined) assertDescriptionCommitted();
    else if (c.getState().preview?.status !== 'ready' || !c.getState().preview?.candidates.some(candidate => candidate.candidateId === descriptionHistoryCandidateId)) throw businessError('STALE_PREVIEW');
    if (c.getState().history.requiresDraftResolution) throw localizedError('WORKBENCH_FILES_RESOLVE_DRAFT_SHORT');
  };
  const pickWithDecision = async (kind: DocumentData['kind'], name: string, bound: boolean, message?: string): Promise<FileHandle> => {
    if (!supportsSaveFilePicker()) throw businessError('DOCUMENT_FILE_NOT_BOUND');
    const choice = await getRuntime().workspace.requestDecision({
      timeoutMs: 270_000, title: t('collab:agentFiles.firstSaveTitle'), message,
      options: [{ value: 'choose', label: t('collab:agentFiles.chooseSavePath'), primary: true,
        onChoose: () => pickHandle(kind, name, getBrowserFileDirectory() || pickerLocation()) },
      { value: 'cancel', label: t('collab:documentSessions.cancel') }],
    });
    if (choice === 'timeout') throw businessError(bound ? 'DOCUMENT_SAVE_DECISION_TIMEOUT' : 'DOCUMENT_FIRST_SAVE_TIMEOUT', { name });
    if (!isFileHandle(choice)) throw new DOMException('Cancelled', 'AbortError');
    return choice;
  };
  const pickForRequest = async (command: SaveRequest, message?: string): Promise<FileHandle> => {
    const kind = getRuntime().kind, name = suggestedName(kind, command.name || getRuntime().origin.suggestedName || getRuntime().fileStatus.fileName);
    if (authorizedSaveRoots(getRuntime().workspace.sessionId).length) {
      const handle = await chooseDestination(kind, name, message);
      if (handle) return handle;
    }
    const handle = await pickWithDecision(kind, name, !!command.binding, message ?? t('collab:agentFiles.firstSaveMessage', { name }));
    return handle;
  };
  const cliTarget = (binding: SaveRequest['binding']) => binding?.owner === 'cli' && binding.rootLocation ? { binding, ...binding.rootLocation } : null;
  const resolveCliTarget = ({ rootId, relPath }: NonNullable<ReturnType<typeof cliTarget>>, userAction: boolean) =>
    getRuntime().workspace.library.resolveFileForSave(rootId, relPath, userAction);
  const movedNotice = (reason?: string) => reason === 'missing' ? t('collab:workbenchFiles.cliSaveMoved') : undefined;
  const actionReceiveSave = async (command: SaveRequest) => {
    let response: { ok: true; binding: NonNullable<SaveRequest['binding']> } | ({ ok: false } & BusinessErrorData);
    let handle: FileHandle | null | undefined;
    try {
      const { descriptionHistoryCandidateId } = command;
      const pending = getRuntime().pendingSaveTarget;
      if (descriptionHistoryCandidateId !== undefined && pending?.descriptionHistoryCandidateId !== descriptionHistoryCandidateId) throw businessError('STALE_PREVIEW');
      assertSaveAllowed(descriptionHistoryCandidateId);
      const bound = command.binding, cli = command.saveAs ? null : cliTarget(bound);
      if (pending?.cliBindingId && cli?.binding.bindingId !== pending.cliBindingId) throw businessError('STALE_REVISION');
      const original = cli ? pending?.cliBindingId ? { handle: pending.handle } : await resolveCliTarget(cli, false) : undefined;
      const storedHandle = bound?.owner === 'browser' ? await readFileHandle(bound.bindingId) : null;
      const boundHandle = original?.handle ?? (storedHandle?.kind === 'file' ? storedHandle : null);
      handle = pending?.handle || (!command.saveAs ? boundHandle : null) || await pickForRequest(command, movedNotice(original?.reason));
      let same = boundHandle && (handle === boundHandle || await handle.isSameEntry(boundHandle));
      if (same && bound && boundHandle) {
        const file = await handle.getFile();
        if (!sameFileDiskState({ mtimeMs: file.lastModified, size: file.size }, bound.diskState)) {
          const name = handle.name;
          const choice = await getRuntime().workspace.requestDecision({
            timeoutMs: 270_000, title: t('collab:diskFileChange.title', { name }), message: t('collab:diskFileChange.message'),
            options: [{ value: 'replace', label: t('collab:diskFileChange.overwrite'), destructive: true },
              { value: 'saveAs', label: t('collab:documentSessions.saveAs'), primary: true,
                onChoose: authorizedSaveRoots(getRuntime().workspace.sessionId).length ? undefined : () => pickHandle(getRuntime().kind, name) },
              { value: 'cancel', label: t('collab:documentSessions.cancel') }],
          });
          if (choice === 'timeout') throw businessError('DOCUMENT_SAVE_DECISION_TIMEOUT', { name });
          if (descriptionHistoryCandidateId !== undefined && choice === 'cancel') throw new DOMException('Cancelled', 'AbortError');
          if (choice !== 'replace') {
            const target = choice === 'saveAs' ? await chooseDestination(getRuntime().kind, name) : choice;
            if (!isFileHandle(target)) throw businessError('DOCUMENT_FILE_CHANGED_ON_DISK', { name });
            if (target === boundHandle || await target.isSameEntry(boundHandle)) throw businessError('DOCUMENT_SAVE_AS_SAME_FILE', { name });
            handle = target; same = false;
          }
        }
      }
      if (!handle.name.toLowerCase().endsWith(extension(getRuntime().kind))) throw localizedError('WORKBENCH_FILES_REQUIRED_EXTENSION', { extension: extension(getRuntime().kind) });
      if (!(same && cli) && handle.requestPermission && await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') throw localizedError('WORKBENCH_FILES_NO_WRITE_PERMISSION');
      const rootLocation = same && cli ? undefined : await locateLibraryFile(handle, { durable: true }) ?? undefined;
      // The session has frozen the export. Later edits belong to the next save point.
      if (pending?.editable === 'preparing') pending.editable = 'writing';
      await writeFile(handle, decodeBase64(command.contentBase64), { savingDocumentKey: getRuntime().key });
      const savedFile = await handle.getFile();
      const binding = same && cli ? { ...cli.binding, diskState: { mtimeMs: savedFile.lastModified, size: savedFile.size } }
        : await bindFileHandle(handle, same ? bound : undefined, savedFile, rootLocation);
      response = { ok: true, binding };
    } catch (cause) {
      const diagnostic = cause !== null && typeof cause === 'object' && 'message' in cause && typeof cause.message === 'string' ? cause.message : String(cause);
      const failure = isFilePickerCancellation(cause)
        ? businessError(command.binding ? 'DOCUMENT_SAVE_CANCELLED' : 'DOCUMENT_FIRST_SAVE_CANCELLED')
        : decodeBusinessError(cause) ?? businessError('WORKBENCH_FILES_SAVE_FAILED', { name: handle?.name || command.binding?.displayName, reason: diagnostic });
      response = { ok: false, ...failure };
      if (command.descriptionHistoryCandidateId === undefined) getRuntime().error(failure);
    }
    const receipt = await getRuntime().workspace.request(bridgePath('saveAck', { saveId: command.saveId, sessionId: getRuntime().workspace.sessionId }), response).catch(error => {
      // A negative ACK also rejects the initiating save. Report that outcome there, not again from SSE.
      if (command.descriptionHistoryCandidateId !== undefined && !response.ok && businessErrorData(error).code === response.code) return;
      throw error;
    });
    if (response.ok && handle) {
      getRuntime().handle = response.binding.owner === 'browser' ? handle : null;
      getRuntime().lastSavedTime = new Date(); getRuntime().updateFileStatus({ ...getRuntime().fileStatus, time: getRuntime().lastSavedTime });
    }
    if (response.ok && handle) {
      try { await indexSavedLibraryFile(handle, decodeBase64(command.contentBase64)); }
      catch (cause) { getRuntime().error(new Error(t('collab:library.roots.saveIndexFailed', { reason: errorDisplayMessage(cause) }))); }
    }
    return receipt;
  };
  const actionSave = async (saveAs = false, selectedHandle?: FileHandle | null,
    { descriptionHistoryCandidateId, standalone }: { descriptionHistoryCandidateId?: string; standalone?: boolean } = {},
  ): Promise<boolean | undefined> => {
    assertSaveAllowed(descriptionHistoryCandidateId);
    const { binding, kind, origin, workspace } = getRuntime();
    const name = suggestedName(kind, binding?.displayName || getRuntime().handle?.name || origin.suggestedName || getRuntime().fileStatus.fileName || c.getState().project.name);
    const cli = !saveAs && !selectedHandle ? cliTarget(binding) : null;
    // Permission and destination selection start in the human's Save action, before asking the session for bytes.
    let handle, cliBindingId: string | undefined;
    try {
      const original = cli ? await resolveCliTarget(cli, true) : undefined;
      if (cli && original?.handle) cliBindingId = cli.binding.bindingId;
      const existing = original?.handle || selectedHandle || (!saveAs && binding?.owner === 'browser' && getRuntime().handle);
      if (existing) handle = existing;
      else if (authorizedSaveRoots(workspace.sessionId).length) handle = await chooseDestination(kind, name, movedNotice(original?.reason));
      else if (original?.reason === 'permission' && supportsSaveFilePicker()) handle = await pickWithDecision(kind, name, true);
      else if (!saveAs && !binding && kind === 'molecule' && origin.directory) handle = await directorySaveHandle(name, origin.directory);
      else handle = await pickHandle(kind, name);
    } catch (cause) { if (isFilePickerCancellation(cause)) return; throw cause; }
    if (!handle) {
      if (descriptionHistoryCandidateId !== undefined) throw businessError('DOCUMENT_FILE_NOT_BOUND');
      // A download cannot acknowledge a required history backup.
      if (workspace.decisionPending) return false;
      const file = await actionNativeFile(); downloadArchive(file.bytes, file.name);
      getRuntime().updateFileStatus({ ...getRuntime().fileStatus, downloadNotice: 'downloaded' }); return;
    }
    // Close, Save As and history backups must finish their surrounding transaction first.
    getRuntime().pendingSaveTarget = { handle, cliBindingId, descriptionHistoryCandidateId, editable: standalone ? 'preparing' : undefined };
    try {
      const receipt = await workspace.run<Command<'save'>>({ operation: 'save', documentKey: getRuntime().key, saveAs: saveAs || binding?.owner === 'cli' && !cliBindingId, ...(descriptionHistoryCandidateId !== undefined ? { descriptionHistoryCandidateId } : {}) });
      if (receipt === null || typeof receipt !== 'object' || !('status' in receipt) || !('dirty' in receipt) || typeof receipt.dirty !== 'boolean') throw businessError('INVALID_REQUEST');
      return receipt.status === 'saved' && (descriptionHistoryCandidateId !== undefined || !receipt.dirty);
    } finally { getRuntime().pendingSaveTarget = undefined; }
  };
  const actionSaveBound = () => actionSave();
  const actionExportFile = async (command: CommandFields<Command<'export'>>) => {
    const result = await getRuntime().run<Command<'export'>>({ ...command, operation: 'export' });
    return { ...result, bytes: decodeBase64(result.contentBase64) };
  };
  const actionNativeFile = async ({ kind = getRuntime().kind, sequenceId }: { kind?: DocumentData['kind']; sequenceId?: number | null } = {}) => {
    assertDescriptionCommitted();
    if (kind !== 'project' && kind !== 'molecule') throw businessError('INVALID_REQUEST');
    const target = kind === 'molecule' ? sequenceId ?? getRuntime().currentSequenceId() : undefined;
    if (kind === 'molecule' && target == null) throw businessError('DNA_NOT_FOUND', { v0: target });
    const command = { operation: 'exportNativeFile', kind, ...(target != null ? { sequenceId: target } : {}) } satisfies Command<'exportNativeFile'>;
    const result = await getRuntime().run<Command<'exportNativeFile'>>(command);
    return { ...result, bytes: decodeBase64(result.contentBase64) };
  };
  const actionSaveMolecule = async () => {
    assertSaveAllowed();
    if (c.getState().draft) throw businessError('DRAFT_ACTIVE');
    const sequenceId = getRuntime().currentSequenceId();
    if (sequenceId == null) throw businessError('DNA_NOT_FOUND', { v0: sequenceId });
    const data = selectedData(sequenceId);
    let handle;
    try { handle = await pickHandle('molecule', data.name); }
    catch (cause) { if (isFilePickerCancellation(cause)) return; throw cause; }
    const file = await actionNativeFile({ kind: 'molecule', sequenceId });
    if (handle) await writeFile(handle, file.bytes); else downloadArchive(file.bytes, file.name);
    getRuntime().updateFileStatus({ ...getRuntime().fileStatus, downloadNotice: 'moleculeCopied' });
  };
  const actionExportProject = async () => {
    const file = await actionNativeFile(); downloadArchive(file.bytes, file.name);
    getRuntime().updateFileStatus({ ...getRuntime().fileStatus, downloadNotice: 'exported' });
  };
  const saveStandardExport = async (command: CommandFields<Command<'export'>>, name?: string) => {
    const suggestedName = name ?? (command.format === 'primers' ? 'primers.tsv' : (selectedData(command.sequenceId).name || 'DNA-' + command.sequenceId) + (command.format === 'fasta' ? '.fasta' : '.gb'));
    const picker = await pickSaveFile({ suggestedName });
    if (picker.status === 'cancelled') return;
    const file = await actionExportFile(command);
    if (picker.handle) await writeFile(picker.handle, file.bytes); else downloadFile(file.bytes, name ?? file.name, { type: file.type });
    getRuntime().updateFileStatus({ ...getRuntime().fileStatus, messages: exportOmissionNotices(file.omissions ?? []).map(notice => ({ severity: 'warning', message: errorDisplayMessage(notice) })) });
    return file;
  };
  const bindSequenceExport = (sequenceId: number) => {
    const documentKey = getRuntime().key;
    return {
      documentKey, sequenceId, name: selectedData(sequenceId).name || 'DNA-' + sequenceId,
      // The owner and material are captured before a dialog or OS picker can yield.
      save: (format: 'genbank' | 'fasta', name: string) => saveStandardExport({ documentKey, sequenceId, format }, name),
    };
  };
  const actionExportSequence = (format: Command<'export'>['format']) => {
    const sequenceId = getRuntime().currentSequenceId();
    if (sequenceId === null) throw businessError('DNA_NOT_FOUND', { v0: sequenceId });
    return saveStandardExport({ format, sequenceId });
  };
  const actionExportPrimers = () => saveStandardExport({ format: 'primers' });
  const materialRecords = (result: Awaited<ReturnType<typeof readMaterialFile>>, file: File) => result.sequences.map((sequence, index) => ({
    source: result.sources[index], sequence: moleculeRecord(sequence, { id: result.sources[index].id }), recordIndex: index,
    ...(index === 0 ? { warnings: metadataLossNotices(result.metadataLosses) } : {}),
    origin: { ...fileDescriptor(file), warning: result.warning, recordCount: result.sequences.length },
  }));
  const actionImportMaterials = async (files: readonly File[]) => {
    if (c.getState().draft) throw localizedError('WORKBENCH_FILES_RESOLVE_DRAFT_BEFORE_IMPORT');
    const baseState = c.getState().baseState, records: ReturnType<typeof materialRecords> = [];
    for (const file of files) {
      const result = await readMaterialFile(file);
      records.push(...materialRecords(result, file));
    }
    const response = await getRuntime().run<Command<'previewImportMaterials'>>({ operation: 'previewImportMaterials', content: 'full', baseState, records });
    getRuntime().updateFileStatus({ ...getRuntime().fileStatus,
      importFormat: [...new Set(records.flatMap(record => record.source.sequence_file_dialect ? [record.source.sequence_file_dialect] : []))] });
    return response;
  };

  return { receiveSave: actionReceiveSave, save: actionSave, saveBound: actionSaveBound, exportFile: actionExportFile, bindSequenceExport, nativeFile: actionNativeFile, saveMolecule: actionSaveMolecule, exportProject: actionExportProject, exportSequence: actionExportSequence, exportPrimers: actionExportPrimers, importMaterials: actionImportMaterials };
}
