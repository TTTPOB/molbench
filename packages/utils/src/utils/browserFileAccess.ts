import { t } from '@molbench/i18n/runtime';

export type FilePickerOptions = {
  startIn?: string | FileSystemHandle; id?: string; suggestedName?: string; multiple?: boolean;
  types?: { description?: string; accept: Record<string, string[]> }[];
};
type FileWriter = Pick<FileSystemWritableFileStream, 'write' | 'close' | 'abort'>;
export type WritableFileHandle = Omit<Partial<FileSystemFileHandle>, 'createWritable'> & { createWritable(): Promise<FileWriter> };
type BoundHandleCheck = (handle: WritableFileHandle, savingDocumentKey?: string) => boolean | Promise<boolean>;
declare global {
  interface Window {
    showDirectoryPicker?: (options: FilePickerOptions & { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
    showOpenFilePicker?: (options: FilePickerOptions) => Promise<FileSystemFileHandle[]>;
    showSaveFilePicker?: (options: FilePickerOptions) => Promise<FileSystemFileHandle>;
  }
}

let boundHandleCheck: BoundHandleCheck = () => false;
// The workspace owns bindings; all picker consumers share this single transport.
export function registerBoundHandleCheck(check: BoundHandleCheck) {
  boundHandleCheck = check;
  return () => { if (boundHandleCheck === check) boundHandleCheck = () => false; };
}

let authorizedDirectory: FileSystemDirectoryHandle | null = null;
export const setBrowserFileDirectory = (directory: FileSystemDirectoryHandle | null) => { authorizedDirectory = directory; };
export const getBrowserFileDirectory = () => authorizedDirectory;
export const supportsDirectoryPicker = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
export async function pickDirectory() {
  const picker = typeof window === 'undefined' ? undefined : window.showDirectoryPicker;
  if (typeof picker !== 'function') return { status: 'unsupported' as const };
  try { return { status: 'selected' as const, handle: await picker.call(window, { mode: 'read', ...(authorizedDirectory ? { startIn: authorizedDirectory } : {}) }) }; }
  catch (error) { if (isFilePickerCancellation(error)) return { status: 'cancelled' as const, error }; throw error; }
}
const pickerLocation = (options: FilePickerOptions) => ({ ...options, ...((authorizedDirectory || options.startIn) ? { startIn: options.startIn && typeof options.startIn === 'object' ? options.startIn : authorizedDirectory || options.startIn } : {}) });

export const supportsOpenFilePicker = () => typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
export const supportsSaveFilePicker = () => typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
export const isFilePickerCancellation = (error: unknown) => error != null && (typeof error === 'object' || typeof error === 'function') && 'name' in error && error.name === 'AbortError';

// Native picker filters require extensions; MIME-only input filters remain unrestricted.
export function filePickerTypes(accept = '') {
  const extensions = accept.split(',').map(value => value.trim()).filter(value => value.startsWith('.'));
  return extensions.length ? [{ accept: { 'application/octet-stream': extensions } }] : undefined;
}

export async function pickOpenFiles({ accept, ...options }: FilePickerOptions & { accept?: string } = {}) {
  const picker = typeof window === 'undefined' ? undefined : window.showOpenFilePicker;
  if (typeof picker !== 'function') return { status: 'unsupported' as const };
  let handles;
  try { handles = await picker.call(window, { ...(accept ? { types: filePickerTypes(accept) } : {}), ...pickerLocation(options) }); }
  catch (error) { if (isFilePickerCancellation(error)) return { status: 'cancelled' as const }; throw error; }
  const entries = await Promise.all(handles.map(async handle => ({ file: await handle.getFile(), handle })));
  return { status: 'selected' as const, entries };
}

export async function pickSaveFile(options: FilePickerOptions = {}) {
  const picker = typeof window === 'undefined' ? undefined : window.showSaveFilePicker;
  if (typeof picker !== 'function') return { status: 'unsupported' as const };
  try { return { status: 'selected' as const, handle: await picker.call(window, pickerLocation(options)) }; }
  catch (error) { if (isFilePickerCancellation(error)) return { status: 'cancelled' as const }; throw error; }
}

export async function writeFile(handle: WritableFileHandle, data: FileSystemWriteChunkType, { savingDocumentKey }: { savingDocumentKey?: string } = {}) {
  if (await boundHandleCheck(handle, savingDocumentKey)) {
    throw Object.assign(new Error(t('collab:documentSessions.targetAlreadyOpen')), { code: 'DOCUMENT_SESSIONS_TARGET_ALREADY_OPEN', params: {} });
  }
  let writer;
  try { writer = await handle.createWritable(); await writer.write(data); await writer.close(); }
  catch (cause) {
    if (writer) try { await writer.abort(); } catch { /* Preserve the original write failure. */ }
    const params = { name: handle.name, reason: cause instanceof Error ? cause.message : String(cause) };
    throw Object.assign(new Error(t('collab:workbenchFiles.saveFailed', params), { cause }), { code: 'WORKBENCH_FILES_SAVE_FAILED', params });
  }
}

export function downloadFile(data: BlobPart, name: string, { type = 'application/octet-stream' } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
