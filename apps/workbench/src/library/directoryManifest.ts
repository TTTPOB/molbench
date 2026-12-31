import { isNativeArchiveName } from '@molbench/core/document/projectArchive';
import { normalizeRelPath } from '@molbench/protocol';
import type { ManifestEntry } from '@molbench/protocol';
import { directoryEntryVisibility, walkDirectory } from '@molbench/utils/browserDirectory';

export type DirectoryChange = { type: string; relativePathComponents?: string[]; relativePathMovedFrom?: string[] };
export type DirectoryScanRequest = { directory: FileSystemDirectoryHandle; excludedDirectoryNames: readonly string[]; changes?: readonly DirectoryChange[] };
export type ScanFailure = { name: string; message: string; code?: string };
export type DirectoryManifest = { entries: ManifestEntry[]; files: [string, FileSystemFileHandle][]; complete: boolean; error?: ScanFailure };
export function scanFailure(cause: unknown): ScanFailure {
  return { name: cause instanceof Error || cause instanceof DOMException ? cause.name : 'Error', message: cause instanceof Error || cause instanceof DOMException ? cause.message : String(cause),
    ...(cause && typeof cause === 'object' && 'code' in cause && typeof cause.code === 'string' ? { code: cause.code } : {}) };
}

/** Runs unchanged in the Dedicated Worker and the non-browser test platform. */
export async function collectDirectoryManifest({ directory, changes, excludedDirectoryNames }: DirectoryScanRequest, signal: AbortSignal, onProgress: (visited: number) => void, concurrency = 4): Promise<DirectoryManifest> {
  const entries: ManifestEntry[] = [], files = new Map<string, FileSystemFileHandle>();
  let error: ScanFailure | undefined, visited = 0, reportedAt = performance.now();
  const reportError = (cause: unknown) => { error = scanFailure(cause); };
  const addFile = async (handle: FileSystemFileHandle, path: string) => {
    if (!isNativeArchiveName(handle.name) || files.has(path)) return;
    try {
      const file = await handle.getFile();
      entries.push({ relPath: path, size: file.size, mtimeMs: file.lastModified }); files.set(path, handle);
    } catch (cause) { reportError(cause); }
  };
  const walk = async (handle: FileSystemDirectoryHandle, prefix = '') => {
    for await (const entry of walkDirectory(handle, { signal, onError: reportError, excludedDirectoryNames, concurrency }, prefix)) {
      if (entry.handle.kind === 'file') await addFile(entry.handle, entry.path);
      visited += 1;
      if (performance.now() - reportedAt >= 150) { onProgress(visited); reportedAt = performance.now(); }
    }
  };
  if (!changes) await walk(directory);
  else {
    const paths = [...new Set(changes.filter(change => change.type !== 'disappeared').map(change => change.relativePathComponents?.join('/')).filter((path): path is string => !!path))];
    changedPath: for (const path of paths) {
      if (signal.aborted) break;
      const parts = normalizeRelPath(path).split('/');
      try {
        let parent = directory;
        for (const part of parts.slice(0, -1)) {
          parent = await parent.getDirectoryHandle(part);
          if (directoryEntryVisibility(part, parent, excludedDirectoryNames) !== 'listed') continue changedPath;
        }
        const name = parts[parts.length - 1];
        let file: FileSystemFileHandle;
        try { file = await parent.getFileHandle(name); }
        catch (cause) {
          if (!(cause instanceof DOMException) || cause.name !== 'TypeMismatchError') throw cause;
          const child = await parent.getDirectoryHandle(name);
          if (directoryEntryVisibility(name, child, excludedDirectoryNames) === 'listed') await walk(child, path + '/');
          continue;
        }
        if (directoryEntryVisibility(name, file, excludedDirectoryNames) === 'listed') await addFile(file, path);
      } catch (cause) { if (!(cause instanceof DOMException) || cause.name !== 'NotFoundError') reportError(cause); }
    }
  }
  return { entries, files: [...files], complete: !error, ...(error ? { error } : {}) };
}
