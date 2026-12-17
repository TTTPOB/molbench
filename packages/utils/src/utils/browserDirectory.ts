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
const isBrowserSwapFile = (name: string, handle: Pick<FileSystemHandle, 'kind'>) => handle.kind === 'file' && name.toLowerCase().endsWith('.crswap');

type DirectoryHandleEntry = { name: string; handle: FileSystemFileHandle | FileSystemDirectoryHandle };
// Dot entries and swap files are always hidden; excluded directories are hidden but reported so callers can say so.
export function directoryEntryVisibility(name: string, handle: Pick<FileSystemHandle, 'kind'>, excludedDirectoryNames: readonly string[]) {
  if (name.startsWith('.') || isBrowserSwapFile(name, handle)) return 'hidden';
  return handle.kind === 'directory' && excludedDirectoryNames.includes(name) ? 'excluded' : 'listed';
}

export interface DirectoryListingInput {
  entries: { name: string; kind: FileSystemHandleKind }[];
  excludedDirectoryNames: readonly string[];
}

export function projectDirectoryListing({ entries, excludedDirectoryNames }: DirectoryListingInput) {
  const order: number[] = [], excluded: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const shown = directoryEntryVisibility(entry.name, entry, excludedDirectoryNames);
    if (shown === 'listed') order.push(index);
    else if (shown === 'excluded') excluded.push(entry.name);
  }
  order.sort((a, b) => Number(entries[b].kind === 'directory') - Number(entries[a].kind === 'directory') || entries[a].name.localeCompare(entries[b].name));
  excluded.sort((a, b) => a.localeCompare(b));
  const signature = JSON.stringify([order.map(index => `${entries[index].kind}:${entries[index].name}`), excluded]);
  return { order, excluded, signature };
}

type DirectoryProjection = ReturnType<typeof projectDirectoryListing>;
export async function entriesOf(directory: FileSystemDirectoryHandle, excludedDirectoryNames: readonly string[], options?: {
  signal?: AbortSignal;
  project: (input: DirectoryListingInput) => DirectoryProjection | Promise<DirectoryProjection>;
}) {
  const originals: DirectoryHandleEntry[] = [], entries: DirectoryListingInput['entries'] = [];
  for await (const [name, handle] of directory.entries()) {
    options?.signal?.throwIfAborted();
    originals.push({ name, handle });
    entries.push({ name, kind: handle.kind });
  }
  options?.signal?.throwIfAborted();
  const { order, excluded, signature } = await (options?.project ?? projectDirectoryListing)({ entries, excludedDirectoryNames });
  return { entries: order.map(index => originals[index]), excluded, signature };
}

export async function hasListedDirectoryEntry(directory: FileSystemDirectoryHandle, name: string) {
  for await (const [candidate, handle] of directory.entries()) {
    if (candidate === name && directoryEntryVisibility(candidate, handle, []) === 'listed') return true;
  }
  return false;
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
