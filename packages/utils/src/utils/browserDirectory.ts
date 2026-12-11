import { DOCUMENT_FILE_ACCEPT } from './sequenceFileSelection.ts';

export const DIRECTORY_MAX_ENTRIES = 2000;
export function validEntryName(name: string) {
  return !!name.trim() && name.trim() !== '.' && name.trim() !== '..' && !/[/\\\0]/.test(name);
}
export function supportedFile(name: string, accept = DOCUMENT_FILE_ACCEPT) {
  const extensions = accept.split(',').map(value => value.trim().toLowerCase()).filter(value => value.startsWith('.'));
  return !extensions.length || extensions.some(extension => name.toLowerCase().endsWith(extension));
}
// Chromium owns these transient write-stream artifacts, not the user's document list.
const isBrowserSwapFile = (name: string, handle: FileSystemFileHandle | FileSystemDirectoryHandle) => handle.kind === 'file' && name.toLowerCase().endsWith('.crswap');

type DirectoryHandleEntry = { name: string; handle: FileSystemFileHandle | FileSystemDirectoryHandle };
// Dot entries and swap files are always hidden; excluded directories are hidden but reported so callers can say so.
export function directoryEntryVisibility(name: string, handle: DirectoryHandleEntry['handle'], excludedDirectoryNames: readonly string[]) {
  if (name.startsWith('.') || isBrowserSwapFile(name, handle)) return 'hidden';
  return handle.kind === 'directory' && excludedDirectoryNames.includes(name) ? 'excluded' : 'listed';
}

export async function entriesOf(directory: FileSystemDirectoryHandle, excludedDirectoryNames: readonly string[]) {
  const entries: DirectoryHandleEntry[] = [], excluded: string[] = [];
  for await (const [name, handle] of directory.entries()) {
    const shown = directoryEntryVisibility(name, handle, excludedDirectoryNames);
    if (shown === 'listed') entries.push({ name, handle });
    else if (shown === 'excluded') excluded.push(name);
  }
  entries.sort((a, b) => Number(b.handle.kind === 'directory') - Number(a.handle.kind === 'directory') || a.name.localeCompare(b.name));
  return { entries, excluded: excluded.sort((a, b) => a.localeCompare(b)) };
}

// Shared traversal for filename selection and material-content search; no file bytes are read here.
type WalkEntry = DirectoryHandleEntry & { path: string; directory: FileSystemDirectoryHandle };
interface WalkOptions { concurrency?: number; excludedDirectoryNames: readonly string[]; recursive?: boolean; signal?: AbortSignal; onError?: (error: unknown, path: string) => void; onSkipDirectory?: (path: string) => void }
export async function* walkDirectory(directory: FileSystemDirectoryHandle, { recursive = true, signal, onError, onSkipDirectory, excludedDirectoryNames, concurrency = 1 }: WalkOptions, prefix = ''): AsyncGenerator<WalkEntry> {
  if (recursive && concurrency > 1) {
    yield* walkConcurrent(directory, { signal, onError, excludedDirectoryNames, concurrency }, prefix);
    return;
  }
  try {
    for await (const [name, handle] of directory.entries()) {
      if (signal?.aborted) return;
      if (directoryEntryVisibility(name, handle, excludedDirectoryNames) !== 'listed') continue;
      const path = prefix + name;
      yield { name, handle, path, directory };
      if (handle.kind === 'directory') {
        if (recursive) yield* walkDirectory(handle, { recursive, signal, onError, onSkipDirectory, excludedDirectoryNames }, path + '/');
        else onSkipDirectory?.(path);
      }
    }
  } catch (error) { if (onError) onError(error, prefix || directory.name); else throw error; }
}

// Listing order is irrelevant to manifest consumers. Bound active OS iterators, not tree depth.
async function* walkConcurrent(directory: FileSystemDirectoryHandle, options: WalkOptions & { concurrency: number }, prefix: string): AsyncGenerator<WalkEntry> {
  const directories = [{ directory, prefix }], entries: WalkEntry[] = [];
  let active = 0, stopped = false, failure: unknown, failed = false;
  let notify = () => {};
  const schedule = () => {
    while (!stopped && !options.signal?.aborted && active < options.concurrency && directories.length) {
      const next = directories[0]; directories.shift();
      active += 1;
      void (async () => {
        try {
          for await (const entry of walkDirectory(next.directory, { ...options, recursive: false, concurrency: 1 }, next.prefix)) {
            if (stopped || options.signal?.aborted) break;
            entries.push(entry);
            if (entry.handle.kind === 'directory') directories.push({ directory: entry.handle, prefix: entry.path + '/' });
            schedule(); notify();
          }
        } catch (error) { failure = error; failed = true; stopped = true; }
        finally { active -= 1; schedule(); notify(); }
      })();
    }
  };
  schedule();
  try {
    while (entries.length || active) {
      if (options.signal?.aborted) return;
      if (failed) throw failure;
      if (entries.length) { const entry = entries[0]; entries.shift(); yield entry; }
      else await new Promise<void>(resolve => { notify = resolve; });
    }
    if (failed) throw failure;
  } finally { stopped = true; }
}
